/**
 * Customer advances against a job (service job cards, workshop jobs, alterations and tailoring).
 *
 *  - Taking an advance is a real customer receipt on account: money in (cash, UPI, card, bank)
 *    against the customer's receivable, so their ledger shows a credit until the job is billed.
 *    It is idempotent on a key stored on the job.
 *  - At delivery the unused advance is applied to the invoice automatically (the receipt is
 *    allocated to it, as a CRM receipt would be) and only the rest is collected.
 *  - On cancellation (or when the advance is more than the bill) it is refunded (a reversing
 *    payment, `pos.sale.refund`) or kept on the customer's account as credit for a later bill.
 *
 * The hotel pack keeps its own deposit logic (hotel.service.ts); the postings are the same.
 */
import { db, inTransaction } from '../../db/client';
import type { Ctx } from '../../lib/context';
import { AppError } from '../../lib/errors';
import { nextNumber } from '../../lib/sequence';
import { METHOD_ACCOUNT, postJournal } from '../accounting/ledger.service';
import { cashGivenBack, cashReceived } from './cash-drawer';
import { createSale, loadInvoice, quoteSale, type SaleInput } from './sales.service';

export const ADVANCE_METHODS = ['cash', 'upi', 'card', 'bank'] as const;
export type AdvanceMethod = (typeof ADVANCE_METHODS)[number];

export interface AdvanceHolder {
  id: string;
  number: string;
  branchId: string;
  customerId?: string | null;
  /** The customer's name: the snapshot column, or the nested API view below. */
  customerName?: string | null;
  customer?: { name?: string | null } | null;
  advanceMinor?: number | null;
  advanceAppliedMinor?: number | null;
  advanceRefundedMinor?: number | null;
  advanceKeptMinor?: number | null;
  advances?: { key?: string | null; receiptId?: string | null; amountMinor?: number | null }[] | null;
}

/** Advance received and not yet applied, refunded or left on account. */
export const advanceLeft = (h: Pick<AdvanceHolder, 'advanceMinor' | 'advanceAppliedMinor' | 'advanceRefundedMinor' | 'advanceKeptMinor'>) =>
  Math.max(0, (h.advanceMinor ?? 0) - (h.advanceAppliedMinor ?? 0) - (h.advanceRefundedMinor ?? 0) - (h.advanceKeptMinor ?? 0));

const rupees = (m: number) => `₹${(m / 100).toFixed(2)}`;
const nameOf = (h: AdvanceHolder) => h.customerName ?? h.customer?.name ?? 'customer';

/**
 * Posts the receipt for an advance. The caller records it on the holder with a conditional update on
 * its advance key, so a retried request (same key) never posts twice. Returns null for a replay.
 */
export async function postAdvanceReceipt(ctx: Ctx, h: AdvanceHolder, label: string, input: { amountMinor: number; method: string; reference?: string; key: string }) {
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) throw new AppError('VALIDATION_FAILED', 'Enter the advance amount', { fields: { amountMinor: 'Must be more than zero' } });
  if (!(ADVANCE_METHODS as readonly string[]).includes(input.method) || !METHOD_ACCOUNT[input.method]) throw new AppError('VALIDATION_FAILED', 'Choose how the customer paid', { fields: { method: 'Required' } });
  if (!ctx.can('pos.sale.create')) throw new AppError('FORBIDDEN', 'Collecting an advance needs billing access', { permission: 'pos.sale.create' });
  if (!h.customerId) throw new AppError('VALIDATION_FAILED', 'An advance needs a customer with a record (choose or add the customer)', { fields: { customerId: 'Required' } });
  if (h.advances?.some((a) => a.key === input.key)) return null;
  const customerId = h.customerId;
  return inTransaction(async (tx) => {
    const number = await nextNumber('RCT', { fyStartMonth: ctx.settings.fyStartMonth });
    const rc = await tx.customerReceipt.create({
      data: { number, customerId, amountMinor: input.amountMinor, method: input.method as AdvanceMethod, reference: input.reference, note: `Advance for ${label} ${h.number}`, branchId: h.branchId, createdBy: ctx.userId },
    });
    await postJournal(ctx, {
      memo: `Advance ${number} for ${label} ${h.number} (${nameOf(h)})`, source: { kind: 'customer_receipt', id: rc.id, number }, postingKey: `receipt:${rc.id}`, branchId: h.branchId,
      lines: [{ account: METHOD_ACCOUNT[input.method]!, debit: input.amountMinor }, { account: '1100', credit: input.amountMinor, party: { type: 'customer', id: customerId } }],
    });
    await cashReceived(ctx, h.branchId, input.method, { source: 'job_advance', amountMinor: input.amountMinor, reason: `Advance ${number} for ${label} ${h.number} (${nameOf(h)})`, ref: h, customerId, receiptId: rc.id });
    return {
      receipt: { ...rc, allocations: [] as { invoiceId: string; number: string; amountMinor: number }[] },
      entry: { key: input.key, receiptId: rc.id, number, amountMinor: input.amountMinor, method: input.method, reference: input.reference, at: new Date(), by: ctx.userName },
    };
  });
}

/** Pays unapplied advance back to the customer: Dr receivable, Cr cash/bank. Needs `pos.sale.refund`. */
export async function postAdvanceRefund(ctx: Ctx, h: AdvanceHolder, label: string, input: { amountMinor: number; method: string; key: string; note: string }) {
  if (input.amountMinor <= 0) return null;
  if (!ctx.can('pos.sale.refund')) throw new AppError('FORBIDDEN', 'You cannot refund advances; keep it on the customer\'s account or ask a manager', { permission: 'pos.sale.refund' });
  if (!(ADVANCE_METHODS as readonly string[]).includes(input.method) || !METHOD_ACCOUNT[input.method]) throw new AppError('VALIDATION_FAILED', 'Choose how the advance is refunded');
  const je = await postJournal(ctx, {
    memo: `Advance refund for ${label} ${h.number} (${nameOf(h)}): ${input.note}`, source: { kind: 'advance_refund', id: h.id, number: h.number }, postingKey: `advance-refund:${h.id}:${input.key}`, branchId: h.branchId,
    lines: [{ account: '1100', debit: input.amountMinor, party: h.customerId ? { type: 'customer', id: h.customerId } : undefined }, { account: METHOD_ACCOUNT[input.method]!, credit: input.amountMinor }],
  });
  await cashGivenBack(ctx, h.branchId, input.method, { source: 'advance_refund', amountMinor: input.amountMinor, reason: `Advance refunded for ${label} ${h.number} (${nameOf(h)})`, ref: h, customerId: h.customerId });
  return { key: input.key, journalId: je?.id, amountMinor: input.amountMinor, method: input.method, at: new Date(), by: ctx.userName, note: input.note };
}

/** Splits what the customer hands over between the bill and change, once the advance is taken off. */
export function planWithAdvance(totalMinor: number, available: number, payments: { method: string; amountMinor: number; reference?: string }[]) {
  const apply = Math.max(0, Math.min(available, totalMinor));
  const due = totalMinor - apply;
  const list = payments.filter((p) => p.amountMinor > 0).map((p) => ({ ...p }));
  const paying = list.reduce((a, p) => a + p.amountMinor, 0);
  let change = 0;
  if (paying > due) {
    const over = paying - due;
    const cash = list.find((p) => p.method === 'cash');
    if (!cash || cash.amountMinor < over) throw new AppError('VALIDATION_FAILED', `Payments are more than the ${rupees(due)} due after the advance`);
    cash.amountMinor -= over;
    change = over;
  }
  return { apply, due, payments: list.filter((p) => p.amountMinor > 0), change, short: due - Math.min(paying, due), excess: available - apply };
}

/** Prices the bill and shows how the advance would be used (nothing is written). */
export async function previewWithAdvance(ctx: Ctx, h: AdvanceHolder, base: Pick<SaleInput, 'branchId' | 'customerId' | 'lines' | 'billDiscountMinor'>) {
  const q = await quoteSale(ctx, base);
  const plan = planWithAdvance(q.totalMinor, advanceLeft(h), []);
  return { ...q, advanceMinor: advanceLeft(h), applyMinor: plan.apply, dueMinor: plan.due, excessAdvanceMinor: plan.excess };
}

/**
 * Invoices through createSale and applies the holder's unused advance to the invoice (receipts
 * allocated oldest first). A bill fully covered by advance and payments is not a credit sale.
 * The caller records `plan.apply` on the holder (`advanceAppliedMinor`).
 */
export async function saleWithAdvance(ctx: Ctx, h: AdvanceHolder, sale: SaleInput) {
  if (sale.idempotencyKey) {
    const prior = await db().salesInvoice.findFirst({ where: { idempotencyKey: sale.idempotencyKey }, select: { id: true } });
    if (prior) return { invoice: (await loadInvoice(prior.id))!, plan: { apply: 0, due: 0, payments: [], change: 0, short: 0, excess: 0 }, replayed: true };
  }
  const available = advanceLeft(h);
  if (!available) {
    const inv = await createSale(ctx, sale);
    return { invoice: inv, plan: { apply: 0, due: inv.totalMinor, payments: sale.payments, change: inv.changeMinor ?? 0, short: inv.balanceMinor, excess: 0 }, replayed: false };
  }
  return inTransaction(async (tx) => {
    const quote = await quoteSale(ctx, sale);
    const plan = planWithAdvance(quote.totalMinor, available, sale.payments);
    const saleCtx: Ctx = plan.short === 0 ? { ...ctx, can: (p) => p === 'wholesale.credit.approve' || ctx.can(p) } : ctx;
    const inv = await createSale(saleCtx, {
      ...sale, payments: plan.payments,
      tenderedMinor: sale.payments.filter((p) => p.method === 'cash').reduce((a, p) => a + p.amountMinor, 0) || undefined,
      notes: plan.apply ? [sale.notes, `Advance adjusted ${rupees(plan.apply)}`].filter(Boolean).join('\n') : sale.notes,
    });
    if (plan.apply > 0) {
      const after = inv.balanceMinor - plan.apply;
      if (after < 0) throw new AppError('INVALID_STATE', 'The advance is larger than the invoice balance');
      const r = await tx.salesInvoice.updateMany({ where: { id: inv.id, balanceMinor: inv.balanceMinor }, data: { balanceMinor: { decrement: plan.apply }, paidMinor: { increment: plan.apply }, status: after === 0 ? 'paid' : 'partial' } });
      if (r.count !== 1) throw new AppError('CONFLICT', 'The invoice changed; reload');
      let left = plan.apply;
      let used = h.advanceAppliedMinor ?? 0;
      for (const d of h.advances ?? []) {
        const amt = d.amountMinor ?? 0;
        const usedHere = Math.min(used, amt);
        used -= usedHere;
        const free = amt - usedHere;
        if (free <= 0 || left <= 0 || !d.receiptId) continue;
        const take = Math.min(free, left);
        await tx.customerReceiptAllocation.create({ data: { receiptId: d.receiptId, invoiceId: inv.id, number: inv.number, amountMinor: take } });
        left -= take;
      }
    }
    return { invoice: (await loadInvoice(inv.id))!, plan, replayed: false };
  });
}
