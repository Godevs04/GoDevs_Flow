/** The unfinished bill survives closing the app, and belongs to one person: the next one on this phone never sees it. */
import type { Product } from '@/api/types';
import { addToCart, clearCart, loadCart, useCart } from '@/features/sales/cart';
import { signIn, signOut } from '@/session/store';
import { files, offline, server, session, tokens } from './helpers';

const tea = { id: 'p1', name: 'Tea', sku: 'T1', unit: 'pcs', tracking: 'none', isWeighed: false, salePriceMinor: 10000, trackInventory: true, drug: null } as Product;
const enter = async (user: string) => {
  server((c) => (c.path === '/auth/login' ? { status: 200, body: tokens(1, session({}, 'org-a', user)) } : { status: 204 }));
  await signIn({ email: 'a@b.co', password: 'pw' });
  loadCart();
};
const names = () => useCart.getState().lines.map((l) => l.product.name);
beforeEach(async () => {
  offline(false);
  files.clear();
  await enter('asha');
});

test('closing and reopening the app keeps the bill', () => {
  addToCart(tea);
  const kept = new Map(files);
  clearCart(); // what a fresh start of the app begins with
  kept.forEach((v, k) => files.set(k, v));
  loadCart();
  expect(names()).toEqual(['Tea']);
});

test('signing out hides the bill from the next person and keeps it for its owner', async () => {
  addToCart(tea);
  await signOut();
  expect(names()).toEqual([]);
  await enter('ravi');
  expect(names()).toEqual([]);
  addToCart({ ...tea, id: 'p2', name: 'Coffee' });
  await signOut();
  await enter('asha');
  expect(names()).toEqual(['Tea']);
});

test('a finished or emptied bill leaves nothing on the phone, and a damaged copy is ignored', () => {
  addToCart(tea);
  expect(files.size).toBe(1);
  clearCart();
  expect(files.size).toBe(0);
  addToCart(tea);
  files.set([...files.keys()][0]!, '{broken');
  loadCart();
  expect(names()).toEqual([]);
});
