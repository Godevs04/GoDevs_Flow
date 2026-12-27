/**
 * Stock reservations shared by every pack that holds stock before it is invoiced (online orders once
 * confirmed, parts issued to an open workshop job).
 *
 *  - `ReservedStock` keeps the running total per item and stock location; `StockReservation` keeps
 *    one row per hold so it can be consumed or released exactly once.
 *  - Reserving refuses when on hand would drop below the reserved total.
 *  - Every guarded stock decrement (sales, transfers out, production issues, purchase returns) checks
 *    the reserved total in `moveStock`, so the counter, POS or any other sale cannot sell held units.
 *  - The holder consumes its reservation in the same transaction as the invoice that deducts the
 *    stock (the reservation ends first, then the sale moves the stock), or releases it on cancel.
 *
 * Locking order (both paths): stock_balances rows first, then the reserved_stock counter. A sale
 * holds its balance row lock from the decrement; `reserve` locks the same rows FOR UPDATE before
 * touching the counter, so the two serialise and each sees the other's committed result.
 */
import { db, inTransaction, Prisma, rawQuery } from '../../db/client';
import type { Ctx } from '../../lib/context';
import { AppError } from '../../lib/errors';
import { newId } from '../../lib/ids';
import { requireTenant } from '../../lib/tenant-context';

export type HolderKind = 'online_order' | 'job_card' | 'sales_order' | 'quality_hold';

const fmtQty = (milli: number) => (milli % 1000 === 0 ? String(milli / 1000) : (milli / 1000).toFixed(3));

/** On hand, reserved and free (milli-units) per item at one stock location. */
export async function freeStock(_ctx: unknown, warehouseId: string, productIds: string[]) {
  const [onHand, reserved] = await Promise.all([
    db().stockBalance.groupBy({ by: ['productId'], where: { warehouseId, productId: { in: productIds } }, _sum: { qtyMilli: true } }),
    db().reservedStock.findMany({ where: { warehouseId, productId: { in: productIds } }, select: { productId: true, qtyMilli: true } }),
  ]);
  const out = new Map<string, { onHand: number; reserved: number; free: number }>();
  for (const id of productIds) out.set(id, { onHand: 0, reserved: 0, free: 0 });
  for (const r of onHand) out.get(r.productId)!.onHand = Number(r._sum.qtyMilli ?? 0);
  for (const r of reserved) {
    const e = out.get(r.productId);
    if (e) e.reserved = r.qtyMilli;
  }
  for (const v of out.values()) v.free = v.onHand - v.reserved;
  return out;
}

/** Reserved quantity per item at one stock location (items with nothing reserved are absent). */
export async function reservedAt(_ctx: unknown, warehouseIds: string[], productIds?: string[]) {
  return db().reservedStock.findMany({
    where: { warehouseId: { in: warehouseIds }, qtyMilli: { gt: 0 }, ...(productIds ? { productId: { in: productIds } } : {}) },
    select: { id: true, productId: true, warehouseId: true, qtyMilli: true },
  });
}

/** Units of single batches that are held, per batch, at one stock location. */
export async function heldByBatch(productId: string, warehouseId: string, batchId?: string) {
  const rows = await db().stockReservation.groupBy({ by: ['batchId'], where: { productId, warehouseId, status: 'active', batchId: batchId ?? { not: null } }, _sum: { qtyMilli: true } });
  return new Map(rows.map((r) => [r.batchId!, Number(r._sum.qtyMilli ?? 0)]));
}

/** Sum of the item's balance rows at the location, locking them until the transaction ends. */
async function lockedOnHand(orgId: string, productId: string, warehouseId: string, batchId?: string | null) {
  const rows = await rawQuery<{ qtyMilli: bigint; batchId: string | null }>(Prisma.sql`
    SELECT "qtyMilli", "batchId" FROM stock_balances
    WHERE "organizationId" = ${orgId}::uuid AND "productId" = ${productId}::uuid AND "warehouseId" = ${warehouseId}::uuid
    FOR UPDATE`);
  return { all: rows.reduce((a, r) => a + Number(r.qtyMilli), 0), ofBatch: rows.filter((r) => r.batchId === batchId).reduce((a, r) => a + Number(r.qtyMilli), 0) };
}

/**
 * Holds `qtyMilli` of an item for a holder. Fails (and the caller's transaction aborts) when the
 * location does not have that much free stock. Items that are services or not stocked are ignored.
 */
export async function reserve(_ctx: Ctx, h: { kind: HolderKind; holderId: string; label?: string; warehouseId: string; productId: string; qtyMilli: number; productName?: string; /** Holds units of this batch only. */ batchId?: string | null }) {
  if (!Number.isSafeInteger(h.qtyMilli) || h.qtyMilli <= 0) throw new AppError('VALIDATION_FAILED', 'Quantity must be more than zero');
  const orgId = requireTenant().organizationId;
  return inTransaction(async (tx) => {
    const p = await tx.product.findUnique({ where: { id: h.productId }, select: { kind: true, trackInventory: true, name: true } });
    if (!p || p.kind === 'service' || !p.trackInventory) return null;
    const { all: onHand, ofBatch } = await lockedOnHand(orgId, h.productId, h.warehouseId, h.batchId);
    if (h.batchId) {
      const free = Math.max(0, ofBatch - ((await heldByBatch(h.productId, h.warehouseId, h.batchId)).get(h.batchId) ?? 0));
      if (free < h.qtyMilli) throw new AppError('INSUFFICIENT_STOCK', `Only ${fmtQty(free)} of this batch of ${h.productName ?? p.name} is free in stock`, { productId: h.productId, availableMilli: free });
    }
    const [counter] = await rawQuery<{ qtyMilli: bigint }>(Prisma.sql`
      INSERT INTO reserved_stock (id, "organizationId", "productId", "warehouseId", "qtyMilli", "updatedAt")
      VALUES (${newId()}::uuid, ${orgId}::uuid, ${h.productId}::uuid, ${h.warehouseId}::uuid, ${h.qtyMilli}, now())
      ON CONFLICT ("organizationId", "productId", "warehouseId") DO UPDATE SET "qtyMilli" = reserved_stock."qtyMilli" + EXCLUDED."qtyMilli", "updatedAt" = now()
      RETURNING "qtyMilli"`);
    const total = Number(counter!.qtyMilli);
    if (onHand < total) {
      const free = Math.max(0, onHand - (total - h.qtyMilli));
      throw new AppError('INSUFFICIENT_STOCK', `Only ${fmtQty(free)} of ${h.productName ?? p.name} is free in stock`, { productId: h.productId, availableMilli: free });
    }
    return tx.stockReservation.create({ data: { productId: h.productId, warehouseId: h.warehouseId, orderId: h.holderId, kind: h.kind, label: h.label, qtyMilli: h.qtyMilli, batchId: h.batchId ?? null } });
  });
}

/**
 * Ends active reservations of a holder: `consumed` when the invoice deducts the stock, `released`
 * on cancel or return. With `productId` (and optionally `qtyMilli`), ends only one matching hold.
 */
export async function endHolds(_ctx: Ctx, holderId: string, to: 'consumed' | 'released', only?: { productId: string; qtyMilli?: number }) {
  return inTransaction(async (tx) => {
    const where: Prisma.StockReservationWhereInput = { orderId: holderId, status: 'active' };
    if (only) Object.assign(where, { productId: only.productId, ...(only.qtyMilli ? { qtyMilli: only.qtyMilli } : {}) });
    const active = only ? [await tx.stockReservation.findFirst({ where, orderBy: { createdAt: 'asc' } })].filter((x) => x !== null) : await tx.stockReservation.findMany({ where });
    for (const r of active) {
      const done = await tx.stockReservation.updateMany({ where: { id: r.id, status: 'active' }, data: { status: to } });
      if (done.count !== 1) throw new AppError('CONFLICT', 'This record changed; reload');
      await tx.reservedStock.updateMany({ where: { productId: r.productId, warehouseId: r.warehouseId }, data: { qtyMilli: { decrement: r.qtyMilli } } });
    }
    return active.length;
  });
}

/** Stock movement types that sell or send stock away and therefore may not dip into reserved units. */
export const RESERVATION_GUARDED = new Set(['sale', 'transfer_out', 'purchase_return', 'production_issue', 'service_consumption']);

/**
 * Called by `moveStock` after a guarded decrement (which already holds the balance row lock): refuses
 * when what is left on hand at the location is less than what is reserved there. Writing the counter
 * row makes this serialise with a concurrent reservation of the same item.
 */
export async function assertNotReserved(_ctx: unknown, m: { productId: string; warehouseId: string; movedMilli: number; productName?: string; batchId?: string | null; batchLeftMilli?: number }) {
  const orgId = requireTenant().organizationId;
  const [counter] = await rawQuery<{ qtyMilli: bigint }>(Prisma.sql`
    UPDATE reserved_stock SET "touchedAt" = now()
    WHERE "organizationId" = ${orgId}::uuid AND "productId" = ${m.productId}::uuid AND "warehouseId" = ${m.warehouseId}::uuid AND "qtyMilli" > 0
    RETURNING "qtyMilli"`);
  if (!counter) return;
  if (m.batchId && m.batchLeftMilli !== undefined) {
    const held = (await heldByBatch(m.productId, m.warehouseId, m.batchId)).get(m.batchId) ?? 0;
    if (m.batchLeftMilli < held) {
      const free = Math.max(0, m.batchLeftMilli + m.movedMilli - held);
      throw new AppError('INSUFFICIENT_STOCK', `${fmtQty(held)} of this batch of ${m.productName ?? 'the item'} is in quarantine; only ${fmtQty(free)} is free`, { productId: m.productId, reservedMilli: held, availableMilli: free });
    }
  }
  const reserved = Number(counter.qtyMilli);
  const left = Number((await db().stockBalance.aggregate({ where: { productId: m.productId, warehouseId: m.warehouseId }, _sum: { qtyMilli: true } }))._sum.qtyMilli ?? 0);
  if (left >= reserved) return;
  const holds = await db().stockReservation.findMany({ where: { productId: m.productId, warehouseId: m.warehouseId, status: 'active' }, select: { label: true, kind: true }, take: 5 });
  const who = holds.map((h) => h.label ?? ({ job_card: 'a workshop job', online_order: 'an online order', sales_order: 'a sales order', quality_hold: 'a check' }[h.kind])).filter((v, i, a) => a.indexOf(v) === i).join(', ');
  const name = m.productName ?? (await db().product.findUnique({ where: { id: m.productId }, select: { name: true } }))?.name ?? 'item';
  const free = Math.max(0, left + m.movedMilli - reserved);
  throw new AppError('INSUFFICIENT_STOCK', `${fmtQty(reserved)} of ${name} is reserved${who ? ` for ${who}` : ''}; only ${fmtQty(free)} is free to sell or move`, { productId: m.productId, reservedMilli: reserved, availableMilli: free });
}
