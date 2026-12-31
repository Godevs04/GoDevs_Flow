/**
 * Quotations: a priced offer to a customer that moves no stock and posts nothing. Prices and tax
 * come from the same engine as invoices. Accepting is the customer's decision; converting raises a
 * normal GST invoice through `createSale`, exactly once, at the quoted prices.
 */
import { calculateDocument, lineTax, rateAt, stateCodeOf } from '@godevsflow/shared/billing';
import { defaultSettings } from '@godevsflow/shared/printing';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { db, Prisma, rawQuery } from '../../db/client';
import { audit } from '../../lib/audit';
import { ctxFrom, type Ctx } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { assertMaySell, chargesGst, registration } from '../../lib/gst';
import { idParam, inTransaction, isDuplicateKey, parse } from '../../lib/http';
import { branchScope, dateRange, uid, page, search } from '../../lib/list';
import { nextNumber } from '../../lib/sequence';
import { dateStr, minor, optDay, uuid, optStr, PAY_METHOD, qtyMilli, rate } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { customFromBody } from '../customization/custom-fields';
import { sellerOf } from '../printing/seller';
import { linePack } from '../catalog/packs';
import { requireFeature } from '../../lib/entitlements';
import { createOrder, loadOrder } from './orders.service';
import { priceLines, type PriceLineInput } from './pricing.service';
import { branchContext, createSale, quoteSale } from './sales.service';
import { customerColumns, INVOICE_INCLUDE, invoiceOut, QUOTATION_INCLUDE, quotationHead, quotationOut } from './views';

export const quotationsRouter = Router();
const bodyBranch = (req: Request) => (typeof req.body?.branchId === 'string' ? req.body.branchId : undefined);
const startOfToday = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); };
const OPEN = ['draft', 'sent', 'accepted'] as const;

const lineSchema = z.object({ productId: uuid, qtyMilli, unitId: uuid.optional(), unitPriceMinor: minor.optional(), discountRate: rate.optional(), discountMinor: minor.optional(), name: optStr(120), note: optStr(200) });
const quoteSchema = z.object({
  branchId: uuid,
  customerId: uuid,
  validUntil: dateStr,
  lines: z.array(lineSchema).min(1, 'Add at least one item').max(200),
  billDiscountMinor: minor.optional(),
  notes: optStr(1000),
  terms: optStr(2000),
});

/** Prices a quotation with the invoice rules: list/tier price unless the user may change prices. */
async function price(ctx: Ctx, input: Omit<z.infer<typeof quoteSchema>, 'lines'> & { lines: (PriceLineInput & { name?: string; note?: string })[] }) {
  const { sellerState, branch, org } = await branchContext(ctx, input.branchId);
  const customer = await db().customer.findFirst({ where: { id: input.customerId, archivedAt: null } });
  if (!customer) throw notFound('Customer');
  const buyerState = customer.stateCode ?? stateCodeOf(customer.gstin ?? undefined);
  const interState = Boolean(buyerState && sellerState && buyerState !== sellerState);
  assertMaySell(interState, registration(branch, org));
  // Offers are for the counter on the day; a quotation holds its own prices until it is invoiced.
  const { lines: priced } = await priceLines(ctx, { branchId: input.branchId, lines: input.lines, customer }, { checkPrices: true });
  let calc;
  try {
    calc = calculateDocument(priced.map((x) => x.calc), { interState, billDiscountMinor: input.billDiscountMinor, roundToRupee: ctx.settings.roundToRupee });
  } catch (e) {
    throw new AppError('VALIDATION_FAILED', (e as Error).message);
  }
  if (calc.subtotalMinor > 0 && calc.discountMinor * 10_000 > calc.subtotalMinor * ctx.settings.cashierDiscountLimitRate && !ctx.can('pos.discount.approve')) {
    throw new AppError('FORBIDDEN', `Discounts above ${ctx.settings.cashierDiscountLimitRate / 100}% need a manager`, { permission: 'pos.discount.approve' });
  }
  const { lines: calcLines, taxSummary, ...totals } = calc;
  const addr = customer.address as { line1?: string; city?: string } | null;
  return {
    customer: { name: customer.name, phone: customer.phone ?? undefined, gstin: customer.gstin ?? undefined, stateCode: buyerState ?? undefined, address: [addr?.line1, addr?.city].filter(Boolean).join(', ') || undefined },
    placeOfSupply: buyerState ?? sellerState ?? undefined,
    interState,
    lines: priced.map((x, i) => {
      const l = input.lines[i]!;
      const p = x.p!;
      return {
        productId: p.id, name: l.name?.trim() || p.name, sku: p.sku ?? undefined, hsn: p.hsn ?? undefined, unit: p.unit ?? undefined, qtyMilli: x.qtyMilli, unitPriceMinor: x.unitPriceMinor, listPriceMinor: x.listPriceMinor,
        ...(x.pack ?? {}), mrpMinor: p.mrpMinor ?? undefined, discountRate: l.discountRate, cessRate: p.cessRate ?? 0, priceIncludesTax: p.priceIncludesTax ?? true, note: l.note, ...calcLines[i]!,
      };
    }),
    billDiscountMinor: input.billDiscountMinor ?? 0,
    ...totals,
    taxSummary,
  };
}
type Priced = Awaited<ReturnType<typeof price>>;

/** Columns (and child rows) for a priced quotation. */
function pricedData({ customer, lines, taxSummary, ...rest }: Priced) {
  return {
    head: { ...rest, ...customerColumns(customer) },
    lines: lines.map((l, n) => ({ lineNo: n + 1, ...l })),
    taxes: taxSummary.map((t, n) => ({ seq: n + 1, ...t })),
  };
}

const view = <T extends { status: string; validUntil: Date }>(q: T) => ({ ...q, expired: (OPEN as readonly string[]).includes(q.status) && q.status !== 'accepted' && q.validUntil < startOfToday() });
const STATUSES = ['draft', 'sent', 'accepted', 'declined', 'converted', 'cancelled'];

async function loadQuotation(id: string) {
  const q = await db().quotation.findUnique({ where: { id }, include: QUOTATION_INCLUDE });
  return view(quotationOut(q!));
}

quotationsRouter.get('/quotations', requirePermission('pos.quotation.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const where: Prisma.QuotationWhereInput = { ...branchScope(req), ...dateRange(req), ...search(req, ['number', 'customerName', 'customerPhone']) };
  if (typeof req.query.status === 'string' && req.query.status) where.status = { in: req.query.status.split(',').filter((x) => STATUSES.includes(x)) as 'draft'[] };
  if (uid(req.query.customerId)) where.customerId = uid(req.query.customerId);
  const [items, total, counts, pipeline] = await Promise.all([
    db().quotation.findMany({ where, orderBy: [{ date: 'desc' }, { number: 'desc' }], skip, take: limit }),
    db().quotation.count({ where }),
    db().quotation.groupBy({ by: ['status'], where: { ...branchScope(req) }, _count: { _all: true }, _sum: { totalMinor: true } }),
    db().quotation.aggregate({ where: { ...branchScope(req), status: { in: ['sent', 'accepted'] }, validUntil: { gte: startOfToday() } }, _sum: { totalMinor: true }, _count: { _all: true } }),
  ]);
  res.json({
    items: items.map((q) => view(quotationHead(q))), total, page: p, limit,
    counts: Object.fromEntries(counts.map((c) => [c.status, { n: c._count._all, valueMinor: Number(c._sum.totalMinor ?? 0) }])),
    openPipelineMinor: Number(pipeline._sum.totalMinor ?? 0), openCount: pipeline._count._all,
  });
});

quotationsRouter.get('/quotations/:id', requirePermission('pos.quotation.view'), async (req, res) => {
  const q = await db().quotation.findFirst({ where: { id: idParam(req, 'id', 'Quotation'), ...branchScope(req) }, include: QUOTATION_INCLUDE });
  if (!q) throw notFound('Quotation');
  res.json(view(quotationOut(q)));
});

quotationsRouter.post('/quotations/preview', requirePermission('pos.quotation.create'), async (req, res) => {
  const input = parse(quoteSchema.extend({ validUntil: dateStr.optional().default('2099-12-31') }), req.body);
  const priced = await price(await ctxFrom(req), input);
  res.json(priced);
});

/** Numbers and saves a new quotation from priced data, in the open transaction. */
async function createQuotation(ctx: Ctx, req: Request, priced: Priced, extra: { branchId: string; customerId: string; validUntil: Date; notes?: string | null; terms?: string | null; copiedFromId?: string; copiedFromNumber?: string }) {
  const { branch } = await branchContext(ctx, extra.branchId);
  const date = new Date();
  const number = await nextNumber('QUO', { scope: branch.code, date, fyStartMonth: ctx.settings.fyStartMonth });
  const { head, lines, taxes } = pricedData(priced);
  const created = await db().quotation.create({
    data: { ...head, ...extra, number, date, createdBy: req.auth!.userId, createdByName: req.auth!.userName, lines: { create: lines }, taxSummary: { create: taxes } },
    select: { id: true },
  });
  return loadQuotation(created.id);
}

quotationsRouter.post('/quotations', requirePermission('pos.quotation.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(quoteSchema, req.body);
  const validUntil = new Date(`${input.validUntil}T23:59:59.999`);
  if (validUntil < startOfToday()) throw new AppError('VALIDATION_FAILED', 'The validity date has already passed', { fields: { validUntil: 'Must be today or later' } });
  const q = await inTransaction(async () => {
    const ctx = await ctxFrom(req);
    const priced = await price(ctx, input);
    return createQuotation(ctx, req, priced, { branchId: input.branchId, customerId: input.customerId, validUntil, notes: input.notes, terms: input.terms });
  });
  await audit(req, { action: 'quotation.created', entity: 'quotation', entityId: q.id, summary: `Quotation ${q.number} for ${q.customer?.name} — ₹${(q.totalMinor / 100).toFixed(2)}` });
  res.status(201).json(q);
});

quotationsRouter.put('/quotations/:id', requirePermission('pos.quotation.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Quotation');
  const input = parse(quoteSchema, req.body);
  const before = await db().quotation.findFirst({ where: { id, ...branchScope(req) }, select: { status: true, branchId: true, revision: true, totalMinor: true } });
  if (!before) throw notFound('Quotation');
  if (!['draft', 'sent'].includes(before.status)) throw new AppError('INVALID_STATE', `A ${before.status} quotation cannot be changed. Copy it into a new one.`);
  if (before.branchId !== input.branchId) throw new AppError('VALIDATION_FAILED', 'A quotation stays with its branch');
  const validUntil = new Date(`${input.validUntil}T23:59:59.999`);
  if (validUntil < startOfToday()) throw new AppError('VALIDATION_FAILED', 'The validity date has already passed', { fields: { validUntil: 'Must be today or later' } });
  const priced = await price(await ctxFrom(req), input);
  const { head, lines, taxes } = pricedData(priced);
  const r = await inTransaction(async (tx) => {
    // Optimistic lock on the revision: a concurrent edit makes this match nothing.
    const done = await tx.quotation.updateMany({
      where: { id, status: { in: ['draft', 'sent'] }, revision: before.revision },
      data: { ...head, customerId: input.customerId, validUntil, notes: input.notes ?? null, terms: input.terms ?? null, status: 'draft', revision: { increment: 1 } },
    });
    if (done.count !== 1) throw new AppError('CONFLICT', 'Someone else changed this quotation. Reload and try again.');
    await tx.quotationLine.deleteMany({ where: { quotationId: id } });
    await tx.quotationTax.deleteMany({ where: { quotationId: id } });
    await tx.quotationLine.createMany({ data: lines.map((l) => ({ ...l, quotationId: id })) });
    if (taxes.length) await tx.quotationTax.createMany({ data: taxes.map((t) => ({ ...t, quotationId: id })) });
    return loadQuotation(id);
  });
  await audit(req, { action: 'quotation.revised', entity: 'quotation', entityId: id, summary: `Quotation ${r.number} revised to R${r.revision} — ₹${(r.totalMinor / 100).toFixed(2)} (was ₹${(before.totalMinor / 100).toFixed(2)})` });
  res.json(r);
});

/** A saved line as input again: in the pack it was quoted in, as that pack was then. */
function quoted(l: { productId: string; qtyMilli: number; unitPriceMinor: number } & Parameters<typeof linePack>[0], keepPrice = true): PriceLineInput {
  const pack = linePack(l);
  return pack
    ? { productId: l.productId, qtyMilli: pack.packQtyMilli, pack: { packUnitId: pack.packUnitId, packName: pack.packName, packSizeMilli: pack.packSizeMilli }, unitPriceMinor: keepPrice ? pack.packPriceMinor : undefined }
    : { productId: l.productId, qtyMilli: l.qtyMilli, unitPriceMinor: keepPrice ? l.unitPriceMinor : undefined };
}

const FLOW: Record<string, string[]> = { draft: ['sent', 'cancelled'], sent: ['accepted', 'declined', 'cancelled'], accepted: ['cancelled'], declined: [], converted: [], cancelled: [] };

quotationsRouter.post('/quotations/:id/status', requirePermission('pos.quotation.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Quotation');
  const input = parse(z.object({ status: z.enum(['sent', 'accepted', 'declined', 'cancelled']), reason: optStr(300) }), req.body);
  const q = await db().quotation.findFirst({ where: { id, ...branchScope(req) }, select: { status: true, validUntil: true, number: true } });
  if (!q) throw notFound('Quotation');
  if (!FLOW[q.status]?.includes(input.status)) throw new AppError('INVALID_STATE', `A ${q.status} quotation cannot be marked ${input.status}`);
  if (input.status === 'accepted' && q.validUntil < startOfToday()) throw new AppError('INVALID_STATE', 'This quotation has expired. Revise the validity and prices before accepting.');
  if (input.status === 'declined' && !input.reason) throw new AppError('VALIDATION_FAILED', 'Note why the customer declined', { fields: { reason: 'Required' } });
  const data: Prisma.QuotationUpdateManyMutationInput = { status: input.status };
  if (input.status === 'sent') data.sentAt = new Date();
  if (input.status === 'accepted' || input.status === 'declined') data.decidedAt = new Date();
  if (input.status === 'cancelled') data.cancelledAt = new Date();
  if (input.reason) data.declineReason = input.reason;
  const r = await db().quotation.updateMany({ where: { id, status: q.status }, data });
  if (r.count !== 1) throw new AppError('CONFLICT', 'This quotation changed. Reload.');
  await audit(req, { action: `quotation.${input.status}`, entity: 'quotation', entityId: id, summary: `Quotation ${q.number} marked ${input.status}${input.reason ? `: ${input.reason}` : ''}` });
  res.json(await loadQuotation(id));
});

/**
 * "Copy to new quotation": a fresh draft for the same customer and items, for a quotation that can no
 * longer be edited (accepted, declined, expired, cancelled or converted). Quantities, discounts, line
 * names, notes and terms are carried over. Prices are today's list/tier prices, except that a user who
 * may change prices keeps the quoted prices. The validity runs for as many days as the original did.
 */
quotationsRouter.post('/quotations/:id/copy', requirePermission('pos.quotation.create'), async (req, res) => {
  const id = idParam(req, 'id', 'Quotation');
  const src = await db().quotation.findFirst({ where: { id, ...branchScope(req) }, include: QUOTATION_INCLUDE });
  if (!src) throw notFound('Quotation');
  const days = Math.max(1, Math.round((src.validUntil.getTime() - src.date.getTime()) / 86_400_000));
  const until = new Date(startOfToday().getTime() + days * 86_400_000);
  const validUntil = new Date(until.getFullYear(), until.getMonth(), until.getDate(), 23, 59, 59, 999);
  const q = await inTransaction(async () => {
    const ctx = await ctxFrom(req);
    const keepPrices = ctx.can('catalog.price.edit');
    // Each line's discount already holds its share of a bill discount, so that one is not given again.
    const shared = src.billDiscountMinor > 0;
    const input = {
      branchId: src.branchId, customerId: src.customerId, validUntil: '', notes: src.notes ?? undefined, terms: src.terms ?? undefined,
      lines: src.lines.map((l) => ({ ...quoted(l, keepPrices), discountRate: shared ? undefined : l.discountRate ?? undefined, discountMinor: l.discountRate && !shared ? undefined : l.discountMinor || undefined, name: l.name, note: l.note ?? undefined })),
    };
    const priced = await price(ctx, input);
    return createQuotation(ctx, req, priced, { branchId: src.branchId, customerId: src.customerId, validUntil, notes: src.notes, terms: src.terms, copiedFromId: src.id, copiedFromNumber: src.number });
  });
  await audit(req, { action: 'quotation.copied', entity: 'quotation', entityId: q.id, summary: `Quotation ${q.number} copied from ${src.number} — ₹${(q.totalMinor / 100).toFixed(2)}` });
  res.status(201).json(q);
});

/**
 * Raises the invoice. `preview` returns the bill totals for the payment step, plus `rateChanges`: lines
 * whose item's GST rate today, at the quoted price, differs from the rate on the quotation. The user picks `taxRates`:
 * `current` (default: the invoice must charge the law in force on the invoice date) or `quoted`.
 * Nothing changes silently: when rates differ the conversion is refused until a choice is sent.
 * Sales-invoice custom fields are asked for in the convert dialog and enforced like on New bill.
 */
quotationsRouter.post('/quotations/:id/convert', requirePermission('pos.sale.create'), async (req, res) => {
  const id = idParam(req, 'id', 'Quotation');
  const input = parse(z.object({
    payments: z.array(z.object({ method: PAY_METHOD, amountMinor: minor, reference: optStr(80) })).max(10).default([]),
    warehouseId: uuid.optional(),
    preview: z.boolean().optional(),
    taxRates: z.enum(['current', 'quoted']).optional(),
    custom: z.record(z.string(), z.unknown()).optional(),
  }), req.body);
  const q = await db().quotation.findFirst({ where: { id, ...branchScope(req) }, include: QUOTATION_INCLUDE });
  if (!q) throw notFound('Quotation');
  const current = new Map((await db().product.findMany({ where: { id: { in: q.lines.map((l) => l.productId) } }, select: { id: true, taxRate: true, cessRate: true, priceIncludesTax: true, details: true } })).map((p) => [p.id, p]));
  // Without a GSTIN the bill carries no GST at either rate, so there is nothing to choose.
  const registered = await chargesGst(q.branchId);
  const rateChanges = q.lines.flatMap((l, index) => {
    const p = registered ? current.get(l.productId) : undefined;
    // For shoes and clothes the rate depends on the price of one piece, after every discount.
    const now = p && rateAt({ ...lineTax(p), cessRate: p.cessRate ?? 0, priceIncludesTax: p.priceIncludesTax ?? true }, l.grossMinor - l.discountMinor, l.qtyMilli);
    return now != null && now !== (l.taxRate ?? 0) ? [{ index, name: l.name, quotedRate: l.taxRate ?? 0, currentRate: now }] : [];
  });
  const useQuoted = input.taxRates === 'quoted';
  const base = {
    branchId: q.branchId, warehouseId: input.warehouseId, customerId: q.customerId,
    // Each quoted line's discount already holds its share of the bill discount, so none is given again on the bill.
    lines: q.lines.map((l) => ({ ...quoted(l), discountMinor: l.discountMinor || undefined, name: l.name, note: l.note ?? undefined, ...(useQuoted ? { taxRate: l.taxRate ?? 0 } : {}) })),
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
    const same = key && q.convertedInvoiceId ? await db().salesInvoice.findFirst({ where: { id: q.convertedInvoiceId, idempotencyKey: key }, include: INVOICE_INCLUDE }) : null;
    if (same) { res.status(201).json(invoiceOut(same)); return; }
    throw new AppError('CONFLICT', `Already invoiced as ${q.convertedInvoiceNumber}`);
  }
  if (q.status !== 'accepted') throw new AppError('INVALID_STATE', 'Mark the quotation accepted before invoicing it');
  if (rateChanges.length && !input.taxRates) {
    throw new AppError('VALIDATION_FAILED', `The GST rate of ${rateChanges.map((r) => r.name).join(', ')} changed since this quotation. Choose whether to bill at the current or the quoted rate.`, { fields: { taxRates: 'Choose current or quoted rate' }, rateChanges });
  }
  const custom = await customFromBody(req, 'sales_invoice');
  const inv = await inTransaction(async (tx) => {
    const ctx = await ctxFrom(req);
    const sale = await createSale(ctx, { ...base, applyAdvance: true, payments: input.payments, notes: `Against quotation ${q.number}${q.revision > 1 ? ` R${q.revision}` : ''}${rateChanges.length && useQuoted ? ' (billed at the quoted GST rate)' : ''}`, idempotencyKey: key, source: { kind: 'quotation', id: q.id, number: q.number }, trustedPrices: true, custom, customChecked: true });
    const done = await tx.quotation.updateMany({ where: { id, status: 'accepted' }, data: { status: 'converted', convertedInvoiceId: sale.id, convertedInvoiceNumber: sale.number, convertedAt: new Date() } });
    if (done.count !== 1) throw new AppError('CONFLICT', 'This quotation was invoiced by someone else');
    return sale;
  });
  await audit(req, { action: 'quotation.converted', entity: 'quotation', entityId: id, summary: `Quotation ${q.number} invoiced as ${inv.number}${rateChanges.length ? ` at the ${useQuoted ? 'quoted' : 'current'} GST rate` : ''}` });
  res.status(201).json(inv);
});

/** Print payload in the invoice document shape, rendered with the quotation template. */
quotationsRouter.get('/print/quotations/:id', requirePermission('pos.quotation.view'), async (req, res) => {
  const row = await db().quotation.findFirst({ where: { id: idParam(req, 'id', 'Quotation'), ...branchScope(req) }, include: QUOTATION_INCLUDE });
  if (!row) throw notFound('Quotation');
  const q = quotationOut(row);
  const findTemplate = async () =>
    (await db().documentTemplate.findFirst({ where: { docType: 'quotation', isDefault: true, status: 'active' } })) ??
    (await db().documentTemplate.findFirst({ where: { docType: 'quotation', status: 'active' }, orderBy: { createdAt: 'asc' } }));
  let t = await findTemplate();
  if (!t) {
    const paper = { preset: 'A4', orientation: 'portrait', marginMm: 10 };
    const settings = defaultSettings('A4', 'quotation') as Prisma.InputJsonValue;
    try {
      await inTransaction(async (tx) => {
        await tx.documentTemplate.create({ data: { name: 'A4 quotation', docType: 'quotation', paper, settings, version: 1, isDefault: true, versions: { create: { version: 1, docType: 'quotation', paper, settings } } } });
      });
    } catch (e) {
      if (!isDuplicateKey(e)) throw e; // created concurrently
    }
    t = await findTemplate();
  }
  const { seller, terms } = await sellerOf(req, q.branchId);
  res.json({
    invoice: { ...q, kind: 'quotation', payments: [], paidMinor: 0, balanceMinor: 0, status: 'unpaid', number: q.revision > 1 ? `${q.number} R${q.revision}` : q.number },
    template: t ? { templateId: t.id, name: t.name, version: t.version, paper: t.paper, settings: t.settings } : null,
    seller,
    terms: q.terms ?? terms,
  });
});

/**
 * Makes a sales order of an accepted (or still open) quotation, once, at the quoted prices. The goods are billed when they go
 * out. An order counts in the item's own unit: a quoted pack becomes its units, and what does not divide evenly stays exact
 * through the discount of the line.
 */
quotationsRouter.post('/quotations/:id/order', requirePermission('pos.quotation.view'), requirePermission('wholesale.order.create'), requireFeature('wholesale.advanced'), async (req, res) => {
  const id = idParam(req, 'id', 'Quotation');
  const input = parse(z.object({ warehouseId: uuid.optional(), customerRef: optStr(60), promisedAt: optDay, note: optStr(500) }), req.body ?? {});
  const order = await inTransaction(async (tx) => {
    await rawQuery(Prisma.sql`SELECT id FROM quotations WHERE "organizationId" = ${req.auth!.organizationId}::uuid AND id = ${id}::uuid FOR UPDATE`);
    const q = await tx.quotation.findFirst({ where: { id, ...branchScope(req) }, include: QUOTATION_INCLUDE });
    if (!q) throw notFound('Quotation');
    if (q.status === 'converted' && q.convertedOrderId) return { ...(await loadOrder(q.convertedOrderId)), replayed: true };
    if (!['sent', 'accepted'].includes(q.status)) throw new AppError('INVALID_STATE', q.status === 'draft' ? 'Send the quotation to the customer first' : `A ${q.status} quotation cannot become an order`);
    if (q.status === 'sent' && q.validUntil < startOfToday()) throw new AppError('INVALID_STATE', 'This quotation has expired. Revise the validity and prices first.');
    // One line for each item: an order is delivered by item. Prices of the same item may differ; the discount keeps the total.
    const lines = new Map<string, { productId: string; qtyMilli: number; unitPriceMinor: number; netMinor: number; name: string }>();
    for (const l of q.lines) {
      const was = lines.get(l.productId);
      const net = l.grossMinor - l.discountMinor;
      lines.set(l.productId, was ? { ...was, qtyMilli: was.qtyMilli + l.qtyMilli, unitPriceMinor: Math.max(was.unitPriceMinor, l.unitPriceMinor), netMinor: was.netMinor + net } : { productId: l.productId, qtyMilli: l.qtyMilli, unitPriceMinor: l.unitPriceMinor, netMinor: net, name: l.name });
    }
    const orderLines = [...lines.values()].map((l) => {
      // The price is rounded up to the paisa so that the discount, never a surcharge, makes up the difference.
      const unitPriceMinor = Math.max(l.unitPriceMinor, Math.ceil((l.netMinor * 1000) / l.qtyMilli));
      return { productId: l.productId, qtyMilli: l.qtyMilli, unitPriceMinor, discountMinor: Math.round((unitPriceMinor * l.qtyMilli) / 1000) - l.netMinor };
    });
    const o = await createOrder(await ctxFrom(req), { branchId: q.branchId, warehouseId: input.warehouseId, customerId: q.customerId, customerRef: input.customerRef, promisedAt: input.promisedAt, note: input.note ?? q.notes?.slice(0, 500), lines: orderLines }, { id: q.id, number: q.number });
    await tx.quotation.update({ where: { id }, data: { status: 'converted', convertedAt: new Date(), convertedOrderId: o.id, convertedOrderNumber: o.number, ...(q.decidedAt ? {} : { decidedAt: new Date() }) } });
    return { ...o, replayed: false };
  });
  const { replayed, ...o } = order;
  if (!replayed) {
    await audit(req, { action: 'quotation.ordered', entity: 'quotation', entityId: id, branchId: o.branchId, summary: `Sales order ${o.number} made from quotation ${o.quotationNumber}` });
    await audit(req, { action: 'sales_order.created', entity: 'salesOrder', entityId: o.id, branchId: o.branchId, summary: `Sales order ${o.number} for ${o.customerName} from quotation ${o.quotationNumber}` });
  }
  res.status(201).json(o);
});
