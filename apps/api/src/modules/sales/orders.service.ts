/**
 * Sales orders of a wholesaler. The order fixes what was agreed and keeps free stock for the customer. Goods leave only through
 * an ordinary bill, made here for what is delivered, so stock, tax, credit limit and accounts follow the same rules as any sale.
 */
import { calculateDocument, stateCodeOf, wholeQtyError } from '@godevsflow/shared/billing';
import { db, inTransaction, Prisma, rawQuery } from '../../db/client';
import type { Ctx } from '../../lib/context';
import { assertMaySell, registration } from '../../lib/gst';
import { AppError, notFound } from '../../lib/errors';
import { creditTerms, hasAdvanced, listsFor } from '../crm/dealer-terms';
import { newId } from '../../lib/ids';
import { nextNumber } from '../../lib/sequence';
import { requireTenant } from '../../lib/tenant-context';
import { endHolds, freeStock, reserve } from '../inventory/reservations.service';
import { priceLines } from './pricing.service';
import { branchContext, createReturn, createSale, loadInvoice, lockCustomer, type ReturnInput, type SaleInput } from './sales.service';

export interface OrderLineInput { productId: string; qtyMilli: number; unitPriceMinor?: number; discountRate?: number; /** Only from a quotation: on the whole line. */ discountMinor?: number }
export interface OrderInput { branchId: string; warehouseId?: string; customerId: string; customerRef?: string; promisedAt?: string; note?: string; lines: OrderLineInput[]; idempotencyKey?: string }
/** The quotation an order is made from: its prices were agreed there and are not looked up again. */
export interface FromQuotation { id: string; number: string }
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

/** The smallest order the dealer's first price list asks for. */
async function smallestOrder(ctx: Ctx, c: Parameters<typeof listsFor>[1]) {
  const first = (await listsFor(ctx, c))[0];
  return first?.minOrderQtyMilli ? { minimumMilli: first.minOrderQtyMilli, list: first.name } : null;
}

/** What a dealer owes and has on order that is not billed yet, against the credit limit. Limit 0: goods are paid for when they go out. */
export async function dealerCredit(ctx: Ctx, customerId: string, without?: string) {
  const c = await db().customer.findUnique({ where: { id: customerId }, select: { balanceMinor: true, creditLimitMinor: true, creditDays: true, dealerClassId: true } });
  if (!c) throw notFound('Customer');
  const [{ limitMinor, days }, open] = await Promise.all([creditTerms(ctx, c), db().salesOrderLine.findMany({ where: { order: { customerId, status: { in: [...OPEN] }, ...(without ? { id: { not: without } } : {}) } }, select: { qtyMilli: true, fulfilledQtyMilli: true, totalMinor: true } })]);
  const onOrderMinor = open.reduce((a, l) => a + leftValue(l), 0);
  return { owedMinor: c.balanceMinor, onOrderMinor, limitMinor, days, leftMinor: limitMinor ? limitMinor - c.balanceMinor - onOrderMinor : null };
}
/** The value of what is still to be delivered on a line. */
export const leftValue = (l: { qtyMilli: number; fulfilledQtyMilli: number; totalMinor: number }) => Math.round((l.totalMinor * Math.max(0, l.qtyMilli - l.fulfilledQtyMilli)) / (l.qtyMilli || 1));

/** Prices an order the way the bill will be priced: agreed prices first, then the wholesale price. */
export async function priceOrder(ctx: Ctx, input: OrderInput, agreedBefore = false) {
  const { branch, warehouse, org, sellerState } = await branchContext(ctx, input.branchId, input.warehouseId);
  const customer = await db().customer.findFirst({ where: { id: input.customerId, archivedAt: null }, include: { dealerBranches: { select: { branchId: true } } } });
  if (!customer) throw notFound('Customer');
  if (hasAdvanced(ctx) && customer.dealerBranches.length && !customer.dealerBranches.some((b) => b.branchId === branch.id)) throw new AppError('VALIDATION_FAILED', `${customer.name} is not served by ${branch.name}`, { fields: { branchId: 'Another branch serves this dealer' } });
  const seen = new Set<string>();
  for (const [i, l] of input.lines.entries()) {
    if (seen.has(l.productId)) throw new AppError('VALIDATION_FAILED', 'An item is on the order twice. Put the whole quantity on one line.', { fields: { [`lines.${i}.productId`]: 'Twice' } });
    seen.add(l.productId);
  }
  const { lines } = await priceLines(ctx, { branchId: branch.id, lines: input.lines, customer }, { checkPrices: true, trustedPrices: agreedBefore, batches: 'later' });
  const buyerState = customer.stateCode ?? stateCodeOf(customer.gstin ?? undefined);
  const interState = Boolean(buyerState && sellerState && buyerState !== sellerState);
  assertMaySell(interState, registration(branch, org));
  const calc = calculateDocument(lines.map((l) => l.calc), { interState, roundToRupee: ctx.settings.roundToRupee });
  if (calc.subtotalMinor > 0 && calc.discountMinor * 10_000 > calc.subtotalMinor * ctx.settings.cashierDiscountLimitRate && !agreedBefore && !ctx.can('pos.discount.approve')) throw new AppError('FORBIDDEN', `Discounts above ${ctx.settings.cashierDiscountLimitRate / 100}% need a manager`, { permission: 'pos.discount.approve' });
  const units = lines.reduce((a, l) => a + l.qtyMilli, 0);
  const minimum = await smallestOrder(ctx, customer);
  return {
    branch, warehouse, customer, units, belowMinimum: minimum && units < minimum.minimumMilli ? minimum : null,
    head: { subtotalMinor: calc.subtotalMinor, discountMinor: calc.discountMinor, taxableMinor: calc.taxableMinor, taxMinor: calc.taxMinor, totalMinor: calc.totalMinor },
    lines: lines.map((l, i) => {
      const p = l.p!;
      const whole = wholeQtyError(p, l.qtyMilli);
      if (whole) throw new AppError('VALIDATION_FAILED', whole, { fields: { [`lines.${i}.qtyMilli`]: 'Whole number' } });
      return { lineNo: i + 1, productId: p.id, name: p.name, sku: p.sku, unit: p.unit, qtyMilli: l.qtyMilli, unitPriceMinor: l.unitPriceMinor, discountRate: input.lines[i]!.discountRate ?? 0, discountMinor: input.lines[i]!.discountMinor ?? 0, taxRate: calc.lines[i]!.taxRate, totalMinor: calc.lines[i]!.totalMinor, priceListId: l.priceListId };
    }),
  };
}
const headOf = (input: OrderInput, x: Awaited<ReturnType<typeof priceOrder>>) => ({
  branchId: x.branch.id, warehouseId: x.warehouse.id, customerId: x.customer.id, customerName: x.customer.name, customerPhone: x.customer.phone,
  customerRef: input.customerRef ?? null, promisedAt: input.promisedAt ? new Date(input.promisedAt) : null, note: input.note ?? null, ...x.head,
});

export async function createOrder(ctx: Ctx, input: OrderInput, from?: FromQuotation) {
  return inTransaction(async (tx) => {
    const x = await priceOrder(ctx, input, Boolean(from));
    const id = newId();
    const number = await nextNumber('SO', { scope: x.branch.code, fyStartMonth: ctx.settings.fyStartMonth });
    await tx.salesOrder.create({ data: { id, number, ...headOf(input, x), ...(from ? { quotationId: from.id, quotationNumber: from.number } : {}), idempotencyKey: input.idempotencyKey, createdBy: ctx.userId, createdByName: ctx.userName, lines: { create: x.lines } } });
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
    const customer = await tx.customer.findUnique({ where: { id: o.customerId }, select: { id: true, name: true, priceListId: true, dealerClassId: true } });
    const minimum = await smallestOrder(ctx, customer);
    const units = o.lines.reduce((a, l) => a + l.qtyMilli, 0);
    if (minimum && units < minimum.minimumMilli && !ctx.can('wholesale.order.approve')) throw new AppError('FORBIDDEN', `${minimum.list} asks for at least ${minimum.minimumMilli / 1000} units; this order has ${units / 1000}. Somebody who may approve orders can confirm it.`, { permission: 'wholesale.order.approve' });
    let approved = {};
    if (hasAdvanced(ctx)) {
      // Two orders of one dealer confirmed at once must not both fit under the limit.
      await lockCustomer(o.customerId);
      const c = await dealerCredit(ctx, o.customerId, id);
      if (c.leftMinor !== null && o.totalMinor > c.leftMinor) {
        if (!ctx.can('wholesale.credit.approve')) throw new AppError('CREDIT_LIMIT', `This order takes ${customer!.name} over the credit limit. Somebody who may approve credit can confirm it.`, { limitMinor: c.limitMinor, balanceMinor: c.owedMinor, onOrderMinor: c.onOrderMinor });
        approved = { creditApprovedBy: ctx.userId ?? null, creditApprovedByName: ctx.userName ?? null };
      }
    }
    await tx.salesOrder.update({ where: { id }, data: { status: 'confirmed', confirmedAt: new Date(), ...approved } });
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
    const sent = new Map<number, number>();
    const sale = await createSale(agreed, {
      branchId: o.branchId, warehouseId: o.warehouseId, customerId: o.customerId, trustedPrices: true, applyAdvance: true,
      lines: input.lines.map((x) => {
        const l = o.lines[x.index]!;
        // A fixed discount is shared by quantity, running on from what went out before, so the parts add up to it.
        const from = l.fulfilledQtyMilli + (sent.get(x.index) ?? 0);
        sent.set(x.index, (sent.get(x.index) ?? 0) + x.qtyMilli);
        const upTo = (qty: number) => Math.round((l.discountMinor * qty) / l.qtyMilli);
        return { productId: l.productId, qtyMilli: x.qtyMilli, unitPriceMinor: l.unitPriceMinor, discountRate: l.discountRate || undefined, priceListId: l.priceListId, discountMinor: upTo(from + x.qtyMilli) - upTo(from) || undefined, batchId: x.batchId, serialNos: x.serialNos };
      }),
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

export interface OrderReturnInput extends Pick<ReturnInput, 'refundMethod' | 'reason'> { lines: { index: number; qtyMilli: number; condition?: ReturnInput['lines'][number]['condition'] }[]; idempotencyKey?: string }
/**
 * Goods of an order that come back. They are taken from the bills of the order, the latest first, each by the ordinary return:
 * one credit note for each bill, stock and accounts as for any return. The order itself stays as it was delivered.
 */
export async function returnFromOrder(ctx: Ctx, id: string, input: OrderReturnInput, allowed: (billId: string) => Promise<unknown>) {
  return inTransaction(async () => {
    const o = await lockOrder(id);
    if (input.idempotencyKey) {
      // Only credit notes of this order's own bills: the key comes from the client and says nothing about whose return it was.
      const own = await db().salesInvoice.findMany({ where: { sourceKind: 'sales_order', sourceId: id, kind: 'invoice' }, select: { id: true } });
      const before = await db().salesInvoice.findMany({ where: { kind: 'credit_note', originalInvoiceId: { in: own.map((b) => b.id) }, idempotencyKey: { in: own.map((b) => `${input.idempotencyKey}:${b.id}`) } }, select: { id: true }, orderBy: { id: 'asc' } });
      if (before.length) return { order: o, notes: await Promise.all(before.map(async (n) => (await loadInvoice(n.id))!)), replayed: true };
    }
    const bills = await db().salesInvoice.findMany({ where: { sourceKind: 'sales_order', sourceId: id, kind: 'invoice', status: { not: 'void' } }, orderBy: [{ date: 'desc' }, { id: 'desc' }], select: { id: true, lines: { orderBy: { lineNo: 'asc' }, select: { lineNo: true, productId: true, qtyMilli: true, returnedQtyMilli: true } } } });
    const take = new Map<string, ReturnInput['lines']>();
    const used = new Map<string, number>();
    for (const [n, r] of input.lines.entries()) {
      const l = o.lines[r.index];
      if (!l) throw new AppError('VALIDATION_FAILED', `Line ${r.index + 1} does not exist`);
      let left = r.qtyMilli;
      for (const b of bills) for (const bl of b.lines) {
        const key = `${b.id}:${bl.lineNo}`;
        const can = Math.min(left, bl.productId === l.productId ? bl.qtyMilli - bl.returnedQtyMilli - (used.get(key) ?? 0) : 0);
        if (can <= 0) continue;
        used.set(key, (used.get(key) ?? 0) + can);
        take.set(b.id, [...(take.get(b.id) ?? []), { index: bl.lineNo - 1, qtyMilli: can, condition: r.condition }]);
        left -= can;
      }
      if (left > 0) throw new AppError('VALIDATION_FAILED', `Only ${(r.qtyMilli - left) / 1000} of ${l.name} was delivered and can come back`, { fields: { [`lines.${n}.qtyMilli`]: 'More than delivered' } });
    }
    const notes = [];
    for (const [billId, lines] of take) {
      await allowed(billId);
      notes.push(await createReturn(ctx, billId, { lines, refundMethod: input.refundMethod, reason: `Order ${o.number}: ${input.reason}`.slice(0, 300), atCounter: true, idempotencyKey: input.idempotencyKey && `${input.idempotencyKey}:${billId}` }));
    }
    return { order: o, notes, replayed: false };
  });
}

/**
 * What is ordered and cannot be given yet, by item: how much is missing, how much is free now, and what suppliers still owe.
 * `branchIds` undefined: every branch.
 */
export async function backOrders(branchIds?: string[]) {
  const orders = await db().salesOrder.findMany({ where: { status: { in: [...OPEN] }, ...(branchIds ? { branchId: { in: branchIds } } : {}) }, orderBy: [{ confirmedAt: 'asc' }, { id: 'asc' }], include: ORDER_INCLUDE });
  const rows = new Map<string, { productId: string; warehouseId: string; name: string; sku: string | null; unit: string | null; missingMilli: number; freeMilli: number; incomingMilli: number; orders: { id: string; number: string; customerName: string; promisedAt: Date | null; missingMilli: number }[] }>();
  for (const o of byPromise(orders)) for (const l of o.lines) {
    const missing = l.qtyMilli - l.fulfilledQtyMilli - l.heldQtyMilli;
    if (missing <= 0) continue;
    const key = `${o.warehouseId}:${l.productId}`;
    const r = rows.get(key) ?? { productId: l.productId, warehouseId: o.warehouseId, name: l.name, sku: l.sku, unit: l.unit, missingMilli: 0, freeMilli: 0, incomingMilli: 0, orders: [] };
    r.missingMilli += missing;
    r.orders.push({ id: o.id, number: o.number, customerName: o.customerName, promisedAt: o.promisedAt, missingMilli: missing });
    rows.set(key, r);
  }
  const all = [...rows.values()];
  for (const w of new Set(all.map((r) => r.warehouseId))) {
    const here = all.filter((r) => r.warehouseId === w);
    const ids = here.map((r) => r.productId);
    const [free, coming] = await Promise.all([freeStock({}, w, ids), db().purchaseOrderLine.findMany({ where: { productId: { in: ids }, order: { warehouseId: w, status: { in: ['approved', 'partially_received'] } } }, select: { productId: true, qtyMilli: true, receivedQtyMilli: true } })]);
    for (const r of here) {
      r.freeMilli = Math.max(0, free.get(r.productId)?.free ?? 0);
      r.incomingMilli = coming.filter((c) => c.productId === r.productId).reduce((a, c) => a + Math.max(0, c.qtyMilli - c.receivedQtyMilli), 0);
    }
  }
  return all.sort((a, b) => b.missingMilli - a.missingMilli);
}
/** Whom goods were promised first; orders without a date come after those with one, in the order they were confirmed. */
const byPromise = <T extends { promisedAt: Date | null; confirmedAt: Date | null; id: string }>(orders: T[]) =>
  [...orders].sort((a, b) => Number(a.promisedAt ?? Infinity) - Number(b.promisedAt ?? Infinity) || Number(a.confirmedAt ?? 0) - Number(b.confirmedAt ?? 0) || (a.id < b.id ? -1 : 1));

/** Gives stock that is free now to the orders that wait for it at one stock location, the earliest promise first. */
export async function allocateBackOrders(ctx: Ctx, warehouseId: string, productId?: string) {
  const waiting = byPromise(await db().salesOrder.findMany({ where: { warehouseId, status: { in: [...OPEN] }, ...(productId ? { lines: { some: { productId } } } : {}) }, select: { id: true, promisedAt: true, confirmedAt: true } }));
  let orders = 0, units = 0;
  for (const w of waiting) {
    const got = await inTransaction(async () => {
      const o = await lockOrder(w.id);
      if (!OPEN.includes(o.status as 'confirmed')) return 0;
      const before = o.lines.reduce((a, l) => a + l.heldQtyMilli, 0);
      await keepStock(ctx, productId ? { ...o, lines: o.lines.filter((l) => l.productId === productId) } : o);
      return (await loadOrder(w.id)).lines.reduce((a, l) => a + l.heldQtyMilli, 0) - before;
    });
    if (got > 0) { orders++; units += got; }
  }
  return { orders, qtyMilli: units };
}
