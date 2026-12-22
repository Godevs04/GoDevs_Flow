/** Boutique alterations/tailoring, pharmacy prescription register, electronics warranty lookup. */
import { Router, type Request } from 'express';
import { z } from 'zod';
import { db, Prisma, rawQuery } from '../../db/client';
import { audit } from '../../lib/audit';
import { ctxFrom, type Ctx } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, inTransaction, parse } from '../../lib/http';
import { newId } from '../../lib/ids';
import { branchScope, dateRange, isUuid, page, search } from '../../lib/list';
import { nextNumber } from '../../lib/sequence';
import { currentTenant } from '../../lib/tenant-context';
import { minor, objectId, optStr, PAY_METHOD } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { ADVANCE_METHODS, advanceLeft, postAdvanceReceipt, postAdvanceRefund, previewWithAdvance, saleWithAdvance } from '../sales/advances.service';
import { invoiceHead } from '../sales/views';
import { advanceHolder } from '../services/views';
import { ALTERATION_INCLUDE, alterationOut, type AlterationRow } from './views';

export const retailRouter = Router();
const bodyBranch = (req: Request) => (typeof req.body?.branchId === 'string' ? req.body.branchId : undefined);

// 'delivered' is reached only through POST /alterations/:id/deliver, which bills the work.
const ALT_FLOW: Record<string, string[]> = { received: ['in_progress', 'cancelled'], in_progress: ['ready', 'cancelled'], ready: ['in_progress', 'cancelled'], delivered: [], cancelled: [] };
const ALT_STATUS = ['received', 'in_progress', 'ready', 'delivered', 'cancelled'] as const;
type AltStatus = (typeof ALT_STATUS)[number];
const advanceChoice = z.enum([...ADVANCE_METHODS, 'keep']).default('keep');
const rupees = (m: number) => `₹${(m / 100).toFixed(2)}`;
const kindLabel = (a: { kind?: string | null }) => (a.kind === 'stitching' ? 'stitching' : 'alteration');
type Method = 'cash' | 'upi' | 'card' | 'bank';

async function loadAlteration(req: Request) {
  const a = await db().alteration.findFirst({ where: { id: idParam(req, 'id', 'Alteration'), ...branchScope(req) }, include: ALTERATION_INCLUDE });
  if (!a) throw notFound('Alteration');
  return a;
}

/** Locks the alteration for the rest of the transaction and returns it fresh. */
async function lockAlteration(id: string) {
  await rawQuery(Prisma.sql`SELECT id FROM alterations WHERE "organizationId" = ${currentTenant()!.organizationId}::uuid AND id = ${id}::uuid FOR UPDATE`);
  return db().alteration.findUniqueOrThrow({ where: { id }, include: ALTERATION_INCLUDE });
}

const fullAlteration = async (id: string) => alterationOut(await db().alteration.findUniqueOrThrow({ where: { id }, include: ALTERATION_INCLUDE }));

/** Posts the advance as a customer receipt and records it on the job (idempotent on `key`). Call with the job locked. */
async function takeAltAdvance(ctx: Ctx, a: AlterationRow, input: { amountMinor: number; method: Method; reference?: string; key: string }) {
  if (a.status === 'delivered' || a.status === 'cancelled') throw new AppError('INVALID_STATE', 'This job is closed');
  const posted = await postAdvanceReceipt(ctx, advanceHolder(a), kindLabel(a), input);
  if (!posted) return null;
  await db().jobAdvance.create({ data: { alterationId: a.id, key: input.key, receiptId: posted.receipt.id, number: posted.entry.number, amountMinor: input.amountMinor, method: input.method, reference: input.reference, by: ctx.userName } });
  const r = await db().alteration.updateMany({ where: { id: a.id, status: { notIn: ['delivered', 'cancelled'] } }, data: { advanceMinor: { increment: input.amountMinor } } });
  if (r.count !== 1) throw new AppError('CONFLICT', 'This job changed; reload');
  return posted.receipt;
}

retailRouter.get('/alterations', requirePermission('retail.alteration.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const where: Prisma.AlterationWhereInput = { AND: [branchScope(req), search(req, ['number', 'customerName', 'customerPhone', 'invoiceNumber'])] };
  if (typeof req.query.status === 'string' && req.query.status) where.status = { in: req.query.status.split(',').filter((s): s is AltStatus => (ALT_STATUS as readonly string[]).includes(s)) };
  const [items, total, counts] = await Promise.all([
    db().alteration.findMany({ where, include: ALTERATION_INCLUDE, orderBy: [{ dueDate: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }], skip, take: limit }),
    db().alteration.count({ where }),
    db().alteration.groupBy({ by: ['status'], where: branchScope(req), _count: { _all: true } }),
  ]);
  const today = new Date(new Date().toDateString());
  res.json({
    items: items.map((a) => ({ ...alterationOut(a), advanceLeftMinor: advanceLeft(a), overdue: Boolean(a.dueDate && a.dueDate < today && (a.status === 'received' || a.status === 'in_progress')) })),
    total, page: p, limit, counts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])),
  });
});

retailRouter.post('/alterations', requirePermission('retail.alteration.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(z.object({
    branchId: objectId, customerId: objectId, invoiceId: objectId.optional(), kind: z.enum(['alteration', 'stitching']).default('alteration'),
    items: z.array(z.object({ garment: z.string().trim().min(2).max(60), work: z.string().trim().min(2).max(300), measurements: z.record(z.string().max(30), z.string().max(30)).optional(), chargeMinor: minor.default(0) })).min(1).max(20),
    tailor: optStr(80), dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a due date'), note: optStr(500), saveMeasurements: z.boolean().default(true),
    /** Taken at the counter as a customer receipt (cash unless `advanceMethod` says otherwise). */
    advanceMinor: minor.default(0), advanceMethod: z.enum(ADVANCE_METHODS).default('cash'), advanceReference: optStr(80),
  }), req.body);
  if (input.advanceMinor > 0 && !(await ctxFrom(req)).can('pos.sale.create')) throw new AppError('FORBIDDEN', 'Collecting an advance needs billing access', { permission: 'pos.sale.create' });
  const key = req.get('idempotency-key')?.slice(0, 80);
  const c = await db().customer.findUnique({ where: { id: input.customerId } });
  if (!c) throw notFound('Customer');
  const inv = input.invoiceId ? await db().salesInvoice.findUnique({ where: { id: input.invoiceId }, select: { id: true, number: true } }) : null;
  if (input.invoiceId && !inv) throw notFound('Invoice');
  const branch = await db().branch.findUnique({ where: { id: input.branchId }, select: { code: true } });
  if (!branch) throw notFound('Branch');
  const charge = input.items.reduce((a, i) => a + i.chargeMinor, 0);
  if (input.advanceMinor > charge && charge > 0) throw new AppError('VALIDATION_FAILED', 'Advance is more than the charge', { fields: { advanceMinor: 'Too high' } });
  const alt = await inTransaction(async () => {
    const ctx = await ctxFrom(req);
    const number = await nextNumber('ALT', { scope: branch.code, fyStartMonth: ctx.settings.fyStartMonth });
    const a = await db().alteration.create({
      data: {
        number, branchId: input.branchId, customerId: c.id, customerName: c.name, customerPhone: c.phone, invoiceId: inv?.id, invoiceNumber: inv?.number, kind: input.kind,
        tailor: input.tailor, dueDate: new Date(`${input.dueDate}T18:00:00`), chargeMinor: charge, advanceMinor: 0, note: input.note, createdBy: req.auth!.userId,
        items: { create: input.items.map((i, n) => ({ lineNo: n, garment: i.garment, work: i.work, measurements: i.measurements, chargeMinor: i.chargeMinor })) },
        history: { create: { status: 'received', by: req.auth!.userName } },
      },
    });
    if (input.advanceMinor > 0) await takeAltAdvance(ctx, await lockAlteration(a.id), { amountMinor: input.advanceMinor, method: input.advanceMethod, reference: input.advanceReference, key: `intake:${key ?? a.id}` });
    if (input.saveMeasurements) {
      const merged: Record<string, string> = Object.assign({}, ...input.items.map((i) => i.measurements ?? {}));
      if (Object.keys(merged).length) {
        const current = await db().customer.findUniqueOrThrow({ where: { id: c.id }, select: { measurements: true } });
        const base = current.measurements && typeof current.measurements === 'object' && !Array.isArray(current.measurements) ? (current.measurements as Record<string, string>) : {};
        await db().customer.update({ where: { id: c.id }, data: { measurements: { ...base, ...Object.fromEntries(Object.entries(merged).map(([k, v]) => [k.replace(/[.$]/g, ''), v])) } } });
      }
    }
    return fullAlteration(a.id);
  });
  await audit(req, { action: 'alteration.created', entity: 'alteration', entityId: alt.id, summary: `${input.kind === 'stitching' ? 'Stitching' : 'Alteration'} ${alt.number} for ${c.name}, due ${input.dueDate}${input.advanceMinor ? `, advance ${rupees(input.advanceMinor)}` : ''}` });
  res.status(201).json(alt);
});

/** Takes (more) advance on an open alteration or stitching job. */
retailRouter.post('/alterations/:id/advances', requirePermission('retail.alteration.view'), async (req, res) => {
  const input = parse(z.object({ amountMinor: minor.refine((v) => v > 0, 'Must be more than zero'), method: z.enum(ADVANCE_METHODS), reference: optStr(80) }), req.body);
  const a0 = await loadAlteration(req);
  const key = req.get('idempotency-key')?.slice(0, 80) ?? newId();
  const rc = await inTransaction(async () => takeAltAdvance(await ctxFrom(req), await lockAlteration(a0.id), { ...input, key }));
  if (rc) await audit(req, { action: 'alteration.advance', entity: 'alteration', entityId: a0.id, summary: `Advance ${rc.number} of ${rupees(input.amountMinor)} (${input.method}) for ${a0.number}` });
  res.status(201).json(await fullAlteration(a0.id));
});

/** Moves the work along. Cancelling needs a reason; any unused advance is refunded (`pos.sale.refund`) or kept on account. */
retailRouter.post('/alterations/:id/status', requirePermission('retail.alteration.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Alteration');
  const { status, note, advance } = parse(z.object({ status: z.enum(['in_progress', 'ready', 'cancelled']), note: optStr(200), advance: advanceChoice }), req.body);
  const a = await loadAlteration(req);
  if (!ALT_FLOW[a.status]?.includes(status)) throw new AppError('INVALID_STATE', `Cannot move from ${a.status.replace('_', ' ')} to ${status.replace('_', ' ')}`);
  if (status === 'cancelled' && (!note || note.length < 3)) throw new AppError('VALIDATION_FAILED', 'Give the reason for cancelling', { fields: { note: 'Required' } });
  const left = status === 'cancelled' ? advanceLeft(a) : 0;
  const out = await inTransaction(async () => {
    const ctx = await ctxFrom(req);
    let kept = 0;
    let refunded = 0;
    if (left > 0 && advance === 'keep') kept = left;
    if (left > 0 && advance !== 'keep') {
      const refund = await postAdvanceRefund(ctx, advanceHolder(a), kindLabel(a), { amountMinor: left, method: advance, key: 'cancel', note: `Cancelled: ${note}` });
      if (refund) await db().jobAdvanceRefund.create({ data: { alterationId: id, key: refund.key, journalId: refund.journalId ?? null, amountMinor: refund.amountMinor, method: advance, by: refund.by, note: refund.note } });
      refunded = left;
    }
    const r = await db().alteration.updateMany({
      where: { id, status: a.status },
      data: { status, ...(status === 'cancelled' ? { cancelReason: note } : {}), advanceKeptMinor: { increment: kept }, advanceRefundedMinor: { increment: refunded } },
    });
    if (r.count !== 1) throw new AppError('CONFLICT', 'This job changed; reload');
    await db().jobStatusEvent.create({ data: { alterationId: id, status, by: req.auth!.userName, note } });
    return fullAlteration(id);
  });
  await audit(req, { action: status === 'cancelled' ? 'alteration.cancelled' : 'alteration.status', entity: 'alteration', entityId: id, summary: `${a.number} → ${status.replace('_', ' ')}${note ? `: ${note}` : ''}${left ? `; advance ${rupees(left)} ${advance === 'keep' ? 'kept on account' : `refunded by ${advance}`}` : ''}` });
  res.json(out);
});

/** The service line alteration work is billed on. Created once per organisation; its GST rate and SAC are editable in Products. */
async function alterationService() {
  const p = await db().product.upsert({
    where: { organizationId_sku: { organizationId: currentTenant()!.organizationId, sku: 'SRV-ALTER' } },
    create: { name: 'Alteration & tailoring charges', sku: 'SRV-ALTER', kind: 'service', unit: 'pcs', taxRate: 500, priceIncludesTax: true, trackInventory: false, tracking: 'none', hsn: '998821' },
    update: {},
    select: { id: true },
  });
  return p.id;
}

/**
 * Hands the garment over and bills the work as a GST invoice (charges are customer-facing, GST-inclusive amounts).
 * `preview: true` returns the exact amount without creating anything. Work with no charge is delivered without a bill.
 */
retailRouter.post('/alterations/:id/deliver', requirePermission('pos.sale.create'), async (req, res) => {
  const id = idParam(req, 'id', 'Alteration');
  const input = parse(z.object({ payments: z.array(z.object({ method: PAY_METHOD, amountMinor: minor, reference: optStr(80) })).max(10).default([]), billDiscountMinor: minor.optional(), preview: z.boolean().optional(), excessAdvance: advanceChoice }), req.body);
  const a = await loadAlteration(req);
  if (a.status !== 'ready' && !input.preview) throw new AppError('INVALID_STATE', 'Mark the work ready before delivering');
  const charged = a.items.filter((i) => i.chargeMinor > 0);
  const productId = charged.length ? await alterationService() : '';
  const lines = charged.map((i) => ({ productId, qtyMilli: 1000, unitPriceMinor: i.chargeMinor, name: `${i.garment} — ${i.work}`.slice(0, 120) }));
  const base = { branchId: a.branchId, customerId: a.customerId ?? undefined, lines, billDiscountMinor: input.billDiscountMinor };
  if (input.preview) {
    const left = advanceLeft(a);
    res.json(lines.length ? await previewWithAdvance(await ctxFrom(req), advanceHolder(a), base) : { totalMinor: 0, lines: [], advanceMinor: left, applyMinor: 0, dueMinor: 0, excessAdvanceMinor: left });
    return;
  }
  const key = req.get('idempotency-key')?.slice(0, 80);
  const sale = await inTransaction(async () => {
    const ctx = await ctxFrom(req);
    const fresh = await lockAlteration(id);
    if (fresh.status !== 'ready') throw new AppError('INVALID_STATE', 'Mark the work ready before delivering');
    const billed = lines.length
      ? await saleWithAdvance(ctx, advanceHolder(fresh), { ...base, payments: input.payments, notes: `${a.kind === 'stitching' ? 'Stitching' : 'Alteration'} ${a.number}`, idempotencyKey: key, source: { kind: 'alteration', id: a.id, number: a.number }, trustedPrices: true })
      : null;
    const inv = billed?.invoice ?? null;
    const apply = billed?.plan.apply ?? 0;
    const excess = advanceLeft(fresh) - apply;
    let kept = 0;
    let refunded = 0;
    if (excess > 0 && input.excessAdvance === 'keep') kept = excess;
    if (excess > 0 && input.excessAdvance !== 'keep') {
      const refund = await postAdvanceRefund(ctx, advanceHolder(fresh), kindLabel(fresh), { amountMinor: excess, method: input.excessAdvance, key: 'deliver', note: 'Advance beyond the bill refunded at delivery' });
      if (refund) await db().jobAdvanceRefund.create({ data: { alterationId: id, key: refund.key, journalId: refund.journalId ?? null, amountMinor: refund.amountMinor, method: input.excessAdvance, by: refund.by, note: refund.note } });
      refunded = excess;
    }
    const done = await db().alteration.updateMany({
      where: { id, status: 'ready' },
      data: { status: 'delivered', ...(inv ? { billInvoiceId: inv.id, billInvoiceNumber: inv.number } : {}), advanceAppliedMinor: { increment: apply }, advanceKeptMinor: { increment: kept }, advanceRefundedMinor: { increment: refunded } },
    });
    if (done.count !== 1) throw new AppError('CONFLICT', 'This job changed; reload');
    await db().jobStatusEvent.create({ data: { alterationId: id, status: 'delivered', by: req.auth!.userName, note: inv ? `Invoice ${inv.number}${apply ? ` · advance ${rupees(apply)} adjusted` : ''}` : 'No charge' } });
    return inv;
  });
  await audit(req, { action: 'alteration.delivered', entity: 'alteration', entityId: id, summary: `${a.number} delivered${sale ? ` with invoice ${sale.number}` : ' (no charge)'}` });
  res.status(201).json(sale ?? { number: null });
});

// ---------------------------------------------------------------- pharmacy

retailRouter.get('/pharmacy/prescriptions', requirePermission('pharmacy.prescription.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const where: Prisma.SalesInvoiceWhereInput = { AND: [branchScope(req), dateRange(req), { kind: 'invoice', rxNo: { not: null } }, search(req, ['number', 'rxNo', 'rxDoctorName', 'rxPatientName', 'customerName'])] };
  const [items, total] = await Promise.all([
    db().salesInvoice.findMany({
      where, orderBy: { date: 'desc' }, skip, take: limit,
      select: {
        id: true, number: true, date: true, customerName: true, customerPhone: true, customerGstin: true, rxDoctorName: true, rxNo: true, rxPatientName: true, status: true, totalMinor: true, createdByName: true,
        lines: { orderBy: { lineNo: 'asc' }, select: { name: true, qtyMilli: true, productId: true, batches: { orderBy: { seq: 'asc' }, select: { batchId: true, batchNo: true, expiryDate: true, qtyMilli: true } } } },
      },
    }),
    db().salesInvoice.count({ where }),
  ]);
  const productIds = [...new Set(items.flatMap((i) => i.lines.map((l) => l.productId)).filter((x): x is string => Boolean(x)))];
  const scheduled = new Map((await db().product.findMany({ where: { id: { in: productIds } }, select: { id: true, drugSchedule: true } })).map((x) => [x.id, x.drugSchedule]));
  res.json({ items: items.map((i) => ({ ...invoiceHead(i), lines: i.lines.map((l) => ({ ...l, schedule: l.productId ? scheduled.get(l.productId) ?? undefined : undefined })) })), total, page: p, limit });
});

retailRouter.get('/pharmacy/substitutes/:productId', requirePermission('catalog.product.view'), async (req, res) => {
  const p = await db().product.findUnique({ where: { id: idParam(req, 'productId', 'Product') }, select: { id: true, drugGenericName: true } });
  if (!p?.drugGenericName) { res.json({ items: [] }); return; }
  const items = await db().product.findMany({ where: { id: { not: p.id }, status: 'active', drugGenericName: p.drugGenericName }, select: { id: true, name: true, salePriceMinor: true, mrpMinor: true, drugManufacturer: true }, take: 20 });
  res.json({ generic: p.drugGenericName, items: items.map(({ drugManufacturer, ...x }) => ({ ...x, drug: { manufacturer: drugManufacturer ?? undefined } })) });
});

// ---------------------------------------------------------------- electronics warranty

retailRouter.get('/warranty/:serialNo', requirePermission('electronics.warranty.view'), async (req, res) => {
  const serialNo = String(req.params.serialNo).trim().toUpperCase();
  const s = await db().serial.findFirst({ where: { serialNo }, orderBy: { createdAt: 'desc' } });
  if (!s) throw notFound(`Serial ${serialNo}`);
  const sale = s.sale as { invoiceId?: string } | null;
  const [product, invoice, jobs] = await Promise.all([
    db().product.findUnique({ where: { id: s.productId }, select: { id: true, name: true, sku: true, brand: true, warrantyMonths: true } }),
    isUuid(sale?.invoiceId) ? db().salesInvoice.findUnique({ where: { id: sale.invoiceId }, select: { id: true, number: true, date: true, customerName: true, customerPhone: true, customerGstin: true, totalMinor: true } }) : null,
    db().jobCard.findMany({ where: { assetSerialNo: serialNo }, select: { id: true, number: true, createdAt: true, complaint: true, status: true, warranty: true, invoiceNumber: true }, orderBy: { createdAt: 'desc' } }),
  ]);
  const until = s.warrantyUntil;
  res.json({ serial: s, product, invoice: invoice ? invoiceHead(invoice) : null, jobs, warranty: { until, active: Boolean(until && until > new Date()), daysLeft: until ? Math.ceil((+until - Date.now()) / 86_400_000) : null } });
});
