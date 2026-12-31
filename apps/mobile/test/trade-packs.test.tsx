/** Shoes by size, foods by batch, and orders of dealers on the phone. */
import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { ReactElement } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { queryClient } from '@/api/hooks';
import type { Product, Session } from '@/api/types';
import Pos from '@/app/pos/index';
import Products from '@/app/products/index';
import OrderForm from '@/app/purchase-orders/edit';
import ReceivingItems from '@/app/receiving/items';
import Exchange from '@/app/sales/exchange/[id]';
import ReturnItems from '@/app/sales/return/[id]';
import NewSalesOrder from '@/app/sales-orders/new';
import SalesOrderScreen from '@/app/sales-orders/[id]';
import Expiring from '@/app/stock/expiring';
import Quarantine from '@/app/stock/quarantine';
import NewTransfer from '@/app/stock/transfer-new';
import Transfers from '@/app/stock/transfers';
import { DetailFields, detailForm, readDetails } from '@/features/items/details';
import { clearOrder, startOrder as startPurchase, useOrder } from '@/features/orders/draft';
import { clearDraft, expiryFrom, lineErrors, receiptBody, setLine, startDirect, useDraft, type OpenDraft } from '@/features/receiving/draft';
import { clearCart, useCart } from '@/features/sales/cart';
import { reportsFor } from '@/features/reports';
import { chooseBranch, signIn, signOut } from '@/session/store';
import { calls, fail, offline, server, session, tokens, type Call } from './helpers';

let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() }, useLocalSearchParams: () => mockParams, useIsFocused: () => true, Stack: { Screen: () => null } }));
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } };
const page = (items: unknown[], over: object = {}) => ({ items, total: items.length, page: 1, limit: 30, ...over });
const ok = (body: unknown, status = 200) => ({ status, body });
const warehouses = [{ id: 'w1', name: 'Main store', code: 'MN', branchId: 'b1', type: 'store' }, { id: 'w2', name: 'North store', code: 'NO', branchId: 'b2', type: 'store' }];
const item = (id: string, over: object = {}) => ({ id, name: id, sku: `SKU-${id}`, unit: 'pair', kind: 'standard', tracking: 'none', taxRate: 500, trackInventory: true, stockMilli: 9000, salePriceMinor: 129900, purchasePriceMinor: 70000, packs: [], ...over });
const runner = item('Runner', { variantGroupId: 'Runner', variantCount: 3 });
const shelf = (free: number, other: number) => ({ onHand: 0, reserved: 0, quarantined: 0, inTransit: 0, free: free + other, byPlace: [{ warehouseId: 'w1', free }, { warehouseId: 'w2', free: other }] });
const size = (n: string, free: number, other = 0) => ({ ...item(`R${n}`, { name: `Runner — Black / ${n}`, variantGroupId: 'Runner', attributes: { Colour: 'Black', Size: n } }), stock: shelf(free, other) });
const grid = { main: { ...runner, attributes: {}, stock: shelf(0, 0) }, places: warehouses, axes: [{ name: 'Colour', values: ['Black'] }, { name: 'Size', values: ['10', '7', '8'] }], variants: [size('10', 0, 2000), size('8', 3000), size('7', 1000)] };
const show = async (el: ReactElement, reply: (c: Call) => { status: number; body?: unknown } | 'network' | undefined = () => undefined, over: Partial<Session> = {}) => {
  const s = session({ activeModules: ['core', 'pos', 'catalog', 'inventory', 'crm', 'purchasing', 'wholesale'], ...over });
  s.organization.industry = over.organization?.industry ?? 'footwear';
  server((c) => (c.path === '/auth/login' ? ok(tokens(1, s)) : reply(c) ?? (c.path.startsWith('/stock?') ? ok(page([], { warehouses })) : c.path === '/products/Runner/grid' || c.path === '/products/R8/grid' ? ok(grid) : c.path.startsWith('/products?') ? ok(page([runner])) : c.path === '/size-runs' ? ok({ items: [{ id: 'm1', name: 'Men', sizes: [{ size: '7', qty: 1 }, { size: '8', qty: 2 }, { size: '9', qty: 1 }] }] }) : c.path === '/settings/trade' ? ok({}) : ok(page([])))));
  await signIn({ email: 'a@b.co', password: 'pw' });
  await chooseBranch('b1');
  return render(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={queryClient}>{el}</QueryClientProvider></SafeAreaProvider>);
};
beforeEach(() => { offline(false); jest.clearAllMocks(); mockParams = {}; });
afterEach(async () => { clearCart(); clearDraft(); clearOrder(); await signOut(); });
const startDirectAt = () => act(() => startDirect({ id: 's1', name: 'Ambur Shoe Traders' }, 'b1', '2026-12-27'));
const posts = (path: string) => calls.filter((c) => c.method === 'POST' && c.path === path);
const pick = async (field: string, option: string) => { await fireEvent.press(screen.getByLabelText(new RegExp(`^${field}, `))); await fireEvent.press((await screen.findAllByText(option)).at(-1)!); };

test('SHOE-001 at the counter a style asks for the size, with what is free here and elsewhere', async () => {
  await show(<Pos />);
  await fireEvent.press(await screen.findByText('Runner'));
  const tiles = await screen.findAllByLabelText(/^Runner — Black/);
  expect(tiles.map((t) => t.props.accessibilityLabel)).toEqual(['Runner — Black / 7, 1 free here, ₹1,299.00', 'Runner — Black / 8, 3 free here, ₹1,299.00', 'Runner — Black / 10, 0 free here, 2 in other branches, ₹1,299.00']);
  await fireEvent.press(tiles[1]!);
  await waitFor(() => expect(useCart.getState().lines).toHaveLength(1));
  expect(useCart.getState().lines[0]!.product).toMatchObject({ id: 'R8', name: 'Runner — Black / 8' });
});

test('SHOE-002 the quick list shows styles; a typed size is looked for among all items', async () => {
  await show(<Pos />);
  await screen.findByText('Runner');
  expect(calls.some((c) => c.path.startsWith('/products?') && c.path.includes('designs=true'))).toBe(true);
  await fireEvent.changeText(screen.getByPlaceholderText('Search name, SKU or barcode'), 'black 8');
  await waitFor(() => expect(calls.some((c) => /^\/products\?.*q=black/.test(c.path))).toBe(true));
  expect(calls.filter((c) => /^\/products\?.*q=black/.test(c.path)).every((c) => !c.path.includes('designs'))).toBe(true);
});

test('SHOE-007 the list of styles counts styles, with the stock of all their sizes; a search lists the sizes', async () => {
  await show(<Products />, (c) => (c.path.startsWith('/products?') ? ok(page(c.path.includes('designs=true') ? [{ ...runner, stockMilli: 205000, variantCount: 15 }] : [{ ...runner, stockMilli: 0, variantCount: undefined }, size('8', 3000)])) : undefined));
  expect(await screen.findByText('15 sizes and colours')).toBeTruthy();
  expect(screen.getByText('205 pair in stock')).toBeTruthy();
  await fireEvent.changeText(screen.getByPlaceholderText('Search name, SKU or barcode'), 'runner');
  expect(await screen.findByText('Runner — Black / 8')).toBeTruthy();
  expect(screen.queryByText('Out of stock')).toBeNull();
});

test('SHOE-003 goods are received by size: a carton mix fills the table, opening it again shows it, nothing takes a size off', async () => {
  await show(<ReceivingItems />);
  await startDirectAt();
  const find = async () => { await fireEvent.press(await screen.findByText('Find item')); await fireEvent.press((await screen.findAllByText('Runner')).at(-1)!); };
  await find();
  await fireEvent.press(await screen.findByText('Fill with cartons of a usual mix'));
  await pick('Mix', 'Men');
  await fireEvent.changeText(screen.getByLabelText(/^Cartons/), '2');
  await fireEvent.press(screen.getByText('Add these cartons'));
  expect(await screen.findByText(/Size 9 of this mix is not made/)).toBeTruthy();
  await fireEvent.press(screen.getByText('This is what came, 6 pair'));
  await waitFor(() => expect(useDraft.getState().lines.map((l) => [l.item.id, l.qty, l.rate])).toEqual([['R10', '', ''], ['R8', '4', '700'], ['R7', '2', '700']].filter(([, q]) => q)));
  await find();
  expect((await screen.findByLabelText('Quantity of Runner — Black / 7')).props.value).toBe('2');
  await fireEvent.changeText(screen.getByLabelText('Quantity of Runner — Black / 7'), '');
  await fireEvent.press(screen.getByText('This is what came, 4 pair'));
  await waitFor(() => expect(useDraft.getState().lines.map((l) => l.item.id)).toEqual(['R8']));
});

test('SHOE-004 an order to the supplier is written by size', async () => {
  await show(<OrderForm />);
  await act(() => startPurchase('b1', { id: 's1', name: 'Ambur Shoe Traders' }));
  await fireEvent.press(await screen.findByText('Find item'));
  await fireEvent.press((await screen.findAllByText('Runner')).at(-1)!);
  await fireEvent.changeText(await screen.findByLabelText('Quantity of Runner — Black / 8'), '12');
  await fireEvent.press(screen.getByText('Put on the order, 12 pair'));
  await waitFor(() => expect(useOrder.getState().lines.map((l) => [l.item.id, l.qty])).toEqual([['R8', '12']]));
});

test('FOOD-001 a receipt carries the packing date, works out the expiry, and keeps refused goods apart', async () => {
  await startDirectAt();
  const ghee = item('Ghee', { unit: 'pcs', tracking: 'batch', packs: [{ id: 'c12', name: 'case', sizeMilli: 12000, forSale: false, forPurchase: true }], details: { food: { shelfLifeDays: 270 } } }) as unknown as Product;
  useDraft.setState({ lines: [{ key: 'a', item: { id: 'Ghee', name: 'Ghee', sku: 'G', unit: 'pcs', kind: 'standard', tracking: 'batch', taxRate: 500, packs: ghee.packs!, shelfLifeDays: 270 }, packId: 'c12', qty: '4', free: '', rate: '6000', discount: '', taxRate: 500, batchNo: 'GH-1', expiry: '', mrp: '', price: '', serials: [] }] });
  expect(expiryFrom('2026-12-01', 270)).toBe('2027-08-28');
  expect(expiryFrom('2026-12-01')).toBe('');
  setLine('a', { packed: '2026-12-01', expiry: expiryFrom('2026-12-01', 270), refused: '1' });
  expect(lineErrors(useDraft.getState().lines[0]!)).toEqual({ rejectReason: 'Say why it was not accepted' });
  setLine('a', { refusedWhy: 'Tins dented' });
  expect(lineErrors(useDraft.getState().lines[0]!)).toEqual({});
  const body = receiptBody(useDraft.getState() as OpenDraft, { prices: false, mayPay: false, drawer: false, shortInNote: false });
  expect(body.lines[0]).toMatchObject({ unitId: 'c12', qtyMilli: 4000, batchNo: 'GH-1', packedDate: '2026-12-01', expiryDate: '2027-08-28', rejectedQtyMilli: 12000, rejectReason: 'Tins dented' });
});

test('SHOE-012 the size system is changed on the style for all its sizes, and only shown on a size', async () => {
  const change = jest.fn();
  const value = detailForm({ footwear: { articleNo: 'AR-7', sizeSystem: 'UK' } });
  const view = await show(<DetailFields value={value} onChange={change} errors={{}} has="sizes" />);
  expect(screen.getByText('For all its sizes. The numbers stay as they are')).toBeTruthy();
  await pick('Sizes are in', 'EU');
  expect(change).toHaveBeenCalledWith(expect.objectContaining({ footwear: expect.objectContaining({ articleNo: 'AR-7', sizeSystem: 'EU' }) }));
  await view.unmount();
  await show(<DetailFields value={value} onChange={change} errors={{}} has="style" />);
  expect(screen.getByText('Set on the style')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText(/^Sizes are in, /));
  expect(screen.queryByText('EU')).toBeNull();
});

test('FOOD-002 the facts of an item: kept as text, sent as numbers, checked first', () => {
  expect(readDetails(detailForm({ food: { netMilli: 500_000, netUnit: 'g', shelfLifeDays: 270 } }))).toEqual({ details: { food: { netMilli: 500_000, netUnit: 'g', shelfLifeDays: 270 } }, errors: {} });
  expect(readDetails({ footwear: { articleNo: ' AR-7 ', upper: '' }, food: {} }).details).toEqual({ footwear: { articleNo: 'AR-7' } });
  expect(readDetails(detailForm(null))).toEqual({ details: null, errors: {} });
  expect(Object.keys(readDetails({ footwear: {}, food: { net: 'x', licenceNo: '123' } }).errors)).toEqual(['details.food.netMilli', 'details.food.licenceNo']);
});

const batches = [{ batchId: 'k1', batchNo: 'PN-1', expiryDate: '2026-12-30T00:00:00Z', daysLeft: 3, status: 'active', qtyMilli: 6000, warehouseId: 'w1', warehouseName: 'Main store', product: { id: 'Paneer', name: 'Paneer 200 g', unit: 'pcs' } }];
const trace = { batch: { id: 'k1', batchNo: 'PN-1', status: 'active', expiryDate: '2026-12-30T00:00:00Z', product: { id: 'Paneer', name: 'Paneer 200 g', unit: 'pcs' }, supplier: { id: 's', name: 'Kongu Dairy' } }, stock: [{ warehouseId: 'w1', warehouseName: 'Main store', qtyMilli: 6000 }], holds: [], receipts: [], bills: [] };
test('FOOD-003 a batch is kept back with a reason; without the right nothing is offered', async () => {
  const reply = (c: Call) => (c.path.startsWith('/stock/batches?') ? ok({ items: batches }) : c.path === '/stock/batches/k1' ? ok(trace) : c.path === '/stock/batches/k1/status' ? ok({}) : undefined);
  const first = await show(<Expiring />, reply);
  await fireEvent.press(await screen.findByText('Paneer 200 g'));
  expect(await screen.findByText('Kongu Dairy')).toBeTruthy();
  await fireEvent.press(screen.getByText('Recall'));
  expect(posts('/stock/batches/k1/status')).toHaveLength(0);
  await fireEvent.changeText(screen.getByLabelText(/^Reason/), 'Supplier called it back');
  await fireEvent.press(screen.getByText('Recall'));
  await waitFor(() => expect(posts('/stock/batches/k1/status').map((c) => c.body)).toEqual([{ status: 'recalled', reason: 'Supplier called it back' }]));
  await first.unmount();
  await signOut();
  await show(<Expiring />, reply, { grants: ['inventory.stock.view'] });
  await fireEvent.press(await screen.findByText('Paneer 200 g'));
  expect(await screen.findByText('Kongu Dairy')).toBeTruthy();
  expect(screen.queryByText('Recall')).toBeNull();
});

const hold = { id: 'h1', number: 'QH-1', createdAt: '2026-12-27T05:00:00Z', status: 'open', qtyMilli: 2000, reason: 'Sole came off', product: { id: 'R8', name: 'Runner — Black / 8', sku: 'R8', unit: 'pair' }, warehouse: { id: 'w1', name: 'Main store' }, batch: null };
test('STK-020 kept-back goods are decided once, by somebody who may', async () => {
  const reply = (c: Call) => (c.path.startsWith('/stock/holds?') ? ok(page([hold], { open: 1 })) : c.path === '/stock/holds/h1' ? ok({ hold, receipts: [{ id: 'g1', number: 'GRN-1', date: '2026-12-01T00:00:00Z', supplierName: 'Ambur Shoe Traders', leftMilli: 5000 }] }) : c.path === '/stock/holds/h1/decide' ? ok({ ...hold, status: 'returned_to_supplier', resultNumber: 'DN-1' }) : undefined);
  const first = await show(<Quarantine />, reply);
  expect(await screen.findByText('1 entry')).toBeTruthy();
  await fireEvent.press(await screen.findByText('Runner — Black / 8'));
  await pick('Decision', 'Send back to the supplier');
  await pick('It came with', 'Ambur Shoe Traders, GRN-1');
  await fireEvent.press(screen.getByText('Return to supplier'));
  await waitFor(() => expect(posts('/stock/holds/h1/decide').map((c) => c.body)).toEqual([{ action: 'return_to_supplier', receiptId: 'g1' }]));
  await first.unmount();
  await signOut();
  const second = await show(<Quarantine />, reply, { grants: ['inventory.hold.view'] });
  await fireEvent.press(await screen.findByText('Runner — Black / 8'));
  expect(screen.queryByLabelText(/^Decision/)).toBeNull();
  expect(screen.queryByText('Keep goods back')).toBeNull();
  await second.unmount();
  await signOut();
  await show(<Quarantine />, reply, { grants: ['inventory.stock.view'] });
  expect(await screen.findByText('No access')).toBeTruthy();
  expect(calls.some((c) => c.path.startsWith('/stock/holds'))).toBe(false);
});

const moving = (over: object) => ({ id: 't1', number: 'TR-1', status: 'in_transit', date: '2026-12-24T04:00:00Z', fromWarehouseId: 'w1', toWarehouseId: 'w9', fromName: 'Main store', toName: 'Hill store', mySide: { from: true, to: false }, note: null, lines: [{ productId: 'R8', name: 'Runner — Black / 8', qtyMilli: 5000 }], ...over });
const transfers = (t: object, answer: (c: Call) => { status: number; body?: unknown } | undefined = () => undefined) => (c: Call) => answer(c) ?? (c.path.startsWith('/stock/transfers?') ? ok(page([t], { open: { requested: 1 } })) : undefined);
test('STK-021 the side that has the goods agrees to a part, or refuses with a reason', async () => {
  const done = (c: Call) => (c.path === '/stock/transfers/t1/decide' ? ok(moving({ status: 'approved' })) : undefined);
  const first = await show(<Transfers />, transfers(moving({ status: 'requested' }), done));
  expect(await screen.findByText('Asked for (1)')).toBeTruthy();
  await fireEvent.press(await screen.findByText('Main store to Hill store'));
  await fireEvent.changeText(await screen.findByLabelText(/^Runner — Black/), '6');
  expect(await screen.findByText('At most 5 in all')).toBeTruthy();
  await fireEvent.press(screen.getByText('Agree'));
  expect(posts('/stock/transfers/t1/decide')).toHaveLength(0);
  await fireEvent.changeText(screen.getByLabelText(/^Runner — Black/), '3');
  await fireEvent.press(screen.getByText('Agree'));
  await waitFor(() => expect(posts('/stock/transfers/t1/decide').map((c) => c.body)).toEqual([{ approve: true, lines: [{ index: 0, qtyMilli: 3000 }] }]));
  await first.unmount();
  await signOut();
  await show(<Transfers />, transfers(moving({ status: 'requested' }), done));
  await fireEvent.press(await screen.findByText('Main store to Hill store'));
  await fireEvent.press(await screen.findByText('Refuse'));
  await fireEvent.changeText(await screen.findByLabelText(/^Why not/), 'Sold out here too');
  await fireEvent.press(screen.getByText('Refuse'));
  await waitFor(() => expect(posts('/stock/transfers/t1/decide').map((c) => c.body)).toEqual([{ approve: false, note: 'Sold out here too' }]));
});

test('STK-022 the receiving side counts what is missing or damaged; the sending side cannot receive', async () => {
  const done = (c: Call) => (c.path === '/stock/transfers/t1/receive' ? ok({ ...moving({ status: 'received' }), adjustments: [{ number: 'ADJ-9' }] }) : undefined);
  const first = await show(<Transfers />, transfers(moving({ mySide: { from: false, to: true } }), done));
  await fireEvent.press(await screen.findByText('Main store to Hill store'));
  expect(screen.queryByText('Cancel transfer')).toBeNull();
  await fireEvent.press(await screen.findByText('Something is missing or damaged'));
  await fireEvent.changeText(await screen.findByLabelText(/^Damaged: Runner/), '1');
  expect(await screen.findByText(/The difference is written off/)).toBeTruthy();
  await fireEvent.press(screen.getByText('Receive'));
  await waitFor(() => expect(posts('/stock/transfers/t1/receive').map((c) => c.body)).toEqual([{ lines: [{ index: 0, receivedQtyMilli: 4000, damagedQtyMilli: 1000 }] }]));
  await first.unmount();
  await signOut();
  await show(<Transfers />, transfers(moving({})));
  await fireEvent.press(await screen.findByText('Main store to Hill store'));
  expect(await screen.findByText('Cancel transfer')).toBeTruthy();
  expect(screen.queryByText('Receive')).toBeNull();
});

test('STK-023 asking for stock moves nothing: it is a request to a place whose stock is not shown', async () => {
  mockParams = { ask: '1' };
  await show(<NewTransfer />, (c) => (c.path === '/stock/transfer-places' ? ok({ items: [{ id: 'w1', name: 'Main store', branchName: 'Main', mine: true }, { id: 'w9', name: 'Hill store', branchName: 'Hill', mine: false }] }) : c.path === '/stock/transfers/request' ? ok(moving({ status: 'requested' }), 201) : undefined));
  await waitFor(() => expect(calls.some((c) => c.path === '/stock/transfer-places')).toBe(true));
  await pick('From', 'Hill store');
  await pick('To', 'Main store');
  await fireEvent.press(screen.getByText('Add an item'));
  await fireEvent.press(await screen.findByText('Runner'));
  await fireEvent.changeText(await screen.findByLabelText('Quantity of Runner — Black / 8'), '2');
  await fireEvent.press(screen.getByText('Use these sizes, 2 pair'));
  await fireEvent.press(await screen.findByText('Ask for these'));
  await waitFor(() => expect(posts('/stock/transfers/request').map((c) => c.body)).toEqual([{ fromWarehouseId: 'w9', toWarehouseId: 'w1', lines: [{ productId: 'R8', qtyMilli: 2000 }] }]));
  expect(posts('/stock/transfers')).toHaveLength(0);
});

const bill = { id: 'v1', number: 'MN-1', branchId: 'b1', customerId: null, balanceMinor: 0, totalMinor: 129900, status: 'paid', payments: [{ method: 'upi', amountMinor: 129900 }], date: '2026-12-20T05:00:00Z', lines: [{ lineNo: 1, productId: 'R8', name: 'Runner — Black / 8', sku: 'R8', unit: 'pair', qtyMilli: 1000, unitPriceMinor: 129900, totalMinor: 129900, serialNos: [] }] };
test('SHOE-005 a return says what state each item is in; only the ways the business allows are offered', async () => {
  mockParams = { id: 'v1' };
  await show(<ReturnItems />, (c) => (c.path === '/sales/v1' ? ok({ invoice: bill }) : c.path === '/settings/trade' ? ok({ returns: { inspect: true, methods: ['upi'], reasons: ['Different size'] } }) : c.path === '/sales/v1/return' ? ok({ ...bill, id: 'c1', number: 'CN-1' }) : undefined), { grants: ['pos.sale.refund', 'pos.sale.view'] });
  await fireEvent.changeText(await screen.findByLabelText(/^Runner — Black/), '1');
  await fireEvent.press(await screen.findByText('Different size'));
  await fireEvent.press(screen.getByText('Refund and save'));
  expect(posts('/sales/v1/return')).toHaveLength(0);
  expect(await screen.findByText(/Look at it first/)).toBeTruthy();
  await fireEvent.press(screen.getByText('To be checked'));
  await fireEvent.press(screen.getByLabelText(/^Refund by, /));
  expect(screen.queryByText('Cash')).toBeNull();
  await fireEvent.press((await screen.findAllByText('UPI')).at(-1)!);
  await fireEvent.press(screen.getByText('Refund and save'));
  await waitFor(() => expect(posts('/sales/v1/return').map((c) => c.body)).toEqual([{ lines: [{ index: 0, qtyMilli: 1000, condition: 'quarantine' }], refundMethod: 'upi', reason: 'Different size', restock: true }]));
});

test('SHOE-006 a pair of another branch is exchanged for another size, into the stock of this branch', async () => {
  mockParams = { id: 'v1', number: 'NO-7' };
  await show(<Exchange />, (c) => (c.path.startsWith('/sales/for-return') ? ok({ ...bill, number: 'NO-7', branchId: 'b2' }) : c.path === '/sales/v1/exchange/preview' ? ok({ creditMinor: 129900, totalMinor: 129900, toPayMinor: 0, toGiveBackMinor: 0 }) : c.path === '/sales/v1/exchange' ? ok({ sale: { ...bill, id: 'v2', number: 'MN-9' }, creditNote: bill }) : undefined));
  expect(await screen.findByText(/Sold at another branch/)).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText(/^Runner — Black/), '1');
  await fireEvent.press(await screen.findByText('Choose another size or colour'));
  await fireEvent.press(await screen.findByLabelText(/^Runner — Black \/ 7,/));
  await waitFor(() => expect(posts('/sales/v1/exchange/preview').length).toBeGreaterThan(0));
  await waitFor(() => expect(screen.getByText('Difference')).toBeTruthy());
  await fireEvent.press(screen.getByText('Exchange'));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith({ pathname: '/sales/[id]', params: { id: 'v2' } }));
  expect(posts('/sales/v1/exchange')[0]!.body).toMatchObject({ returned: [{ index: 0, qtyMilli: 1000, condition: 'saleable' }], lines: [{ productId: 'R7', qtyMilli: 1000 }], atBranchId: 'b1', reason: 'Different size', expectedTotalMinor: 129900 });
});

const order = { id: 'o1', number: 'SO-1', date: '2026-12-26T05:00:00Z', status: 'confirmed', branchId: 'b1', warehouseId: 'w1', customerId: 'c1', customerName: 'Pollachi Shoe Mart', totalMinor: 700000, subtotalMinor: 700000, discountMinor: 0, taxMinor: 0, lines: [{ productId: 'R8', name: 'Runner — Black / 8', sku: 'R8', unit: 'pair', qtyMilli: 10000, fulfilledQtyMilli: 0, heldQtyMilli: 6000, freeMilli: 0, unitPriceMinor: 70000, totalMinor: 700000, tracking: 'none' }] };
test('DEAL-001 a part of an order is billed once: a lost reply is sent again with the same key', async () => {
  mockParams = { id: 'o1' };
  let n = 0;
  await show(<SalesOrderScreen />, (c) => (c.path === '/sales-orders/o1' ? ok({ order, bills: [], customer: { id: 'c1', name: 'Pollachi Shoe Mart', phone: null, balanceMinor: 0, creditLimitMinor: 5000000 } }) : c.path === '/sales-orders/o1/deliver' ? (++n === 1 ? 'network' : ok({ order, sale: { ...bill, id: 'v5', number: 'MN-5' } }, 201)) : undefined));
  expect(await screen.findByText('4 short')).toBeTruthy();
  await fireEvent.press(screen.getByText('Deliver and bill'));
  const box = await screen.findByLabelText(/^Runner — Black/);
  expect(box.props.value).toBe('6');
  await fireEvent.changeText(box, '11');
  await fireEvent.press(screen.getByText('Make the bill'));
  expect(posts('/sales-orders/o1/deliver')).toHaveLength(0);
  await fireEvent.changeText(box, '6');
  await fireEvent.press(screen.getByText('Make the bill'));
  expect(await screen.findByText(/You can safely send it again as it is/)).toBeTruthy();
  await fireEvent.press(screen.getByText('Make the bill'));
  await waitFor(() => expect(router.push).toHaveBeenCalledWith({ pathname: '/sales/[id]', params: { id: 'v5' } }));
  const [a, b] = posts('/sales-orders/o1/deliver');
  expect(a!.body).toEqual({ lines: [{ index: 0, qtyMilli: 6000 }], payments: [] });
  expect(b!.headers['idempotency-key']).toBe(a!.headers['idempotency-key']);
});

test('DEAL-002 an order is taken at the prices of the server, and a refusal keeps it', async () => {
  await show(<NewSalesOrder />, (c) => (c.path.startsWith('/customers') ? ok(page([{ id: 'c1', name: 'Pollachi Shoe Mart', phone: null, balanceMinor: 0 }])) : c.path === '/sales-orders/preview' ? ok({ subtotalMinor: 700000, discountMinor: 0, taxMinor: 0, totalMinor: 700000, units: 10000, belowMinimum: { minimumMilli: 12000, list: 'Dealers' }, lines: [{ unitPriceMinor: 70000, totalMinor: 700000 }] }) : c.path === '/sales-orders' ? fail(422, 'VALIDATION_FAILED', 'This customer is blocked') : undefined));
  await fireEvent.press(await screen.findByText('Choose the customer'));
  await fireEvent.press(await screen.findByText('Pollachi Shoe Mart'));
  expect(screen.queryByText('Walk-in customer')).toBeNull();
  await fireEvent.press(screen.getByText('Add an item'));
  await fireEvent.press(await screen.findByText('Runner'));
  await fireEvent.changeText(await screen.findByLabelText('Quantity of Runner — Black / 8'), '10');
  await fireEvent.press(screen.getByText('Use these sizes, 10 pair'));
  expect(await screen.findByText(/“Dealers” starts at 12 pieces/)).toBeTruthy();
  await fireEvent.press(await screen.findByText('Save order, ₹7,000.00'));
  expect(await screen.findByText('This customer is blocked')).toBeTruthy();
  expect(posts('/sales-orders')[0]!.body).toEqual({ branchId: 'b1', customerId: 'c1', lines: [{ productId: 'R8', qtyMilli: 10000 }] });
  expect(screen.getByDisplayValue('10')).toBeTruthy();
});

test('REP-010 each trade sees its own reports, and margins only with the right to see cost', () => {
  const keys = (industry: string, no = '') => reportsFor(industry, (p) => p !== no).map((r) => r.key as string);
  expect(keys('footwear')).toEqual(expect.arrayContaining(['sizes', 'colours', 'size-curve', 'stock-ageing', 'margins', 'channels']));
  expect(keys('dairy')).toEqual(expect.arrayContaining(['batches', 'losses', 'buy-sell']));
  expect(keys('footwear', 'catalog.price.view')).not.toContain('margins');
  for (const k of ['sizes', 'batches', 'losses', 'channels']) expect(keys('electronics')).not.toContain(k);
});
