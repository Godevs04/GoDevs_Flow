/**
 * Sales orders of a wholesaler. The order fixes what was agreed and keeps free stock for the customer. Goods leave only through
 * an ordinary bill, made here for what is delivered, so stock, tax, credit limit and accounts follow the same rules as any sale.
 */
import { calculateDocument, stateCodeOf, wholeQtyError } from '@godevsflow/shared/billing';
import { db, inTransaction, Prisma, rawQuery } from '../../db/client';
import type { Ctx } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { newId } from '../../lib/ids';
import { nextNumber } from '../../lib/sequence';
import { requireTenant } from '../../lib/tenant-context';
import { endHolds, freeStock, reserve } from '../inventory/reservations.service';
import { priceLines } from './pricing.service';
import { branchContext, createSale, type SaleInput } from './sales.service';

export interface OrderLineInput { productId: string; qtyMilli: number; unitPriceMinor?: number; discountRate?: number }
export interface OrderInput { branchId: string; warehouseId?: string; customerId: string; customerRef?: string; promisedAt?: string; note?: string; lines: OrderLineInput[]; idempotencyKey?: string }
export const ORDER_INCLUDE = { lines: { orderBy: { lineNo: 'asc' } } } as const satisfies Prisma.SalesOrderInclude;
const OPEN = ['confirmed', 'part_fulfilled'] as const;

export const loadOrder = async (id: string) => (await db().salesOrder.findUnique({ where: { id }, include: ORDER_INCLUDE }))!;
type Order = Awaited<ReturnType<typeof loadOrder>>;
/** Deliveries, changes and cancelling of one order queue on its row. */
async function lockOrder(id: string) {
  await rawQuery(Prisma.sql`SELECT id FROM sales_orders WHERE "organizationId" = ${requireTenant().organizationId}::uuid AND id = ${id}::uuid FOR UPDATE`);
  const o = await loadOrder(id);
  if (!o) throw notFound('Sales order');
  return o;
}

/** Prices an order the way the bill will be priced: agreed prices first, then the wholesale price. */
export async function priceOrder(ctx: Ctx, input: OrderInput) {
  const { branch, warehouse, sellerState } = await branchContext(ctx, input.branchId, input.warehouseId);
  const customer = await db().customer.findFirst({ where: { id: input.customerId, archivedAt: null }, include: { priceList: { select: { name: true, minOrderQtyMilli: true } } } });
  if (!customer) throw notFound('Customer');
  const seen = new Set<string>();
  for (const [i, l] of input.lines.entries()) {
    if (seen.has(l.productId)) throw new AppError('VALIDATION_FAILED', 'An item is on the order twice. Put the whole quantity on one line.', { fields: { [`lines.${i}.productId`]: 'Twice' } });
    seen.add(l.productId);
  }
  const { lines } = await priceLines(ctx, { branchId: branch.id, lines: input.lines, customer }, { checkPrices: true, batches: 'later' });
  const buyerState = customer.stateCode ?? stateCodeOf(customer.gstin ?? undefined);
  const calc = calculateDocument(lines.map((l) => l.calc), { interState: Boolean(buyerState && sellerState && buyerState !== sellerState), roundToRupee: ctx.settings.roundToRupee });
  if (calc.subtotalMinor > 0 && calc.discountMinor * 10_000 > calc.subtotalMinor * ctx.settings.cashierDiscountLimitRate && !ctx.can('pos.discount.approve')) throw new AppError('FORBIDDEN', `Discounts above ${ctx.settings.cashierDiscountLimitRate / 100}% need a manager`, { permission: 'pos.discount.approve' });
  const units = lines.reduce((a, l) => a + l.qtyMilli, 0);
  const minimum = customer.priceList?.minOrderQtyMilli ?? null;
  return {
    branch, warehouse, customer, units, belowMinimum: minimum && units < minimum ? { minimumMilli: minimum, list: customer.priceList!.name } : null,
    head: { subtotalMinor: calc.subtotalMinor, discountMinor: calc.discountMinor, taxableMinor: calc.taxableMinor, taxMinor: calc.taxMinor, totalMinor: calc.totalMinor },
    lines: lines.map((l, i) => {
      const p = l.p!;
      const whole = wholeQtyError(p, l.qtyMilli);
      if (whole) throw new AppError('VALIDATION_FAILED', whole, { fields: { [`lines.${i}.qtyMilli`]: 'Whole number' } });
      return { lineNo: i + 1, productId: p.id, name: p.name, sku: p.sku, unit: p.unit, qtyMilli: l.qtyMilli, unitPriceMinor: l.unitPriceMinor, discountRate: input.lines[i]!.discountRate ?? 0, taxRate: l.calc.taxRate, totalMinor: calc.lines[i]!.totalMinor };
    }),
  };
}
const headOf = (input: OrderInput, x: Awaited<ReturnType<typeof priceOrder>>) => ({
  branchId: x.branch.id, warehouseId: x.warehouse.id, customerId: x.customer.id, customerName: x.customer.name, customerPhone: x.customer.phone,
  customerRef: input.customerRef ?? null, promisedAt: input.promisedAt ? new Date(input.promisedAt) : null, note: input.note ?? null, ...x.head,
});

export async function createOrder(ctx: Ctx, input: OrderInput) {
  return inTransaction(async (tx) => {
    const x = await priceOrder(ctx, input);
    const id = newId();
    const number = await nextNumber('SO', { scope: x.branch.code, fyStartMonth: ctx.settings.fyStartMonth });
    await tx.salesOrder.create({ data: { id, number, ...headOf(input, x), idempotencyKey: input.idempotencyKey, createdBy: ctx.userId, createdByName: ctx.userName, lines: { create: x.lines } } });
    return loadOrder(id);
  });
}
export async function editOrder(ctx: Ctx, id: string, input: OrderInput) {
  return inTransaction(async (tx) => {
    const o = await lockOrder(id);
    if (o.status !== 'draft') throw new AppError('INVALID_STATE', 'A confirmed order cannot be changed. Close or cancel it, and make another.');
    const x = await priceOrder(ctx, { ...input, branchId: o.branchId });
    await tx.salesOrderLine.deleteMany({ where: { orderId: id } });
    await tx.salesOrderLine.createMany({ data: x.lines.map((l) => ({ ...l, orderId: id })) });
    await tx.salesOrder.update({ where: { id }, data: headOf(input, x) });
    return loadOrder(id);
  });
}

/** Keeps what is free now for what is still to come. Returns how much each line has. Call with the order locked. */
async function keepStock(ctx: Ctx, o: Order) {
  const free = await freeStock(ctx, o.warehouseId, o.lines.map((l) => l.productId));
  for (const l of o.lines) {
    const want = l.qtyMilli - l.fulfilledQtyMilli - l.heldQtyMilli;
    const take = Math.min(want, Math.max(0, free.get(l.productId)?.free ?? 0));
    if (take <= 0) continue;
    await reserve(ctx, { kind: 'sales_order', holderId: o.id, label: o.number, warehouseId: o.warehouseId, productId: l.productId, qtyMilli: take, productName: l.name });
    await db().salesOrderLine.update({ where: { id: l.id }, data: { heldQtyMilli: { increment: take } } });
  }
}
async function letStockGo(ctx: Ctx, o: Order) {
  await endHolds(ctx, o.id, 'released');
  await db().salesOrderLine.updateMany({ where: { orderId: o.id }, data: { heldQtyMilli: 0 } });
}

export async function confirmOrder(ctx: Ctx, id: string) {
  return inTransaction(async (tx) => {
    const o = await lockOrder(id);
    if (o.status !== 'draft') throw new AppError('INVALID_STATE', 'This order is already confirmed');
    const list = await tx.customer.findUnique({ where: { id: o.customerId }, select: { priceList: { select: { name: true, minOrderQtyMilli: true } } } });
    const minimum = list?.priceList?.minOrderQtyMilli ?? 0;
    const units = o.lines.reduce((a, l) => a + l.qtyMilli, 0);
    if (units < minimum && !ctx.can('wholesale.order.approve')) throw new AppError('FORBIDDEN', `${list!.priceList!.name} asks for at least ${minimum / 1000} units; this order has ${units / 1000}. Somebody who may approve orders can confirm it.`, { permission: 'wholesale.order.approve' });
    await tx.salesOrder.update({ where: { id }, data: { status: 'confirmed', confirmedAt: new Date() } });
    await keepStock(ctx, o);
    return loadOrder(id);
  });
}

/** Stock that came in since goes to the order, first asked first served. */
export async function holdMore(ctx: Ctx, id: string) {
  return inTransaction(async () => {
    const o = await lockOrder(id);
    if (!OPEN.includes(o.status as 'confirmed')) throw new AppError('INVALID_STATE', 'Only an open order can keep stock');
    await keepStock(ctx, o);
    return loadOrder(id);
  });
}

export interface DeliveryInput { lines: { index: number; qtyMilli: number; batchId?: string; serialNos?: string[] }[]; payments: SaleInput['payments']; notes?: string; idempotencyKey?: string }
/** Delivers all or part of an order: one bill, at the prices agreed on the order. The rest stays open. */
export async function deliverOrder(ctx: Ctx, id: string, input: DeliveryInput) {
  return inTransaction(async (tx) => {
    const o = await lockOrder(id);
    if (!OPEN.includes(o.status as 'confirmed')) throw new AppError('INVALID_STATE', o.status === 'draft' ? 'Confirm the order first' : 'This order is finished');
    const now = new Map<number, number>();
    for (const l of input.lines) now.set(l.index, (now.get(l.index) ?? 0) + l.qtyMilli);
    for (const [index, qty] of now) {
      const l = o.lines[index];
      if (!l) throw new AppError('VALIDATION_FAILED', `Line ${index + 1} does not exist`);
      const left = l.qtyMilli - l.fulfilledQtyMilli;
      if (qty > left) throw new AppError('VALIDATION_FAILED', `Only ${left / 1000} of ${l.name} is still to be delivered`, { fields: { [`lines.${index}.qtyMilli`]: 'More than ordered' } });
      // The units kept for this order are the ones going out; what is left over is kept again below.
      while (await endHolds(ctx, o.id, 'consumed', { productId: l.productId }));
      await tx.salesOrderLine.update({ where: { id: l.id }, data: { fulfilledQtyMilli: { increment: qty }, heldQtyMilli: 0 } });
    }
    // The discount was allowed when the order was taken.
    const agreed: Ctx = { ...ctx, can: (p) => p === 'pos.discount.approve' || ctx.can(p) };
    const sale = await createSale(agreed, {
      branchId: o.branchId, warehouseId: o.warehouseId, customerId: o.customerId, trustedPrices: true, applyAdvance: true,
      lines: input.lines.map((x) => { const l = o.lines[x.index]!; return { productId: l.productId, qtyMilli: x.qtyMilli, unitPriceMinor: l.unitPriceMinor, discountRate: l.discountRate || undefined, batchId: x.batchId, serialNos: x.serialNos }; }),
      payments: input.payments, notes: [`Order ${o.number}`, o.customerRef ? `your reference ${o.customerRef}` : '', input.notes ?? ''].filter(Boolean).join(', '), source: { kind: 'sales_order', id: o.id, number: o.number }, idempotencyKey: input.idempotencyKey,
    });
    const after = await loadOrder(id);
    const done = after.lines.every((l) => l.fulfilledQtyMilli >= l.qtyMilli);
    await tx.salesOrder.update({ where: { id }, data: { status: done ? 'fulfilled' : 'part_fulfilled' } });
    if (!done) await keepStock(ctx, after);
    return { order: await loadOrder(id), sale };
  });
}

/** Ends an order: cancelled when nothing went out, closed when the rest will not be delivered. The stock kept for it is free again. */
export async function endOrder(ctx: Ctx, id: string, reason: string) {
  return inTransaction(async (tx) => {
    const o = await lockOrder(id);
    if (!['draft', ...OPEN].includes(o.status)) throw new AppError('INVALID_STATE', 'This order is already finished');
    await letStockGo(ctx, o);
    await tx.salesOrder.update({ where: { id }, data: { status: o.lines.some((l) => l.fulfilledQtyMilli > 0) ? 'closed' : 'cancelled', closedReason: reason } });
    return loadOrder(id);
  });
}

/** A delivery's bill was voided: the goods are to be delivered again. Called by voidSale in its transaction. */
export async function undoOrderBill(invoiceId: string) {
  const inv = await db().salesInvoice.findUnique({ where: { id: invoiceId }, select: { sourceId: true, lines: { select: { productId: true, qtyMilli: true } } } });
  if (!inv?.sourceId) return;
  const o = await lockOrder(inv.sourceId);
  for (const l of o.lines) {
    const back = Math.min(l.fulfilledQtyMilli, inv.lines.filter((x) => x.productId === l.productId).reduce((a, x) => a + x.qtyMilli, 0));
    if (back > 0) await db().salesOrderLine.update({ where: { id: l.id }, data: { fulfilledQtyMilli: { decrement: back } } });
  }
  if (o.status === 'closed') return;
  const after = await loadOrder(o.id);
  await db().salesOrder.update({ where: { id: o.id }, data: { status: after.lines.some((l) => l.fulfilledQtyMilli > 0) ? 'part_fulfilled' : 'confirmed' } });
}
