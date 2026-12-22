/**
 * Thin adapters between domain services and the workflow engine, so each domain needs only a one-line
 * call. Payload fields match `TRIGGERS` in the shared catalogue.
 *
 * Events raised from inside a domain transaction are queued with `afterCommit`: they fire once the
 * transaction has committed, never for an attempt that rolled back, and exactly once per record. The
 * engine only evaluates stored, validated configuration with the shared pure evaluator: no customer
 * JavaScript or SQL is ever executed.
 */
import type { Request } from 'express';
import { db, Prisma, rawQuery } from '../../db/client';
import { afterCommit } from '../../lib/after-commit';
import type { AppError } from '../../lib/errors';
import { currentTenant } from '../../lib/tenant-context';
import { emitEvent, emitEventAs, heldError, holdFor, supersede, type Actor, type DomainEvent } from './workflow.service';

const rupees = (m?: number | null) => `₹${((m ?? 0) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const idOf = (x: { id?: unknown; _id?: unknown }) => String(x.id ?? x._id);
const optId = (v: unknown) => (v ? String(v) : null);

async function branchCode(id?: unknown) {
  if (!id) return undefined;
  return (await db().branch.findUnique({ where: { id: String(id) }, select: { code: true } }))?.code;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
/** Prisma rows (with or without their child arrays) are accepted; fields are read defensively. */
type Loose<T> = T | Record<string, any>;

type PoShape = { id: string; number: string; totalMinor?: number | null; supplierName?: string | null; supplier?: { name?: string | null } | null; lines?: unknown[]; status?: string | null; branchId?: unknown };

async function poEvent(type: 'purchase_order.created' | 'purchase_order.submitted', loose: Loose<PoShape>): Promise<DomainEvent> {
  const po = loose as PoShape;
  const id = idOf(po);
  const lineCount = po.lines?.length ?? (await db().purchaseOrderLine.count({ where: { orderId: id } }));
  const supplierName = po.supplierName ?? po.supplier?.name ?? '';
  return {
    type, entity: 'purchaseOrder', entityId: id, label: `${po.number} · ${supplierName} · ${rupees(po.totalMinor)}`,
    link: `/app/purchase-orders/${id}`, branchId: optId(po.branchId),
    payload: { totalMinor: po.totalMinor ?? 0, supplierName, lineCount, status: po.status, branchCode: await branchCode(po.branchId) },
  };
}

/** After a PO is created or edited. `submitted` = it went to pending approval. */
export async function onPurchaseOrderSaved(req: Request, po: Loose<PoShape>, o: { created: boolean; submitted: boolean }) {
  if (!o.created) await supersede('purchaseOrder', idOf(po), ['pending', 'approved']);
  if (o.created) await emitEvent(req, await poEvent('purchase_order.created', po));
  if (o.submitted) await emitEvent(req, await poEvent('purchase_order.submitted', po));
}

/**
 * Gate on the PO's own approve step. Returns an error to throw while a workflow approval holds the
 * order; a draft approved directly is first sent through any applicable approval workflow.
 */
export async function purchaseOrderHold(req: Request, po: Loose<PoShape>): Promise<AppError | null> {
  const { held, justSent } = await holdFor(req, await poEvent('purchase_order.submitted', po));
  if (!held.length) return null;
  if (justSent && (po as PoShape).status === 'draft') await db().purchaseOrder.updateMany({ where: { id: idOf(po), status: 'draft' }, data: { status: 'pending_approval' } });
  return heldError(held, justSent);
}

type SaleShape = {
  id: string; number: string; totalMinor?: number | null; discountMinor?: number | null; balanceMinor?: number | null; customerName?: string | null; customer?: { name?: string | null } | null;
  payments?: { method?: string | null; amountMinor?: number | null }[]; branchId?: unknown; warehouseId?: unknown; lines?: { productId?: unknown; qtyMilli?: number | null }[];
};

async function saleEvent(type: 'sale.created' | 'sale.voided', loose: Loose<SaleShape>, extra: Record<string, unknown> = {}): Promise<DomainEvent> {
  const inv = loose as SaleShape;
  const id = idOf(inv);
  const payments = inv.payments ?? (await db().salesInvoicePayment.findMany({ where: { invoiceId: id }, select: { method: true, amountMinor: true } }));
  const main = [...payments].sort((a, b) => (b.amountMinor ?? 0) - (a.amountMinor ?? 0))[0]?.method ?? ((inv.balanceMinor ?? 0) > 0 ? 'credit' : undefined);
  const customerName = inv.customerName ?? inv.customer?.name ?? 'Walk-in';
  return {
    type, entity: 'salesInvoice', entityId: id, label: `${inv.number} · ${customerName} · ${rupees(inv.totalMinor)}`,
    link: `/app/sales/${id}`, branchId: optId(inv.branchId),
    payload: { totalMinor: inv.totalMinor ?? 0, discountMinor: inv.discountMinor ?? 0, balanceMinor: inv.balanceMinor ?? 0, customerName, paymentMethod: main, branchCode: await branchCode(inv.branchId), ...extra },
  };
}

/**
 * After a sale: the sale event, plus "below reorder" for any item this sale pushed across its reorder level.
 * Raised by `createSale` itself (post-commit), so every invoice fires it exactly once whichever screen or
 * module created it: New bill, quotation conversion, online orders, restaurant, hotel, salon and the rest.
 */
async function onSaleCreated(actor: Actor, loose: Loose<SaleShape>) {
  const inv = loose as SaleShape;
  await emitEventAs(actor, await saleEvent('sale.created', inv));
  const lines = inv.lines ?? (await db().salesInvoiceLine.findMany({ where: { invoiceId: idOf(inv) }, select: { productId: true, qtyMilli: true } }));
  const sold = new Map<string, number>();
  for (const l of lines) if (l.productId) sold.set(String(l.productId), (sold.get(String(l.productId)) ?? 0) + (l.qtyMilli ?? 0));
  if (!sold.size) return;
  const products = await db().product.findMany({ where: { id: { in: [...sold.keys()] }, reorderLevelMilli: { gt: 0 } }, select: { id: true, name: true, unit: true, reorderLevelMilli: true, categoryId: true } });
  if (!products.length) return;
  const orgId = currentTenant()!.organizationId;
  const bal = await rawQuery<{ productId: string; q: bigint }>(Prisma.sql`
    SELECT "productId", sum("qtyMilli") AS q FROM stock_balances
    WHERE "organizationId" = ${orgId}::uuid AND "productId" = ANY(${products.map((p) => p.id)}::uuid[])
    GROUP BY "productId"`);
  const qty = new Map(bal.map((b) => [b.productId, Number(b.q)]));
  for (const p of products) {
    const after = qty.get(p.id) ?? 0;
    const before = after + (sold.get(p.id) ?? 0);
    const level = p.reorderLevelMilli ?? 0;
    if (!(after <= level && before > level)) continue;
    const cat = p.categoryId ? (await db().category.findUnique({ where: { id: p.categoryId }, select: { name: true } }))?.name : undefined;
    await emitEventAs(actor, {
      type: 'stock.below_reorder', entity: 'product', entityId: p.id, label: `${p.name}: ${after / 1000} ${p.unit ?? ''} left (reorder at ${level / 1000})`.trim(), link: `/app/products/${p.id}`,
      branchId: optId(inv.branchId),
      payload: { productName: p.name, qty: after / 1000, reorderLevel: level / 1000, category: cat ?? '' },
    });
  }
}

/** Who acted: a domain service's ctx (lib/context.ts) or any { userId, userName }. */
type ActorSource = { userId?: string; userName?: string };
const actorOf = (c: ActorSource): Actor => ({ userId: c.userId, userName: c.userName });

/** Queues "Sale created" (and "Stock below reorder") to fire once the sale's transaction commits. */
export function saleCreatedAfterCommit(ctx: ActorSource, inv: Loose<SaleShape>) {
  afterCommit(() => onSaleCreated(actorOf(ctx), inv));
}

/** Queues "Sale voided" to fire once the void commits; raised by `voidSale` for every void path. */
export function saleVoidedAfterCommit(ctx: ActorSource, inv: Loose<SaleShape>, reason: string) {
  afterCommit(async () => emitEventAs(actorOf(ctx), await saleEvent('sale.voided', inv, { reason })));
}

/**
 * A leave request. The HR module passes the employee's department and branch along (read with the
 * request), so this module needs no knowledge of HR's tables.
 */
type LeaveShape = { id: string; employeeName?: string | null; type: string; from: string; to: string; daysMilli?: number | null; department?: string | null; branchId?: unknown };

function leaveEvent(loose: Loose<LeaveShape>): DomainEvent {
  const l = loose as LeaveShape;
  return {
    type: 'leave.requested', entity: 'leaveRequest', entityId: idOf(l), label: `${l.employeeName ?? 'Employee'}: ${(l.daysMilli ?? 0) / 1000} day(s) ${l.type} leave from ${l.from}`,
    link: '/app/leave', branchId: optId(l.branchId),
    payload: { days: (l.daysMilli ?? 0) / 1000, type: l.type, employeeName: l.employeeName ?? '', department: l.department ?? '' },
  };
}

export async function onLeaveRequested(req: Request, l: Loose<LeaveShape>) {
  await emitEvent(req, leaveEvent(l));
}

/** Gate on HR's approve step: refused while a workflow approval is pending on the request. */
export async function leaveHold(req: Request, l: Loose<LeaveShape>): Promise<AppError | null> {
  const { held, justSent } = await holdFor(req, leaveEvent(l));
  return held.length ? heldError(held, justSent) : null;
}

type ExpenseShape = { id: string; number: string; amountMinor: number; payee?: string | null; method?: string | null; branchId?: unknown };

/**
 * Queues "Expense recorded" to fire once the expense's transaction commits. Every path that creates an
 * Expense calls this (Money → Expenses, project/crop costing, logistics trip expenses).
 */
export function expenseRecordedAfterCommit(ctx: ActorSource, loose: Loose<ExpenseShape>, accountName?: string) {
  const e = loose as ExpenseShape;
  afterCommit(() => emitEventAs(actorOf(ctx), {
    type: 'expense.created', entity: 'expense', entityId: idOf(e), label: `${e.number} · ${e.payee ?? accountName ?? ''} · ${rupees(e.amountMinor)}`, link: '/app/expenses',
    branchId: optId(e.branchId),
    payload: { amountMinor: e.amountMinor, payee: e.payee ?? '', accountName: accountName ?? '', method: e.method ?? '' },
  }));
}
