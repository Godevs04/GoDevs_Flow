/** Taking goods in, with and without an order. Stock is only ever changed by the server, and once. */
import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { ReactElement } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { queryClient } from '@/api/hooks';
import type { Product, PurchaseDoc, PurchaseLine, Session } from '@/api/types';
import Home from '@/app/(tabs)/index';
import Profile from '@/app/(tabs)/profile';
import PurchaseOrder from '@/app/purchase-orders/[id]';
import Receive from '@/app/receiving/index';
import Items from '@/app/receiving/items';
import Review from '@/app/receiving/review';
import Receipt from '@/app/purchases/[id]';
import Customer from '@/app/customers/[id]';
import { addBatch, addItem, addSerial, againstOrder, choosePack, clearDraft, estimate, lineErrors, loadDraft, receiptBody, serverLineErrors, setLine, setPay, startDirect, startOrder, unitsOf, useDraft, type OpenDraft } from '@/features/receiving/draft';
import { usePendingReceipt } from '@/features/receiving/submit';
import { chooseBranch, signIn, signOut } from '@/session/store';
import { calls, fail, files, offline, server, session, tokens, type Call } from './helpers';

let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), dismissTo: jest.fn() }, useLocalSearchParams: () => mockParams, useIsFocused: () => true, Stack: { Screen: () => null } }));
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } };
const page = (items: unknown[]) => ({ items, total: items.length, page: 1, limit: 30 });
type Reply = { status: number; body?: unknown } | 'network';
const all = { activeModules: ['core', 'pos', 'catalog', 'inventory', 'crm', 'purchasing', 'documents'] };
const start = async (replies: (c: Call) => Reply | undefined = () => undefined, over: Partial<Session> = {}) => {
  server((c) => (c.path === '/auth/login' ? { status: 200, body: tokens(1, session({ ...all, ...over })) } : replies(c) ?? { status: 200, body: page([]) }));
  await signIn({ email: 'a@b.co', password: 'pw' });
  await chooseBranch('b1');
  loadDraft();
};
const show = (el: ReactElement) => render(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={queryClient}>{el}</QueryClientProvider></SafeAreaProvider>);
beforeEach(() => { mockParams = {}; offline(false); jest.clearAllMocks(); files.clear(); clearDraft(); usePendingReceipt.setState({ pending: null, phase: 'idle', busy: false }); });
afterEach(async () => { await signOut(); });

const make = (id: string, over: object = {}) => ({ id, name: id, sku: id, unit: 'pcs', kind: 'standard', tracking: 'none', taxRate: 1800, trackInventory: true, purchasePriceMinor: 2000, packs: [], ...over }) as unknown as Product;
const chips = make('Chips', { packs: [{ id: 'case', name: 'case', sizeMilli: 24_000, forPurchase: true, forSale: true }, { id: 'shelf', name: 'tray', sizeMilli: 6000, forPurchase: false, forSale: true }] });
const phone = make('Phone', { tracking: 'serial', purchasePriceMinor: 1_000_000 });
const milk = make('Milk', { tracking: 'batch' });
const supplier = { id: 's1', name: 'Anbu Traders' };
const line = (productId: string, qtyMilli: number, over: object = {}) => ({ productId, name: productId, unit: 'pcs', qtyMilli, receivedQtyMilli: 0, unitPriceMinor: 2000, taxRate: 1800, totalMinor: 0, ...over }) as PurchaseLine;
const order = (lines: PurchaseLine[], status = 'approved') => ({ id: 'o1', number: 'PO-1', date: '2026-12-01', status, supplierId: 's1', supplier: { name: 'Anbu Traders' }, branchId: 'b1', warehouseId: 'w1', totalMinor: 1, taxableMinor: 1, taxMinor: 0, note: null, lines }) as unknown as PurchaseDoc & { lines: PurchaseLine[] };
const map = (...p: Product[]) => new Map(p.map((x) => [x.id, x]));
const draft = () => useDraft.getState();
const body = (over: object = {}) => receiptBody(draft() as OpenDraft, { prices: true, mayPay: true, drawer: false, shortInNote: true, ...over });
const posts = () => calls.filter((c) => c.method === 'POST' && c.path === '/purchases');

test('GRN-001 an order opens with what is still to come, in its own packs', () => {
  startOrder(order([line('Chips', 72_000, { receivedQtyMilli: 24_000, packUnitId: 'case', packPriceMinor: 48_000 }), line('Phone', 2000), line('Milk', 5000, { receivedQtyMilli: 5000 })]), map(chips, phone, milk), '2026-12-23');
  expect(draft().lines.map((l) => [l.item.id, l.packId, l.qty, l.rate])).toEqual([['Chips', 'case', '2', '480'], ['Phone', null, '', '20']]);
  expect(draft()).toMatchObject({ warehouseId: 'w1', branchId: 'b1', order: { id: 'o1' } });
  expect(unitsOf(draft().lines[0]!)).toBe(48_000);
});

test('GRN-002 a partial delivery is written in the note and more than ordered is stopped', () => {
  startOrder(order([line('Chips', 10_000), line('Milk', 4000)]), map(chips, milk), '2026-12-23');
  const [a, b] = draft().lines;
  setLine(a!.key, { qty: '7' });
  setLine(b!.key, { qty: '4', batchNo: 'B1' });
  expect(againstOrder(draft())).toMatchObject({ short: [{ name: 'Chips', leftMilli: 3000 }], over: new Set(), extra: new Set() });
  expect(body().note).toBe('Short: Chips 7 of 10 pcs');
  expect(body({ shortInNote: false }).note).toBeUndefined();
  expect(body()).toMatchObject({ purchaseOrderId: 'o1', lines: [{ productId: 'Chips', qtyMilli: 7000 }, { productId: 'Milk', qtyMilli: 4000, batchNo: 'B1' }] });
  // Two batches of one item count together against the order.
  const second = addBatch(draft().lines[1]!);
  setLine(second, { qty: '1', batchNo: 'B2' });
  expect([...againstOrder(draft()).over]).toEqual(['Milk']);
});

test('GRN-003 without an order every scan counts one more, by piece and by case', () => {
  startDirect(supplier, 'b1', '2026-12-23');
  for (const unit of [undefined, undefined, 'case']) expect(addItem(chips, unit)).toMatchObject({ counted: true });
  expect(draft().lines.map((l) => [l.packId, l.qty, l.rate])).toEqual([[null, '2', '20'], ['case', '1', '480']]);
  expect(addItem(chips, 'shelf')).toMatch(/not bought in that pack/);
  expect(addItem(make('Tailoring', { kind: 'service' }))).toMatch(/not something you receive/);
  choosePack(draft().lines[1]!, null);
  expect(draft().lines[1]).toMatchObject({ packId: null, rate: '20' });
  expect(body().purchaseOrderId).toBeUndefined();
});

test('GRN-004 units with their own numbers: no repeats, and free ones are not paid for', () => {
  startDirect(supplier, 'b1', '2026-12-23');
  const { key } = addItem(phone) as { key: string };
  expect(lineErrors(draft().lines[0]!)).toMatchObject({ serialNos: 'Scan each unit' });
  addSerial(key, ' imei-1 ');
  expect(addSerial(key, 'IMEI-1')).toMatch(/already on the list/);
  addSerial(key, 'imei-2');
  addSerial(key, 'imei-3');
  setLine(key, { free: '1' });
  expect(body().lines[0]).toMatchObject({ qtyMilli: 2000, freeQtyMilli: 1000, serialNos: ['IMEI-1', 'IMEI-2', 'IMEI-3'] });
  expect(addItem(phone, undefined, 'IMEI-9')).toMatch(/already in stock/);
});

test('GRN-005 mistakes are caught before sending, and server messages find their line', () => {
  startDirect(supplier, 'b1', '2026-12-23');
  addItem(chips); addItem(milk);
  const [a, b] = draft().lines;
  setLine(a!.key, { qty: '1.5', rate: 'x', discount: '120' });
  expect(Object.keys(lineErrors(draft().lines[0]!)).sort()).toEqual(['discountRate', 'qtyMilli', 'unitPriceMinor']);
  expect(lineErrors({ ...b!, item: { ...b!.item, kind: 'medicine' }, qty: '1' })).toMatchObject({ batchNo: expect.any(String), expiryDate: expect.any(String) });
  setLine(a!.key, { qty: '0' });
  setLine(b!.key, { qty: '2', batchNo: 'B1' });
  // The empty first line is not sent, so the server's line 0 is the second one here.
  expect(serverLineErrors({ 'lines.0.batchNo': 'Bad' }, draft().lines)).toEqual({ [b!.key]: { batchNo: 'Bad' } });
});

test('GRN-006 MRP and price are sent only by those who may change them; payment only by those who may pay', () => {
  startDirect(supplier, 'b1', '2026-12-23');
  const { key } = addItem(milk) as { key: string };
  setLine(key, { qty: '1', batchNo: 'B', mrp: '30', price: '28' });
  setPay({ on: true, amount: '10', method: 'cash' });
  expect(body({ drawer: true })).toMatchObject({ lines: [{ mrpMinor: 3000, salePriceMinor: 2800 }], paid: { method: 'cash', amountMinor: 1000, fromDrawer: true } });
  const less = body({ prices: false, mayPay: false });
  expect(less.lines[0]).not.toHaveProperty('mrpMinor');
  expect(less.paid).toBeUndefined();
  expect(estimate(draft().lines, false)!.totalMinor).toBe(2400);
  expect(estimate(draft().lines, true)!.totalMinor).toBe(2000);
});

test('GRN-007 the draft survives closing the app and never shows to someone else', async () => {
  await start();
  startDirect(supplier, 'b1', '2026-12-23');
  addItem(chips);
  await signOut();
  expect(draft().supplier).toBeNull();
  await start(undefined, { user: { id: 'user-2', name: 'Bala', email: 'b@b.co' } });
  expect(draft().supplier).toBeNull();
  await signOut();
  await start();
  expect(draft()).toMatchObject({ supplier, lines: [{ qty: '1' }] });
});

const ready = () => { startDirect(supplier, 'b1', '2026-12-23'); addItem(chips); };
const saved = { status: 201, body: { id: 'r1', number: 'GRN-1', totalMinor: 2400 } };

test('GRN-008 a lost reply never makes a second receipt: the same request goes again with the same key', async () => {
  let n = 0;
  await start((c) => (c.method === 'POST' && c.path === '/purchases' ? (++n === 1 ? 'network' : saved) : undefined));
  ready();
  await show(<Review />);
  await fireEvent.press(await screen.findByText(/^Save receipt/));
  expect(await screen.findByText(/may or may not be saved. Do not enter it again/)).toBeTruthy();
  expect([...files.keys()].some((k) => k.includes('pending-receipt'))).toBe(true);
  await fireEvent.press(screen.getByText('Check and finish this receipt'));
  await waitFor(() => expect(router.push).toHaveBeenCalledWith({ pathname: '/purchases/[id]', params: { id: 'r1' } }));
  const [a, b] = posts();
  expect(posts()).toHaveLength(2);
  expect(b!.headers['idempotency-key']).toBe(a!.headers['idempotency-key']);
  expect(b!.body).toEqual(a!.body);
  expect(draft().supplier).toBeNull();
});

test('GRN-009 a refusal says nothing was saved and keeps everything typed', async () => {
  await start((c) => (c.method === 'POST' && c.path === '/purchases' ? fail(422, 'VALIDATION_FAILED', 'Only 3 of Chips is still to come') : undefined));
  ready();
  await show(<Review />);
  await fireEvent.press(await screen.findByText(/^Save receipt/));
  expect(await screen.findByText('Only 3 of Chips is still to come Nothing was saved.')).toBeTruthy();
  expect(draft().lines).toHaveLength(1);
  expect(usePendingReceipt.getState().phase).toBe('idle');
});

test('GRN-010 offline: nothing is sent or queued', async () => {
  await start();
  ready();
  await show(<Review />);
  await screen.findByText(/^Save receipt/);
  offline(true);
  await fireEvent.press(screen.getByText(/^Save receipt/));
  await waitFor(() => expect(usePendingReceipt.getState().phase).toBe('idle'));
  expect(posts()).toHaveLength(0);
  expect(draft().lines).toHaveLength(1);
});

test('GRN-011 the same supplier bill number is pointed out', async () => {
  await start((c) => (c.path.startsWith('/purchases?') ? { status: 200, body: page([{ id: 'r0', number: 'GRN-0', date: '2026-12-20', status: 'posted', supplierInvoiceNo: 'a-77', totalMinor: 5000 }]) } : undefined));
  ready();
  await show(<Review />);
  await fireEvent.changeText(await screen.findByLabelText('Bill number (optional)'), 'A-77');
  expect(await screen.findByText(/GRN-0 of 20 Dec 2026 already has this bill number/, {}, { timeout: 3000 })).toBeTruthy();
});

test('GRN-012 cash already written as leaving the drawer is asked about, then sent once more with the answer', async () => {
  await start((c) => (c.method === 'POST' && c.path === '/purchases' ? (posts().length === 1 ? fail(409, 'CONFLICT', 'Same money?', { cashMatch: { id: 'm1', reason: 'Paid Anbu', at: '2026-12-23T08:00:00Z', amountMinor: 2400 } }) : saved) : undefined));
  ready();
  setPay({ on: true, amount: '24', method: 'cash' });
  await show(<Review />);
  await fireEvent.press(await screen.findByText(/^Save receipt/));
  await fireEvent.press(await screen.findByText('Yes, the same'));
  await waitFor(() => expect(router.push).toHaveBeenCalled());
  expect((posts()[1]!.body as { paid: object }).paid).toMatchObject({ cashMovementId: 'm1', amountMinor: 2400 });
});

test('GRN-013 choosing an order loads its items and opens them', async () => {
  const o = order([line('Chips', 5000)]);
  await start((c) => (c.path.startsWith('/purchase-orders?') ? { status: 200, body: page([o]) } : c.path === '/purchase-orders/o1' ? { status: 200, body: o } : c.path === '/products/Chips' ? { status: 200, body: { product: chips } } : undefined));
  await show(<Receive />);
  await fireEvent.press(await screen.findByText('Anbu Traders'));
  await waitFor(() => expect(router.push).toHaveBeenCalledWith('/receiving/items'));
  expect(calls.find((c) => c.path.startsWith('/purchase-orders?'))!.path).toMatch(/status=approved%2Cpartially_received/);
  await show(<Items />);
  expect(await screen.findByText('5 pcs at ₹20')).toBeTruthy();
});

test('GRN-014 roles: no receiving without the right, and no payment without that right', async () => {
  await start(undefined, { grants: ['purchasing.receipt.view'] });
  await show(<Receive />);
  expect(await screen.findByText('No access')).toBeTruthy();
  await signOut();
  await start(undefined, { grants: ['purchasing.receipt.create', 'purchasing.supplier.view'] });
  ready();
  await show(<Review />);
  expect(await screen.findByText(/^Save receipt/)).toBeTruthy();
  expect(screen.queryByText('Paid at delivery')).toBeNull();
});

test('GRN-015 an approved order offers receiving; a draft one does not', async () => {
  mockParams = { id: 'o1' };
  let status = 'draft';
  await start((c) => (c.path === '/purchase-orders/o1' ? { status: 200, body: order([line('Chips', 5000)], status) } : undefined));
  await show(<PurchaseOrder />);
  expect(await screen.findByText('Approve')).toBeTruthy();
  expect(screen.queryByText('Receive goods')).toBeNull();
  status = 'partially_received';
  await queryClient.invalidateQueries();
  await fireEvent.press(await screen.findByText('Receive the rest'));
  expect(router.push).toHaveBeenCalledWith({ pathname: '/receiving', params: { orderId: 'o1' } });
});

test('GRN-016 a receipt without a clear reply is announced on Home and before signing out', async () => {
  // Home's other cards are not what this is about.
  await start(() => fail(404, 'NOT_FOUND', 'Not here'));
  usePendingReceipt.setState({ pending: { key: 'k1', body: { lines: [{}] } as never, totalMinor: 23_600, at: '2026-12-23T17:01:00.000Z' }, phase: 'unconfirmed', busy: false });
  const home = await show(<Home />);
  expect(await screen.findByText(/A goods receipt of ₹236.00 from .* was not confirmed/)).toBeTruthy();
  await fireEvent.press(screen.getByText('Check this receipt'));
  expect(router.push).toHaveBeenCalledWith('/receiving');
  await home.unmount();
  await show(<Profile />);
  await fireEvent.press(screen.getByText('Sign out'));
  expect(await screen.findByText(/The unconfirmed receipt stays on this phone until you sign in here again/)).toBeTruthy();
});

const twin = { id: 'r9', number: 'GRN-9', date: '2026-12-23T04:00:00Z', supplierInvoiceNo: 'A-1', totalMinor: 472_00, by: 'Mani', why: 'same_bill' };
const twice = (duplicates: object[]) => ({ status: 409, body: { error: { code: 'POSSIBLE_DUPLICATE', message: 'This delivery may already be saved', details: { duplicates } } } });

test('GRN-020 goods that look already received are asked about, and saved again only with a reason', async () => {
  const replies: Reply[] = [twice([twin]), twice([{ id: 'r8', why: 'same_goods', hidden: true }]), { status: 201, body: { id: 'r10', number: 'GRN-10', totalMinor: 47_200, status: 'posted' } }];
  await start((c) => (c.method === 'POST' && c.path === '/purchases' ? replies.shift() : undefined));
  startDirect(supplier, 'b1', '2026-12-23');
  addItem(chips);
  await show(<Review />);
  await fireEvent.press(screen.getByText(/^Save receipt/));
  expect(await screen.findByText('Is this the same delivery?')).toBeTruthy();
  expect(screen.getByText('GRN-9')).toBeTruthy();
  // Refused means not saved: nothing waits to be sent, and what was entered is still there.
  expect(usePendingReceipt.getState()).toMatchObject({ pending: null, phase: 'idle' });
  expect(draft().lines).toHaveLength(1);
  await fireEvent.press(screen.getByText('No, another delivery'));
  expect(posts()).toHaveLength(1);
  await fireEvent.changeText(screen.getByLabelText('If these are other goods, how do you know?'), 'Second van');
  await fireEvent.press(screen.getByText('No, another delivery'));
  expect(await screen.findByText('A receipt in a branch you cannot open')).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText('If these are other goods, how do you know?'), 'Second van');
  await fireEvent.press(screen.getByText('No, another delivery'));
  await waitFor(() => expect(posts()).toHaveLength(3));
  expect(posts().map((c) => (c.body as { separateFrom?: object }).separateFrom)).toEqual([undefined, { receiptIds: ['r9'], reason: 'Second van' }, { receiptIds: ['r9', 'r8'], reason: 'Second van' }]);
  await waitFor(() => expect(draft().lines).toHaveLength(0));
});

test('GRN-021 the same delivery is not sent again', async () => {
  await start((c) => (c.method === 'POST' && c.path === '/purchases' ? twice([twin]) : undefined));
  startDirect(supplier, 'b1', '2026-12-23');
  addItem(chips);
  await show(<Review />);
  await fireEvent.press(screen.getByText(/^Save receipt/));
  await fireEvent.press(await screen.findByText("Yes, don't save it"));
  await waitFor(() => expect(screen.queryByText('Is this the same delivery?')).toBeNull());
  expect(posts()).toHaveLength(1);
});

test('GRN-022 a business that receives only against orders is not offered the other way', async () => {
  await start(undefined, { requirePurchaseOrder: true });
  await show(<Receive />);
  expect(await screen.findByText(/only against an approved purchase order/)).toBeTruthy();
  expect(screen.queryByText('Receive without an order')).toBeNull();
});

test('GRN-023 without the Documents module a receipt still takes photos of the bill', async () => {
  const receipt = { id: 'r1', number: 'GRN-1', date: '2026-12-20', kind: 'receipt', status: 'posted', supplier: { name: 'Anbu' }, supplierId: 's1', branchId: 'b1', totalMinor: 100, taxableMinor: 100, taxMinor: 0, balanceMinor: 0, paidMinor: 100, lines: [] };
  mockParams = { id: 'r1' };
  let items = [{ id: 'f1', name: 'bill.jpg', mime: 'image/jpeg', sizeBytes: 9, addedBy: 'Mani', at: '2026-12-20T05:00:00Z', canRemove: true }];
  await start((c) => {
    if (c.method === 'DELETE') { items = []; return { status: 204 }; }
    return c.path === '/purchases/r1/files' ? { status: 200, body: { items, limits: { perReceipt: 2, maxBytes: 5 } } } : c.path === '/purchases/r1' ? { status: 200, body: { receipt, returns: [] } } : undefined;
  }, { activeModules: ['core', 'catalog', 'inventory', 'purchasing'] });
  await show(<Receipt />);
  await fireEvent.press(await screen.findByText('bill.jpg'));
  await fireEvent.press(await screen.findByText('Remove this photo'));
  await fireEvent.press(await screen.findByText('Remove'));
  expect(await screen.findByText(/No photo yet. Add up to 2/)).toBeTruthy();
  expect(screen.getByText('Add a photo')).toBeTruthy();
  expect(calls.some((c) => c.path.startsWith('/documents'))).toBe(false);
});

test('CUS-010 a person of one branch is told that the bills shown are their branch\'s', async () => {
  const detail = (limited: boolean) => ({ customer: { id: 'c1', name: 'Devi', balanceMinor: 50_000, priceTier: 'retail' }, invoices: [], receipts: [], stats: { spent: 100, visits: 1 }, branches: { limited, dueMinor: 20_000 } });
  mockParams = { id: 'c1' };
  let limited = true;
  await start((c) => (c.path === '/customers/c1' ? { status: 200, body: detail(limited) } : undefined));
  const v = await show(<Customer />);
  expect(await screen.findByText(/from your branches only. ₹200/)).toBeTruthy();
  expect(screen.getByText('Spent at your branches')).toBeTruthy();
  await v.unmount();
  limited = false;
  queryClient.clear();
  await show(<Customer />);
  expect(await screen.findByText('Total spent')).toBeTruthy();
  expect(screen.queryByText(/your branches only/)).toBeNull();
});

test('GRN-024 who receives goods can add the photo also where documents may only be viewed', async () => {
  const receipt = { id: 'r1', number: 'GRN-1', date: '2026-12-20', kind: 'receipt', status: 'posted', supplier: { name: 'Anbu' }, supplierId: 's1', branchId: 'b1', totalMinor: 100, taxableMinor: 100, taxMinor: 0, balanceMinor: 0, paidMinor: 100, lines: [] };
  mockParams = { id: 'r1' };
  const open = async (grants: string[]) => {
    queryClient.clear();
    await start((c) => (c.path === '/purchases/r1' ? { status: 200, body: { receipt, returns: [] } } : undefined), { grants });
    const v = await show(<Receipt />);
    expect(await screen.findByText('No files yet.')).toBeTruthy();
    const offered = !!screen.queryByText('Add a photo');
    await v.unmount();
    return offered;
  };
  const sees = ['purchasing.receipt.view', 'documents.document.view'];
  expect(await open([...sees, 'purchasing.receipt.create'])).toBe(true);
  expect(await open(sees)).toBe(false);
});

test('GRN-030 a branch without a GSTIN is told that the GST on the bill is part of the cost', async () => {
  const branches = (chargesGst?: boolean) => [{ id: 'b1', name: 'Main', code: 'MN', isDefault: true, ...(chargesGst === undefined ? {} : { chargesGst }) }];
  for (const [chargesGst, label] of [[false, 'GST, part of the cost'], [true, 'GST'], [undefined, 'GST']] as const) {
    queryClient.clear();
    await start(undefined, { branches: branches(chargesGst) });
    startDirect({ id: 's1', name: 'Anbu Traders', gstin: '33ABCDE1234F1Z5' }, 'b1', '2026-12-31');
    addItem(make('Soap'));
    setLine(draft().lines[0]!.key, { qty: '10', rate: '100' });
    const v = await show(<Review />);
    expect(await screen.findByText(label)).toBeTruthy();
    expect(screen.queryAllByText('GST, part of the cost')).toHaveLength(chargesGst === false ? 1 : 0);
    // What is sent stays the supplier's bill. Where the GST goes is for the server to decide.
    expect(body()).not.toHaveProperty('taxUse');
    await v.unmount();
    clearDraft();
  }
});

test('GRN-031 a saved receipt says where its GST went, whatever the branch is today', async () => {
  const receipt = { id: 'r1', number: 'GRN-1', date: '2026-12-31', status: 'posted', kind: 'receipt', supplierId: 's1', supplier: { name: 'Anbu Traders' }, branchId: 'b1', lines: [], taxableMinor: 100_000, taxMinor: 18_000, totalMinor: 118_000, balanceMinor: 0, note: null };
  for (const [taxUse, label] of [['cost', 'GST, part of the cost'], ['credit', 'GST'], [undefined, 'GST']] as const) {
    queryClient.clear();
    mockParams = { id: 'r1' };
    await start((c) => (c.path === '/purchases/r1' ? { status: 200, body: { receipt: { ...receipt, taxUse }, returns: [] } } : undefined));
    const v = await show(<Receipt />);
    expect(await screen.findByText(label)).toBeTruthy();
    await v.unmount();
  }
});

test('a business at a rate without credit says which goods it sells on; nobody else is asked', async () => {
  const choice = /Only goods that I sell on as they are/;
  const open = async (gstScheme: 'regular' | 'no_credit') => {
    const base = session();
    await start(undefined, { organization: { ...base.organization, gstScheme }, branches: base.branches.map((b) => ({ ...b, chargesGst: true, gstCredit: gstScheme === 'regular' })) });
    startDirect({ ...supplier, gstin: '33AAACR5055K1Z5' }, 'b1', '2026-12-23');
    addItem(chips);
    setLine(draft().lines[0]!.key, { qty: '2', rate: '20' });
    await show(<Review />);
  };
  await open('regular');
  expect(screen.queryByText(choice)).toBeNull();
  expect(body()).not.toHaveProperty('gstForResale');
  await screen.unmount();
  await signOut();
  await open('no_credit');
  expect(await screen.findByText(choice)).toBeTruthy();
  expect(screen.getByText('GST, part of the cost')).toBeTruthy();
  expect(body({ noCreditTrade: true })).toMatchObject({ gstForResale: false });
  await act(async () => { useDraft.setState({ gstForResale: true }); });
  expect(screen.queryByText('GST, part of the cost')).toBeNull();
  expect(body({ noCreditTrade: true })).toMatchObject({ gstForResale: true });
});
