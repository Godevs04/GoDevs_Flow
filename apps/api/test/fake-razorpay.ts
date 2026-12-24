/**
 * A stand-in for Razorpay, on this computer only. It answers the calls the API makes, lets a test pay, fail and refund, and
 * sends signed webhooks to the API as Razorpay does. Written after https://razorpay.com/docs/api and /docs/webhooks.
 */
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll } from 'vitest';
import { config } from '../src/config';
import { db } from '../src/db/client';
import { drainJobs, setRetryBackoffScale } from '../src/lib/jobs/queue';
import { runWithTenant } from '../src/lib/tenant-context';
import { ownerOfInvoice } from '../src/modules/platform/billing.service';
import { startCheckout } from '../src/modules/platform/online-payments.service';
import { api } from './helpers';

const KEYS = { RAZORPAY_KEY_ID: 'rzp_test_FakeKeyForTests', RAZORPAY_KEY_SECRET: 'fake-key-secret-for-tests', RAZORPAY_WEBHOOK_SECRET: 'fake-webhook-secret-for-tests' };
type Status = 'created' | 'authorized' | 'captured' | 'refunded' | 'failed';
interface Order { id: string; amount: number; currency: string; receipt: string; status: string; amount_due: number; notes: object }
interface Payment { id: string; entity: 'payment'; order_id: string; amount: number; currency: string; status: Status; captured: boolean; amount_refunded: number; refund_status: string | null; method: string; error_description: string | null; email: string; contact: string }
interface Refund { id: string; entity: 'refund'; amount: number; payment_id: string; status: 'pending' | 'processed' | 'failed'; created_at: number }

const newId = (kind: string) => `${kind}_${randomBytes(7).toString('hex')}`;
const hmac = (secret: string, text: string) => createHmac('sha256', secret).update(text).digest('hex');

class FakeRazorpay {
  orders = new Map<string, Order>();
  payments = new Map<string, Payment>();
  refunds = new Map<string, Refund>();
  /** Every call the API made: "POST /v1/orders". */
  calls: string[] = [];
  /** Set to answer every call with this status, or 'hang-up' to close the connection. */
  broken: number | 'hang-up' | null = null;
  delayMs = 0;
  private server: Server | null = null;

  async start() {
    this.server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => setTimeout(() => {
        const say = (status: number, body: object) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
        const refuse = (status: number, description: string) => say(status, { error: { code: status >= 500 ? 'SERVER_ERROR' : 'BAD_REQUEST_ERROR', description } });
        const path = req.url!.split('?')[0]!;
        this.calls.push(`${req.method} ${path}`);
        if (this.broken === 'hang-up') { req.socket.destroy(); return; }
        if (this.broken) { refuse(this.broken, 'Broken for a test'); return; }
        if (req.headers.authorization !== `Basic ${Buffer.from(`${KEYS.RAZORPAY_KEY_ID}:${KEYS.RAZORPAY_KEY_SECRET}`).toString('base64')}`) { refuse(401, 'Authentication failed'); return; }
        if (req.method === 'POST' && path === '/v1/orders') {
          const b = JSON.parse(Buffer.concat(chunks).toString()) as { amount: number; currency: string; receipt: string; notes: object };
          if (!Number.isInteger(b.amount) || b.amount < 100 || b.currency !== 'INR' || b.receipt.length > 40 || [...this.orders.values()].some((o) => o.receipt === b.receipt)) { refuse(400, 'Invalid order'); return; }
          const o: Order = { id: newId('order'), ...b, status: 'created', amount_due: b.amount };
          this.orders.set(o.id, o);
          say(200, { entity: 'order', ...o });
          return;
        }
        const [, , what, id, part] = path.split('/');
        const found = what === 'orders' ? this.orders.get(id!) : what === 'payments' ? this.payments.get(id!) : undefined;
        if (req.method !== 'GET' || !found) { refuse(400, 'The id provided does not exist'); return; }
        const list = (items: object[]) => say(200, { entity: 'collection', count: items.length, items });
        if (!part) say(200, found);
        else if (what === 'orders' && part === 'payments') list([...this.payments.values()].filter((p) => p.order_id === id));
        else if (what === 'payments' && part === 'refunds') list([...this.refunds.values()].filter((r) => r.payment_id === id));
        else refuse(404, 'No such address');
      }, this.delayMs));
    });
    await new Promise<void>((r) => this.server!.listen(0, '127.0.0.1', r));
    return `http://127.0.0.1:${(this.server!.address() as AddressInfo).port}`;
  }
  stop() { return new Promise<void>((r) => { this.server?.closeAllConnections(); this.server?.close(() => r()); }); }

  /** A person pays, or tries to. Nobody is told yet. */
  pay(orderId: string, over: Partial<Pick<Payment, 'status' | 'amount' | 'currency' | 'error_description' | 'method'>> = {}) {
    const o = this.orders.get(orderId)!;
    const p: Payment = { id: newId('pay'), entity: 'payment', order_id: orderId, amount: o.amount, currency: o.currency, status: 'created', captured: false, amount_refunded: 0, refund_status: null, method: 'upi', error_description: null, email: 'payer@example.test', contact: '+919000000000', ...over };
    this.payments.set(p.id, p);
    this.set(p.id, over.status ?? 'captured');
    return p.id;
  }
  set(paymentId: string, status: Status) {
    const p = this.payments.get(paymentId)!;
    const o = this.orders.get(p.order_id)!;
    p.status = status;
    if (status === 'captured') { p.captured = true; o.status = 'paid'; o.amount_due = 0; } else if (o.status === 'created') o.status = 'attempted';
    if (status === 'failed') p.error_description ??= 'Payment was unsuccessful as the UPI app was closed.';
  }
  refund(paymentId: string, amount?: number, status: Refund['status'] = 'processed') {
    const p = this.payments.get(paymentId)!;
    const r: Refund = { id: newId('rfnd'), entity: 'refund', amount: amount ?? p.amount, payment_id: paymentId, status, created_at: Math.floor(Date.now() / 1000) };
    this.refunds.set(r.id, r);
    p.amount_refunded += r.amount;
    p.refund_status = p.amount_refunded >= p.amount ? 'full' : 'partial';
    if (p.refund_status === 'full') p.status = 'refunded';
    return r.id;
  }
  /** What the browser gets after paying. */
  answer(paymentId: string) {
    const p = this.payments.get(paymentId)!;
    return { razorpay_order_id: p.order_id, razorpay_payment_id: p.id, razorpay_signature: hmac(KEYS.RAZORPAY_KEY_SECRET, `${p.order_id}|${p.id}`) };
  }
  event(type: string, id: string) {
    const refund = this.refunds.get(id);
    const payment = this.payments.get(refund?.payment_id ?? id);
    return JSON.stringify({
      entity: 'event', event: type, created_at: Math.floor(Date.now() / 1000),
      payload: { ...(payment ? { payment: { entity: payment } } : {}), ...(refund ? { refund: { entity: refund } } : {}), ...(type === 'order.paid' && payment ? { order: { entity: this.orders.get(payment.order_id) } } : {}) },
    });
  }
  /** Sends a webhook. Does not wait for the work that follows the answer: see `drainJobs`. */
  send(type: string, id: string, opts: { eventId?: string; signature?: string; body?: string } = {}) {
    const body = opts.body ?? this.event(type, id);
    return api().post('/api/v1/webhooks/razorpay').set('content-type', 'application/json').set('x-razorpay-event-id', opts.eventId ?? `evt_${randomUUID().slice(0, 12)}`)
      .set('x-razorpay-signature', opts.signature ?? hmac(KEYS.RAZORPAY_WEBHOOK_SECRET, body)).send(body);
  }
}

export const razorpay = new FakeRazorpay();

/** Call once at the top of a test file that pays. */
export function useFakeRazorpay() {
  const before = { ...KEYS, RAZORPAY_API_BASE: config.RAZORPAY_API_BASE } as Record<string, string | undefined>;
  beforeAll(async () => {
    for (const k of Object.keys(KEYS) as (keyof typeof KEYS)[]) before[k] = config[k];
    Object.assign(config, KEYS, { RAZORPAY_API_BASE: await razorpay.start() });
    setRetryBackoffScale(0);
  });
  afterAll(async () => {
    Object.assign(config, before);
    setRetryBackoffScale(1);
    await razorpay.stop();
  });
}

const ACTOR = { kind: 'tenant' as const, name: 'Owner' };

/** Opens an invoice for payment and returns Razorpay's order id. */
export async function openPayment(invoiceId: string) {
  const c = await startCheckout(await ownerOfInvoice(invoiceId), invoiceId, ACTOR);
  if (c.state !== 'open') throw new Error(`Invoice is ${c.state}`);
  return c.orderId;
}

/** Razorpay tells the API about a payment, and the work that follows is done. */
export async function tell(type: string, id: string, opts?: Parameters<FakeRazorpay['send']>[2]) {
  const r = await razorpay.send(type, id, opts);
  if (r.status !== 200) throw new Error(`webhook refused: ${r.status} ${JSON.stringify(r.body)}`);
  await drainJobs();
}

/** The bank has agreed, but the money has not arrived. */
export async function payLater(invoiceId: string) {
  const paymentId = razorpay.pay(await openPayment(invoiceId), { status: 'authorized' });
  await tell('payment.authorized', paymentId);
  return paymentId;
}

/** Pays an invoice the way a customer does: Razorpay takes the money and tells the API. Throws when the invoice was not paid by it. */
export async function payOnline(invoiceId: string) {
  const paymentId = razorpay.pay(await openPayment(invoiceId));
  await tell('payment.captured', paymentId);
  const now = await paymentRow(invoiceId, paymentId);
  if (now.invoice.status !== 'paid' || now.payment.status !== 'confirmed' || now.payment.attention) throw new Error(`not used: ${now.payment.attention} ${now.payment.attentionNote}`);
  return { paymentId, ...now };
}

export async function paymentRow(invoiceId: string, gatewayPaymentId: string) {
  return runWithTenant({ organizationId: await ownerOfInvoice(invoiceId) }, async () => ({
    payment: await db().saasPayment.findUniqueOrThrow({ where: { gatewayPaymentId }, include: { refunds: true } }),
    invoice: await db().saasInvoice.findUniqueOrThrow({ where: { id: invoiceId } }),
  }));
}
