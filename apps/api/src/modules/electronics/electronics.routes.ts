/** Electronics and appliances: warranty lookup and card, and claims with suppliers for faulty units. */
import { Router, type Request } from 'express';
import { z } from 'zod';
import { db, type Prisma } from '../../db/client';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, inTransaction, parse } from '../../lib/http';
import { branchScope, dateRange, isUuid, page, search } from '../../lib/list';
import { once } from '../../lib/once';
import { nextNumber } from '../../lib/sequence';
import { dateStr, minor, optStr, uuid } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { sellerOf } from '../printing/seller';
import { invoiceHead } from '../sales/views';

export const electronicsRouter = Router();
const bodyBranch = (req: Request) => (typeof req.body?.branchId === 'string' ? req.body.branchId : undefined);

electronicsRouter.get('/warranty/:serialNo', requirePermission('electronics.warranty.view'), async (req, res) => {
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
/** Everything a printed warranty card carries. Only a unit sold with a warranty has one. */
electronicsRouter.get('/warranty/:serialNo/card', requirePermission('electronics.warranty.view'), async (req, res) => {
  const serialNo = String(req.params.serialNo).trim().toUpperCase();
  const s = await db().serial.findFirst({ where: { serialNo, status: 'sold' }, orderBy: { updatedAt: 'desc' }, include: { product: { select: { name: true, sku: true, brand: true, warrantyMonths: true } } } });
  if (!s) throw notFound(`A sold unit with serial ${serialNo}`);
  if (!s.warrantyUntil) throw new AppError('INVALID_STATE', 'This unit was sold without a warranty period. Set the warranty months on the product before selling it.');
  const sale = s.sale as { invoiceId?: string } | null;
  const inv = isUuid(sale?.invoiceId) ? await db().salesInvoice.findUnique({ where: { id: sale.invoiceId }, select: { number: true, date: true, branchId: true, customerName: true, customerPhone: true, customerAddress: true } }) : null;
  const { seller } = await sellerOf(req, inv?.branchId);
  res.json({ seller, serialNo: s.serialNo, product: s.product, warrantyUntil: s.warrantyUntil, invoice: inv ? { number: inv.number, date: inv.date, customer: inv.customerName, phone: inv.customerPhone, address: inv.customerAddress } : null });
});

// ---------------------------------------------------------------- claims with suppliers

const STATUSES = ['open', 'sent', 'approved', 'rejected', 'closed'] as const;
type Status = (typeof STATUSES)[number];
const FLOW: Record<Status, Status[]> = { open: ['sent', 'closed'], sent: ['approved', 'rejected', 'closed'], approved: ['closed'], rejected: ['sent', 'closed'], closed: [] };
interface Entry { at: string; byName?: string; status: Status; note?: string }

const findClaim = (id: string) => db().supplierClaim.findUniqueOrThrow({ where: { id } });
type ClaimRow = Awaited<ReturnType<typeof findClaim>>;
const claimOut = ({ organizationId: _o, idempotencyKey: _k, history, ...c }: ClaimRow) => ({ ...c, history: history as unknown as Entry[], next: FLOW[c.status] });

electronicsRouter.get('/claims', requirePermission('electronics.claim.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const wanted = String(req.query.status ?? '').split(',').filter((x): x is Status => STATUSES.includes(x as Status));
  const where: Prisma.SupplierClaimWhereInput = { AND: [branchScope(req), dateRange(req, 'createdAt'), search(req, ['number', 'serialNo', 'productName', 'supplierName', 'reference', 'jobNumber'])], ...(wanted.length ? { status: { in: wanted } } : {}) };
  const [items, total] = await Promise.all([db().supplierClaim.findMany({ where, orderBy: { id: 'desc' }, skip, take: limit }), db().supplierClaim.count({ where })]);
  res.json({ items: items.map(claimOut), total, page: p, limit });
});

electronicsRouter.get('/claims/:id', requirePermission('electronics.claim.view'), async (req, res) => {
  const c = await db().supplierClaim.findFirst({ where: { id: idParam(req, 'id', 'Claim'), ...branchScope(req) } });
  if (!c) throw notFound('Claim');
  res.json(claimOut(c));
});

const claimSchema = z.object({
  branchId: uuid, supplierId: uuid, productId: uuid.optional(), serialNo: optStr(40), jobId: uuid.optional(),
  problem: z.string().trim().min(3, 'Describe the fault').max(500), reference: optStr(60), expectedAt: dateStr.optional(),
});

electronicsRouter.post('/claims', requirePermission('electronics.claim.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(claimSchema, req.body);
  const serialNo = input.serialNo?.toUpperCase();
  const { row, replayed } = await once(req, (idempotencyKey) => db().supplierClaim.findFirst({ where: { idempotencyKey } }), async (idempotencyKey) => {
    const [branch, supplier, serial, job] = await Promise.all([
      db().branch.findFirst({ where: { id: input.branchId, archivedAt: null }, select: { code: true } }),
      db().supplier.findFirst({ where: { id: input.supplierId }, select: { name: true } }),
      serialNo ? db().serial.findFirst({ where: { serialNo, ...(input.productId ? { productId: input.productId } : {}) }, orderBy: { updatedAt: 'desc' }, select: { productId: true } }) : null,
      input.jobId ? db().jobCard.findFirst({ where: { id: input.jobId, ...branchScope(req) }, select: { id: true, number: true } }) : null,
    ]);
    if (!branch) throw notFound('Branch');
    if (!supplier) throw notFound('Supplier');
    if (input.jobId && !job) throw notFound('Job card');
    if (serialNo && !serial) throw new AppError('VALIDATION_FAILED', 'This serial number is not in your records', { fields: { serialNo: 'Not found. Leave it empty and choose the product instead.' } });
    const product = await db().product.findFirst({ where: { id: input.productId ?? serial?.productId ?? '' }, select: { id: true, name: true } }).catch(() => null);
    if (!product) throw new AppError('VALIDATION_FAILED', 'Choose the product, or enter its serial number', { fields: { productId: 'Required' } });
    // One unit is with one supplier at a time.
    const running = serialNo ? await db().supplierClaim.findFirst({ where: { serialNo, productId: product.id, status: { not: 'closed' } }, select: { number: true } }) : null;
    if (running) throw new AppError('CONFLICT', `${serialNo} already has an open claim, ${running.number}`);
    const { settings } = await ctxFrom(req);
    const first: Entry = { at: new Date().toISOString(), byName: req.auth!.userName, status: 'open' };
    return db().supplierClaim.create({ data: {
      number: await nextNumber('CLM', { scope: branch.code, fyStartMonth: settings.fyStartMonth }), branchId: input.branchId, supplierId: input.supplierId, supplierName: supplier.name, productId: product.id, productName: product.name,
      serialNo, jobId: job?.id, jobNumber: job?.number, problem: input.problem, reference: input.reference, expectedAt: input.expectedAt ? new Date(input.expectedAt) : undefined,
      history: [first] as unknown as Prisma.InputJsonValue, idempotencyKey, createdBy: req.auth!.userId, createdByName: req.auth!.userName,
    } });
  });
  if (!replayed) await audit(req, { action: 'claim.created', entity: 'supplierClaim', entityId: row.id, branchId: row.branchId, summary: `Claim ${row.number} with ${row.supplierName} for ${row.productName}` });
  res.status(201).json(claimOut(row));
});

/** Moves a claim on. It changes no stock and no money: a returned unit or a credit is recorded with a purchase return. */
electronicsRouter.post('/claims/:id/status', requirePermission('electronics.claim.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Claim');
  const input = parse(z.object({
    status: z.enum(STATUSES), note: optStr(300), reference: optStr(60), expectedAt: dateStr.optional(),
    result: z.enum(['repaired', 'replaced', 'credit', 'refused']).optional(), replacementSerialNo: optStr(40), creditMinor: minor.optional(),
  }), req.body);
  if (input.status === 'closed' && !input.result) throw new AppError('VALIDATION_FAILED', 'Say how the claim ended', { fields: { result: 'Required to close' } });
  if (input.result === 'credit' && !input.creditMinor) throw new AppError('VALIDATION_FAILED', 'Enter the amount the supplier credited', { fields: { creditMinor: 'Required' } });
  const c = await inTransaction(async (tx) => {
    const before = await tx.supplierClaim.findFirst({ where: { id, ...branchScope(req) } });
    if (!before) throw notFound('Claim');
    if (!FLOW[before.status].includes(input.status)) throw new AppError('INVALID_STATE', `A claim that is ${before.status} cannot become ${input.status}`);
    const entry: Entry = { at: new Date().toISOString(), byName: req.auth!.userName, status: input.status, ...(input.note ? { note: input.note } : {}) };
    const done = await tx.supplierClaim.updateMany({
      where: { id, status: before.status, updatedAt: before.updatedAt },
      data: {
        status: input.status, history: [...(before.history as unknown as Entry[]), entry] as unknown as Prisma.InputJsonValue,
        ...(input.reference ? { reference: input.reference } : {}), ...(input.expectedAt ? { expectedAt: new Date(input.expectedAt) } : {}),
        ...(input.status === 'closed' ? { result: input.result, replacementSerialNo: input.result === 'replaced' ? input.replacementSerialNo?.toUpperCase() : undefined, creditMinor: input.result === 'credit' ? input.creditMinor : undefined } : {}),
      },
    });
    if (done.count !== 1) throw new AppError('CONFLICT', 'This claim changed. Reload and try again.');
    return findClaim(id);
  });
  await audit(req, { action: `claim.${input.status}`, entity: 'supplierClaim', entityId: id, branchId: c.branchId, summary: `Claim ${c.number} ${input.status}${input.result ? `: ${input.result}` : ''}` });
  res.json(claimOut(c));
});
