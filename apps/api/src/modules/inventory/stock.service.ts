import type { StockMovementType } from '../../generated/prisma/enums';
import { db, inTransaction, Prisma, rawQuery } from '../../db/client';
import { AppError } from '../../lib/errors';
import type { Ctx } from '../../lib/context';
import { newId } from '../../lib/ids';
import { averageAfter, costOf } from './costing';
import { requireTenant } from '../../lib/tenant-context';
import { assertNotReserved, heldByBatch, RESERVATION_GUARDED } from './reservations.service';

type MovementType = StockMovementType;
/** The document a stock movement belongs to. Stored as refKind / refId / refNumber. */
export interface Ref { kind: string; id: string; number?: string }

export async function warehouseOf(_ctx: Ctx, warehouseId: string) {
  const w = await db().warehouse.findFirst({ where: { id: warehouseId, archivedAt: null } });
  if (!w) throw new AppError('NOT_FOUND', 'Stock location not found');
  return w;
}

export interface BalanceRow { id: string; productId: string; warehouseId: string; branchId: string; batchId: string | null; qtyMilli: number }
type RawBalance = Omit<BalanceRow, 'qtyMilli'> & { qtyMilli: bigint };
const balanceOut = (r: RawBalance): BalanceRow => ({ ...r, qtyMilli: Number(r.qtyMilli) });

/** Movements by which goods reach a customer or go into a product. A batch kept back may still be moved, returned to its supplier or written off. */
const USES_GOODS = new Set<MovementType>(['sale', 'production_issue', 'service_consumption']);
const STATUS_WORD = { quarantined: 'in quarantine', recalled: 'recalled' } as const;
export const keptBack = (b: { batchNo: string; status: 'quarantined' | 'recalled'; statusReason: string | null }) => new AppError('INVALID_STATE', `Batch ${b.batchNo} is ${STATUS_WORD[b.status]}${b.statusReason ? ` (${b.statusReason})` : ''} and cannot be sold`, { batchNo: b.batchNo, batchStatus: b.status });
async function assertBatchActive(batchId: string) {
  const b = await db().batch.findUnique({ where: { id: batchId }, select: { batchNo: true, status: true, statusReason: true } });
  if (b && b.status !== 'active') throw keptBack({ ...b, status: b.status });
}

/**
 * The single write path for stock. Applies a signed quantity to one balance row atomically and
 * appends an immutable movement. When stock may not go negative, the decrement is a conditional
 * UPDATE (… WHERE qty >= needed), so concurrent sales can never oversell: PostgreSQL re-checks the
 * condition after waiting for a competing writer's row lock.
 */
export async function moveStock(ctx: Ctx, m: {
  productId: string; warehouseId: string; branchId: string; batchId?: string | null;
  qtyMilli: number; type: MovementType; unitCostMinor?: number; ref?: Ref; reason?: string; serialNos?: string[];
  /** What the quantity is worth, when it is known more exactly than unitCost × quantity. */
  valueMinor?: number;
  allowNegative?: boolean; productName?: string; date?: Date;
  /** Internal moves that consume their own reservation pass true (none today: holders end the hold first). */
  ignoreReservations?: boolean;
}): Promise<BalanceRow> {
  if (!Number.isSafeInteger(m.qtyMilli) || m.qtyMilli === 0) throw new AppError('VALIDATION_FAILED', 'Quantity must be a non-zero whole number of milli-units');
  const orgId = requireTenant().organizationId;
  const batchId = m.batchId ?? null;
  if (batchId && m.qtyMilli < 0 && USES_GOODS.has(m.type)) await assertBatchActive(batchId);
  const allowNegative = m.allowNegative ?? (ctx.settings.negativeStock === 'allow' && !batchId);
  return inTransaction(async (tx) => {
    let bal: BalanceRow;
    if (m.qtyMilli > 0 || allowNegative) {
      const [row] = await rawQuery<RawBalance>(Prisma.sql`
        INSERT INTO stock_balances (id, "organizationId", "productId", "warehouseId", "branchId", "batchId", "qtyMilli", "updatedAt")
        VALUES (${newId()}::uuid, ${orgId}::uuid, ${m.productId}::uuid, ${m.warehouseId}::uuid, ${m.branchId}::uuid, ${batchId}::uuid, ${m.qtyMilli}, now())
        ON CONFLICT ("organizationId", "productId", "warehouseId", "batchId")
        DO UPDATE SET "qtyMilli" = stock_balances."qtyMilli" + EXCLUDED."qtyMilli", "updatedAt" = now()
        RETURNING id, "productId", "warehouseId", "branchId", "batchId", "qtyMilli"`);
      bal = balanceOut(row!);
    } else {
      const [row] = await rawQuery<RawBalance>(Prisma.sql`
        UPDATE stock_balances SET "qtyMilli" = "qtyMilli" + ${m.qtyMilli}, "updatedAt" = now()
        WHERE "organizationId" = ${orgId}::uuid AND "productId" = ${m.productId}::uuid AND "warehouseId" = ${m.warehouseId}::uuid
          AND "batchId" IS NOT DISTINCT FROM ${batchId}::uuid AND "qtyMilli" >= ${-m.qtyMilli}
        RETURNING id, "productId", "warehouseId", "branchId", "batchId", "qtyMilli"`);
      if (!row) {
        const have = Number((await tx.stockBalance.findFirst({ where: { productId: m.productId, warehouseId: m.warehouseId, batchId }, select: { qtyMilli: true } }))?.qtyMilli ?? 0);
        const name = m.productName ?? (await tx.product.findUnique({ where: { id: m.productId }, select: { name: true } }))?.name ?? 'item';
        throw new AppError('INSUFFICIENT_STOCK', `Not enough stock of ${name}: ${fmtQty(have)} available, ${fmtQty(-m.qtyMilli)} needed`, { productId: m.productId, availableMilli: have });
      }
      bal = balanceOut(row);
    }
    // Reserved units (confirmed online orders, parts on open workshop jobs) are not for sale.
    if (m.qtyMilli < 0 && !m.ignoreReservations && RESERVATION_GUARDED.has(m.type)) await assertNotReserved(ctx, { productId: m.productId, warehouseId: m.warehouseId, movedMilli: -m.qtyMilli, productName: m.productName, batchId, batchLeftMilli: bal.qtyMilli });
    const unitCost = m.unitCostMinor ?? 0;
    await tx.stockMovement.create({
      data: {
        date: m.date ?? new Date(), productId: m.productId, warehouseId: m.warehouseId, branchId: m.branchId, batchId, serialNos: m.serialNos ?? [],
        type: m.type, qtyMilli: m.qtyMilli, unitCostMinor: unitCost, valueMinor: m.valueMinor != null ? Math.sign(m.qtyMilli) * Math.abs(m.valueMinor) : Math.round((unitCost * m.qtyMilli) / 1000),
        balanceAfterMilli: bal.qtyMilli, refKind: m.ref?.kind, refId: m.ref?.id, refNumber: m.ref?.number, reason: m.reason, userId: ctx.userId,
      },
    });
    return bal;
  });
}

const fmtQty = (milli: number) => (milli % 1000 === 0 ? String(milli / 1000) : (milli / 1000).toFixed(3));

/** Total on-hand quantity of a product across the organisation (or one warehouse). */
export async function onHand(_ctx: Ctx, productId: string, warehouseId?: string) {
  const r = await db().stockBalance.aggregate({ where: { productId, ...(warehouseId ? { warehouseId } : {}) }, _sum: { qtyMilli: true } });
  return Number(r._sum.qtyMilli ?? 0);
}

/**
 * All the business owns of an item: on every shelf, and on its way between two of them. Goods on a transfer have left one place and not
 * reached the other, but they are still in the books, so they count in the average. One statement, so a transfer sent or received
 * at the same moment is seen once.
 */
async function owned(productId: string): Promise<number> {
  const org = requireTenant().organizationId;
  const [r] = await rawQuery<{ qty: bigint }>(Prisma.sql`
    SELECT (COALESCE((SELECT SUM("qtyMilli") FROM stock_balances WHERE "organizationId" = ${org}::uuid AND "productId" = ${productId}::uuid), 0)
      + COALESCE((SELECT SUM(l."qtyMilli") FROM stock_transfer_lines l JOIN stock_transfers t ON t.id = l."transferId" AND t."organizationId" = l."organizationId"
          WHERE l."organizationId" = ${org}::uuid AND l."productId" = ${productId}::uuid AND t.status = 'in_transit'), 0))::bigint AS qty`);
  return Number(r?.qty ?? 0);
}
/** Locks the item, so that two changes of its average happen in turn, not over each other. */
const lockCost = async (productId: string) => (await rawQuery<{ avgCostMinor: bigint; avgCostMilli: bigint | null }>(Prisma.sql`
  SELECT "avgCostMinor", "avgCostMilli" FROM products WHERE "organizationId" = ${requireTenant().organizationId}::uuid AND id = ${productId}::uuid FOR UPDATE`))[0];

/**
 * Updates weighted average cost before a receipt of `qtyMilli` at `unitCostMinor` is applied. Call it for every
 * receipt that carries a cost, including a zero cost (harvested produce): skipping a zero-cost receipt leaves the
 * average too high, so later sales are costed above what the stock is worth and its value goes negative.
 * `purchasePrice: false` for receipts that are not purchases (harvests), so they do not overwrite the last price paid.
 */
export async function updateAverageCost(_ctx: Ctx, productId: string, qtyMilli: number, unitCostMinor: number, o: { purchasePrice?: boolean; /** What was paid for the quantity, more exact than the unit cost. */ valueMinor?: number } = {}) {
  await inTransaction(async (tx) => {
    const product = await lockCost(productId);
    if (!product) return;
    const avg = averageAfter(product, await owned(productId), qtyMilli, o.valueMinor ?? Math.round((qtyMilli * unitCostMinor) / 1000));
    await tx.product.update({ where: { id: productId }, data: { ...avg, ...(o.purchasePrice === false ? {} : { purchasePriceMinor: unitCostMinor }) } });
  });
}

/**
 * Takes goods out at what they were bought for, not at the average: a return to the supplier, a cancelled receipt. The average of the rest
 * follows, so that stock and books stay equal. Call before the goods leave stock. Returns the value that leaves with them, which is
 * another one in two cases: the last pieces take all that is left, and goods worth less than that by now leave at their average.
 */
export async function takeOutAtCost(productId: string, qtyMilli: number, valueMinor: number): Promise<number> {
  return inTransaction(async (tx) => {
    const product = await lockCost(productId);
    if (!product) return valueMinor;
    const held = await owned(productId);
    const worth = costOf(product, held);
    if (held <= qtyMilli) return worth;
    if (valueMinor > worth) return costOf(product, qtyMilli);
    await tx.product.update({ where: { id: productId }, data: averageAfter(product, held, -qtyMilli, -valueMinor)! });
    return valueMinor;
  });
}

/** Finds or creates a batch row for a receipt. */
export async function upsertBatch(_ctx: Ctx, productId: string, b: { batchNo: string; expiryDate?: Date | null; mfgDate?: Date | null; packedDate?: Date | null; bestBeforeDate?: Date | null; supplierId?: string; mrpMinor?: number; costMinor?: number }) {
  const batchNo = b.batchNo.trim().toUpperCase();
  const set = { ...(b.mrpMinor != null ? { mrpMinor: b.mrpMinor } : {}), ...(b.costMinor != null ? { costMinor: b.costMinor } : {}) };
  const where = { organizationId_productId_batchNo: { organizationId: requireTenant().organizationId, productId, batchNo } };
  // Dates that were left out the first time are filled in. Dates that are there stay: they are what is printed on the goods already in stock.
  const known = await db().batch.findUnique({ where, select: { expiryDate: true, mfgDate: true, packedDate: true, bestBeforeDate: true, supplierId: true } });
  const dates = { expiryDate: b.expiryDate ?? null, mfgDate: b.mfgDate ?? null, packedDate: b.packedDate ?? null, bestBeforeDate: b.bestBeforeDate ?? null, supplierId: b.supplierId ?? null };
  const missing = known ? Object.fromEntries(Object.entries(dates).filter(([k, v]) => v && !known[k as keyof typeof known])) : {};
  return db().batch.upsert({
    where,
    update: { ...set, ...missing },
    create: { productId, batchNo, ...dates, ...set },
  });
}

const startOfToday = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
};
/** Whole days until a date on the pack: 0 on that day itself, when it may still be sold, and below 0 from the day after. */
export const daysUntil = (date: Date) => Math.floor((date.getTime() - startOfToday().getTime()) / 86_400_000);

/**
 * First-expiry-first-out allocation for batch-tracked items. Expired batches are never sold.
 * When `batchId` is given, only that batch is used.
 */
export async function allocateBatches(_ctx: Ctx, productId: string, warehouseId: string, qtyMilli: number, opts: { batchId?: string; productName?: string } = {}) {
  const balances = await db().stockBalance.findMany({ where: { productId, warehouseId, batchId: opts.batchId ?? { not: null }, qtyMilli: { gt: 0 } } });
  const batches = await db().batch.findMany({ where: { id: { in: balances.map((b) => b.batchId!).filter(Boolean) } } });
  const byId = new Map(batches.map((b) => [b.id, b]));
  const today = startOfToday();
  const back = opts.batchId ? byId.get(opts.batchId) : undefined;
  if (back && back.status !== 'active') throw keptBack({ ...back, status: back.status });
  const held = balances.length ? await heldByBatch(productId, warehouseId) : new Map<string, number>();
  // First to expire goes first. This is our suggestion for the shelf, not a rule of law; the same stock always gives the same choice.
  const until = (b: (typeof batches)[number]) => (b.expiryDate ?? b.bestBeforeDate)?.getTime() ?? Infinity;
  const usable = balances
    .map((bal) => ({ bal: { ...bal, qtyMilli: bal.qtyMilli - (held.get(bal.batchId!) ?? 0) }, batch: byId.get(bal.batchId!)! }))
    .filter((x) => x.batch && x.batch.status === 'active' && x.bal.qtyMilli > 0 && !(x.batch.expiryDate && x.batch.expiryDate < today))
    .sort((a, b) => { const [x, y] = [until(a.batch), until(b.batch)]; return x === y ? (a.batch.id < b.batch.id ? -1 : 1) : x - y; });
  if (back?.expiryDate && back.expiryDate < today) throw new AppError('INVALID_STATE', `Batch ${back.batchNo} has expired and cannot be sold`);
  const out: { batchId: string; batchNo: string; expiryDate?: Date | null; mrpMinor: number | null; qtyMilli: number }[] = [];
  let left = qtyMilli;
  for (const { bal, batch } of usable) {
    if (left <= 0) break;
    const take = Math.min(left, bal.qtyMilli);
    out.push({ batchId: batch.id, batchNo: batch.batchNo, expiryDate: batch.expiryDate, mrpMinor: batch.mrpMinor, qtyMilli: take });
    left -= take;
  }
  if (left > 0) {
    const have = qtyMilli - left;
    throw new AppError('INSUFFICIENT_STOCK', `Not enough unexpired stock of ${opts.productName ?? 'item'}: ${fmtQty(have)} available, ${fmtQty(qtyMilli)} needed`, { productId, availableMilli: have });
  }
  return out;
}

/** Marks serials sold (they must be in stock at the warehouse) and returns their cost. */
export async function sellSerials(_ctx: Ctx, productId: string, warehouseId: string, serialNos: string[], sale: { invoiceId: string; number: string; customerName?: string; customerPhone?: string }, warrantyMonths?: number | null) {
  const clean = [...new Set(serialNos.map((s) => s.trim().toUpperCase()).filter(Boolean))];
  if (clean.length !== serialNos.length) throw new AppError('VALIDATION_FAILED', 'Serial numbers must be unique');
  const until = warrantyMonths ? new Date(new Date().setMonth(new Date().getMonth() + warrantyMonths)) : undefined;
  for (const sn of clean) {
    const r = await db().serial.updateMany({
      where: { productId, serialNo: sn, status: 'in_stock', warehouseId },
      data: { status: 'sold', sale: { ...sale, date: new Date().toISOString() }, ...(until ? { warrantyUntil: until } : {}) },
    });
    if (r.count !== 1) throw new AppError('INVALID_STATE', `Serial ${sn} is not in stock at this location`);
  }
  return clean;
}

export async function receiveSerials(_ctx: Ctx, productId: string, warehouseId: string, serialNos: string[], costMinor: number, purchase?: { receiptId: string; number: string; supplierName?: string }) {
  const clean = [...new Set(serialNos.map((s) => s.trim().toUpperCase()).filter(Boolean))];
  if (clean.length !== serialNos.length) throw new AppError('VALIDATION_FAILED', 'Serial numbers must be unique');
  for (const sn of clean) {
    const existing = await db().serial.findFirst({ where: { productId, serialNo: sn } });
    if (existing && existing.status === 'in_stock') throw new AppError('CONFLICT', `Serial ${sn} is already in stock`);
    if (existing && existing.status === 'in_transit') throw new AppError('CONFLICT', `Serial ${sn} is on a stock transfer; receive or cancel the transfer first`);
    if (existing) {
      // Conditional on the status just read, so a concurrent receipt of the same serial cannot both win.
      const r = await db().serial.updateMany({ where: { id: existing.id, status: existing.status }, data: { status: 'in_stock', warehouseId, costMinor, sale: Prisma.DbNull } });
      if (r.count !== 1) throw new AppError('CONFLICT', `Serial ${sn} changed while saving; try again`);
    } else {
      await db().serial.create({ data: { productId, serialNo: sn, warehouseId, costMinor, status: 'in_stock', ...(purchase ? { purchase: { ...purchase, date: new Date().toISOString() } } : {}) } });
    }
  }
  return clean;
}

/** Upper-cases and de-duplicates serial numbers; refuses repeats. */
export function cleanSerials(serialNos: string[]) {
  const clean = [...new Set(serialNos.map((s) => s.trim().toUpperCase()).filter(Boolean))];
  if (clean.length !== serialNos.length) throw new AppError('VALIDATION_FAILED', 'Serial numbers must be unique and not blank');
  return clean;
}

type SerialStatus = 'in_stock' | 'sold' | 'returned_to_supplier' | 'in_transit' | 'damaged' | 'written_off';

/**
 * Moves specific serials from one state/location to another, all or nothing. Every serial must
 * currently match `from`; otherwise the whole operation is refused naming the first one that does not.
 */
export async function shiftSerials(
  _ctx: Ctx, productId: string, serialNos: string[],
  from: { status: string | string[]; warehouseId?: string | null },
  to: { status: string; warehouseId?: string | null; movedBy?: { kind: string; id: string; number: string; reason?: string } | null },
  label: string,
) {
  const statuses = (Array.isArray(from.status) ? from.status : [from.status]) as SerialStatus[];
  const where: Prisma.SerialWhereInput = { productId, serialNo: { in: serialNos }, status: { in: statuses } };
  if (from.warehouseId) where.warehouseId = from.warehouseId;
  const found = await db().serial.findMany({ where, select: { id: true, serialNo: true } });
  if (found.length !== serialNos.length) {
    const have = new Set(found.map((f) => f.serialNo));
    const missing = serialNos.find((s) => !have.has(s));
    throw new AppError('INVALID_STATE', `Serial ${missing} is not ${label}`, { serialNo: missing });
  }
  const data: Prisma.SerialUncheckedUpdateManyInput = { status: to.status as SerialStatus };
  if (to.warehouseId !== undefined) data.warehouseId = to.warehouseId;
  if (to.movedBy) data.movedBy = { ...to.movedBy, date: new Date().toISOString() };
  else if (to.movedBy === null) data.movedBy = Prisma.DbNull;
  const r = await db().serial.updateMany({ where: { ...where, id: { in: found.map((f) => f.id) } }, data });
  if (r.count !== serialNos.length) throw new AppError('CONFLICT', 'Serial numbers changed while saving; try again');
}

/** A stock movement in the API shape: the source document nested as `ref: { kind, id, number }`. */
export function movementOut<T extends { refKind: string | null; refId: string | null; refNumber: string | null }>(m: T) {
  const { refKind, refId, refNumber, ...rest } = m;
  return { ...rest, ref: refKind ? { kind: refKind, id: refId ?? undefined, number: refNumber ?? undefined } : null };
}
