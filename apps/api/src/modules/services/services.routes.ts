import { gstRule } from '@godevsflow/shared/billing';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { db, Prisma, rawQuery } from '../../db/client';
import { audit } from '../../lib/audit';
import { ctxFrom, type Ctx } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, inTransaction, parse } from '../../lib/http';
import { newId } from '../../lib/ids';
import { branchScope, isUuid, page, search } from '../../lib/list';
import { nextNumber } from '../../lib/sequence';
import { currentTenant } from '../../lib/tenant-context';
import { minor, uuid, optStr, PAY_METHOD, qtyMilli } from '../../lib/z';
import { requireAnyPermission, requirePermission } from '../../middleware/auth';
import { endHolds } from '../inventory/reservations.service';
import { sellerOf } from '../printing/seller';
import { ADVANCE_METHODS, advanceLeft, postAdvanceReceipt, postAdvanceRefund, previewWithAdvance, saleWithAdvance } from '../sales/advances.service';
import { createSale, quoteSale } from '../sales/sales.service';
import { INVOICE_INCLUDE, invoiceOut } from '../sales/views';
import { afterWorkshopDelivery, chargeableEstimate, warrantyNote, workshopInvoiceLines, workshopStatusGuard } from '../automobile/workshop.service';
import { assertPriceMrp } from '../catalog/mrp';
import { advanceHolder, APPOINTMENT_INCLUDE, appointmentOut, JOB_INCLUDE, jobOut, type JobRow } from './views';

export const servicesRouter = Router();
const bodyBranch = (req: Request) => (typeof req.body?.branchId === 'string' ? req.body.branchId : undefined);
const rupees = (m: number) => `₹${(m / 100).toFixed(2)}`;
type Method = 'cash' | 'upi' | 'card' | 'bank';

async function resolveCustomer(input: { customerId?: string; customer?: { name?: string; phone?: string } }): Promise<{ id?: string; name: string; phone?: string }> {
  if (input.customerId) {
    const c = await db().customer.findUnique({ where: { id: input.customerId } });
    if (!c) throw notFound('Customer');
    return { id: c.id, name: c.name, phone: c.phone ?? undefined };
  }
  if (input.customer?.phone) {
    const c = await db().customer.findFirst({ where: { phone: input.customer.phone } });
    if (c) return { id: c.id, name: c.name, phone: c.phone ?? undefined };
    if (!input.customer.name) throw new AppError('VALIDATION_FAILED', 'Enter the customer name', { fields: { 'customer.name': 'Required' } });
    const n = await db().customer.create({ data: { name: input.customer.name, phone: input.customer.phone } });
    return { id: n.id, name: n.name, phone: n.phone ?? undefined };
  }
  if (input.customer?.name) return { id: undefined, name: input.customer.name, phone: undefined };
  throw new AppError('VALIDATION_FAILED', 'Choose or enter a customer', { fields: { customer: 'Required' } });
}

// ---------------------------------------------------------------- job cards

/**
 * A job may be cancelled until it is delivered, including from in repair and ready: issued workshop parts
 * go back to the stores (their reservation is released), labour is not billed, a reason is required and
 * any advance is refunded or kept on the customer's account.
 */
const JOB_FLOW: Record<string, string[]> = {
  open: ['diagnosed', 'in_progress', 'cancelled'], diagnosed: ['awaiting_parts', 'in_progress', 'cancelled'], awaiting_parts: ['in_progress', 'cancelled'],
  in_progress: ['awaiting_parts', 'ready', 'cancelled'], ready: ['in_progress', 'delivered', 'cancelled'], delivered: [], cancelled: [],
};
const JOB_STATUS = ['open', 'diagnosed', 'awaiting_parts', 'in_progress', 'ready', 'delivered', 'cancelled'] as const;
type JobStatus = (typeof JOB_STATUS)[number];

const partSchema = z.object({ productId: uuid, qtyMilli, unitPriceMinor: minor.optional() });
const labourSchema = z.object({ productId: uuid.optional(), name: z.string().trim().min(2).max(80), hoursMilli: qtyMilli.default(1000), unitPriceMinor: minor });
const advanceChoice = z.enum([...ADVANCE_METHODS, 'keep']).default('keep');
const anyJobView = requireAnyPermission(['services.job.view', 'automobile.job.view']);

/** Prices part lines from the catalogue. A price other than the list price needs `catalog.price.edit`. */
async function priceParts(req: Request, parts: z.infer<typeof partSchema>[], agreed = new Set<string>()) {
  const products = new Map((await db().product.findMany({ where: { id: { in: parts.map((p) => p.productId) } }, select: { id: true, name: true, kind: true, salePriceMinor: true, mrpMinor: true, mrpExempt: true, taxRate: true, cessRate: true, priceIncludesTax: true } })).map((p) => [p.id, p]));
  const overrides = parts.some((p) => p.unitPriceMinor !== undefined && p.unitPriceMinor !== (products.get(p.productId)?.salePriceMinor ?? 0) && !agreed.has(`${p.productId}:${p.unitPriceMinor}`));
  if (overrides && !(await ctxFrom(req)).can('catalog.price.edit')) throw new AppError('FORBIDDEN', 'You cannot change the price of a part', { permission: 'catalog.price.edit' });
  return parts.map((p) => {
    const prod = products.get(p.productId);
    if (!prod) throw notFound('Part');
    const unitPriceMinor = p.unitPriceMinor ?? prod.salePriceMinor;
    if (!agreed.has(`${prod.id}:${unitPriceMinor}`)) assertPriceMrp(prod, unitPriceMinor, 'parts');
    return { productId: prod.id, name: prod.name, qtyMilli: p.qtyMilli, unitPriceMinor };
  });
}

async function checkLabourProducts(labour: z.infer<typeof labourSchema>[]) {
  const ids = [...new Set(labour.map((l) => l.productId).filter((x): x is string => Boolean(x)))];
  if (ids.length && (await db().product.count({ where: { id: { in: ids } } })) !== ids.length) throw notFound('Labour service');
}

// Lines marked as a warranty claim (workshop jobs) are not charged.
const estimate = (parts: { qtyMilli?: number | null; unitPriceMinor?: number | null; warrantyCovered?: boolean | null }[], labour: { hoursMilli?: number | null; unitPriceMinor?: number | null; warrantyCovered?: boolean | null }[]) => chargeableEstimate(parts, labour);

async function loadJob(req: Request) {
  const j = await db().jobCard.findFirst({ where: { id: idParam(req, 'id', 'Job card'), ...branchScope(req) }, include: JOB_INCLUDE });
  if (!j) throw notFound('Job card');
  return j;
}

/** Locks the job card for the rest of the transaction and returns it fresh. */
async function lockJob(id: string) {
  await rawQuery(Prisma.sql`SELECT id FROM job_cards WHERE "organizationId" = ${currentTenant()!.organizationId}::uuid AND id = ${id}::uuid FOR UPDATE`);
  return db().jobCard.findUniqueOrThrow({ where: { id }, include: JOB_INCLUDE });
}

const fullJob = async (id: string) => jobOut(await db().jobCard.findUniqueOrThrow({ where: { id }, include: JOB_INCLUDE }));

servicesRouter.get('/jobs', requirePermission('services.job.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const where: Prisma.JobCardWhereInput = { AND: [branchScope(req), search(req, ['number', 'customerName', 'customerPhone', 'assetSerialNo', 'assetRegistrationNo', 'assetModel'])] };
  if (typeof req.query.status === 'string' && req.query.status) where.status = { in: req.query.status.split(',').filter((s): s is JobStatus => (JOB_STATUS as readonly string[]).includes(s)) };
  if (typeof req.query.technician === 'string' && req.query.technician) where.technician = req.query.technician;
  const [items, total, counts] = await Promise.all([
    db().jobCard.findMany({ where, include: JOB_INCLUDE, orderBy: { createdAt: 'desc' }, skip, take: limit }),
    db().jobCard.count({ where }),
    db().jobCard.groupBy({ by: ['status'], where: branchScope(req), _count: { _all: true } }),
  ]);
  const now = Date.now();
  res.json({
    items: items.map((j) => ({ ...jobOut(j), advanceLeftMinor: advanceLeft(j), overdue: Boolean(j.promisedAt && +j.promisedAt < now && !['delivered', 'cancelled', 'ready'].includes(j.status)) })),
    total, page: p, limit, counts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])),
  });
});

servicesRouter.get('/jobs/:id', anyJobView, async (req, res) => {
  const j = await loadJob(req);
  const same = [j.assetSerialNo ? { assetSerialNo: j.assetSerialNo } : null, j.assetRegistrationNo ? { assetRegistrationNo: j.assetRegistrationNo } : null].filter((x) => x !== null);
  const history = same.length
    ? await db().jobCard.findMany({ where: { id: { not: j.id }, OR: same }, select: { id: true, number: true, createdAt: true, complaint: true, status: true, invoiceNumber: true }, orderBy: { createdAt: 'desc' }, take: 20 })
    : [];
  res.json({ job: { ...jobOut(j), advanceLeftMinor: advanceLeft(j) }, history });
});

servicesRouter.post('/jobs', requirePermission('services.job.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(z.object({
    branchId: uuid, customerId: uuid.optional(), customer: z.object({ name: optStr(120), phone: optStr(20) }).optional(),
    asset: z.object({ kind: optStr(40), brand: optStr(60), model: optStr(80), serialNo: optStr(60), registrationNo: optStr(20), notes: optStr(300) }).prefault({}),
    complaint: z.string().trim().min(3, 'Describe the problem').max(1000), technician: optStr(80), priority: z.enum(['low', 'normal', 'high', 'urgent']).default('normal'),
    promisedAt: z.string().optional(), slaHours: z.number().int().min(1).max(2000).optional(),
    /** An advance taken at intake is posted as a customer receipt (cash unless `advanceMethod` says otherwise). */
    advanceMinor: minor.default(0), advanceMethod: z.enum(ADVANCE_METHODS).default('cash'), advanceReference: optStr(80),
    parts: z.array(partSchema).max(100).default([]), labour: z.array(labourSchema).max(50).default([]),
  }), req.body);
  let customer = await resolveCustomer(input);
  const parts = await priceParts(req, input.parts);
  await checkLabourProducts(input.labour);
  // Warranty: a serial sold by us with warranty still running.
  const serial = input.asset.serialNo ? await db().serial.findFirst({ where: { serialNo: input.asset.serialNo.toUpperCase() }, select: { warrantyUntil: true } }) : null;
  const warranty = Boolean(serial?.warrantyUntil && serial.warrantyUntil > new Date());
  const branch = await db().branch.findUnique({ where: { id: input.branchId }, select: { code: true } });
  if (!branch) throw notFound('Branch');
  const promised = input.promisedAt ? new Date(input.promisedAt) : input.slaHours ? new Date(Date.now() + input.slaHours * 3600_000) : undefined;
  if (promised && isNaN(+promised)) throw new AppError('VALIDATION_FAILED', 'Choose a valid promised time', { fields: { promisedAt: 'Invalid' } });
  if (input.advanceMinor > 0 && !(await ctxFrom(req)).can('pos.sale.create')) throw new AppError('FORBIDDEN', 'Collecting an advance needs billing access', { permission: 'pos.sale.create' });
  const key = req.get('idempotency-key')?.slice(0, 80);
  const j = await inTransaction(async () => {
    const ctx = await ctxFrom(req);
    // An advance is money on the customer's account, so a walk-in name becomes a customer record.
    if (input.advanceMinor > 0 && !customer.id) {
      const c = await db().customer.create({ data: { name: customer.name } });
      customer = { id: c.id, name: c.name, phone: undefined };
    }
    const number = await nextNumber('JOB', { scope: branch.code, fyStartMonth: ctx.settings.fyStartMonth });
    const x = await db().jobCard.create({
      data: {
        number, branchId: input.branchId, customerId: customer.id, customerName: customer.name, customerPhone: customer.phone,
        assetKind: input.asset.kind, assetBrand: input.asset.brand, assetModel: input.asset.model, assetSerialNo: input.asset.serialNo?.toUpperCase(), assetRegistrationNo: input.asset.registrationNo?.toUpperCase(), assetNotes: input.asset.notes,
        complaint: input.complaint, technician: input.technician, priority: input.priority, promisedAt: promised, slaHours: input.slaHours,
        estimateMinor: estimate(parts, input.labour), advanceMinor: 0, warranty, createdBy: req.auth!.userId,
        parts: { create: parts.map((p, n) => ({ ...p, lineNo: n })) },
        labour: { create: input.labour.map((l, n) => ({ ...l, lineNo: n })) },
        history: { create: { status: 'open', by: req.auth!.userName } },
      },
    });
    if (input.advanceMinor > 0) await takeJobAdvance(ctx, await lockJob(x.id), { amountMinor: input.advanceMinor, method: input.advanceMethod, reference: input.advanceReference, key: `intake:${key ?? x.id}` });
    return fullJob(x.id);
  });
  await audit(req, { action: 'job.created', entity: 'jobCard', entityId: j.id, summary: `Job card ${j.number} for ${customer.name}${input.advanceMinor ? ` with advance ${rupees(input.advanceMinor)}` : ''}` });
  res.status(201).json(j);
});

/** Posts the advance receipt and records it on the job (idempotent on `key`). Call with the job locked. */
async function takeJobAdvance(ctx: Ctx, j: JobRow, input: { amountMinor: number; method: Method; reference?: string; key: string }) {
  if (j.status === 'delivered' || j.status === 'cancelled') throw new AppError('INVALID_STATE', 'This job is closed');
  const posted = await postAdvanceReceipt(ctx, advanceHolder(j), 'job', input);
  if (!posted) return null;
  await db().jobAdvance.create({ data: { jobCardId: j.id, key: input.key, receiptId: posted.receipt.id, number: posted.entry.number, amountMinor: input.amountMinor, method: input.method, reference: input.reference, by: ctx.userName } });
  const r = await db().jobCard.updateMany({ where: { id: j.id, status: { notIn: ['delivered', 'cancelled'] } }, data: { advanceMinor: { increment: input.amountMinor } } });
  if (r.count !== 1) throw new AppError('CONFLICT', 'This job changed; reload');
  return posted.receipt;
}

/** Takes (more) advance on an open job: a customer receipt on account, shown on the job and applied at delivery. */
servicesRouter.post('/jobs/:id/advances', anyJobView, async (req, res) => {
  const input = parse(z.object({ amountMinor: minor.refine((v) => v > 0, 'Must be more than zero'), method: z.enum(ADVANCE_METHODS), reference: optStr(80) }), req.body);
  const j0 = await loadJob(req);
  const key = req.get('idempotency-key')?.slice(0, 80) ?? newId();
  const rc = await inTransaction(async () => takeJobAdvance(await ctxFrom(req), await lockJob(j0.id), { ...input, key }));
  if (rc) await audit(req, { action: 'job.advance', entity: 'jobCard', entityId: j0.id, summary: `Advance ${rc.number} of ${rupees(input.amountMinor)} (${input.method}) for ${j0.number}` });
  res.status(201).json(await fullJob(j0.id));
});

servicesRouter.patch('/jobs/:id', requirePermission('services.job.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Job card');
  const input = parse(z.object({
    diagnosis: optStr(1000), technician: optStr(80), priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(), promisedAt: z.string().optional(),
    parts: z.array(partSchema).max(100).optional(), labour: z.array(labourSchema).max(50).optional(),
  }), req.body);
  const j = await db().jobCard.findFirst({ where: { id, ...branchScope(req) }, include: JOB_INCLUDE });
  if (!j) throw notFound('Job card');
  if (j.status === 'delivered' || j.status === 'cancelled') throw new AppError('INVALID_STATE', 'This job is closed');
  if (j.vehicleId && (input.parts || input.labour)) throw new AppError('INVALID_STATE', 'Edit parts and labour of a workshop job from the workshop screen, so the estimate approval stays valid');
  // Lines already on the job keep their agreed price; only new or changed prices need price-edit rights.
  const parts = input.parts ? await priceParts(req, input.parts, new Set(j.parts.map((p) => `${p.productId}:${p.unitPriceMinor}`))) : undefined;
  if (input.labour) await checkLabourProducts(input.labour);
  const promisedAt = input.promisedAt ? new Date(input.promisedAt) : undefined;
  if (promisedAt && isNaN(+promisedAt)) throw new AppError('VALIDATION_FAILED', 'Choose a valid promised time', { fields: { promisedAt: 'Invalid' } });
  const out = await inTransaction(async () => {
    if (parts) await db().jobCardPart.deleteMany({ where: { jobCardId: id } });
    if (input.labour) await db().jobCardLabour.deleteMany({ where: { jobCardId: id } });
    await db().jobCard.update({
      where: { id },
      data: {
        diagnosis: input.diagnosis, technician: input.technician, priority: input.priority, promisedAt,
        estimateMinor: estimate(parts ?? j.parts, input.labour ?? j.labour),
        ...(parts ? { parts: { create: parts.map((p, n) => ({ ...p, lineNo: n })) } } : {}),
        ...(input.labour ? { labour: { create: input.labour.map((l, n) => ({ ...l, lineNo: n })) } } : {}),
      },
    });
    return fullJob(id);
  });
  res.json(out);
});

/**
 * Cancels a job: workshop parts issued to it go back to the stores (reservation released), no labour is
 * billed, and the unused advance is refunded (`pos.sale.refund`) or kept on the customer's account.
 */
async function cancelJob(req: Request, id: string, reason: string, advance: z.infer<typeof advanceChoice>) {
  return inTransaction(async () => {
    const ctx = await ctxFrom(req);
    const j = await lockJob(id);
    if (!JOB_FLOW[j.status]?.includes('cancelled')) throw new AppError('INVALID_STATE', `A ${j.status.replace('_', ' ')} job cannot be cancelled`);
    const issued = j.parts.filter((p) => p.issuedAt).length;
    if (j.vehicleId) await endHolds(ctx, j.id, 'released');
    const left = advanceLeft(j);
    if (issued) await db().jobCardPart.updateMany({ where: { jobCardId: id, issuedAt: { not: null } }, data: { issuedAt: null, issuedBy: null } });
    let refunded = 0;
    let kept = 0;
    if (left > 0 && advance === 'keep') kept = left;
    if (left > 0 && advance !== 'keep') {
      const refund = await postAdvanceRefund(ctx, advanceHolder(j), 'job', { amountMinor: left, method: advance, key: 'cancel', note: `Job cancelled: ${reason}` });
      if (refund) await db().jobAdvanceRefund.create({ data: { jobCardId: id, key: refund.key, journalId: refund.journalId ?? null, amountMinor: refund.amountMinor, method: advance, by: refund.by, note: refund.note } });
      refunded = left;
    }
    const note = [reason, issued ? `${issued} part line(s) returned to stores` : '', left ? (advance === 'keep' ? `advance ${rupees(left)} kept on account` : `advance ${rupees(left)} refunded (${advance})`) : ''].filter(Boolean).join(' · ');
    const r = await db().jobCard.updateMany({
      where: { id, status: j.status },
      data: { status: 'cancelled', cancelReason: reason, advanceKeptMinor: { increment: kept }, advanceRefundedMinor: { increment: refunded } },
    });
    if (r.count !== 1) throw new AppError('CONFLICT', 'The job changed; reload');
    await db().jobStatusEvent.create({ data: { jobCardId: id, status: 'cancelled', by: req.auth!.userName, note } });
    return { job: await fullJob(id), issued, advance: left, from: j.status, number: j.number };
  });
}

servicesRouter.post('/jobs/:id/status', requirePermission('services.job.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Job card');
  const { status, note, advance } = parse(z.object({ status: z.enum(['diagnosed', 'awaiting_parts', 'in_progress', 'ready', 'cancelled']), note: optStr(300), advance: advanceChoice }), req.body);
  const j = await db().jobCard.findFirst({ where: { id, ...branchScope(req) }, include: JOB_INCLUDE });
  if (!j) throw notFound('Job card');
  if (!JOB_FLOW[j.status]?.includes(status)) throw new AppError('INVALID_STATE', `A ${j.status.replace('_', ' ')} job cannot move to ${status.replace('_', ' ')}`);
  if (status === 'cancelled') {
    if (!note || note.length < 3) throw new AppError('VALIDATION_FAILED', 'Give the reason for cancelling', { fields: { note: 'Required' } });
    const out = await cancelJob(req, id, note, advance);
    await audit(req, { action: 'job.cancelled', entity: 'jobCard', entityId: id, summary: `${out.number} cancelled from ${out.from.replace('_', ' ')}: ${note}${out.issued ? `; ${out.issued} part line(s) back to stores` : ''}${out.advance ? `; advance ${rupees(out.advance)} ${advance === 'keep' ? 'kept on account' : `refunded by ${advance}`}` : ''}` });
    res.json(out.job);
    return;
  }
  workshopStatusGuard(jobOut(j), status);
  const out = await inTransaction(async () => {
    const r = await db().jobCard.updateMany({ where: { id, status: j.status }, data: { status } });
    if (r.count !== 1) throw new AppError('CONFLICT', 'The job changed; reload');
    await db().jobStatusEvent.create({ data: { jobCardId: id, status, by: req.auth!.userName, note } });
    return fullJob(id);
  });
  await audit(req, { action: 'job.status', entity: 'jobCard', entityId: id, summary: `${j.number} → ${status.replace('_', ' ')}` });
  res.json(out);
});

/** The service product labour is billed as when a labour line names none; created once per organisation. */
async function labourService(j: { labour: { productId: string | null }[] }) {
  const named = j.labour.map((l) => l.productId).find((x): x is string => Boolean(x));
  if (named) return named;
  const any = await db().product.findFirst({ where: { kind: 'service', status: 'active' }, select: { id: true }, orderBy: { createdAt: 'asc' } });
  if (any || !j.labour.length) return any?.id;
  const p = await db().product.upsert({
    where: { organizationId_sku: { organizationId: currentTenant()!.organizationId, sku: 'SRV-LABOUR' } },
    create: { name: 'Labour charges', sku: 'SRV-LABOUR', kind: 'service', unit: 'hr', taxRate: gstRule('usual').rate, priceIncludesTax: false, trackInventory: false, tracking: 'none', hsn: '998714' },
    update: {},
    select: { id: true },
  });
  return p.id;
}

/**
 * Delivers the job: invoices parts (stock out; workshop part reservations are consumed in the same
 * transaction) and labour, applies the advance automatically, closes the job. Warranty jobs bill parts at
 * zero. Any advance beyond the bill is kept on the customer's account or refunded (`excessAdvance`).
 */
servicesRouter.post('/jobs/:id/deliver', requirePermission('pos.sale.create'), async (req, res) => {
  const id = idParam(req, 'id', 'Job card');
  const input = parse(z.object({ payments: z.array(z.object({ method: PAY_METHOD, amountMinor: minor, reference: optStr(80) })).max(10).default([]), billDiscountMinor: minor.optional(), preview: z.boolean().optional(), excessAdvance: advanceChoice }), req.body);
  const j = await loadJob(req);
  // A retried delivery (same idempotency key) returns the invoice the first attempt created.
  const retryKey = req.get('idempotency-key')?.slice(0, 80);
  const prior = retryKey && !input.preview && j.invoiceId ? await db().salesInvoice.findFirst({ where: { id: j.invoiceId, idempotencyKey: retryKey }, include: INVOICE_INCLUDE }) : null;
  if (prior) {
    res.status(201).json(invoiceOut(prior));
    return;
  }
  if (j.status !== 'ready' && !input.preview) throw new AppError('INVALID_STATE', 'Mark the job ready before delivering');
  const labourFallback = await labourService(j);
  const key = req.get('idempotency-key')?.slice(0, 80);
  const view = jobOut(j);
  const jobLines = j.vehicleId ? workshopInvoiceLines(view, labourFallback ?? '') : [
    ...j.parts.map((p) => ({ productId: p.productId, qtyMilli: p.qtyMilli, unitPriceMinor: j.warranty ? 0 : p.unitPriceMinor, name: undefined as string | undefined })),
    ...j.labour.map((l) => ({ productId: l.productId ?? labourFallback ?? '', qtyMilli: l.hoursMilli, unitPriceMinor: l.unitPriceMinor, name: l.name ?? undefined })),
  ];
  const base = { branchId: j.branchId, customerId: j.customerId ?? undefined, lines: jobLines, billDiscountMinor: input.billDiscountMinor };
  if (input.preview) {
    if (!jobLines.length) { res.json({ totalMinor: 0, advanceMinor: advanceLeft(j), applyMinor: 0, dueMinor: 0, excessAdvanceMinor: advanceLeft(j) }); return; }
    res.json(await previewWithAdvance(await ctxFrom(req), advanceHolder(j), base));
    return;
  }
  const result = await inTransaction(async () => {
    const ctx = await ctxFrom(req);
    if (!jobLines.length) throw new AppError('VALIDATION_FAILED', 'Add parts or labour before delivering');
    const fresh = await lockJob(id);
    if (fresh.status !== 'ready') throw new AppError('INVALID_STATE', 'Mark the job ready before delivering');
    // Issued workshop parts are held for this job; the hold ends as the invoice takes the stock out.
    if (fresh.vehicleId) await endHolds(ctx, fresh.id, 'consumed');
    const { invoice, plan, replayed } = await saleWithAdvance(ctx, advanceHolder(fresh), {
      ...base, payments: [...input.payments],
      notes: [`Job ${j.number}${j.assetRegistrationNo ? ` · ${j.assetRegistrationNo}` : ''}${j.assetModel ? ` · ${j.assetModel}` : ''}${j.odometerKm ? ` · ${j.odometerKm.toLocaleString('en-IN')} km` : ''}`, j.insuranceClaimNo ? `Insurance claim ${j.insuranceClaimNo}${j.insuranceInsurer ? ` (${j.insuranceInsurer})` : ''}` : '', j.vehicleId ? warrantyNote(view) : ''].filter(Boolean).join('\n'),
      idempotencyKey: key, source: { kind: 'job_card', id: j.id, number: j.number }, trustedPrices: true,
    });
    if (replayed) return { invoice, change: 0 };
    let refunded = 0;
    let kept = 0;
    if (plan.excess > 0 && input.excessAdvance === 'keep') kept = plan.excess;
    if (plan.excess > 0 && input.excessAdvance !== 'keep') {
      const refund = await postAdvanceRefund(ctx, advanceHolder(fresh), 'job', { amountMinor: plan.excess, method: input.excessAdvance, key: `deliver:${invoice.id}`, note: 'Advance beyond the bill refunded at delivery' });
      if (refund) await db().jobAdvanceRefund.create({ data: { jobCardId: id, key: refund.key, journalId: refund.journalId ?? null, amountMinor: refund.amountMinor, method: input.excessAdvance, by: refund.by, note: refund.note } });
      refunded = plan.excess;
    }
    const done = await db().jobCard.updateMany({
      where: { id, status: 'ready' },
      data: { status: 'delivered', invoiceId: invoice.id, invoiceNumber: invoice.number, advanceAppliedMinor: { increment: plan.apply }, advanceKeptMinor: { increment: kept }, advanceRefundedMinor: { increment: refunded } },
    });
    if (done.count !== 1) throw new AppError('CONFLICT', 'The job changed; reload');
    await db().jobStatusEvent.create({ data: { jobCardId: id, status: 'delivered', by: req.auth!.userName, note: `Invoice ${invoice.number}${plan.apply ? ` · advance ${rupees(plan.apply)} adjusted` : ''}` } });
    if (j.vehicleId) await afterWorkshopDelivery(view);
    return { invoice, change: plan.change };
  });
  await audit(req, { action: 'job.delivered', entity: 'jobCard', entityId: id, summary: `${j.number} delivered with invoice ${result.invoice.number}` });
  res.status(201).json(result.invoice);
});

/**
 * Everything the printed job card and estimate show: the job, the vehicle (workshop jobs), the
 * estimate priced with GST exactly as the invoice will be, advances and the issuing branch.
 */
servicesRouter.get('/jobs/:id/print', anyJobView, async (req, res) => {
  const j = await loadJob(req);
  const view = jobOut(j);
  const labourId = j.labour.some((l) => !l.productId)
    ? (await db().product.findFirst({ where: { sku: 'SRV-LABOUR' }, select: { id: true } }))?.id ?? (await db().product.findFirst({ where: { kind: 'service', status: 'active' }, select: { id: true }, orderBy: { createdAt: 'asc' } }))?.id
    : undefined;
  const lines = j.vehicleId ? workshopInvoiceLines(view, labourId ?? '') : [
    ...j.parts.map((p) => ({ productId: p.productId, qtyMilli: p.qtyMilli, unitPriceMinor: j.warranty ? 0 : p.unitPriceMinor, name: undefined as string | undefined })),
    ...j.labour.map((l) => ({ productId: l.productId ?? labourId ?? '', qtyMilli: l.hoursMilli, unitPriceMinor: l.unitPriceMinor, name: l.name ?? undefined })),
  ];
  const usable = lines.filter((l) => isUuid(l.productId));
  const products = new Map((await db().product.findMany({ where: { id: { in: usable.map((l) => l.productId) } }, select: { id: true, taxRate: true, hsn: true, unit: true, priceIncludesTax: true, name: true } })).map((p) => [p.id, p]));
  const ctx = await ctxFrom(req);
  const quote = usable.length ? await quoteSale(ctx, { branchId: j.branchId, customerId: j.customerId ?? undefined, lines: usable }) : null;
  const [{ seller, terms }, vehicle, customer] = await Promise.all([
    sellerOf(req, j.branchId),
    j.vehicleId ? db().vehicle.findUnique({ where: { id: j.vehicleId }, select: { id: true, registrationNo: true, make: true, model: true, variant: true, fuel: true, year: true, colour: true, vin: true, engineNo: true, insurer: true, insuranceExpiry: true } }) : null,
    j.customerId ? db().customer.findUnique({ where: { id: j.customerId }, select: { id: true, name: true, phone: true, gstin: true, address: true } }) : null,
  ]);
  res.json({
    job: { ...view, advanceLeftMinor: advanceLeft(j) }, vehicle, customer, seller, terms,
    lines: lines.map((l, i) => {
      const p = products.get(l.productId);
      const src = i < j.parts.length ? { kind: 'part' as const, line: j.parts[i]! } : { kind: 'labour' as const, line: j.labour[i - j.parts.length]! };
      return { kind: src.kind, name: l.name ?? src.line.name ?? p?.name, hsn: p?.hsn, unit: src.kind === 'labour' ? 'hr' : p?.unit, qtyMilli: l.qtyMilli, unitPriceMinor: l.unitPriceMinor, amountMinor: Math.round((l.unitPriceMinor * l.qtyMilli) / 1000), taxRate: p?.taxRate ?? 0, priceIncludesTax: p?.priceIncludesTax ?? true, warrantyCovered: Boolean(src.line.warrantyCovered) };
    }),
    totals: quote,
  });
});

// ---------------------------------------------------------------- appointments

const APPT_STATUS_OPEN = ['booked', 'confirmed', 'arrived'] as const;

servicesRouter.get('/appointments', requirePermission('services.appointment.view'), async (req, res) => {
  const day = typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date) ? req.query.date : new Date().toISOString().slice(0, 10);
  const days = Math.min(Math.max(Number(req.query.days) || 1, 1), 31);
  const from = new Date(`${day}T00:00:00`);
  const to = new Date(from.getTime() + days * 86_400_000);
  const [items, staff] = await Promise.all([
    db().appointment.findMany({ where: { ...branchScope(req), start: { gte: from, lt: to } }, include: APPOINTMENT_INCLUDE, orderBy: { start: 'asc' } }),
    db().employee.findMany({ where: { status: 'active' }, select: { id: true, name: true, designation: true, department: true }, orderBy: { name: 'asc' } }),
  ]);
  res.json({ items: items.map(appointmentOut), staff, from, to });
});

servicesRouter.post('/appointments', requirePermission('services.appointment.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(z.object({ branchId: uuid, customerId: uuid.optional(), customer: z.object({ name: optStr(120), phone: optStr(20) }).optional(), serviceIds: z.array(uuid).min(1, 'Choose a service').max(10), staffId: uuid.optional(), start: z.string().min(10), note: optStr(300) }), req.body);
  const customer = await resolveCustomer(input);
  const found = await db().product.findMany({ where: { id: { in: input.serviceIds }, kind: 'service' } });
  const byId = new Map(found.map((s) => [s.id, s]));
  const services = input.serviceIds.map((sid) => byId.get(sid));
  if (services.some((s) => !s)) throw new AppError('VALIDATION_FAILED', 'Choose services from the service catalogue');
  const mins = (s: { attributes: unknown }) => Number((s.attributes as Record<string, string> | null)?.minutes) || 30;
  const minutes = services.reduce((a, s) => a + mins(s!), 0);
  const start = new Date(input.start);
  if (isNaN(+start)) throw new AppError('VALIDATION_FAILED', 'Choose a valid time', { fields: { start: 'Invalid' } });
  const end = new Date(start.getTime() + minutes * 60_000);
  const a = await inTransaction(async () => {
    let staffName: string | undefined;
    if (input.staffId) {
      // The employee row is the lock: two bookings for the same person cannot both pass the clash check.
      const [e] = await rawQuery<{ name: string }>(Prisma.sql`SELECT name FROM employees WHERE "organizationId" = ${currentTenant()!.organizationId}::uuid AND id = ${input.staffId}::uuid FOR UPDATE`);
      if (!e) throw notFound('Staff member');
      staffName = e.name;
      const clash = await db().appointment.findFirst({ where: { staffId: input.staffId, status: { in: [...APPT_STATUS_OPEN] }, start: { lt: end }, end: { gt: start } }, select: { start: true } });
      if (clash) throw new AppError('CONFLICT', `${e.name} already has an appointment from ${clash.start.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })}`);
    }
    return db().appointment.create({
      data: {
        branchId: input.branchId, customerId: customer.id, customerName: customer.name, customerPhone: customer.phone, staffId: input.staffId, staffName, start, end, note: input.note,
        services: { create: services.map((s, n) => ({ lineNo: n, productId: s!.id, name: s!.name, minutes: mins(s!), priceMinor: s!.salePriceMinor })) },
      },
      include: APPOINTMENT_INCLUDE,
    });
  });
  res.status(201).json(appointmentOut(a));
});

servicesRouter.post('/appointments/:id/status', requirePermission('services.appointment.edit'), async (req, res) => {
  const { status } = parse(z.object({ status: z.enum(['confirmed', 'arrived', 'completed', 'cancelled', 'no_show']) }), req.body);
  const id = idParam(req, 'id', 'Appointment');
  const r = await db().appointment.updateMany({ where: { id, ...branchScope(req), status: { notIn: ['completed', 'cancelled', 'no_show'] } }, data: { status } });
  if (r.count !== 1) throw new AppError('INVALID_STATE', 'This appointment is closed');
  res.json(appointmentOut(await db().appointment.findUniqueOrThrow({ where: { id }, include: APPOINTMENT_INCLUDE })));
});

/** Bills a completed appointment's services (with optional staff commission attribution). */
servicesRouter.post('/appointments/:id/bill', requirePermission('pos.sale.create'), async (req, res) => {
  const id = idParam(req, 'id', 'Appointment');
  const input = parse(z.object({ payments: z.array(z.object({ method: PAY_METHOD, amountMinor: minor, reference: optStr(80) })).max(10).default([]), extraProductIds: z.array(z.object({ productId: uuid, qtyMilli })).max(30).default([]), preview: z.boolean().optional() }), req.body);
  const a = await db().appointment.findFirst({ where: { id, ...branchScope(req) }, include: APPOINTMENT_INCLUDE });
  if (!a) throw notFound('Appointment');
  if (a.invoiceId) throw new AppError('INVALID_STATE', 'Already billed');
  if (a.status === 'cancelled' || a.status === 'no_show') throw new AppError('INVALID_STATE', 'This appointment was not attended');
  if (input.preview) {
    res.json(await quoteSale(await ctxFrom(req), { branchId: a.branchId, customerId: a.customerId ?? undefined, lines: [...a.services.map((s) => ({ productId: s.productId, qtyMilli: 1000 })), ...input.extraProductIds] }));
    return;
  }
  const inv = await inTransaction(async () => {
    const ctx = await ctxFrom(req);
    const sale = await createSale(ctx, {
      branchId: a.branchId, customerId: a.customerId ?? undefined,
      lines: [...a.services.map((s) => ({ productId: s.productId, qtyMilli: 1000, staffId: a.staffId ?? undefined })), ...input.extraProductIds],
      payments: input.payments, source: { kind: 'appointment', id: a.id }, notes: a.staffName ? `Served by ${a.staffName}` : undefined, idempotencyKey: req.get('idempotency-key')?.slice(0, 80),
    });
    const r = await db().appointment.updateMany({ where: { id, invoiceId: null }, data: { status: 'completed', invoiceId: sale.id } });
    if (r.count !== 1) throw new AppError('INVALID_STATE', 'Already billed');
    return sale;
  });
  res.status(201).json(inv);
});

/** Staff commission from invoice lines attributed to a staff member (salon, spa, sales staff). */
servicesRouter.get('/commissions', requirePermission('pos.report.view'), async (req, res) => {
  const now = new Date();
  const from = typeof req.query.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.from) ? new Date(`${req.query.from}T00:00:00`) : new Date(now.getFullYear(), now.getMonth(), 1);
  const to = typeof req.query.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.to) ? new Date(`${req.query.to}T23:59:59.999`) : now;
  const scope = branchScope(req) as { branchId?: string | { in: string[] } };
  const branchSql = typeof scope.branchId === 'string'
    ? Prisma.sql`AND i."branchId" = ${scope.branchId}::uuid`
    : scope.branchId ? Prisma.sql`AND i."branchId" = ANY(${scope.branchId.in}::uuid[])` : Prisma.empty;
  const rows = await rawQuery<{ staffId: string; taxable: bigint; services: bigint }>(Prisma.sql`
    SELECT l."staffId" AS "staffId",
           sum(CASE WHEN i.kind = 'credit_note' THEN -l."taxableMinor" ELSE l."taxableMinor" END) AS taxable,
           count(*) AS services
      FROM sales_invoice_lines l
      JOIN sales_invoices i ON i."organizationId" = l."organizationId" AND i.id = l."invoiceId"
     WHERE i."organizationId" = ${currentTenant()!.organizationId}::uuid AND l."staffId" IS NOT NULL
       AND i.date >= ${from} AND i.date <= ${to} AND i.status <> 'void' ${branchSql}
     GROUP BY l."staffId"`);
  const staff = new Map((await db().employee.findMany({ where: { id: { in: rows.map((r) => r.staffId) } }, select: { id: true, name: true, commissionRate: true } })).map((e) => [e.id, e]));
  res.json({
    items: rows.map((r) => {
      const e = staff.get(r.staffId);
      const taxable = Number(r.taxable);
      return { staffId: r.staffId, name: e?.name ?? '—', services: Number(r.services), salesMinor: taxable, rate: e?.commissionRate ?? 0, commissionMinor: Math.round((taxable * (e?.commissionRate ?? 0)) / 10_000) };
    }),
    from, to,
  });
});
