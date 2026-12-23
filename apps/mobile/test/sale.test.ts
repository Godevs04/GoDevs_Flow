import { ApiError } from '@/api/client';
import type { Product } from '@/api/types';
import { addToCart, clearCart, needsPrescription, pricedBody, saleBody, setLineDiscount, setQty, useCart } from '@/features/sales/cart';
import { confirmPending, definitelyNotSaved, loadPending, submitSale, usePending } from '@/features/sales/submit';
import { signIn, signOut } from '@/session/store';
import { calls, fail, files, offline, server, session, tokens } from './helpers';

const p = (o: Partial<Product> = {}) => ({ id: 'p1', name: 'Tea', sku: 'T1', unit: 'pcs', tracking: 'none', isWeighed: false, salePriceMinor: 10000, trackInventory: true, drug: null, ...o }) as Product;
const enter = async (org = 'org-a', user = 'user-1') => {
  server((c) => (c.path === '/auth/login' ? { status: 200, body: tokens(1, session({}, org, user)) } : { status: 204 }));
  await signIn({ email: 'a@b.co', password: 'pw' });
};
const body = () => saleBody(useCart.getState(), 'b1', 10000, { method: 'cash' });
const inv = { status: 201, body: { id: 'inv-1' } };
beforeEach(async () => {
  offline(false);
  files.clear();
  await enter();
  clearCart();
  usePending.setState({ pending: null, phase: 'idle', busy: false });
  addToCart(p());
});

test('SALE-003/004 cart quantities, serials and removal', () => {
  addToCart(p());
  expect(useCart.getState().lines[0]!.qtyMilli).toBe(2000);
  addToCart(p({ id: 's', tracking: 'serial' }), { serialNo: 'A' });
  addToCart(p({ id: 's', tracking: 'serial' }), { serialNo: 'A' });
  addToCart(p({ id: 's', tracking: 'serial' }), { serialNo: 'B' });
  addToCart(p({ id: 'none', tracking: 'serial' }));
  expect(useCart.getState().lines.map((l) => [l.product.id, l.qtyMilli])).toEqual([['p1', 2000], ['s', 2000]]);
  setQty('p1', 0);
  expect(useCart.getState().lines).toHaveLength(1);
});

test('the sale sends exactly the priced cart, with no price or tax from the phone', () => {
  setLineDiscount('p1', 500);
  const b = body();
  expect(b.lines).toEqual(pricedBody(useCart.getState(), 'b1').lines);
  expect(JSON.stringify(b)).not.toMatch(/unitPrice|tax/i);
  expect(b.payments).toEqual([{ method: 'cash', amountMinor: 10000 }]);
  expect(saleBody(useCart.getState(), 'b1', 10000, { method: 'credit' }).payments).toEqual([]);
});

test('scheduled medicines ask for a prescription', () => {
  expect(needsPrescription(useCart.getState().lines)).toBe(false);
  addToCart(p({ id: 'rx', drug: { schedule: 'H1' } }));
  expect(needsPrescription(useCart.getState().lines)).toBe(true);
});

test('SALE-006 a saved sale clears the cart and the saved copy', async () => {
  server(() => inv);
  await submitSale(body(), 10000);
  expect(calls).toHaveLength(1);
  expect(useCart.getState().lines).toHaveLength(0);
  expect(usePending.getState()).toMatchObject({ pending: null, phase: 'idle' });
  expect(files.size).toBe(0);
});

test('the request and its key are on the phone before anything is sent', async () => {
  let saved = '';
  server(() => { saved = [...files.values()].join(); return inv; });
  await submitSale(body(), 10000);
  expect(JSON.parse(saved)).toMatchObject({ key: calls[0]!.headers['idempotency-key'], body: calls[0]!.body });
});

test('SALE-007 a double tap sends one request', async () => {
  server(() => new Promise((ok) => setTimeout(() => ok(inv), 10)));
  const first = submitSale(body(), 10000);
  await expect(submitSale(body(), 10000)).rejects.toMatchObject({ code: 'BUSY' });
  await first;
  expect(calls).toHaveLength(1);
});

test.each([['the reply is lost', 'network' as const], ['the server faults', fail(500, 'INTERNAL')], ['a proxy times out', fail(504, 'X')]])('SALE-010/NET-002 when %s, the same request and key are sent again', async (_n, reply) => {
  server(() => reply);
  const b = body();
  await expect(submitSale(b, 10000)).rejects.toMatchObject({ uncertain: true });
  const key = calls[0]!.headers['idempotency-key'];
  expect(calls).toHaveLength(1);
  expect(usePending.getState().phase).toBe('unconfirmed');
  expect(useCart.getState().lines).toHaveLength(1);
  await expect(submitSale(b, 10000)).rejects.toMatchObject({ code: 'BUSY' });
  // The app is closed and opened again.
  usePending.setState({ pending: null, phase: 'idle' });
  loadPending();
  server(() => inv);
  await confirmPending();
  expect(calls[0]!.headers['idempotency-key']).toBe(key);
  expect(calls[0]!.body).toEqual(b);
  expect(files.size).toBe(0);
});

test('SALE-009 a clear refusal releases the cart for correction', async () => {
  server(() => fail(409, 'INSUFFICIENT_STOCK', 'Only 0 in stock'));
  await expect(submitSale(body(), 10000)).rejects.toThrow('Only 0 in stock');
  expect(usePending.getState()).toMatchObject({ pending: null, phase: 'idle' });
  expect(useCart.getState().lines).toHaveLength(1);
});

test('NET-001 offline: nothing is sent and nothing is left pending', async () => {
  offline(true);
  server(() => inv);
  await expect(submitSale(body(), 10000)).rejects.toMatchObject({ code: 'OFFLINE', uncertain: false });
  expect(calls).toHaveLength(0);
  expect(usePending.getState().phase).toBe('idle');
});

test('on a resend, only an answer from the sale itself settles it', () => {
  const e = (status: number, code: string, uncertain = false) => new ApiError(status, code, code, undefined, undefined, uncertain);
  for (const code of ['OFFLINE', 'UNAUTHENTICATED', 'RATE_LIMITED', 'FORBIDDEN', 'CONFLICT', 'SUBSCRIPTION_INACTIVE', 'CANCELLED']) expect(definitelyNotSaved(e(400, code), true)).toBe(false);
  expect(definitelyNotSaved(e(0, 'NETWORK', true), true)).toBe(false);
  expect(definitelyNotSaved(e(409, 'INSUFFICIENT_STOCK'), true)).toBe(true);
  expect(definitelyNotSaved(e(0, 'CANCELLED'), false)).toBe(false);
});

test('an unconfirmed sale stays with its own user and business on a shared phone', async () => {
  server(() => 'network');
  await expect(submitSale(body(), 10000)).rejects.toBeTruthy();
  await signOut();
  await enter('org-b', 'user-2');
  loadPending();
  expect(usePending.getState().pending).toBeNull();
  await signOut();
  await enter();
  loadPending();
  expect(usePending.getState().phase).toBe('unconfirmed');
});
