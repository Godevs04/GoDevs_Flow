/** Advanced wholesale on the phone, several photos of an item, and notices about batches that expire. */
import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import type { ReactElement } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { queryClient } from '@/api/hooks';
import type { Product, Session } from '@/api/types';
import BackOrders from '@/app/back-orders';
import Dealers from '@/app/dealers';
import PriceListScreen from '@/app/price-lists/[id]';
import SalesOrderScreen from '@/app/sales-orders/[id]';
import Expiring from '@/app/stock/expiring';
import { DealerPanels, toRate } from '@/features/dealers';
import { readDays } from '@/features/expiry-notices';
import { ItemPhoto } from '@/features/items/ItemPhoto';
import { dayOf, listBody, listState, type FullList } from '@/features/price-lists';
import { reportsFor } from '@/features/reports';
import { mobileHref } from '@/lib/links';
import { chooseBranch, signIn, signOut } from '@/session/store';
import { calls, fail, offline, server, session, tokens, type Call } from './helpers';

let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() }, useLocalSearchParams: () => mockParams, useIsFocused: () => true, Stack: { Screen: () => null } }));
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } };
const page = (items: unknown[], over: object = {}) => ({ items, total: items.length, page: 1, limit: 30, ...over });
const ok = (body: unknown, status = 200) => ({ status, body });
const show = async (el: ReactElement, reply: (c: Call) => { status: number; body?: unknown } | 'network' | undefined = () => undefined, over: Partial<Session> = {}) => {
  const s = session({ activeModules: ['core', 'pos', 'catalog', 'inventory', 'crm', 'purchasing', 'wholesale'], ...over });
  server((c) => (c.path === '/auth/login' ? ok(tokens(1, s)) : reply(c) ?? (c.path === '/settings/trade' ? ok({}) : ok(page([])))));
  await signIn({ email: 'a@b.co', password: 'pw' });
  await chooseBranch('b1');
  return render(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={queryClient}>{el}</QueryClientProvider></SafeAreaProvider>);
};
beforeEach(() => { offline(false); jest.clearAllMocks(); mockParams = {}; });
afterEach(async () => { await signOut(); });
const sent = (method: string, path: string) => calls.filter((c) => c.method === method && c.path === path);
const GROWTH = ['wholesale.pricelist.view', 'wholesale.pricelist.manage', 'wholesale.order.view', 'wholesale.order.create', 'catalog.product.view'];

const list = { id: 'l1', name: 'Dealers', note: null, startsAt: '2026-12-31T18:30:00.000Z', endsAt: '2027-03-31T18:29:59.999Z', minOrderQtyMilli: 12_000, priority: 5, version: 2,
  items: [{ productId: 'p1', minQtyMilli: 0, priceMinor: 139_000, product: { name: 'Runner', sku: 'R', salePriceMinor: 160_000 } }, { productId: 'p1', minQtyMilli: 24_000, priceMinor: 134_000, product: { name: 'Runner', sku: 'R', salePriceMinor: 160_000 } }],
  rules: [{ categoryId: 'c1', category: { name: 'Women' }, minQtyMilli: 0, discountRate: 800 }], classes: [{ id: 'k1', name: 'Gold' }], assigned: [], customers: [{ id: 'd1', name: 'Pollachi Shoe Mart' }] } satisfies FullList;
const versions = page([{ id: 'v3', version: 3, status: 'pending', createdAt: '2026-12-26T05:00:00Z', createdByName: 'Vijay', decidedByName: null, decisionNote: null, content: { items: [{ productId: 'p1', name: 'Runner', minQtyMilli: 0, priceMinor: 120_000 }] } }]);
const lists = (c: Call) => (c.path === '/price-lists/l1/versions' ? ok(versions) : c.path === '/price-lists/l1' ? ok(c.method === 'GET' ? list : { id: 'l1', waiting: false }) : c.path === '/dealer-classes' ? ok(page([{ id: 'k1', name: 'Gold', discountRate: 500, creditLimitMinor: null, creditDays: 45, customerCount: 1, priceLists: [] }])) : undefined);

test('a price list keeps its Indian days, and without advanced wholesale only names and prices are sent', () => {
  expect([dayOf(list.startsAt), dayOf(list.endsAt)]).toEqual(['2027-01-01', '2027-03-31']);
  expect(listState(list, new Date('2026-12-31T18:00:00Z')).label).toBe('Not yet');
  expect(listState(list, new Date('2026-12-31T19:00:00Z')).label).toBe('In use');
  expect(listState(list, new Date('2027-03-31T19:00:00Z')).label).toBe('Over');
  expect(listBody(list, list.items, true)).toEqual({ name: 'Dealers', note: undefined, startsAt: '2027-01-01', endsAt: '2027-03-31', minOrderQtyMilli: 12_000, priority: 5, items: [{ productId: 'p1', minQtyMilli: 0, priceMinor: 139_000 }, { productId: 'p1', minQtyMilli: 24_000, priceMinor: 134_000 }], rules: [{ categoryId: 'c1', minQtyMilli: 0, discountRate: 800 }], classIds: ['k1'], customerIds: [] });
  expect(listBody(list, list.items, false)).toEqual({ name: 'Dealers', note: undefined, items: [{ productId: 'p1', minQtyMilli: 0, priceMinor: 139_000 }] });
});

test('percentages and days are read as typed, and nonsense is refused', () => {
  expect(['5', '2.5', '', '100', '101', '-1', 'abc'].map(toRate)).toEqual([500, 250, 0, 10_000, null, null, null]);
  expect(['30, 15,7', '7 7 30', '', '0', '400', '1,2,3,4,5,6,7', 'x'].map(readDays)).toEqual([[30, 15, 7], [30, 7], [], null, null, null, null]);
});

test('changes one price of a list and leaves the rest of it alone', async () => {
  mockParams = { id: 'l1' };
  await show(<PriceListScreen />, lists);
  await fireEvent.press((await screen.findAllByText('Runner'))[0]!);
  await fireEvent.changeText(screen.getByLabelText('Price'), '1350');
  await fireEvent.press(screen.getByText('Save price'));
  await waitFor(() => expect(sent('PUT', '/price-lists/l1')).toHaveLength(1));
  expect(sent('PUT', '/price-lists/l1')[0]!.body).toMatchObject({ startsAt: '2027-01-01', classIds: ['k1'], items: [{ minQtyMilli: 24_000, priceMinor: 134_000 }, { productId: 'p1', minQtyMilli: 0, priceMinor: 135_000 }] });
});

test('approves a change of prices after showing what is different', async () => {
  mockParams = { id: 'l1' };
  await show(<PriceListScreen />, lists);
  await fireEvent.press(await screen.findByText('Version 3'));
  expect(await screen.findByText('Now ₹1,390.00')).toBeTruthy();
  expect(screen.getByText('Not in this version')).toBeTruthy();
  await fireEvent.press(screen.getByText('Approve'));
  await waitFor(() => expect(sent('POST', '/price-lists/l1/versions/3/approve')).toHaveLength(1));
});

test('a Growth business sees plain price lists, and no dealer classes', async () => {
  mockParams = { id: 'l1' };
  const first = await show(<PriceListScreen />, lists, { grants: GROWTH });
  expect((await screen.findAllByText('Runner')).length).toBeGreaterThan(0);
  expect(screen.queryByText('Discounts by category')).toBeNull();
  expect(calls.some((c) => c.path.endsWith('/versions'))).toBe(false);
  await first.unmount(); await signOut();
  await show(<Dealers />, lists, { grants: GROWTH });
  expect(screen.getByText(/Your role does not include this/)).toBeTruthy();
  expect(calls.some((c) => c.path === '/dealer-classes')).toBe(false);
});

test('shows the room for credit of a dealer and saves other terms', async () => {
  const dealer = { customer: { id: 'd1', discountRate: 300 }, dealerClass: { id: 'k1', name: 'Gold' }, branches: [], terms: { discountRate: 300, lists: [], limitMinor: 100, creditDays: 45 }, credit: { owedMinor: 0, onOrderMinor: 0, limitMinor: 20_000_000, leftMinor: 13_000_000 }, overdueMinor: 0, openOrders: [], purchases: { bills: 1, totalMinor: 1, last: null, everyDays: null }, topItems: [] };
  await show(<DealerPanels customerId="d1" />, (c) => (c.path === '/customers/d1/dealer' ? ok(dealer) : lists(c)));
  expect(await screen.findByText('₹1,30,000.00')).toBeTruthy();
  await fireEvent.press(screen.getByText('Change'));
  await fireEvent.changeText(await screen.findByLabelText('Discount %'), '4.5');
  await fireEvent.press(screen.getByText('Save terms'));
  await waitFor(() => expect(sent('PUT', '/customers/d1/dealer-terms')[0]?.body).toEqual({ dealerClassId: 'k1', discountRate: 450, branchIds: [] }));
});

test('keeps free stock for the orders that wait, and offers it only when there is some', async () => {
  const back = (id: string, freeMilli: number) => ({ productId: id, warehouseId: 'w1', name: id, missingMilli: 6000, freeMilli, incomingMilli: 0, orders: [{ id: 'o1', number: 'SO-1', customerName: 'Ooty Walkers', promisedAt: null, missingMilli: 6000 }] });
  await show(<BackOrders />, (c) => (c.path.startsWith('/back-orders?') ? ok({ items: [back('Runner', 4000), back('Oxford', 0)] }) : c.path === '/back-orders/allocate' ? ok({ orders: 1, qtyMilli: 4000 }) : undefined));
  await fireEvent.press(await screen.findByText('Keep free stock of Runner'));
  expect(screen.queryByText('Keep free stock of Oxford')).toBeNull();
  await waitFor(() => expect(sent('POST', '/back-orders/allocate')[0]?.body).toEqual({ warehouseId: 'w1', productId: 'Runner' }));
});

const order = { id: 'o1', number: 'SO-1', date: '2026-12-20', status: 'fulfilled', branchId: 'b1', warehouseId: 'w1', customerId: 'd1', customerName: 'Ooty Walkers', totalMinor: 500_000, subtotalMinor: 500_000, discountMinor: 0, taxMinor: 0,
  lines: [{ productId: 'p1', name: 'Runner / 8', sku: 'R8', unit: 'pair', qtyMilli: 5000, fulfilledQtyMilli: 5000, returnedQtyMilli: 1000, heldQtyMilli: 0, freeMilli: 0, unitPriceMinor: 100_000, totalMinor: 500_000, tracking: 'none' }] };
test('goods of an order come back once, also when the first answer is lost', async () => {
  mockParams = { id: 'o1' };
  let lost = true;
  await show(<SalesOrderScreen />, (c) => (c.path === '/sales-orders/o1' ? ok({ order, bills: [], challans: [], credit: null, history: [], customer: null }) : c.path === '/sales-orders/o1/return' ? (lost ? 'network' : ok({ creditNotes: [{ number: 'CN-1', totalMinor: 1 }] })) : undefined));
  await fireEvent.press(await screen.findByText('Goods came back'));
  await fireEvent.changeText(await screen.findByLabelText(/^Runner \/ 8/), '5');
  expect(screen.getByText('Enter a quantity up to 4 pair')).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText(/^Runner \/ 8/), '2');
  await fireEvent.changeText(screen.getByLabelText('Reason'), 'Wrong size');
  await fireEvent.press(screen.getByText('Take back'));
  await screen.findByText('Check and finish');
  lost = false;
  await fireEvent.press(screen.getByText('Check and finish'));
  await waitFor(() => expect(sent('POST', '/sales-orders/o1/return')).toHaveLength(2));
  const [a, b] = sent('POST', '/sales-orders/o1/return');
  expect(b!.headers['idempotency-key']).toBe(a!.headers['idempotency-key']);
  expect(b!.body).toEqual(a!.body);
  expect(a!.body).toMatchObject({ lines: [{ index: 0, qtyMilli: 2000 }], reason: 'Wrong size' });
});

test('several photos are shown first, sent one by one, and a failed one can be tried again', async () => {
  (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValue({ canceled: false, assets: ['a', 'b', 'c'].map((x) => ({ uri: `file:///${x}.jpg`, width: 100, height: 100 })) });
  let n = 0;
  const p = { id: 'p1', name: 'Runner', status: 'active', photos: [{ id: 'x1', url: '/x1.jpg', first: true }, { id: 'x2', url: '/x2.jpg', first: false }] } as unknown as Product;
  await show(<ItemPhoto product={p} />, (c) => (c.path === '/products/p1/photos' ? (++n === 2 ? fail(422, 'VALIDATION_FAILED', 'The picture is broken') : ok({}, 201)) : undefined));
  await fireEvent.press(screen.getByText('Add photos'));
  await fireEvent.press(await screen.findByText('Choose from your photos'));
  await fireEvent.press(await screen.findByText('Save photos'));
  expect(await screen.findByText(/The picture is broken/)).toBeTruthy();
  expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalledWith(expect.objectContaining({ allowsMultipleSelection: true, selectionLimit: 6 }));
  expect(sent('POST', '/products/p1/photos')).toHaveLength(3);
  await fireEvent.press(screen.getByText('Save photo'));
  await waitFor(() => expect(sent('POST', '/products/p1/photos')).toHaveLength(4));
});

test('another photo becomes the main one', async () => {
  const p = { id: 'p1', name: 'Runner', status: 'active', photos: [{ id: 'x1', url: '/x1.jpg', first: true }, { id: 'x2', url: '/x2.jpg', first: false }] } as unknown as Product;
  await show(<ItemPhoto product={p} />);
  await fireEvent.press(screen.getByLabelText('Show photo 2'));
  await fireEvent.press(screen.getByText('Make main photo'));
  await waitFor(() => expect(sent('PUT', '/products/p1/photos/order')[0]?.body).toEqual({ ids: ['x2', 'x1'] }));
});

test('a person chooses their own expiry notices; the days belong to a manager', async () => {
  const state = { enabled: true, days: [30, 7], onExpiry: true, emailConfirmed: true, mine: [] };
  const reply = (c: Call) => (c.path === '/stock/expiry-notices/settings' ? ok(state) : c.path === '/branches' ? ok({ items: [{ id: 'b1', name: 'Main' }, { id: 'b2', name: 'North' }] }) : undefined);
  await show(<Expiring />, reply, { grants: ['inventory.stock.view'] });
  await fireEvent.press(await screen.findByText('Notices'));
  await fireEvent(await screen.findByLabelText('Tell me by email'), 'valueChange', true);
  expect(screen.queryByText('Days')).toBeNull();
  await fireEvent(await screen.findByLabelText('North'), 'valueChange', true);
  await fireEvent.press(screen.getByText('Save'));
  await waitFor(() => expect(sent('PUT', '/stock/expiry-notices/mine')[0]?.body).toEqual({ items: [{ branchId: 'b2', inApp: false, email: true }] }));
});

test('notices and approvals open the right screen, and the dealer reports need their own right', () => {
  const id = '0190b3c1-aaaa-7000-8000-000000000001';
  expect(mobileHref('/app/expiry')).toBe('/stock/expiring');
  expect(mobileHref(`/app/price-lists?list=${id}`)).toEqual({ pathname: '/price-lists/[id]', params: { id } });
  expect(mobileHref(`/app/sales-orders?id=${id}`)).toEqual({ pathname: '/sales-orders/[id]', params: { id } });
  expect(mobileHref('/app/price-lists?list=../../x')).toBe('/price-lists');
  expect(reportsFor('wholesale', (n) => n === 'wholesale.report.view').map((r) => r.key)).toEqual(['dealer-sales', 'dealer-dues', 'price-list-sales', 'dealer-items', 'order-fulfilment', 'open-orders', 'back-orders']);
  expect(reportsFor('wholesale', (n) => n === 'pos.report.view').some((r) => r.key.startsWith('dealer'))).toBe(false);
  expect(router.push).not.toHaveBeenCalled();
});
