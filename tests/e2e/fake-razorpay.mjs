/**
 * A stand-in for Razorpay for browser tests, on this computer only: node tests/e2e/fake-razorpay.mjs 4192 http://127.0.0.1:4000
 * Start the API with RAZORPAY_API_BASE=http://127.0.0.1:4192 and the three made-up values below, and the tests with
 * E2E_RAZORPAY=http://127.0.0.1:4192. No money, no account and no connection to Razorpay.
 */
import { createHmac, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';

const [port = '4192', api = 'http://127.0.0.1:4000'] = process.argv.slice(2);
const KEY_SECRET = process.env.RAZORPAY_KEY_SECRET ?? 'fake-key-secret-for-tests';
const HOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET ?? 'fake-webhook-secret-for-tests';
const orders = new Map();
const payments = new Map();
const refunds = [];
const id = (kind) => `${kind}_${randomBytes(7).toString('hex')}`;
const sign = (secret, text) => createHmac('sha256', secret).update(text).digest('hex');

function tell(type, payment, refund) {
  const body = JSON.stringify({ entity: 'event', event: type, payload: { payment: { entity: payment }, ...(refund ? { refund: { entity: refund } } : {}) } });
  return fetch(`${api}/api/v1/webhooks/razorpay`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-razorpay-event-id': id('evt'), 'x-razorpay-signature': sign(HOOK_SECRET, body) }, body }).catch((e) => console.error(e.message));
}

createServer((req, res) => {
  let text = '';
  req.on('data', (c) => { text += c; });
  req.on('end', async () => {
    const say = (status, body) => { res.writeHead(status, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); res.end(JSON.stringify(body)); };
    const [, area, what, part] = req.url.split('?')[0].split('/').slice(0, 5);
    const input = text ? JSON.parse(text) : {};
    // What a person does at Razorpay: /test/pay { order, status, silent } and /test/refund { payment, amount }
    if (area === 'test' && what === 'pay') {
      const o = orders.get(input.order);
      const p = { id: id('pay'), order_id: o.id, amount: o.amount, currency: o.currency, method: 'upi', status: input.status, captured: input.status === 'captured', amount_refunded: 0, error_description: input.status === 'failed' ? 'The payment was declined by your bank.' : null };
      payments.set(p.id, p);
      if (p.captured) { o.status = 'paid'; o.amount_due = 0; }
      if (!input.silent) await tell(`payment.${p.status}`, p);
      say(200, { razorpay_order_id: o.id, razorpay_payment_id: p.id, razorpay_signature: sign(KEY_SECRET, `${o.id}|${p.id}`) });
      return;
    }
    if (area === 'test' && what === 'refund') {
      const p = payments.get(input.payment);
      const r = { id: id('rfnd'), payment_id: p.id, amount: input.amount, status: 'processed', created_at: Math.floor(Date.now() / 1000) };
      refunds.push(r);
      p.amount_refunded += r.amount;
      await tell('refund.processed', p, r);
      say(200, r);
      return;
    }
    if (req.method === 'POST' && what === 'orders') {
      const o = { id: id('order'), ...input, amount_due: input.amount, status: 'created' };
      orders.set(o.id, o);
      say(200, o);
      return;
    }
    const found = (what === 'orders' ? orders : payments).get(part);
    const rest = req.url.split('?')[0].split('/')[4];
    if (!found) say(400, { error: { description: 'The id provided does not exist' } });
    else if (rest === 'payments') say(200, { items: [...payments.values()].filter((p) => p.order_id === part) });
    else if (rest === 'refunds') say(200, { items: refunds.filter((r) => r.payment_id === part) });
    else say(200, found);
  });
}).listen(Number(port), '127.0.0.1', () => console.log(`fake Razorpay on ${port}`));
