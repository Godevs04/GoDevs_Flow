/**
 * Thin adapters between domain routes and the workflow engine, so each domain route needs only a
 * one-line call after its transaction commits. Payload fields match `TRIGGERS` in the shared catalogue.
 */
import type { Request } from 'express';
import { Types, type ClientSession } from 'mongoose';
import { afterCommit } from '../../lib/after-commit';
import type { AppError } from '../../lib/errors';
import { Branch } from '../../models';
import { Category, Product, PurchaseOrder, StockBalance } from '../../models/business';
import { Employee } from '../../models/industry';
import { emitEvent, emitEventAs, heldError, holdFor, supersede, type Actor, type DomainEvent } from './workflow.service';

const rupees = (m?: number | null) => `₹${((m ?? 0) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

async function branchCode(id?: unknown) {
  if (!id) return undefined;
  return (await Branch.findById(id, { code: 1 }).lean())?.code;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
/** Mongoose documents and lean objects are both accepted; fields are read defensively. */
type Loose<T> = T | Record<string, any>;
type PoShape = { _id: unknown; number: string; totalMinor?: number | null; supplier?: { name?: string | null } | null; lines?: unknown[]; status?: string | null; branchId?: unknown };

async function poEvent(type: 'purchase_order.created' | 'purchase_order.submitted', loose: Loose<PoShape>): Promise<DomainEvent> {
  const po = loose as PoShape;
  const lineCount = po.lines?.length ?? (await PurchaseOrder.findById(po._id, { lines: 1 }).lean())?.lines?.length ?? 0;
  return {
    type, entity: 'purchaseOrder', entityId: new Types.ObjectId(String(po._id)), label: `${po.number} · ${po.supplier?.name ?? ''} · ${rupees(po.totalMinor)}`,
    link: `/app/purchase-orders/${po._id}`, branchId: po.branchId ? new Types.ObjectId(String(po.branchId)) : null,
    payload: { totalMinor: po.totalMinor ?? 0, supplierName: po.supplier?.name ?? '', lineCount, status: po.status, branchCode: await branchCode(po.branchId) },
  };
}

/** After a PO is created or edited. `submitted` = it went to pending approval. */
export async function onPurchaseOrderSaved(req: Request, po: Loose<PoShape>, o: { created: boolean; submitted: boolean }) {
  if (!o.created) await supersede('purchaseOrder', new Types.ObjectId(String((po as PoShape)._id)), ['pending', 'approved']);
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
  if (justSent && (po as PoShape).status === 'draft') await PurchaseOrder.updateOne({ _id: (po as PoShape)._id, status: 'draft' }, { $set: { status: 'pending_approval' } });
  return heldError(held, justSent);
}

type SaleShape = { _id: unknown; number: string; totalMinor?: number | null; discountMinor?: number | null; balanceMinor?: number | null; customer?: { name?: string | null } | null; payments?: { method?: string | null; amountMinor?: number | null }[]; branchId?: unknown; warehouseId?: unknown; lines?: { productId?: unknown; qtyMilli?: number | null }[] };

async function saleEvent(type: 'sale.created' | 'sale.voided', loose: Loose<SaleShape>, extra: Record<string, unknown> = {}): Promise<DomainEvent> {
  const inv = loose as SaleShape;
  const main = [...(inv.payments ?? [])].sort((a, b) => (b.amountMinor ?? 0) - (a.amountMinor ?? 0))[0]?.method ?? ((inv.balanceMinor ?? 0) > 0 ? 'credit' : undefined);
  return {
    type, entity: 'salesInvoice', entityId: new Types.ObjectId(String(inv._id)), label: `${inv.number} · ${inv.customer?.name ?? 'Walk-in'} · ${rupees(inv.totalMinor)}`,
    link: `/app/sales/${inv._id}`, branchId: inv.branchId ? new Types.ObjectId(String(inv.branchId)) : null,
    payload: { totalMinor: inv.totalMinor ?? 0, discountMinor: inv.discountMinor ?? 0, balanceMinor: inv.balanceMinor ?? 0, customerName: inv.customer?.name ?? 'Walk-in', paymentMethod: main, branchCode: await branchCode(inv.branchId), ...extra },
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
  const sold = new Map<string, number>();
  for (const l of inv.lines ?? []) if (l.productId) sold.set(String(l.productId), (sold.get(String(l.productId)) ?? 0) + (l.qtyMilli ?? 0));
  if (!sold.size) return;
  const products = await Product.find({ _id: { $in: [...sold.keys()] }, reorderLevelMilli: { $gt: 0 } }, { name: 1, unit: 1, reorderLevelMilli: 1, categoryId: 1 }).lean();
  if (!products.length) return;
  const bal = await StockBalance.aggregate<{ _id: Types.ObjectId; q: number }>([{ $match: { productId: { $in: products.map((p) => p._id) } } }, { $group: { _id: '$productId', q: { $sum: '$qtyMilli' } } }]);
  const qty = new Map(bal.map((b) => [String(b._id), b.q]));
  for (const p of products) {
    const after = qty.get(String(p._id)) ?? 0;
    const before = after + (sold.get(String(p._id)) ?? 0);
    const level = p.reorderLevelMilli ?? 0;
    if (!(after <= level && before > level)) continue;
    const cat = p.categoryId ? (await Category.findById(p.categoryId, { name: 1 }).lean())?.name : undefined;
    await emitEventAs(actor, {
      type: 'stock.below_reorder', entity: 'product', entityId: p._id, label: `${p.name}: ${after / 1000} ${p.unit ?? ''} left (reorder at ${level / 1000})`.trim(), link: `/app/products/${p._id}`,
      branchId: inv.branchId ? new Types.ObjectId(String(inv.branchId)) : null,
      payload: { productName: p.name, qty: after / 1000, reorderLevel: level / 1000, category: cat ?? '' },
    });
  }
}

type SessionActor = { session?: ClientSession | null; userId?: Types.ObjectId; userName?: string };
const actorOf = (c: SessionActor): Actor => ({ userId: c.userId, userName: c.userName });

/** Queues "Sale created" (and "Stock below reorder") to fire once the sale's transaction commits. */
export function saleCreatedAfterCommit(ctx: SessionActor, inv: Loose<SaleShape>) {
  afterCommit(ctx.session, () => onSaleCreated(actorOf(ctx), inv));
}

/** Queues "Sale voided" to fire once the void commits; raised by `voidSale` for every void path. */
export function saleVoidedAfterCommit(ctx: SessionActor, inv: Loose<SaleShape>, reason: string) {
  afterCommit(ctx.session, async () => emitEventAs(actorOf(ctx), await saleEvent('sale.voided', inv, { reason })));
}

type LeaveShape = { _id: unknown; employeeId?: unknown; employeeName?: string | null; type: string; from: string; to: string; daysMilli?: number | null };

async function leaveEvent(loose: Loose<LeaveShape>): Promise<DomainEvent> {
  const l = loose as LeaveShape;
  const e = l.employeeId ? await Employee.findById(l.employeeId, { department: 1, branchId: 1 }).lean() : null;
  return {
    type: 'leave.requested', entity: 'leaveRequest', entityId: new Types.ObjectId(String(l._id)), label: `${l.employeeName ?? 'Employee'}: ${(l.daysMilli ?? 0) / 1000} day(s) ${l.type} leave from ${l.from}`,
    link: '/app/leave', branchId: (e?.branchId as Types.ObjectId | undefined) ?? null,
    payload: { days: (l.daysMilli ?? 0) / 1000, type: l.type, employeeName: l.employeeName ?? '', department: e?.department ?? '' },
  };
}

export async function onLeaveRequested(req: Request, l: Loose<LeaveShape>) {
  await emitEvent(req, await leaveEvent(l));
}

/** Gate on HR's approve step: refused while a workflow approval is pending on the request. */
export async function leaveHold(req: Request, l: Loose<LeaveShape>): Promise<AppError | null> {
  const { held, justSent } = await holdFor(req, await leaveEvent(l));
  return held.length ? heldError(held, justSent) : null;
}

type ExpenseShape = { _id: unknown; number: string; amountMinor: number; payee?: string | null; method?: string | null; branchId?: unknown };

/**
 * Queues "Expense recorded" to fire once the expense's transaction commits. Every path that creates an
 * Expense document calls this (Money → Expenses, project/crop costing, logistics trip expenses).
 */
export function expenseRecordedAfterCommit(ctx: SessionActor, loose: Loose<ExpenseShape>, accountName?: string) {
  const e = loose as ExpenseShape;
  afterCommit(ctx.session, () => emitEventAs(actorOf(ctx), {
    type: 'expense.created', entity: 'expense', entityId: new Types.ObjectId(String(e._id)), label: `${e.number} · ${e.payee ?? accountName ?? ''} · ${rupees(e.amountMinor)}`, link: '/app/expenses',
    branchId: e.branchId ? new Types.ObjectId(String(e.branchId)) : null,
    payload: { amountMinor: e.amountMinor, payee: e.payee ?? '', accountName: accountName ?? '', method: e.method ?? '' },
  }));
}
