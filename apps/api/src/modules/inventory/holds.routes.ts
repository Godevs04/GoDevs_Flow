import { evaluate } from '@godevsflow/shared/permissions';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { db, type Prisma } from '../../db/client';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, inTransaction, parse } from '../../lib/http';
import { branchIdsFor, branchScope, page, uid } from '../../lib/list';
import { once } from '../../lib/once';
import { optStr, qtyMilli, uuid } from '../../lib/z';
import { requireAnyPermission, requirePermission } from '../../middleware/auth';
import { createHold, decideHold, receiptsFor, setBatchStatus, traceBatch } from './holds.service';

export const holdsRouter = Router();
const reason = z.string().trim().min(3, 'Give a reason').max(300);
const INCLUDE = { product: { select: { id: true, name: true, sku: true, unit: true } }, warehouse: { select: { id: true, name: true } }, batch: { select: { id: true, batchNo: true, expiryDate: true, bestBeforeDate: true, status: true } } } as const satisfies Prisma.StockHoldInclude;
const STATUSES = ['open', 'released', 'written_off', 'returned_to_supplier'] as const;

holdsRouter.get('/stock/holds', requirePermission('inventory.hold.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const where: Prisma.StockHoldWhereInput = { ...branchScope(req) };
  const status = STATUSES.find((s) => s === req.query.status);
  if (status) where.status = status;
  if (uid(req.query.productId)) where.productId = uid(req.query.productId);
  const [items, total, open] = await Promise.all([
    db().stockHold.findMany({ where, include: INCLUDE, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip, take: limit }),
    db().stockHold.count({ where }), db().stockHold.count({ where: { ...branchScope(req), status: 'open' } }),
  ]);
  res.json({ items, total, page: p, limit, open });
});

holdsRouter.post('/stock/holds', requirePermission('inventory.hold.create'), async (req, res) => {
  const input = parse(z.object({ warehouseId: uuid, productId: uuid, batchId: uuid.optional(), qtyMilli, reason }), req.body);
  if (!(await db().warehouse.findFirst({ where: { id: input.warehouseId, archivedAt: null, ...branchScope({ auth: req.auth, query: {} }) }, select: { id: true } }))) throw notFound('Stock location');
  const { row, replayed } = await once(req, (idempotencyKey) => db().stockHold.findFirst({ where: { idempotencyKey } }), async (idempotencyKey) => createHold(await ctxFrom(req), { ...input, idempotencyKey }));
  if (!replayed) await audit(req, { action: 'stock.quarantined', entity: 'stockHold', entityId: row.id, branchId: row.branchId, summary: `Quarantine ${row.number}: ${row.qtyMilli / 1000} put aside (${row.reason})` });
  res.status(201).json(row);
});

async function holdInScope(req: Request) {
  const h = await db().stockHold.findFirst({ where: { id: idParam(req, 'id', 'Quarantine entry'), ...branchScope({ auth: req.auth, query: {} }) }, include: INCLUDE });
  if (!h) throw notFound('Quarantine entry');
  return h;
}
holdsRouter.get('/stock/holds/:id', requirePermission('inventory.hold.view'), async (req, res) => {
  const h = await holdInScope(req);
  const may = h.status === 'open' && evaluate(req.auth!, 'purchasing.receipt.view').allowed;
  res.json({ hold: h, receipts: may ? await receiptsFor({ productId: h.productId, warehouseId: h.warehouseId, batchNo: h.batch?.batchNo }) : [] });
});

const decision = z.discriminatedUnion('action', [
  z.object({ action: z.literal('release'), note: optStr(300) }),
  z.object({ action: z.literal('write_off'), reason: z.enum(['damage', 'expiry', 'wastage', 'other']), note: optStr(300) }),
  z.object({ action: z.literal('return_to_supplier'), receiptId: uuid, note: optStr(300) }),
]);
const DONE = { release: 'released for sale', write_off: 'written off', return_to_supplier: 'returned to the supplier' } as const;
holdsRouter.post('/stock/holds/:id/decide', requirePermission('inventory.hold.approve'), async (req, res) => {
  const input = parse(decision, req.body);
  // A write-off and a return are the ordinary documents, so they need the ordinary right as well.
  const need = input.action === 'write_off' ? 'inventory.adjustment.create' : input.action === 'return_to_supplier' ? 'purchasing.return.create' : null;
  if (need && !evaluate(req.auth!, need).allowed) throw new AppError('FORBIDDEN', input.action === 'write_off' ? 'You cannot write off stock' : 'You cannot return goods to a supplier', { permission: need });
  const { id } = await holdInScope(req);
  const h = await inTransaction(async () => decideHold(await ctxFrom(req), id, input));
  await audit(req, { action: `stock.quarantine_${h.status}`, entity: 'stockHold', entityId: id, branchId: h.branchId, summary: `Quarantine ${h.number}: ${h.qtyMilli / 1000} ${DONE[input.action]}${h.resultNumber ? ` with ${h.resultNumber}` : ''}${input.note ? ` (${input.note})` : ''}` });
  res.json(h);
});

holdsRouter.get('/stock/batches/:id', requireAnyPermission(['inventory.stock.view', 'pharmacy.batch.view']), async (req, res) => {
  const whs = await db().warehouse.findMany({ where: branchScope({ auth: req.auth, query: {} }), select: { id: true } });
  res.json(await traceBatch(idParam(req, 'id', 'Batch'), {
    warehouseIds: whs.map((w) => w.id), branchIds: branchIdsFor({ auth: req.auth, query: {} }),
    buyers: evaluate(req.auth!, 'pos.sale.view').allowed, purchases: evaluate(req.auth!, 'purchasing.receipt.view').allowed,
  }));
});

holdsRouter.post('/stock/batches/:id/status', requirePermission('inventory.hold.create'), async (req, res) => {
  const input = parse(z.object({ status: z.enum(['active', 'quarantined', 'recalled']), reason }), req.body);
  // Anybody in charge of stock may stop a batch. Letting it go again is a decision.
  if (input.status === 'active' && !evaluate(req.auth!, 'inventory.hold.approve').allowed) throw new AppError('FORBIDDEN', 'You cannot release a batch', { permission: 'inventory.hold.approve' });
  const mine = req.auth!.branchAccess.all ? undefined : (await db().warehouse.findMany({ where: branchScope({ auth: req.auth, query: {} }), select: { id: true } })).map((w) => w.id);
  const { before, batch } = await setBatchStatus(await ctxFrom(req), idParam(req, 'id', 'Batch'), input, mine);
  await audit(req, { action: `stock.batch_${input.status === 'active' ? 'released' : input.status}`, entity: 'batch', entityId: batch.id, changes: { status: { from: before.status, to: batch.status } }, summary: `Batch ${batch.batchNo} ${input.status === 'active' ? 'released for sale' : input.status === 'recalled' ? 'recalled' : 'put in quarantine'}: ${input.reason}` });
  res.json(batch);
});
