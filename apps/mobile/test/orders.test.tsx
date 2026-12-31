/** Ordering from a supplier. An order is saved once, and an unfinished one is never lost without asking. */
import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { ReactElement } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { queryClient } from '@/api/hooks';
import type { Product, PurchaseLine, Session } from '@/api/types';
import Home from '@/app/(tabs)/index';
import Profile from '@/app/(tabs)/profile';
import PurchaseOrder from '@/app/purchase-orders/[id]';
import OrderForm from '@/app/purchase-orders/edit';
import PurchaseOrders from '@/app/purchase-orders/index';
import ReportScreen from '@/app/reports/[key]';
import Stock from '@/app/stock/index';
import { chooseOPack, clearOrder, loadOrder, orderBody, orderItem, orderLineErrors, orderTotal, setOLine, setOrder, startChange, startOrder, useOrder, type Order } from '@/features/orders/draft';
import { chargesNoGst, rateNow } from '@/features/receiving/draft';
import { loadPendingOrder, usePendingOrder } from '@/features/orders/submit';
import { chooseBranch, signIn, signOut } from '@/session/store';
import { calls, fail, files, offline, server, session, tokens, type Call } from './helpers';

let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), dismissTo: jest.fn() }, useLocalSearchParams: () => mockParams, useIsFocused: () => true, Stack: { Screen: ({ options }: { options?: { headerRight?: () => unknown } }) => options?.headerRight?.() ?? null } }));
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } };
const page = (items: unknown[]) => ({ items, total: items.length, page: 1, limit: 30 });
const ok = (body: unknown, status = 200) => ({ status, body });
type Reply = { status: number; body?: unknown } | 'network';
const all = { activeModules: ['core', 'pos', 'catalog', 'inventory', 'crm', 'purchasing'] };
const start = async (replies: (c: Call) => Reply | undefined = () => undefined, over: Partial<Session> = {}, user = 'user-1') => {
  server((c) => (c.path === '/auth/login' ? ok(tokens(1, session({ ...all, ...over }, 'org-a', user))) : replies(c) ?? ok(page([]))));
  await signIn({ email: 'a@b.co', password: 'pw' });
  await chooseBranch('b1');
  loadOrder();
  loadPendingOrder();
};
const show = (el: ReactElement) => render(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={queryClient}>{el}</QueryClientProvider></SafeAreaProvider>);
beforeEach(() => { mockParams = {}; offline(false); jest.clearAllMocks(); files.clear(); clearOrder(); usePendingOrder.setState({ pending: null, phase: 'idle', busy: false }); });
afterEach(async () => { await signOut(); });

const make = (id: string, over: object = {}) => ({ id, name: id, sku: id, unit: 'pcs', kind: 'standard', tracking: 'none', taxRate: 1800, trackInventory: true, purchasePriceMinor: 2000, packs: [], ...over }) as unknown as Product;
const chips = make('Chips', { packs: [{ id: 'case', name: 'case', sizeMilli: 24_000, forPurchase: true, forSale: true }, { id: 'shelf', name: 'tray', sizeMilli: 6000, forPurchase: false, forSale: true }] });
const soap = make('Soap', { purchasePriceMinor: 3333, taxRate: 500 });
const anbu = { id: 's1', name: 'Anbu Traders' };
const line = (productId: string, qtyMilli: number, over: object = {}) => ({ productId, name: productId, unit: 'pcs', qtyMilli, receivedQtyMilli: 0, unitPriceMinor: 2000, taxRate: 1800, totalMinor: 0, ...over }) as PurchaseLine;
const order = (over: object = {}) => ({ id: 'o1', number: 'PO-1', date: '2026-12-01', status: 'draft', supplierId: 's1', supplier: { name: 'Anbu Traders' }, branchId: 'b1', warehouseId: 'w1', totalMinor: 1, taxableMinor: 1, taxMinor: 0, note: 'Before noon', expectedDate: '2026-12-31T00:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z', lines: [line('Chips', 5000)], ...over }) as unknown as Order;
const d = () => useOrder.getState();
const posts = () => calls.filter((c) => c.method === 'POST' && c.path === '/purchase-orders');
const ready = () => { startOrder('b1', anbu); orderItem(chips); };
const products = (c: Call) => (c.path === '/products/Chips' ? ok({ product: chips }) : c.path === '/products/Soap' ? ok({ product: soap }) : undefined);

test('PUR-010 scans count one more, and a case is ordered and priced as a case', () => {
  startOrder('b1', anbu);
  orderItem(chips); orderItem(chips); orderItem(chips, 'case');
  expect(d().lines.map((l) => [l.packId, l.qty, l.rate])).toEqual([[null, '2', '20'], ['case', '1', '480']]);
  expect(orderItem(chips, 'shelf')).toMatch(/not bought in that pack/);
  expect(orderItem(make('Haircut', { kind: 'service' }))).toMatch(/not something you order/);
  chooseOPack(d().lines[1]!, null);
  expect(d().lines[1]).toMatchObject({ packId: null, rate: '20' });
});

test('PUR-011 the server gets paise, thousandths and basis points; the total is the shared calculation', () => {
  startOrder('b1', anbu);
  orderItem(chips, 'case'); orderItem(soap);
  setOLine(d().lines[1]!.key, { qty: '3', discount: '2.5' });
  setOrder({ expected: '2026-12-31', note: ' Before noon ' });
  expect(orderBody(d(), 's1', 'b1', true)).toEqual({
    supplierId: 's1', branchId: 'b1', warehouseId: undefined, expectedDate: '2026-12-31', note: 'Before noon', submit: true,
    lines: [{ productId: 'Chips', unitId: 'case', qtyMilli: 1000, unitPriceMinor: 48_000, discountRate: undefined, taxRate: undefined }, { productId: 'Soap', unitId: undefined, qtyMilli: 3000, unitPriceMinor: 3333, discountRate: 250, taxRate: undefined }],
  });
  // 480.00 + 18% = 566.40; 99.99 less 2.5% = 97.49, + 5% = 102.36; together 668.76, rounded to the rupee.
  expect(orderTotal(d().lines, false)).toMatchObject({ taxableMinor: 57_749, totalMinor: 66_900 });
  setOLine(d().lines[1]!.key, { taxRate: 1800 });
  expect(orderBody(d(), 's1', 'b1', true).lines[1]).toMatchObject({ taxRate: 1800 });
});

test('PUR-026 a supplier without a GSTIN charges no GST, and shoes follow their price', () => {
  startOrder('b1', { ...anbu, gstin: null });
  orderItem(chips, 'case');
  setOLine(d().lines[0]!.key, { taxRate: 1800 });
  expect(chargesNoGst(d().supplier)).toBe(true);
  expect(orderBody(d(), 's1', 'b1', true).lines[0]!.taxRate).toBeUndefined();
  expect(orderTotal(d().lines, true)).toMatchObject({ taxMinor: 0, totalMinor: 48_000 });
  // A draft from before the app knew: nothing is claimed about the supplier.
  expect(chargesNoGst({ id: 's1', name: 'Anbu' })).toBe(false);

  startOrder('b1', { ...anbu, gstin: '33ABCDE1234F1Z5' });
  orderItem(make('Shoe', { purchasePriceMinor: 250_000, taxRate: 500, details: { gstByPrice: true } }));
  const shoe = () => d().lines[0]!;
  expect(rateNow(shoe(), false)).toBe(500);
  setOLine(shoe().key, { rate: '2500.01' });
  expect(rateNow(shoe(), false)).toBe(1800);
  setOLine(shoe().key, { discount: '1' });
  expect(rateNow(shoe(), false)).toBe(500);
  expect(orderBody(d(), 's1', 'b1', true).lines[0]!.taxRate).toBeUndefined();
});

test('PUR-012 mistakes are named before anything is sent', async () => {
  startOrder('b1', anbu);
  orderItem(chips, 'case');
  const l = d().lines[0]!;
  expect(orderLineErrors({ ...l, qty: '0' })).toEqual({ qtyMilli: 'Enter how many to order' });
  expect(orderLineErrors({ ...l, qty: '1.5' })).toEqual({ qtyMilli: 'Whole case only' });
  expect(orderLineErrors({ ...l, rate: 'x', discount: '101' })).toEqual({ unitPriceMinor: 'Enter the rate before GST', discountRate: 'Enter a percentage up to 100' });
  await start();
  ready();
  setOLine(d().lines[0]!.key, { qty: '' });
  await show(<OrderForm />);
  await fireEvent.press(await screen.findByText('Complete the items'));
  await fireEvent.press(await screen.findByText('Done'));
  expect((await screen.findAllByText('Enter how many to order')).length).toBeGreaterThan(0);
  expect(posts()).toHaveLength(0);
});

test('PUR-013 a new order is sent for approval and opened', async () => {
  await start((c) => (c.method === 'POST' && c.path === '/purchase-orders' ? ok(order({ status: 'pending_approval' }), 201) : undefined));
  ready();
  await show(<OrderForm />);
  await fireEvent.press(await screen.findByText('Send for approval'));
  await waitFor(() => expect(router.push).toHaveBeenCalledWith({ pathname: '/purchase-orders/[id]', params: { id: 'o1' } }));
  expect(posts()[0]!.body).toMatchObject({ supplierId: 's1', branchId: 'b1', submit: true, lines: [{ productId: 'Chips', qtyMilli: 1000, unitPriceMinor: 2000 }] });
  expect(posts()[0]!.headers['idempotency-key']).toBeTruthy();
  expect(d().lines).toHaveLength(0);
});

test('PUR-014 a lost reply never makes a second order: the same request goes again with the same key', async () => {
  let n = 0;
  await start((c) => (c.method === 'POST' && c.path === '/purchase-orders' ? (++n === 1 ? 'network' : ok(order())) : undefined));
  ready();
  await show(<OrderForm />);
  await fireEvent.press(await screen.findByText('Save draft'));
  expect(await screen.findByText(/may or may not be saved. Do not enter it again/)).toBeTruthy();
  expect([...files.keys()].some((k) => k.includes('pending-order'))).toBe(true);
  await fireEvent.press(screen.getByText('Check and finish this order'));
  await waitFor(() => expect(router.push).toHaveBeenCalled());
  const [a, b] = posts();
  expect(posts()).toHaveLength(2);
  expect(b!.headers['idempotency-key']).toBe(a!.headers['idempotency-key']);
  expect(b!.body).toEqual(a!.body);
  expect(d().lines).toHaveLength(0);
});

test('PUR-015 a refusal keeps everything and shows the reason at its item', async () => {
  await start((c) => (c.method === 'POST' && c.path === '/purchase-orders' ? fail(422, 'VALIDATION_FAILED', 'Check the order', { fields: { 'lines.0.unitPriceMinor': 'This rate is too high', expectedDate: 'Choose a later day' } }) : undefined));
  ready();
  await show(<OrderForm />);
  await fireEvent.press(await screen.findByText('Save draft'));
  expect(await screen.findByText('Check the order Nothing was saved.')).toBeTruthy();
  expect(screen.getByText('Choose a later day')).toBeTruthy();
  await fireEvent.press(screen.getByText('Chips'));
  expect(await screen.findByLabelText('Rate per pcs, before GST, This rate is too high')).toBeTruthy();
  expect(d().lines).toHaveLength(1);
  expect(usePendingOrder.getState().phase).toBe('idle');
});

test('PUR-016 offline: nothing is sent or queued', async () => {
  await start();
  ready();
  await show(<OrderForm />);
  await screen.findByText('Save draft');
  offline(true);
  await fireEvent.press(screen.getByText('Save draft'));
  await waitFor(() => expect(usePendingOrder.getState()).toMatchObject({ phase: 'idle', busy: false }));
  expect(posts()).toHaveLength(0);
  expect(d().lines).toHaveLength(1);
});

test('PUR-017 a waiting order opens as it was saved, in its packs, and the change replaces it', async () => {
  mockParams = { id: 'o1' };
  const o = order({ status: 'pending_approval', lines: [line('Chips', 48_000, { unitId: 'case', unitName: 'case', unitQtyMilli: 24_000 }), line('Gone', 2000)] });
  await start((c) => (c.method === 'PATCH' ? ok(o) : c.path === '/purchase-orders/o1' ? ok(o) : c.path === '/products/Gone' ? fail(404, 'NOT_FOUND') : products(c)));
  const detail = await show(<PurchaseOrder />);
  await fireEvent.press(await screen.findByLabelText('Change this order'));
  await waitFor(() => expect(router.push).toHaveBeenCalledWith('/purchase-orders/edit'));
  expect(d()).toMatchObject({ edit: { id: 'o1' }, expected: '2026-12-31', note: 'Before noon', warehouseId: 'w1', changed: false });
  expect(d().lines.map((l) => l.item.name)).toEqual(['Chips', 'Gone']);
  await detail.unmount();
  await show(<OrderForm />);
  expect(await screen.findByText(/has to be approved as it is then/)).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText('Note to the supplier (optional)'), 'After noon');
  await fireEvent.press(screen.getByText('Send for approval'));
  await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
  expect(calls.find((c) => c.method === 'PATCH')).toMatchObject({ path: '/purchase-orders/o1', body: { supplierId: 's1', warehouseId: 'w1', expectedDate: '2026-12-31', note: 'After noon', submit: true, lines: [{ productId: 'Chips' }, { productId: 'Gone', qtyMilli: 2000 }] } });
  expect(posts()).toHaveLength(0);
});

test('PUR-018 an order saved or approved by someone else meanwhile is not overwritten', async () => {
  await start((c) => (c.path === '/purchase-orders/o1' ? ok(order({ status: 'approved', updatedAt: '2026-12-02T10:00:00.000Z' })) : undefined));
  startChange(order(), new Map([['Chips', chips]]));
  await show(<OrderForm />);
  expect(await screen.findByText(/PO-1 was saved or approved since you opened it/)).toBeTruthy();
  await fireEvent.press(screen.getByText('Save draft'));
  expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
});

test('PUR-025 a change made while the form is open is noticed at saving', async () => {
  let updatedAt = order().updatedAt;
  await start((c) => (c.path === '/purchase-orders/o1' ? ok(order({ updatedAt })) : undefined));
  startChange(order(), new Map([['Chips', chips]]));
  await show(<OrderForm />);
  await screen.findByText('Save draft');
  await waitFor(() => expect(calls.some((c) => c.path === '/purchase-orders/o1')).toBe(true));
  updatedAt = '2026-12-02T10:00:00.000Z';
  await fireEvent.press(screen.getByText('Save draft'));
  expect(await screen.findByText('PO-1 changed meanwhile. Nothing was saved.')).toBeTruthy();
  expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
  expect(d().lines).toHaveLength(1);
});

test('PUR-019 roles: making and changing an order each need their right', async () => {
  mockParams = { id: 'o1' };
  await start((c) => (c.path === '/purchase-orders/o1' ? ok(order()) : undefined), { grants: ['purchasing.order.view'] });
  startOrder('b1');
  const form = await show(<OrderForm />);
  expect(await screen.findByText('No access')).toBeTruthy();
  await form.unmount();
  const list = await show(<PurchaseOrders />);
  expect(await screen.findByText('All')).toBeTruthy();
  expect(screen.queryByText('New order')).toBeNull();
  await list.unmount();
  await show(<PurchaseOrder />);
  expect(await screen.findByText('Chips')).toBeTruthy();
  expect(screen.queryByLabelText('Change this order')).toBeNull();
});

test('PUR-020 an approved order cannot be changed', async () => {
  mockParams = { id: 'o1' };
  await start((c) => (c.path === '/purchase-orders/o1' ? ok(order({ status: 'approved' })) : undefined));
  await show(<PurchaseOrder />);
  expect(await screen.findByText('Receive goods')).toBeTruthy();
  expect(screen.queryByLabelText('Change this order')).toBeNull();
});

test('PUR-021 an unfinished order is offered again, and thrown away only after asking', async () => {
  await start();
  ready();
  await show(<PurchaseOrders />);
  expect(await screen.findByText('Not finished')).toBeTruthy();
  await fireEvent.press(screen.getByText('New order'));
  expect(await screen.findByText('Discard the unfinished order?')).toBeTruthy();
  expect(d().lines).toHaveLength(1);
  expect(router.push).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('Discard and go on'));
  await waitFor(() => expect(router.push).toHaveBeenCalledWith('/purchase-orders/edit'));
  expect(d()).toMatchObject({ lines: [], supplier: null, branchId: 'b1' });
});

test('PUR-022 low stock leads to what to reorder, and that fills an order for each supplier', async () => {
  mockParams = { filter: 'low' };
  const rows = [{ productId: 'Chips', name: 'Chips', suggested: 12_000, supplierId: 's1', supplier: 'Anbu Traders', price: 1900 }, { productId: 'Soap', name: 'Soap', suggested: 5000, supplierId: null }, { productId: 'Full', name: 'Full', suggested: 0, supplierId: 's1', supplier: 'Anbu Traders' }];
  await start((c) => (c.path.startsWith('/reports/reorder') ? ok({ columns: [{ key: 'name', label: 'Item' }], rows }) : products(c)));
  const stock = await show(<Stock />);
  await fireEvent.press(await screen.findByText('See what to order'));
  expect(router.push).toHaveBeenCalledWith({ pathname: '/reports/[key]', params: { key: 'reorder' } });
  await stock.unmount();
  mockParams = { key: 'reorder' };
  await show(<ReportScreen />);
  expect(await screen.findByText('No known supplier')).toBeTruthy();
  expect(screen.getAllByText(/^1 item, with the quantities suggested/)).toHaveLength(2);
  await fireEvent.press(screen.getByText('Anbu Traders'));
  await waitFor(() => expect(router.push).toHaveBeenCalledWith('/purchase-orders/edit'));
  expect(d().supplier).toEqual(anbu);
  expect(d().lines.map((l) => [l.item.id, l.qty, l.rate])).toEqual([['Chips', '12', '19']]);
});

test('PUR-023 the draft survives closing the app and never shows to someone else', async () => {
  await start();
  ready();
  await signOut();
  expect(d().lines).toHaveLength(0);
  await start(undefined, {}, 'user-2');
  expect(d().lines).toHaveLength(0);
  await signOut();
  await start();
  expect(d()).toMatchObject({ supplier: anbu, changed: true, lines: [{ qty: '1' }] });
});

test('PUR-024 an order without a clear reply is announced on Home and before signing out', async () => {
  await start(() => fail(404, 'NOT_FOUND', 'Not here'));
  usePendingOrder.setState({ pending: { key: 'k1', body: { lines: [{}] } as never, totalMinor: 23_600, at: '2026-12-23T17:01:00.000Z' }, phase: 'unconfirmed', busy: false });
  const home = await show(<Home />);
  expect(await screen.findByText(/A purchase order of ₹236.00.* was not confirmed/)).toBeTruthy();
  await fireEvent.press(screen.getByText('Check this order'));
  expect(router.push).toHaveBeenCalledWith('/purchase-orders/edit');
  await home.unmount();
  await show(<Profile />);
  await fireEvent.press(screen.getByText('Sign out'));
  expect(await screen.findByText(/The unconfirmed order stays on this phone until you sign in here again/)).toBeTruthy();
});
