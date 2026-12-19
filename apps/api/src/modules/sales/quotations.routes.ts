/**
 * Quotations: a priced offer to a customer that moves no stock and posts nothing. Prices and tax
 * come from the same engine as invoices. Accepting is the customer's decision; converting raises a
 * normal GST invoice through `createSale`, exactly once, at the quoted prices.
 */
import { calculateDocument, stateCodeOf } from '@godevsflow/shared/billing';
import { defaultSettings } from '@godevsflow/shared/printing';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { audit } from '../../lib/audit';
import { ctxFrom, type Ctx } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, inTransaction, parse } from '../../lib/http';
import { branchScope, dateRange, page, search } from '../../lib/list';
import { nextNumber } from '../../lib/sequence';
import { dateStr, minor, objectId, optStr, PAY_METHOD, qtyMilli, rate } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { Branch, Organization } from '../../models';
import { BusinessSettings, Customer, DocumentTemplate, DocumentTemplateVersion, Product, SalesInvoice } from '../../models/business';
import { Quotation } from '../../models/quotation';
import { customFromBody } from '../customization/custom-fields';
import { branchContext, createSale, priceFor, quoteSale } from './sales.service';

export const quotationsRouter = Router();
const bodyBranch = (req: Request) => (typeof req.body?.branchId === 'string' ? req.body.branchId : undefined);
const startOfToday = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); };
const OPEN = ['draft', 'sent', 'accepted'] as const;

const lineSchema = z.object({ productId: objectId, qtyMilli, unitPriceMinor: minor.optional(), discountRate: rate.optional(), discountMinor: minor.optional(), name: optStr(120), note: optStr(200) });
const quoteSchema = z.object({
  branchId: objectId,
  customerId: objectId,
  validUntil: dateStr,
  lines: z.array(lineSchema).min(1, 'Add at least one item').max(200),
  billDiscountMinor: minor.optional(),
  notes: optStr(1000),
  terms: optStr(2000),
});

/** Prices a quotation with the invoice rules: list/tier price unless the user may change prices. */
async function price(ctx: Ctx, input: z.infer<typeof quoteSchema>) {
  const { session } = ctx;
  const { sellerState } = await branchContext(ctx, input.branchId);
  const customer = await Customer.findOne({ _id: input.customerId, archivedAt: null }, null, { session }).lean();
  if (!customer) throw notFound('Customer');
  const buyerState = customer.stateCode ?? stateCodeOf(customer.gstin);
  const interState = Boolean(buyerState && sellerState && buyerState !== sellerState);
  const products = new Map((await Product.find({ _id: { $in: input.lines.map((l) => l.productId) }, status: 'active' }, null, { session }).lean()).map((p) => [String(p._id), p]));
  const canEditPrice = ctx.can('catalog.price.edit');
  const priced = input.lines.map((l, i) => {
    const p = products.get(l.productId);
    if (!p) throw new AppError('VALIDATION_FAILED', `Item on line ${i + 1} is not available`, { fields: { [`lines.${i}.productId`]: 'Item not found' } });
    const list = priceFor(p, customer.priceTier);
    if (l.unitPriceMinor != null && l.unitPriceMinor !== list && !canEditPrice && list !== 0) throw new AppError('FORBIDDEN', `You cannot change the price of ${p.name}`, { permission: 'catalog.price.edit' });
    return { l, p, list, unit: l.unitPriceMinor ?? list };
  });
  let calc;
  try {
    calc = calculateDocument(priced.map((x) => ({ qtyMilli: x.l.qtyMilli, unitPriceMinor: x.unit, discountRate: x.l.discountRate, discountMinor: x.l.discountMinor, taxRate: x.p.taxRate ?? 0, cessRate: x.p.cessRate ?? 0, priceIncludesTax: x.p.priceIncludesTax ?? true })), { interState, billDiscountMinor: input.billDiscountMinor, roundToRupee: ctx.settings.roundToRupee });
  } catch (e) {
    throw new AppError('VALIDATION_FAILED', (e as Error).message);
  }
  if (calc.subtotalMinor > 0 && calc.discountMinor * 10_000 > calc.subtotalMinor * ctx.settings.cashierDiscountLimitRate && !ctx.can('pos.discount.approve')) {
    throw new AppError('FORBIDDEN', `Discounts above ${ctx.settings.cashierDiscountLimitRate / 100}% need a manager`, { permission: 'pos.discount.approve' });
  }
  const { lines: calcLines, taxSummary, ...totals } = calc;
  return {
    customer: { name: customer.name, phone: customer.phone ?? undefined, gstin: customer.gstin ?? undefined, stateCode: buyerState ?? undefined, address: [customer.address?.line1, customer.address?.city].filter(Boolean).join(', ') || undefined },
    placeOfSupply: buyerState ?? sellerState ?? undefined,
    interState,
    lines: priced.map((x, i) => ({
      productId: x.p._id, name: x.l.name?.trim() || x.p.name, sku: x.p.sku, hsn: x.p.hsn ?? undefined, unit: x.p.unit, qtyMilli: x.l.qtyMilli, unitPriceMinor: x.unit, listPriceMinor: x.list,
      mrpMinor: x.p.mrpMinor ?? undefined, discountRate: x.l.discountRate, cessRate: x.p.cessRate ?? 0, priceIncludesTax: x.p.priceIncludesTax ?? true, note: x.l.note, ...calcLines[i]!,
    })),
    billDiscountMinor: input.billDiscountMinor ?? 0,
    ...totals,
    taxSummary,
  };
}

const view = <T extends { status: string; validUntil: Date }>(q: T) => ({ ...q, expired: (OPEN as readonly string[]).includes(q.status) && q.status !== 'accepted' && q.validUntil < startOfToday() });

quotationsRouter.get('/quotations', requirePermission('pos.quotation.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const filter: Record<string, unknown> = { ...branchScope(req), ...dateRange(req), ...search(req, ['number', 'customer.name', 'customer.phone']) };
  if (typeof req.query.status === 'string' && req.query.status) filter.status = { $in: req.query.status.split(',') };
  if (typeof req.query.customerId === 'string' && /^[a-f\d]{24}$/i.test(req.query.customerId)) filter.customerId = req.query.customerId;
  const [items, total, counts, pipeline] = await Promise.all([
    Quotation.find(filter, { lines: 0, taxSummary: 0 }).sort({ date: -1, number: -1 }).skip(skip).limit(limit).lean(),
    Quotation.countDocuments(filter),
    Quotation.aggregate([{ $match: { ...branchScope(req) } }, { $group: { _id: '$status', n: { $sum: 1 }, value: { $sum: '$totalMinor' } } }]),
    Quotation.aggregate([{ $match: { ...branchScope(req), status: { $in: ['sent', 'accepted'] }, validUntil: { $gte: startOfToday() } } }, { $group: { _id: null, value: { $sum: '$totalMinor' }, n: { $sum: 1 } } }]),
  ]);
  res.json({
    items: items.map(view), total, page: p, limit,
    counts: Object.fromEntries(counts.map((c) => [c._id, { n: c.n, valueMinor: c.value }])),
    openPipelineMinor: pipeline[0]?.value ?? 0, openCount: pipeline[0]?.n ?? 0,
  });
});

quotationsRouter.get('/quotations/:id', requirePermission('pos.quotation.view'), async (req, res) => {
  const q = await Quotation.findOne({ _id: idParam(req, 'id', 'Quotation'), ...branchScope(req) }).lean();
  if (!q) throw notFound('Quotation');
  res.json(view(q));
});

quotationsRouter.post('/quotations/preview', requirePermission('pos.quotation.create'), async (req, res) => {
  const input = parse(quoteSchema.extend({ validUntil: dateStr.optional().default('2099-12-31') }), req.body);
  const priced = await price(await ctxFrom(req), input);
  res.json(priced);
});

quotationsRouter.post('/quotations', requirePermission('pos.quotation.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(quoteSchema, req.body);
  const validUntil = new Date(`${input.validUntil}T23:59:59.999`);
  if (validUntil < startOfToday()) throw new AppError('VALIDATION_FAILED', 'The validity date has already passed', { fields: { validUntil: 'Must be today or later' } });
  const q = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const priced = await price(ctx, input);
    const { branch } = await branchContext(ctx, input.branchId);
    const date = new Date();
    const number = await nextNumber(session, 'QUO', { scope: branch.code, date, fyStartMonth: ctx.settings.fyStartMonth });
    const [doc] = await Quotation.create([{ ...priced, number, date, validUntil, branchId: input.branchId, customerId: input.customerId, notes: input.notes, terms: input.terms, createdBy: req.auth!.userId, createdByName: req.auth!.userName }], { session });
    return (await Quotation.findById(doc!._id, null, { session }).lean())!;
  });
  await audit(req, { action: 'quotation.created', entity: 'quotation', entityId: q._id, summary: `Quotation ${q.number} for ${q.customer?.name} — ₹${(q.totalMinor / 100).toFixed(2)}` });
  res.status(201).json(view(q));
});

quotationsRouter.put('/quotations/:id', requirePermission('pos.quotation.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Quotation');
  const input = parse(quoteSchema, req.body);
  const before = await Quotation.findOne({ _id: id, ...branchScope(req) }).lean();
  if (!before) throw notFound('Quotation');
  if (!['draft', 'sent'].includes(before.status)) throw new AppError('INVALID_STATE', `A ${before.status} quotation cannot be changed. Copy it into a new one.`);
  if (String(before.branchId) !== input.branchId) throw new AppError('VALIDATION_FAILED', 'A quotation stays with its branch');
  const validUntil = new Date(`${input.validUntil}T23:59:59.999`);
  if (validUntil < startOfToday()) throw new AppError('VALIDATION_FAILED', 'The validity date has already passed', { fields: { validUntil: 'Must be today or later' } });
  const priced = await price(await ctxFrom(req), input);
  const r = await Quotation.findOneAndUpdate(
    { _id: id, status: { $in: ['draft', 'sent'] }, revision: before.revision },
    { $set: { ...priced, customerId: input.customerId, validUntil, notes: input.notes, terms: input.terms, status: 'draft' }, $inc: { revision: 1 } },
    { returnDocument: 'after' },
  ).lean();
  if (!r) throw new AppError('CONFLICT', 'Someone else changed this quotation. Reload and try again.');
  await audit(req, { action: 'quotation.revised', entity: 'quotation', entityId: id, summary: `Quotation ${r.number} revised to R${r.revision} — ₹${(r.totalMinor / 100).toFixed(2)} (was ₹${(before.totalMinor / 100).toFixed(2)})` });
  res.json(view(r));
});

const FLOW: Record<string, string[]> = { draft: ['sent', 'cancelled'], sent: ['accepted', 'declined', 'cancelled'], accepted: ['cancelled'], declined: [], converted: [], cancelled: [] };

quotationsRouter.post('/quotations/:id/status', requirePermission('pos.quotation.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Quotation');
  const input = parse(z.object({ status: z.enum(['sent', 'accepted', 'declined', 'cancelled']), reason: optStr(300) }), req.body);
  const q = await Quotation.findOne({ _id: id, ...branchScope(req) }).lean();
  if (!q) throw notFound('Quotation');
  if (!FLOW[q.status]?.includes(input.status)) throw new AppError('INVALID_STATE', `A ${q.status} quotation cannot be marked ${input.status}`);
  if (input.status === 'accepted' && q.validUntil < startOfToday()) throw new AppError('INVALID_STATE', 'This quotation has expired. Revise the validity and prices before accepting.');
  if (input.status === 'declined' && !input.reason) throw new AppError('VALIDATION_FAILED', 'Note why the customer declined', { fields: { reason: 'Required' } });
  const set: Record<string, unknown> = { status: input.status };
  if (input.status === 'sent') set.sentAt = new Date();
  if (input.status === 'accepted' || input.status === 'declined') set.decidedAt = new Date();
  if (input.status === 'cancelled') set.cancelledAt = new Date();
  if (input.reason) set.declineReason = input.reason;
  const r = await Quotation.findOneAndUpdate({ _id: id, status: q.status }, { $set: set }, { returnDocument: 'after' }).lean();
  if (!r) throw new AppError('CONFLICT', 'This quotation changed. Reload.');
  await audit(req, { action: `quotation.${input.status}`, entity: 'quotation', entityId: id, summary: `Quotation ${q.number} marked ${input.status}${input.reason ? `: ${input.reason}` : ''}` });
  res.json(view(r));
});

/**
 * "Copy to new quotation": a fresh draft for the same customer and items, for a quotation that can no
 * longer be edited (accepted, declined, expired, cancelled or converted). Quantities, discounts, line
 * names, notes and terms are carried over. Prices are today's list/tier prices, except that a user who
 * may change prices keeps the quoted prices. The validity runs for as many days as the original did.
 */
quotationsRouter.post('/quotations/:id/copy', requirePermission('pos.quotation.create'), async (req, res) => {
  const id = idParam(req, 'id', 'Quotation');
  const src = await Quotation.findOne({ _id: id, ...branchScope(req) }).lean();
  if (!src) throw notFound('Quotation');
  const days = Math.max(1, Math.round((src.validUntil.getTime() - src.date.getTime()) / 86_400_000));
  const until = new Date(startOfToday().getTime() + days * 86_400_000);
  const validUntil = new Date(until.getFullYear(), until.getMonth(), until.getDate(), 23, 59, 59, 999);
  const q = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const keepPrices = ctx.can('catalog.price.edit');
    const input = {
      branchId: String(src.branchId), customerId: String(src.customerId), validUntil: '', billDiscountMinor: src.billDiscountMinor ?? undefined, notes: src.notes ?? undefined, terms: src.terms ?? undefined,
      lines: src.lines.map((l) => ({ productId: String(l.productId), qtyMilli: l.qtyMilli!, unitPriceMinor: keepPrices ? l.unitPriceMinor ?? undefined : undefined, discountRate: l.discountRate ?? undefined, discountMinor: l.discountRate ? undefined : l.discountMinor || undefined, name: l.name ?? undefined, note: l.note ?? undefined })),
    };
    const priced = await price(ctx, input);
    const { branch } = await branchContext(ctx, input.branchId);
    const date = new Date();
    const number = await nextNumber(session, 'QUO', { scope: branch.code, date, fyStartMonth: ctx.settings.fyStartMonth });
    const [doc] = await Quotation.create([{ ...priced, number, date, validUntil, branchId: src.branchId, customerId: src.customerId, notes: src.notes, terms: src.terms, copiedFrom: { id: src._id, number: src.number }, createdBy: req.auth!.userId, createdByName: req.auth!.userName }], { session });
    return (await Quotation.findById(doc!._id, null, { session }).lean())!;
  });
  await audit(req, { action: 'quotation.copied', entity: 'quotation', entityId: q._id, summary: `Quotation ${q.number} copied from ${src.number} — ₹${(q.totalMinor / 100).toFixed(2)}` });
  res.status(201).json(view(q));
});

/**
 * Raises the invoice. `preview` returns the bill totals for the payment step, plus `rateChanges`: lines
 * whose item's GST rate today differs from the rate on the quotation. The user picks `taxRates`:
 * `current` (default: the invoice must charge the law in force on the invoice date) or `quoted`.
 * Nothing changes silently: when rates differ the conversion is refused until a choice is sent.
 * Sales-invoice custom fields are asked for in the convert dialog and enforced like on New bill.
 */
quotationsRouter.post('/quotations/:id/convert', requirePermission('pos.sale.create'), async (req, res) => {
  const id = idParam(req, 'id', 'Quotation');
  const input = parse(z.object({
    payments: z.array(z.object({ method: PAY_METHOD, amountMinor: minor, reference: optStr(80) })).max(10).default([]),
    warehouseId: objectId.optional(),
    preview: z.boolean().optional(),
    taxRates: z.enum(['current', 'quoted']).optional(),
    custom: z.record(z.string(), z.unknown()).optional(),
  }), req.body);
  const q = await Quotation.findOne({ _id: id, ...branchScope(req) }).lean();
  if (!q) throw notFound('Quotation');
  const current = new Map((await Product.find({ _id: { $in: q.lines.map((l) => l.productId) } }, { taxRate: 1 }).lean()).map((p) => [String(p._id), p.taxRate ?? 0]));
  const rateChanges = q.lines.flatMap((l, index) => {
    const now = current.get(String(l.productId));
    return now != null && now !== (l.taxRate ?? 0) ? [{ index, name: l.name, quotedRate: l.taxRate ?? 0, currentRate: now }] : [];
  });
  const useQuoted = input.taxRates === 'quoted';
  const base = {
    branchId: String(q.branchId), warehouseId: input.warehouseId, customerId: String(q.customerId), billDiscountMinor: q.billDiscountMinor ?? 0,
    lines: q.lines.map((l) => ({ productId: String(l.productId), qtyMilli: l.qtyMilli!, unitPriceMinor: l.unitPriceMinor!, discountRate: l.discountRate ?? undefined, discountMinor: l.discountRate ? undefined : (l.discountMinor || undefined), name: l.name ?? undefined, note: l.note ?? undefined, ...(useQuoted ? { taxRate: l.taxRate ?? 0 } : {}) })),
  };
  if (input.preview) {
    const ctx = await ctxFrom(req);
    const totals = await quoteSale(ctx, base, { trustedRates: useQuoted });
    res.json({ ...totals, rateChanges, taxRates: useQuoted ? 'quoted' : 'current', quotedTotalMinor: q.totalMinor });
    return;
  }
  const key = req.get('idempotency-key')?.slice(0, 80);
  if (q.status === 'converted') {
    // A retry of the conversion that already succeeded gets the same invoice back.
    const same = key ? await SalesInvoice.findOne({ _id: q.convertedInvoiceId, idempotencyKey: key }).lean() : null;
    if (same) { res.status(201).json(same); return; }
    throw new AppError('CONFLICT', `Already invoiced as ${q.convertedInvoiceNumber}`);
  }
  if (q.status !== 'accepted') throw new AppError('INVALID_STATE', 'Mark the quotation accepted before invoicing it');
  if (rateChanges.length && !input.taxRates) {
    throw new AppError('VALIDATION_FAILED', `The GST rate of ${rateChanges.map((r) => r.name).join(', ')} changed since this quotation. Choose whether to bill at the current or the quoted rate.`, { fields: { taxRates: 'Choose current or quoted rate' }, rateChanges });
  }
  const custom = await customFromBody(req, 'sales_invoice');
  const inv = await inTransaction(async (session) => {
    const ctx = await ctxFrom(req, session);
    const sale = await createSale(ctx, { ...base, payments: input.payments, notes: `Against quotation ${q.number}${q.revision > 1 ? ` R${q.revision}` : ''}${rateChanges.length && useQuoted ? ' (billed at the quoted GST rate)' : ''}`, idempotencyKey: key, source: { kind: 'quotation', id: q._id, number: q.number }, trustedPrices: true, custom, customChecked: true });
    const done = await Quotation.updateOne({ _id: id, status: 'accepted' }, { $set: { status: 'converted', convertedInvoiceId: sale._id, convertedInvoiceNumber: sale.number, convertedAt: new Date() } }, { session });
    if (done.modifiedCount !== 1) throw new AppError('CONFLICT', 'This quotation was invoiced by someone else');
    return sale;
  });
  await audit(req, { action: 'quotation.converted', entity: 'quotation', entityId: id, summary: `Quotation ${q.number} invoiced as ${inv.number}${rateChanges.length ? ` at the ${useQuoted ? 'quoted' : 'current'} GST rate` : ''}` });
  res.status(201).json(inv);
});

/** Print payload in the invoice document shape, rendered with the quotation template. */
quotationsRouter.get('/print/quotations/:id', requirePermission('pos.quotation.view'), async (req, res) => {
  const q = await Quotation.findOne({ _id: idParam(req, 'id', 'Quotation'), ...branchScope(req) }).lean();
  if (!q) throw notFound('Quotation');
  let t = (await DocumentTemplate.findOne({ docType: 'quotation', isDefault: true, status: 'active' }).lean()) ?? (await DocumentTemplate.findOne({ docType: 'quotation', status: 'active' }).lean());
  if (!t) {
    const paper = { preset: 'A4', orientation: 'portrait', marginMm: 10 };
    const settings = defaultSettings('A4', 'quotation');
    try {
      const [created] = await DocumentTemplate.create([{ name: 'A4 quotation', docType: 'quotation', paper, settings, version: 1, isDefault: true }]);
      await DocumentTemplateVersion.create([{ templateId: created!._id, version: 1, docType: 'quotation', paper, settings }]);
    } catch { /* created concurrently */ }
    t = await DocumentTemplate.findOne({ docType: 'quotation', status: 'active' }).lean();
  }
  const [org, branch, settings] = await Promise.all([Organization.findById(req.auth!.organizationId).lean(), Branch.findById(q.branchId).lean(), BusinessSettings.findOne({}).lean()]);
  res.json({
    invoice: { ...q, kind: 'quotation', payments: [], paidMinor: 0, balanceMinor: 0, status: 'unpaid', number: q.revision > 1 ? `${q.number} R${q.revision}` : q.number },
    template: t ? { templateId: t._id, name: t.name, version: t.version, paper: t.paper, settings: t.settings } : null,
    seller: { name: org?.legalName ?? org?.name, tradeName: org?.name, gstin: branch?.gstin ?? org?.gstin, phone: branch?.phone ?? org?.phone, email: org?.email, address: branch?.address ?? org?.address, branchName: branch?.name, logoUrl: org?.logoUrl },
    terms: q.terms ?? settings?.invoiceTerms,
  });
});
