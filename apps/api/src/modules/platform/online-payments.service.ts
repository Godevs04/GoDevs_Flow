import { createHash } from 'node:crypto';
import { pino } from 'pino';
import { config } from '../../config';
import { db, inTransaction, Prisma } from '../../db/client';
import { AppError, conflict, notFound } from '../../lib/errors';
import { newId } from '../../lib/ids';
import { defineJob, enqueue } from '../../lib/jobs/queue';
import { withoutTenant } from '../../lib/tenant-context';
import { refreshLiveAccess } from '../../realtime';
import { confirmPayment, getBillingSettings, inOrg, inOrgTx, jsonValue, loadInvoice, lockInvoice, lockSubscription, platformEvent, tenantAudit, type Actor, type SaasInvoiceRow } from './billing.service';
import { onlinePayment, requireOnlinePayment, requirePaymentOffer } from './payment-adapters';
import {
  checkoutSigned, createOrder, fetchOrder, fetchOrderPayments, fetchPayment, fetchRefunds, GatewayError, isOrderId, isPaymentId, webhookSigned, type GatewayPayment, type GatewayRefund,
} from './razorpay';
import { mailBusiness } from './customer-mail';
import { billingStaffMail, paymentFailedMail, paymentReceivedMail, paymentUnusedMail, refundMail } from './mail-templates';
import { sendSystemMail } from './system-mail';

/**
 * Paying a TeamGoDevs invoice online.
 *
 * Whatever tells us about a payment (the browser, a webhook, the regular check, a person pressing "check again") is only a
 * reason to ask Razorpay. The answer goes through `takeIn`, the one way in, so the order and number of messages do not
 * matter: first the payment is recorded in its own transaction, so that no money is ever unknown, and then used for its
 * invoice through `confirmPayment`. Money that cannot be used is recorded and shown to staff, who give it back.
 *
 * No request to Razorpay is made inside a database transaction.
 */

const log = pino({ name: 'online-payments', level: config.isTest ? 'silent' : config.LOG_LEVEL });
const GATEWAY: Actor = { kind: 'system', name: 'Razorpay' };
const MINUTE = 60_000;
const DAY = 1440 * MINUTE;

/** Why a person has to look at a payment. */
export type Attention =
  /** The money is here, but the invoice was cancelled or replaced, or already paid. */
  | 'invoice_void' | 'invoice_paid'
  /** Another amount or currency than the invoice. */
  | 'wrong_amount'
  /** Given back, wholly or partly, before it was used. */
  | 'refunded_unused'
  /** It cannot be used at the moment, for the reason in `attentionNote`. It is tried again by itself. */
  | 'waiting'
  /** Used, and given back later. Whether access ends is decided by a person. */
  | 'refunded'
  /** The customer's bank asks for the money back. It has to be answered in Razorpay's dashboard, by a date shown there. */
  | 'disputed'
  /** The bank decided for the customer: the money is gone. Whether access ends is decided by a person. */
  | 'dispute_lost';

/** The payment did start something. All other reasons mean that it was not used. */
const USED: ReadonlySet<string | null> = new Set<Attention | null>([null, 'refunded', 'disputed', 'dispute_lost']);

type OnlineOrder = NonNullable<Awaited<ReturnType<typeof orderOf>>>;
type PaymentRow = Omit<SaasInvoiceRow['payments'][number], 'refunds'>;
export type PaymentState = 'paid' | 'pending' | 'failed' | 'unused';

const rupees = (minor: number, currency = 'INR') => (currency === 'INR' ? `₹${(minor / 100).toFixed(2)}` : `${(minor / 100).toFixed(2)} ${currency}`);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- starting a payment

export type CheckoutStart =
  | { state: 'open'; provider: 'razorpay'; keyId: string; orderId: string; amountMinor: number; currency: string; invoiceNumber: string; test: boolean }
  | { state: 'paid' | 'pending' };

const NO_ANSWER = 'Razorpay does not answer at the moment. Please try again in a few minutes. If you have just paid, do not pay again: we check it by ourselves.';

function assertPayable(inv: SaasInvoiceRow) {
  if (inv.status === 'void') throw new AppError('INVALID_STATE', `Invoice ${inv.number} was cancelled. There is nothing to pay.`);
  const reported = inv.payments.find((p) => p.status === 'submitted' && !p.gatewayPaymentId);
  if (reported) throw conflict(`You reported a bank transfer for ${inv.number} (${reported.reference}). Write to us before you pay it again.`);
}

/** What stands on the invoice without asking anybody. */
const settledState = (inv: SaasInvoiceRow): 'paid' | 'pending' | null => (inv.status === 'paid' ? 'paid' : inv.payments.some((p) => p.status === 'submitted' && p.gatewayPaymentId) ? 'pending' : null);

/**
 * Gives the order to pay an invoice with: the open one, or a new one. Before an open order is used again Razorpay is asked
 * about it, so a payment whose message got lost is found instead of made a second time.
 */
export async function startCheckout(organizationId: string, invoiceId: string, actor: Actor): Promise<CheckoutStart> {
  const gateway = await requirePaymentOffer();
  return inOrg(organizationId, async () => {
    const load = async () => { const inv = await loadInvoice(invoiceId); if (!inv) throw notFound('Invoice'); return inv; };
    let inv = await load();
    if (inv.status === 'paid') return { state: 'paid' };
    assertPayable(inv);
    try {
      for (const o of await db().saasOnlineOrder.findMany({ where: { invoiceId, status: 'open', gatewayOrderId: { not: null }, testMode: gateway.test } })) {
        const there = await fetchOrder(o.gatewayOrderId!).catch((e: unknown) => { if (e instanceof GatewayError && e.kind === 'refused') return null; throw e; });
        if (there) await syncOrder(o);
        if (there?.amount_due !== o.amountMinor) await db().saasOnlineOrder.updateMany({ where: { id: o.id, status: 'open' }, data: { status: 'closed' } });
      }
      inv = await load();
      const known = settledState(inv);
      if (known) return { state: known };

      for (let tries = 0; tries < 30; tries++) {
        const slot = await reserve(organizationId, invoiceId, gateway.test, actor);
        if (slot === 'busy') { await wait(300); continue; }
        if (!('order' in slot)) return slot;
        const { order, mine } = slot;
        const gatewayOrderId = mine ? await openAtRazorpay(organizationId, order, slot.number, actor) : order.gatewayOrderId!;
        return { state: 'open', provider: 'razorpay', keyId: config.RAZORPAY_KEY_ID!, orderId: gatewayOrderId, amountMinor: order.amountMinor, currency: order.currency, invoiceNumber: slot.number, test: gateway.test };
      }
    } catch (e) {
      if (!(e instanceof GatewayError)) throw e;
      log.warn({ reason: e.message, invoiceId }, 'checkout could not be opened');
      throw new AppError('INVALID_STATE', NO_ANSWER, { online: true });
    }
    throw conflict('This invoice is being opened for payment in another window. Try again in a minute.');
  });
}

/** Finds the open order of an invoice, or takes the place for a new one: only one request may create it. Runs as the tenant. */
function reserve(organizationId: string, invoiceId: string, test: boolean, actor: Actor): Promise<'busy' | { state: 'paid' | 'pending' } | { order: OnlineOrder; number: string; mine: boolean }> {
  return inTransaction(async () => {
    await lockInvoice(organizationId, invoiceId);
    const inv = (await loadInvoice(invoiceId))!;
    const known = settledState(inv);
    if (known) return { state: known };
    assertPayable(inv);
    const now = Date.now();
    const amountMinor = inv.totalMinor - inv.amountPaidMinor;
    const nextCheckAt = new Date(now + 5 * MINUTE);
    const open = await db().saasOnlineOrder.findFirst({ where: { invoiceId, status: 'open' } });
    if (open) {
      if (open.gatewayOrderId && open.amountMinor === amountMinor && open.testMode === test) {
        return { order: await db().saasOnlineOrder.update({ where: { id: open.id }, data: { nextCheckAt, checks: 0 } }), number: inv.number, mine: false };
      }
      // Longer than any request to Razorpay takes: whoever started it is gone. Nobody has seen that order, so nobody can pay it.
      if (!open.gatewayOrderId && now - open.createdAt.getTime() < 30_000) return 'busy';
      await db().saasOnlineOrder.update({ where: { id: open.id }, data: { status: 'closed' } });
    }
    const order = await db().saasOnlineOrder.create({ data: { organizationId, invoiceId, testMode: test, amountMinor, startedBy: jsonValue({ id: actor.id, name: actor.name }) } });
    return { order, number: inv.number, mine: true };
  });
}

async function openAtRazorpay(organizationId: string, order: OnlineOrder, invoiceNumber: string, actor: Actor) {
  try {
    const made = await createOrder({ amountMinor: order.amountMinor, currency: order.currency, receipt: order.id.replaceAll('-', ''), invoice: invoiceNumber });
    if (made.amount !== order.amountMinor || made.currency !== order.currency) throw new GatewayError('refused', 'Razorpay made an order for another amount');
    const { count } = await db().saasOnlineOrder.updateMany({ where: { id: order.id, status: 'open', gatewayOrderId: null }, data: { gatewayOrderId: made.id, nextCheckAt: new Date(Date.now() + 5 * MINUTE) } });
    if (!count) throw conflict('This invoice was opened for payment in another window. Try again.');
    await tenantAudit(organizationId, actor, { action: 'billing.checkout_opened', entity: 'saasInvoice', entityId: order.invoiceId, summary: `Online payment of ${rupees(order.amountMinor)} opened for ${invoiceNumber}` });
    return made.id;
  } catch (e) {
    await db().saasOnlineOrder.updateMany({ where: { id: order.id, status: 'open', gatewayOrderId: null }, data: { status: 'closed' } });
    throw e;
  }
}

/** The browser came back from Razorpay. Its signature shows that this is no invention; whether the money is there, Razorpay says. */
export async function verifyCheckout(organizationId: string, invoiceId: string, input: { orderId: string; paymentId: string; signature: string }): Promise<{ state: PaymentState }> {
  requireOnlinePayment();
  return inOrg(organizationId, async () => {
    const order = await db().saasOnlineOrder.findFirst({ where: { invoiceId, gatewayOrderId: input.orderId } });
    if (!order) throw notFound('Payment');
    if (!isPaymentId(input.paymentId) || !checkoutSigned(order.gatewayOrderId!, input.paymentId, input.signature)) {
      log.warn({ invoiceId }, 'checkout answer with a wrong signature');
      throw new AppError('VALIDATION_FAILED', 'This payment could not be verified. If money has left your account, write to us; we can find it.');
    }
    try {
      const p = await fetchPayment(input.paymentId);
      if (p.order_id !== order.gatewayOrderId) throw new AppError('VALIDATION_FAILED', 'This payment belongs to another order');
      const state = await takeIn(order, p);
      await planNextCheck(order.id);
      return { state: state ?? 'pending' };
    } catch (e) {
      if (!(e instanceof GatewayError)) throw e;
      log.warn({ reason: e.message, invoiceId }, 'payment could not be checked yet');
      await db().saasOnlineOrder.update({ where: { id: order.id }, data: { nextCheckAt: new Date(Date.now() + MINUTE), checks: 0 } });
      return { state: 'pending' };
    }
  });
}

// ---------------------------------------------------------------- the one way in

/** Records what Razorpay says about a payment and uses it when its money is there. Null: nothing has happened to it yet. */
async function takeIn(order: OnlineOrder, p: GatewayPayment, askRefunds = false): Promise<PaymentState | null> {
  return inOrg(order.organizationId, async () => {
    const known = await db().saasPayment.findUnique({ where: { gatewayPaymentId: p.id }, include: { refunds: true } });
    const refunds = askRefunds || p.amount_refunded || known?.refunds.some((r) => r.status === 'pending') ? await fetchRefunds(p.id) : [];
    const id = await record(order, p, refunds);
    if (!id) return null;
    let used = false;
    try {
      used = await use(order, id);
    } catch (e) {
      // The money stays on record and is tried again. Staff see why it waits.
      const known = e instanceof AppError;
      const { count } = await db().saasPayment.updateMany({ where: { id, status: 'submitted', attention: null }, data: { attention: 'waiting', attentionNote: known ? e.message : 'An unexpected error. The server log says more.' } });
      if (!known) throw e;
      if (count) await tellStaff(`A payment waits: ${p.id}`, `The money has arrived, but it cannot be used yet: ${e.message}`);
      log.warn({ invoiceId: order.invoiceId, reason: e.message }, 'a payment cannot be used yet');
    }
    if (used) await refreshLiveAccess(order.organizationId);
    const now = await db().saasPayment.findUniqueOrThrow({ where: { id } });
    return now.status === 'rejected' ? 'failed' : now.status === 'submitted' ? 'pending' : !USED.has(now.attention) ? 'unused' : 'paid';
  });
}

/** Writes down a payment and its refunds. What has arrived never becomes "not arrived" again, whatever is told later. Runs as the tenant. */
function record(order: OnlineOrder, p: GatewayPayment, refunds: GatewayRefund[]): Promise<string | null> {
  const { organizationId, invoiceId } = order;
  // A payment that was never captured and went back is `refunded` too.
  const captured = p.status === 'captured' || (p.status === 'refunded' && p.captured === true);
  if (p.status === 'created') return Promise.resolve(null);
  return inOrgTx(organizationId, async () => {
    await lockSubscription(organizationId);
    await lockInvoice(organizationId, invoiceId);
    const now = new Date();
    const had = await db().saasPayment.findUnique({ where: { gatewayPaymentId: p.id } });
    const inv = (await loadInvoice(invoiceId))!;
    const status = captured || p.status === 'authorized' ? 'submitted' as const : 'rejected' as const;
    const rejectReason = status === 'submitted' ? null : p.status === 'refunded' ? 'The payment was not completed. The money goes back to you by itself.' : (p.error_description ?? 'The payment failed').slice(0, 300);
    let row = had;
    if (!had) {
      row = await db().saasPayment.create({
        data: {
          organizationId, invoiceId, method: 'razorpay', reference: p.id, gatewayPaymentId: p.id, onlineOrderId: order.id, amountMinor: p.amount, currency: p.currency, channel: p.method?.slice(0, 40), paidOn: now,
          submittedBy: jsonValue({ kind: 'tenant', ...(order.startedBy as object | null) }), submittedAt: now, status, rejectReason, capturedAt: captured ? now : null,
        },
      });
    } else if (!had.capturedAt && (captured || had.status !== status)) {
      row = await db().saasPayment.update({ where: { id: had.id }, data: { status, rejectReason, ...(captured ? { capturedAt: now, amountMinor: p.amount, currency: p.currency } : {}) } });
    }
    const id = row!.id;
    const changed = !had || (!had.capturedAt && (captured || had.status !== status));
    if (captured) await db().saasOnlineOrder.updateMany({ where: { id: order.id, status: { not: 'paid' } }, data: { status: 'paid' } });
    if (changed) {
      const say = (action: string, summary: string) => both(organizationId, action, invoiceId, summary);
      if (status === 'rejected') {
        await db().saasOnlineOrder.update({ where: { id: order.id }, data: { lastFailedAt: now } });
        await say('billing.payment_failed', `Online payment of ${rupees(p.amount, p.currency)} for ${inv.number} failed: ${rejectReason}`);
      } else if (!captured) await say('billing.payment_pending', `Online payment of ${rupees(p.amount, p.currency)} for ${inv.number} is on its way (${p.id})`);
      await markOrder(inv);
    }
    await recordRefunds(inv, row!, refunds);
    return id;
  });
}

const both = async (organizationId: string, action: string, invoiceId: string, summary: string) => {
  await tenantAudit(organizationId, GATEWAY, { action, entity: 'saasInvoice', entityId: invoiceId, summary });
  await platformEvent(GATEWAY, { action, entity: 'saasInvoice', entityId: invoiceId, organizationId, summary });
};

/** A marketplace order cannot be cancelled while a payment for it is on its way. Runs as the tenant. */
async function markOrder(inv: SaasInvoiceRow) {
  if (!inv.orderId || inv.status !== 'due') return;
  const coming = await db().saasPayment.count({ where: { invoiceId: inv.id, status: 'submitted' } });
  await db().marketplaceOrder.updateMany({ where: { id: inv.orderId, invoiceId: inv.id, status: coming ? 'awaiting_payment' : 'payment_submitted' }, data: { status: coming ? 'payment_submitted' : 'awaiting_payment' } });
}

async function recordRefunds(inv: SaasInvoiceRow, payment: PaymentRow, refunds: GatewayRefund[]) {
  if (!refunds.length) return;
  const { organizationId } = inv;
  const before = await db().saasPaymentRefund.findMany({ where: { paymentId: payment.id } });
  const finished: GatewayRefund[] = [];
  for (const r of refunds) {
    const old = before.find((x) => x.gatewayRefundId === r.id);
    // `processed` and `failed` are final.
    if (old && (old.status !== 'pending' || r.status === 'pending')) continue;
    if (old) await db().saasPaymentRefund.update({ where: { id: old.id }, data: { status: r.status } });
    else await db().saasPaymentRefund.create({ data: { organizationId, paymentId: payment.id, gatewayRefundId: r.id, amountMinor: r.amount, status: r.status, startedAt: new Date(r.created_at * 1000) } });
    const what = `${rupees(r.amount, payment.currency)} of the payment for ${inv.number}`;
    if (r.status === 'processed') finished.push(r);
    await both(organizationId, r.status === 'processed' ? 'billing.payment_refunded' : r.status === 'failed' ? 'billing.refund_failed' : 'billing.refund_started', inv.id,
      r.status === 'processed' ? `${what} was refunded` : r.status === 'failed' ? `The refund of ${what} failed` : `The refund of ${what} has started`);
  }
  if (!finished.length) return;
  const back = (await db().saasPaymentRefund.findMany({ where: { paymentId: payment.id, status: 'processed' } })).reduce((n, r) => n + r.amountMinor, 0);
  const all = back >= payment.amountMinor;
  const wasUsed = payment.status === 'confirmed' && USED.has(payment.attention);
  await db().saasPayment.update({
    where: { id: payment.id },
    data: {
      refundedMinor: Math.min(back, payment.amountMinor),
      // An open dispute stays the more urgent of the two.
      ...(wasUsed ? { attention: payment.attention === 'disputed' && !payment.attentionDoneAt ? 'disputed' : 'refunded', attentionDoneAt: null, attentionDoneBy: Prisma.DbNull }
        // Money that was not used and is back needs nobody any more.
        : payment.status === 'confirmed' && all && !payment.attentionDoneAt ? { attentionDoneAt: new Date(), attentionDoneBy: jsonValue({ name: GATEWAY.name, note: 'Refunded in full' }) } : {}),
    },
  });
  if (wasUsed) await tellStaff(`Refund for invoice ${inv.number}`, 'The payment had started something. Decide whether access goes on: nothing was switched off.');
  await mailBusiness(inv.organizationId, refundMail(inv, rupees(finished.reduce((n, r) => n + r.amount, 0), payment.currency)));
}

const DISPUTE_SAYS: Record<string, string> = {
  created: 'was disputed by the customer’s bank', under_review: 'is disputed, and our answer is being looked at', action_required: 'is disputed, and the bank asks for better proof',
  won: 'is no longer disputed: decided for us', lost: 'was taken back by the customer’s bank', closed: 'is no longer disputed: closed',
};

/**
 * Shows staff that a bank asks for a payment back, and what came of it. Nothing is switched off by itself: a dispute can be
 * a mistake, and it is answered in Razorpay's dashboard. When messages change places, the payment rather stays on the list.
 */
function recordDispute(order: OnlineOrder, gatewayPaymentId: string, step: string) {
  const { organizationId, invoiceId } = order;
  return inOrgTx(organizationId, async () => {
    await lockInvoice(organizationId, invoiceId);
    const pay = await db().saasPayment.findUnique({ where: { gatewayPaymentId } });
    if (!pay) return;
    const inv = (await loadInvoice(invoiceId))!;
    const over = step === 'won' || step === 'closed';
    // After a loss, "closed" is only the end of the file; the money does not come back.
    if (over && pay.attention === 'disputed' && !pay.attentionDoneAt) {
      await db().saasPayment.update({ where: { id: pay.id }, data: { attentionDoneAt: new Date(), attentionDoneBy: jsonValue({ name: GATEWAY.name, note: step === 'won' ? 'Dispute won' : 'Dispute closed' }) } });
    } else if (!over) {
      const open = { attentionDoneAt: null, attentionDoneBy: Prisma.DbNull };
      await db().saasPayment.update({
        where: { id: pay.id },
        data: pay.status === 'confirmed' && USED.has(pay.attention)
          ? { attention: step === 'lost' ? 'dispute_lost' : 'disputed', attentionNote: null, ...open }
          // The first reason still holds: the money was never used.
          : { attentionNote: `The payment ${DISPUTE_SAYS[step]}.`, ...(pay.attention ? open : {}) },
      });
    }
    const what = `The payment of ${rupees(pay.amountMinor, pay.currency)} for ${inv.number} (${pay.reference}) ${DISPUTE_SAYS[step]}`;
    // For our own record only. The customer talks to the bank.
    await platformEvent(GATEWAY, { action: `billing.dispute_${step}`, entity: 'saasInvoice', entityId: invoiceId, organizationId, summary: what });
    const next = over ? '' : step === 'lost' ? ' Decide whether access goes on: nothing was switched off.' : ' Answer it in the Razorpay dashboard before the date shown there. Without an answer the money is lost.';
    await tellStaff(`Dispute about invoice ${inv.number}`, `${what}.${next}`);
  });
}

/** Uses money that has arrived for its invoice, once. True when the invoice was paid with it. Runs as the tenant. */
function use(order: OnlineOrder, paymentId: string): Promise<boolean> {
  const { organizationId, invoiceId } = order;
  return inOrgTx(organizationId, async () => {
    await lockSubscription(organizationId);
    await lockInvoice(organizationId, invoiceId);
    const inv = (await loadInvoice(invoiceId))!;
    const pay = inv.payments.find((p) => p.id === paymentId)!;
    if (pay.status !== 'submitted' || !pay.capturedAt) return false;
    const goingBack = pay.refunds.filter((r) => r.status !== 'failed').reduce((n, r) => n + r.amountMinor, 0);
    const problem: Attention | null =
      goingBack ? 'refunded_unused'
        : pay.amountMinor !== order.amountMinor || pay.currency !== order.currency ? 'wrong_amount'
          : inv.status === 'void' ? 'invoice_void'
            : inv.status === 'paid' ? 'invoice_paid'
              : pay.amountMinor !== inv.totalMinor - inv.amountPaidMinor ? 'wrong_amount' : null;
    if (!problem) {
      await db().saasPayment.update({ where: { id: paymentId }, data: { attention: null, attentionNote: null } });
      const r = await confirmPayment(organizationId, invoiceId, paymentId, GATEWAY);
      await mailBusiness(organizationId, paymentReceivedMail(r.invoice, rupees(pay.amountMinor)));
      return true;
    }
    const now = new Date();
    const settled = pay.refundedMinor >= pay.amountMinor;
    await db().saasPayment.update({
      where: { id: paymentId },
      data: { status: 'confirmed', confirmedAt: now, confirmedBy: jsonValue({ name: GATEWAY.name }), attention: problem, attentionNote: null, ...(settled ? { attentionDoneAt: now, attentionDoneBy: jsonValue({ name: GATEWAY.name, note: 'Refunded in full' }) } : {}) },
    });
    await markOrder(inv);
    const why = { refunded_unused: 'it is being refunded', wrong_amount: 'it is not the amount of the invoice', invoice_void: 'the invoice was cancelled', invoice_paid: 'the invoice was already paid' }[problem];
    await both(organizationId, 'billing.payment_unused', invoiceId, `${rupees(pay.amountMinor, pay.currency)} arrived for ${inv.number} (${pay.reference}) but was not used, because ${why}`);
    if (problem !== 'refunded_unused') {
      await tellStaff(`Unused payment for invoice ${inv.number}`, `${rupees(pay.amountMinor, pay.currency)} (${pay.reference}) arrived but was not used, because ${why}. Refund it in the Razorpay dashboard.`);
      await mailBusiness(organizationId, paymentUnusedMail(inv, rupees(pay.amountMinor, pay.currency), why, paymentId));
    }
    return false;
  });
}

/** To TeamGoDevs' own billing address, if one is set. The console shows the same under Billing → Online payments. */
async function tellStaff(title: string, body: string) {
  const { email } = await getBillingSettings();
  if (email) sendSystemMail(email, billingStaffMail(title, body));
}

// ---------------------------------------------------------------- asking again

const WAITS = [5, 15, 60, 180, 720];

/** Asks less and less often while something is open. A bank may take some days; after ten, an order nobody has paid is left alone. */
async function planNextCheck(orderId: string) {
  const o = await db().saasOnlineOrder.findUniqueOrThrow({ where: { id: orderId }, include: { payments: { where: { OR: [{ status: 'submitted' }, { refunds: { some: { status: 'pending' } } }] }, select: { id: true } } } });
  const more = o.payments.length ? o.checks < 60 : o.status !== 'paid' && Date.now() - o.createdAt.getTime() < 10 * DAY;
  const minutes = WAITS[o.checks] ?? 1440;
  await db().saasOnlineOrder.update({ where: { id: orderId }, data: { nextCheckAt: more ? new Date(Date.now() + minutes * MINUTE) : null, checks: { increment: 1 } } });
}

/** Asks Razorpay about every payment made for an order. */
export async function syncOrder(order: OnlineOrder) {
  if (!order.gatewayOrderId) return;
  const payments = await fetchOrderPayments(order.gatewayOrderId);
  // Money that has arrived comes last, so an attempt that failed is not told after it.
  const rank = (p: GatewayPayment) => (p.status === 'captured' || p.captured ? 1 : 0);
  for (const p of payments.sort((a, b) => rank(a) - rank(b))) await takeIn(order, p);
  await inOrg(order.organizationId, () => planNextCheck(order.id));
}

/** Staff: ask Razorpay now about everything that was opened for an invoice. */
export async function checkInvoice(invoiceId: string) {
  const gateway = requireOnlinePayment();
  const orders = await withoutTenant('platform billing: online orders of an invoice', () => db().saasOnlineOrder.findMany({ where: { invoiceId, gatewayOrderId: { not: null }, testMode: gateway.test }, orderBy: { id: 'asc' } }));
  try {
    for (const o of orders) {
      await syncOrder(o);
      // A refund that was missed is found only by asking for it.
      for (const p of await inOrg(o.organizationId, () => db().saasPayment.findMany({ where: { onlineOrderId: o.id, capturedAt: { not: null } } }))) await takeIn(o, await fetchPayment(p.gatewayPaymentId!), true);
    }
  } catch (e) {
    if (!(e instanceof GatewayError)) throw e;
    throw new AppError('INVALID_STATE', `${e.message}. Try again in a few minutes.`);
  }
  return { orders: orders.length };
}

// ---------------------------------------------------------------- webhooks

const DISPUTE = 'payment.dispute.';
/** The same list is to be ticked in Razorpay's dashboard: docs/launch/RAZORPAY_GO_LIVE.md. */
export const HANDLED: ReadonlySet<string> = new Set(['payment.authorized', 'payment.captured', 'payment.failed', 'order.paid', 'refund.created', 'refund.processed', 'refund.failed',
  ...['created', 'under_review', 'action_required', 'won', 'lost', 'closed'].map((x) => DISPUTE + x)]);
const CAPTURED = new Set(['payment.captured', 'order.paid']);
const entity = (body: unknown, name: string) => ((body as { payload?: Record<string, { entity?: Record<string, unknown> } | undefined> } | null)?.payload?.[name]?.entity ?? {});

/** Keeps a signed message, once, and works on it after the answer. False when the signature is wrong. */
export async function receiveEvent(raw: Buffer, signature: string, eventId: string | undefined): Promise<boolean> {
  if (!webhookSigned(raw, signature)) return false;
  let body: unknown;
  try { body = JSON.parse(raw.toString('utf8')); } catch { throw new AppError('VALIDATION_FAILED', 'Not a JSON message'); }
  const type = String((body as { event?: unknown } | null)?.event ?? '').slice(0, 60);
  const [order, payment, refund] = [entity(body, 'order'), entity(body, 'payment'), entity(body, 'refund')];
  const id = newId();
  const ours = HANDLED.has(type);
  const row = {
    id, type, eventId: eventId?.slice(0, 100) || createHash('sha256').update(raw).digest('hex'),
    gatewayOrderId: [order.id, payment.order_id].find(isOrderId) ?? null, gatewayPaymentId: [payment.id, refund.payment_id].find(isPaymentId) ?? null,
    ...(ours ? {} : { handledAt: new Date(), outcome: 'not needed' }),
  };
  const { count } = await db().gatewayEvent.createMany({ data: [row], skipDuplicates: true });
  // It is stored: if the queue is down, the regular check takes it from there.
  if (count && ours) await enqueue('billing.gateway-event', { id }).catch((err: unknown) => log.error({ err }, 'event could not be queued'));
  return true;
}

const orderOf = (gatewayOrderId: string) => withoutTenant('online payment: the customer of a Razorpay order', () => db().saasOnlineOrder.findUnique({ where: { gatewayOrderId } }));

async function workOn(e: { type: string; gatewayOrderId: string | null; gatewayPaymentId: string | null }): Promise<string> {
  let order = e.gatewayOrderId ? await orderOf(e.gatewayOrderId) : null;
  // The same Razorpay account may be used for something else.
  if (e.gatewayOrderId && !order) return 'not ours';
  if (!e.gatewayPaymentId) {
    if (!order) return 'not ours';
    await syncOrder(order);
    return 'done';
  }
  const p = await fetchPayment(e.gatewayPaymentId);
  order = p.order_id ? await orderOf(p.order_id) : null;
  if (!order) return 'not ours';
  const ours = order;
  await takeIn(ours, p, e.type.startsWith('refund.'));
  await inOrg(ours.organizationId, () => planNextCheck(ours.id));
  if (e.type.startsWith(DISPUTE)) await recordDispute(ours, p.id, e.type.slice(DISPUTE.length));
  if (CAPTURED.has(e.type) && p.status !== 'captured' && !p.captured) throw new GatewayError('unreachable', 'Razorpay does not show the payment as captured yet');
  return 'done';
}

async function handleEvent(id: string) {
  if (!onlinePayment().ready) return;
  const e = await db().gatewayEvent.findUnique({ where: { id } });
  if (!e || e.handledAt) return;
  await db().gatewayEvent.update({ where: { id }, data: { attempts: { increment: 1 } } });
  const done = (outcome: string) => db().gatewayEvent.update({ where: { id }, data: { handledAt: new Date(), outcome } });
  try {
    await done(await workOn(e));
  } catch (err) {
    if (err instanceof GatewayError && err.kind === 'refused') { log.warn({ event: e.eventId, reason: err.message }, 'event refused'); await done(err.message.slice(0, 200)); return; }
    if (e.attempts >= 20) { log.error({ event: e.eventId, err }, 'event given up'); await done('given up'); return; }
    throw err;
  }
}

defineJob<{ id: string }>('billing.gateway-event', ({ id }) => handleEvent(id), { attempts: 3, backoffMs: 5_000 });

// ---------------------------------------------------------------- the regular check

/** Finds payments whose message got lost, and tells customers about one that failed and was not tried again. Safe to run at any time. */
export async function checkOnlinePayments(now = new Date()) {
  const out = { events: 0, orders: 0, failures: 0, mails: 0 };
  const gateway = onlinePayment();
  if (!gateway.ready) return out;
  let silent = 0;
  const attempt = async (fn: () => Promise<unknown>) => {
    try { await fn(); silent = 0; } catch (err) {
      out.failures++;
      if (err instanceof GatewayError && err.kind === 'unreachable') silent++;
      log.warn({ reason: err instanceof Error ? err.message : 'error' }, 'online payment check failed');
    }
    // No use in asking about all the others when Razorpay is away.
    return silent < 3;
  };

  for (const e of await db().gatewayEvent.findMany({ where: { handledAt: null, receivedAt: { lt: new Date(now.getTime() - 2 * MINUTE) } }, orderBy: [{ attempts: 'asc' }, { receivedAt: 'asc' }], take: 50, select: { id: true } })) {
    out.events++;
    if (!(await attempt(() => handleEvent(e.id)))) return out;
  }

  const due = await withoutTenant('online payments: orders to ask about', () => db().saasOnlineOrder.findMany({ where: { nextCheckAt: { lte: now }, gatewayOrderId: { not: null }, testMode: gateway.test }, orderBy: { nextCheckAt: 'asc' }, take: 100 }));
  for (const o of due) {
    // Taken by one instance only; if it stops half way, the order comes up again.
    const mine = await inOrg(o.organizationId, () => db().saasOnlineOrder.updateMany({ where: { id: o.id, nextCheckAt: o.nextCheckAt }, data: { nextCheckAt: new Date(now.getTime() + 10 * MINUTE) } }));
    if (!mine.count) continue;
    out.orders++;
    const go = await attempt(async () => {
      try { await syncOrder(o); } catch (e) {
        if (e instanceof GatewayError && e.kind === 'refused') await inOrg(o.organizationId, () => planNextCheck(o.id));
        throw e;
      }
    });
    if (!go) return out;
  }

  const failed = await withoutTenant('online payments: failed and not tried again', () =>
    db().saasOnlineOrder.findMany({ where: { status: 'open', testMode: gateway.test, failureMailedAt: null, lastFailedAt: { lt: new Date(now.getTime() - 15 * MINUTE) }, invoice: { status: 'due' }, payments: { none: { status: 'submitted' } } }, include: { invoice: { select: { number: true } } }, take: 100 }));
  for (const o of failed) {
    await inOrgTx(o.organizationId, async () => {
      const { count } = await db().saasOnlineOrder.updateMany({ where: { id: o.id, failureMailedAt: null }, data: { failureMailedAt: now } });
      if (!count) return;
      out.mails++;
      await mailBusiness(o.organizationId, paymentFailedMail({ id: o.invoiceId, number: o.invoice.number }, rupees(o.amountMinor), o.id));
    });
  }
  return out;
}

// ---------------------------------------------------------------- console

/** Staff have dealt with a payment that needed a person. */
export async function settleAttention(paymentId: string, note: string, actor: Actor) {
  const found = await withoutTenant('platform billing: resolve the tenant of a payment', () => db().saasPayment.findUnique({ where: { id: paymentId }, select: { organizationId: true } }));
  if (!found) throw notFound('Payment');
  return inOrgTx(found.organizationId, async () => {
    const { count } = await db().saasPayment.updateMany({ where: { id: paymentId, attention: { not: null }, attentionDoneAt: null, status: 'confirmed' }, data: { attentionDoneAt: new Date(), attentionDoneBy: jsonValue({ id: actor.id, name: actor.name, note }) } });
    if (!count) throw new AppError('INVALID_STATE', 'There is nothing to settle for this payment. One that waits is tried again by itself.');
    const p = await db().saasPayment.findUniqueOrThrow({ where: { id: paymentId } });
    await platformEvent(actor, { action: 'billing.payment_settled', entity: 'saasInvoice', entityId: p.invoiceId, organizationId: found.organizationId, summary: `${p.reference}: ${note}` });
    return p;
  });
}

