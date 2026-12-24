import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { config } from '../../config';

/**
 * The few calls to Razorpay that subscription payments need (https://razorpay.com/docs/api). Errors never carry a key, a
 * header or an answer's body, so they can be logged.
 */
export class GatewayError extends Error {
  constructor(
    /** `refused`: asking again gives the same answer. `unreachable`: it may work later. */
    readonly kind: 'refused' | 'unreachable',
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

const ORDER_ID = /^order_[A-Za-z0-9]{1,40}$/;
const PAYMENT_ID = /^pay_[A-Za-z0-9]{1,40}$/;
export const isOrderId = (v: unknown): v is string => typeof v === 'string' && ORDER_ID.test(v);
export const isPaymentId = (v: unknown): v is string => typeof v === 'string' && PAYMENT_ID.test(v);

const orderSchema = z.object({ id: z.string().regex(ORDER_ID), amount: z.number().int(), amount_due: z.number().int(), currency: z.string(), status: z.string() });
const paymentSchema = z.object({
  id: z.string().regex(PAYMENT_ID), order_id: z.string().nullish(), amount: z.number().int(), currency: z.string(),
  status: z.enum(['created', 'authorized', 'captured', 'refunded', 'failed']),
  captured: z.boolean().nullish(), amount_refunded: z.number().int().nullish(), method: z.string().nullish(), error_description: z.string().nullish(),
});
const refundSchema = z.object({ id: z.string(), amount: z.number().int(), status: z.enum(['pending', 'processed', 'failed']), created_at: z.number() });
const listOf = <T extends z.ZodType>(item: T) => z.object({ items: z.array(item) });

export type GatewayOrder = z.infer<typeof orderSchema>;
export type GatewayPayment = z.infer<typeof paymentSchema>;
export type GatewayRefund = z.infer<typeof refundSchema>;

const TIMEOUT_MS = 8_000;

async function call<T extends z.ZodType>(schema: T, path: string, body?: object): Promise<z.infer<T>> {
  let res: Response;
  let data: unknown;
  try {
    res = await fetch(`${config.RAZORPAY_API_BASE.replace(/\/+$/, '')}/v1${path}`, {
      method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { authorization: `Basic ${Buffer.from(`${config.RAZORPAY_KEY_ID}:${config.RAZORPAY_KEY_SECRET}`).toString('base64')}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body && JSON.stringify(body),
    });
    data = await res.json().catch(() => null);
  } catch (e) {
    throw new GatewayError('unreachable', `Razorpay did not answer (${e instanceof Error ? e.name : 'error'})`);
  }
  if (!res.ok) {
    // 401 and 403 are a wrong key on our side, 429 a limit: all three can be over later.
    const later = res.status >= 500 || [401, 403, 408, 429].includes(res.status);
    const code = (data as { error?: { code?: unknown } } | null)?.error?.code;
    throw new GatewayError(later ? 'unreachable' : 'refused', `Razorpay answered ${res.status}${typeof code === 'string' && /^[A-Z_]{1,60}$/.test(code) ? ` ${code}` : ''}`, res.status);
  }
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw new GatewayError('unreachable', `Razorpay sent an answer that was not understood (${parsed.error.issues[0]?.path.join('.') || 'format'})`);
  return parsed.data;
}

/** `receipt` is our own id for it: at most 40 characters, and new for each order. */
export const createOrder = (o: { amountMinor: number; currency: string; receipt: string; invoice: string }) =>
  call(orderSchema, '/orders', { amount: o.amountMinor, currency: o.currency, receipt: o.receipt, notes: { invoice: o.invoice } });
export const fetchOrder = (id: string) => call(orderSchema, `/orders/${id}`);
export const fetchOrderPayments = async (id: string) => (await call(listOf(paymentSchema), `/orders/${id}/payments`)).items;
export const fetchPayment = (id: string) => call(paymentSchema, `/payments/${id}`);
export const fetchRefunds = async (paymentId: string) => (await call(listOf(refundSchema), `/payments/${paymentId}/refunds?count=100`)).items;

function signed(secret: string, text: string | Buffer, signature: string) {
  const expected = createHmac('sha256', secret).update(text).digest();
  const given = /^[0-9a-f]{64}$/i.test(signature) ? Buffer.from(signature, 'hex') : Buffer.alloc(0);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
/** What the browser brings back after paying. It proves who sent it, not that the money has arrived. */
export const checkoutSigned = (orderId: string, paymentId: string, signature: string) => signed(config.RAZORPAY_KEY_SECRET!, `${orderId}|${paymentId}`, signature);
/** `raw` is the message exactly as it came in. */
export const webhookSigned = (raw: Buffer, signature: string) => signed(config.RAZORPAY_WEBHOOK_SECRET!, raw, signature);
