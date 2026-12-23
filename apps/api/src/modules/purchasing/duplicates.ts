/**
 * One delivery is posted once, whoever enters it. The Idempotency-Key covers one request sent again; this covers two
 * people, or two phones, entering the same goods. The caller holds the supplier's lock, so of two receipts saved at
 * the same moment the second always sees the first.
 */
import { billKey, billYear } from '@godevsflow/shared/billing';
import { Prisma, db, rawQuery } from '../../db/client';
import type { Ctx } from '../../lib/context';
import { AppError } from '../../lib/errors';
import { requireTenant } from '../../lib/tenant-context';

const HOUR = 3_600_000;
/** How long a receipt without a bill number is compared with others by its goods. */
const SAME_GOODS_MS = 48 * HOUR;
const SAME_ORDER_MS = 24 * HOUR;
/** The dates typed for one bill can fall in two financial years: around 1 April, or by a slip. A bill entered this recently counts whatever its year. */
const RECENT_BILL_MS = 60 * 24 * HOUR;

/** What a person says when goods that look already entered are another delivery. It covers only the receipts it names. */
export interface SeparateFrom { receiptIds: string[]; reason: string }
export interface Delivery {
  supplierId: string;
  /** Other entries that may be the same supplier: a farmer typed again by name. Only their goods are compared. */
  alikeSupplierIds?: string[];
  branchId: string; purchaseOrderId?: string; billNo?: string; billDate?: Date;
  lines: { productId: string; qtyMilli: number; freeQtyMilli?: number | null }[];
}
type Why = 'same_bill' | 'same_goods' | 'same_order';

/** Receipts from one supplier are decided one at a time until this transaction ends. */
export const lockSupplierReceipts = (supplierId: string) =>
  rawQuery(Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`receipts:${requireTenant().organizationId}:${supplierId}`}, 0))::text`);

const goods = (lines: Delivery['lines']) => {
  const m = new Map<string, number>();
  for (const l of lines) m.set(l.productId, (m.get(l.productId) ?? 0) + l.qtyMilli + (l.freeQtyMilli ?? 0));
  return m;
};
const sameGoods = (a: Map<string, number>, b: Map<string, number>) => a.size === b.size && [...a].every(([id, q]) => b.get(id) === q);

async function lookAlikes(d: Delivery, key: string | null, year: number): Promise<Map<string, Why>> {
  const now = Date.now();
  const live = { kind: 'receipt', status: 'posted' } as const;
  const found = new Map<string, Why>();
  if (key) {
    const bills = await db().purchaseReceipt.findMany({
      where: { ...live, supplierId: d.supplierId, billKey: key, OR: [{ billYear: year }, { date: { gte: new Date(now - RECENT_BILL_MS) } }] },
      select: { id: true },
    });
    for (const r of bills) found.set(r.id, 'same_bill');
  }
  // Two different bill numbers are two deliveries. Without one of them, the goods themselves are compared.
  const recent = await db().purchaseReceipt.findMany({
    where: { ...live, supplierId: { in: [d.supplierId, ...(d.alikeSupplierIds ?? [])] }, branchId: d.branchId, date: { gte: new Date(now - SAME_GOODS_MS) }, ...(key ? { billKey: null } : {}) },
    select: { id: true, date: true, purchaseOrderId: true, lines: { select: { productId: true, qtyMilli: true, freeQtyMilli: true } } },
  });
  const mine = goods(d.lines);
  for (const r of recent) {
    const theirs = goods(r.lines);
    if (sameGoods(mine, theirs)) found.set(r.id, 'same_goods');
    else if (d.purchaseOrderId && r.purchaseOrderId === d.purchaseOrderId && r.date.getTime() >= now - SAME_ORDER_MS && [...mine.keys()].some((id) => theirs.has(id))) found.set(r.id, 'same_order');
  }
  return found;
}

async function describe(ctx: Ctx, found: Map<string, Why>) {
  const rows = await db().purchaseReceipt.findMany({
    where: { id: { in: [...found.keys()] } }, orderBy: [{ date: 'desc' }, { id: 'desc' }],
    select: { id: true, number: true, date: true, supplierInvoiceNo: true, totalMinor: true, branchId: true, createdBy: true },
  });
  const users = new Map((await db().user.findMany({ where: { id: { in: rows.flatMap((r) => r.createdBy ?? []) } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  return rows.map(({ branchId, createdBy, ...r }) => {
    const why = found.get(r.id)!;
    // A receipt of a branch this person cannot open is mentioned, not shown.
    if (!ctx.seesBranch(branchId) || !ctx.can('purchasing.receipt.view')) return { id: r.id, why, hidden: true as const };
    return { ...r, why, by: createdBy ? users.get(createdBy) : undefined };
  });
}

/**
 * Refuses goods that look already entered, unless the person named those receipts as separate deliveries.
 * Returns what identifies the bill on the new receipt; prisma/constraints/purchasing.sql keeps it unique.
 */
export async function assertNewDelivery(ctx: Ctx, d: Delivery, separate?: SeparateFrom) {
  const key = billKey(d.billNo);
  const year = billYear(d.billDate ?? new Date());
  const found = await lookAlikes(d, key, year);
  for (const id of separate?.receiptIds ?? []) found.delete(id);
  if (found.size) {
    const duplicates = await describe(ctx, found);
    const first = duplicates[0]!;
    throw new AppError('POSSIBLE_DUPLICATE', `${'number' in first ? first.number : 'A receipt in another branch'} looks like the same delivery, so nothing was saved. If these are other goods, say so and why.`, { duplicates });
  }
  if (!key) return { billKey: null, billYear: null, billPart: 1 };
  const last = await db().purchaseReceipt.aggregate({ where: { kind: 'receipt', supplierId: d.supplierId, billKey: key, billYear: year }, _max: { billPart: true } });
  return { billKey: key, billYear: year, billPart: (last._max.billPart ?? 0) + 1 };
}
