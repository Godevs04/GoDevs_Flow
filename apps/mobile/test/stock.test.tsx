/** Moving stock between locations and correcting it. */
import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { ReactElement } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { queryClient } from '@/api/hooks';
import type { Session } from '@/api/types';
import Adjust from '@/app/stock/adjust';
import NewTransfer from '@/app/stock/transfer-new';
import Transfers from '@/app/stock/transfers';
import { chooseBranch, signIn, signOut } from '@/session/store';
import { calls, fail, offline, server, session, tokens, type Call } from './helpers';

jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() }, useLocalSearchParams: () => ({}), useIsFocused: () => true, Stack: { Screen: () => null } }));
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } };
const page = (items: unknown[], over: object = {}) => ({ items, total: items.length, page: 1, limit: 30, ...over });
const ok = (body: unknown, status = 200) => ({ status, body });
const warehouses = [{ id: 'w1', name: 'Main store', code: 'MN', branchId: 'b1', type: 'store' }, { id: 'w2', name: 'North store', code: 'NO', branchId: 'b2', type: 'store' }];
const item = (id: string, over: object = {}) => ({ id, name: id, sku: `SKU-${id}`, unit: 'kg', kind: 'standard', tracking: 'none', taxRate: 500, trackInventory: true, stockMilli: 9000, salePriceMinor: 100, packs: [], ...over });
const items = [item('Rice'), item('Milk', { tracking: 'batch' }), item('Phone', { tracking: 'serial' })];
const transfer = { id: 't1', number: 'TR-1', status: 'in_transit', date: '2026-12-24T04:00:00Z', fromWarehouseId: 'w1', toWarehouseId: 'w2', note: null, lines: [{ productId: 'Rice', name: 'Rice', qtyMilli: 2500 }] };
const show = async (el: ReactElement, reply: (c: Call) => { status: number; body?: unknown } | 'network' | undefined = () => undefined, over: Partial<Session> = {}) => {
  server((c) => (c.path === '/auth/login' ? ok(tokens(1, session(over))) : reply(c) ?? (c.path.startsWith('/stock?') ? ok(page([], { warehouses })) : c.path.startsWith('/products') ? ok(page(items)) : c.path.startsWith('/stock/transfers') ? ok(page([transfer])) : ok(page([])))));
  await signIn({ email: 'a@b.co', password: 'pw' });
  await chooseBranch('b1');
  return render(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={queryClient}>{el}</QueryClientProvider></SafeAreaProvider>);
};
beforeEach(() => { offline(false); jest.clearAllMocks(); });
afterEach(async () => { await signOut(); });
const posts = (path: string) => calls.filter((c) => c.method === 'POST' && c.path === path);
const pick = async (field: string, option: string) => { await fireEvent.press(screen.getByLabelText(new RegExp(`^${field}, `))); await fireEvent.press((await screen.findAllByText(option)).at(-1)!); };
const add = async (name: string, amount: string) => { await fireEvent.press(screen.getByText('Add an item')); await fireEvent.press(await screen.findByText(name)); await fireEvent.changeText(await screen.findByLabelText(new RegExp(`^${name}`)), amount); };
/** The locations arrive after the screen does. */
const places = () => waitFor(() => expect(calls.some((c) => c.path.startsWith('/stock?'))).toBe(true));

test('STK-010 a transfer goes out once: a lost reply is sent again with the same key', async () => {
  let n = 0;
  await show(<NewTransfer />, (c) => (c.method === 'POST' && c.path === '/stock/transfers' ? (++n === 1 ? 'network' : ok(transfer, 201)) : undefined));
  await places();
  await pick('From', 'Main store');
  await pick('To', 'Main store');
  expect(await screen.findByText('Choose a different location')).toBeTruthy();
  await pick('To', 'North store');
  await add('Rice', '2.5');
  await fireEvent.press(screen.getByText('Send transfer'));
  expect(await screen.findByText(/You can safely send it again as it is/)).toBeTruthy();
  await fireEvent.press(screen.getByText('Send transfer'));
  await waitFor(() => expect(router.back).toHaveBeenCalled());
  const [a, b] = posts('/stock/transfers');
  expect(a!.body).toEqual({ fromWarehouseId: 'w1', toWarehouseId: 'w2', lines: [{ productId: 'Rice', qtyMilli: 2500 }] });
  expect(b!.body).toEqual(a!.body);
  expect(a!.headers['idempotency-key']).toBeTruthy();
  expect(b!.headers['idempotency-key']).toBe(a!.headers['idempotency-key']);
});

test('STK-011 a refused transfer keeps what was entered', async () => {
  await show(<NewTransfer />, (c) => (c.method === 'POST' && c.path === '/stock/transfers' ? fail(422, 'INSUFFICIENT_STOCK', 'Only 2 kg of Rice at Main store') : undefined));
  await places();
  await pick('From', 'Main store');
  await pick('To', 'North store');
  await add('Rice', '3');
  await fireEvent.press(screen.getByText('Send transfer'));
  expect(await screen.findByText('Only 2 kg of Rice at Main store')).toBeTruthy();
  expect(screen.getByDisplayValue('3')).toBeTruthy();
  expect(router.back).not.toHaveBeenCalled();
});

test.each([['Receive', 'receive'], ['Cancel transfer', 'cancel']])('STK-012 %s settles a transfer on its way, and a refusal stays on screen', async (button, action) => {
  let n = 0;
  await show(<Transfers />, (c) => (c.path === `/stock/transfers/t1/${action}` ? (++n === 1 ? fail(409, 'CONFLICT', 'Already settled by someone else') : ok({ ...transfer, status: 'received' })) : undefined));
  await fireEvent.press(await screen.findByText('Main store to North store'));
  await fireEvent.press(await screen.findByText(button));
  expect(await screen.findByText('Already settled by someone else')).toBeTruthy();
  await fireEvent.press(screen.getByText(button));
  await waitFor(() => expect(screen.queryByText(button)).toBeNull());
  expect(posts(`/stock/transfers/t1/${action}`)).toHaveLength(2);
});

test('STK-013 roles: sending, settling and correcting each need their right', async () => {
  const list = await show(<Transfers />, undefined, { grants: ['inventory.stock.view', 'inventory.transfer.view'] });
  await fireEvent.press(await screen.findByText('Main store to North store'));
  expect(await screen.findByText('Rice')).toBeTruthy();
  expect(screen.queryByText('New transfer')).toBeNull();
  expect(screen.queryByText('Receive')).toBeNull();
  await list.unmount();
  for (const el of [<NewTransfer key="t" />, <Adjust key="a" />]) {
    await signOut();
    const one = await show(el, undefined, { grants: ['inventory.stock.view'] });
    expect(await screen.findByText('No access')).toBeTruthy();
    await one.unmount();
  }
});

test.each([['Remove stock', 'Remove this stock?', -1500], ['Add stock', 'Add this stock?', 1500]])('STK-014 a correction (%s) needs a location and a reason, is confirmed, and is saved once', async (direction, question, qtyMilli) => {
  let n = 0;
  await show(<Adjust />, (c) => (c.path === '/stock/adjustments' ? (++n === 1 ? 'network' : ok({ number: 'ADJ-1' }, 201)) : undefined));
  await places();
  await fireEvent.press(screen.getByText(direction));
  await add('Rice', '1.5');
  await fireEvent.press(screen.getByText('Review adjustment'));
  expect(screen.queryByText(question)).toBeNull();
  await pick('Location', 'Main store');
  await pick('Reason', 'Wastage');
  for (const times of [1, 2]) {
    await fireEvent.press(screen.getByText('Review adjustment'));
    expect(await screen.findByText(question)).toBeTruthy();
    expect(posts('/stock/adjustments')).toHaveLength(times - 1);
    await fireEvent.press(screen.getByText('Save adjustment'));
    if (times === 1) expect(await screen.findByText(/You can safely send it again as it is/)).toBeTruthy();
  }
  await waitFor(() => expect(router.back).toHaveBeenCalled());
  const [a, b] = posts('/stock/adjustments');
  expect(a!.body).toEqual({ warehouseId: 'w1', reason: 'wastage', lines: [{ productId: 'Rice', qtyMilli }] });
  expect(b!.headers['idempotency-key']).toBe(a!.headers['idempotency-key']);
});

test('STK-015 units with their own numbers are left to the website, with the reason; a batch is chosen here', async () => {
  const milk = { product: items[1], stock: [{ warehouseId: 'w1', batchId: 'k1', qtyMilli: 4000 }, { warehouseId: 'w2', batchId: 'k2', qtyMilli: 9000 }], reserved: [], serials: [], variants: [], batches: [{ id: 'k1', batchNo: 'A-1', expiryDate: '2027-01-05', mrpMinor: null }, { id: 'k2', batchNo: 'B-2', expiryDate: null, mrpMinor: null }] };
  await show(<Adjust />, (c) => (c.path === '/products/Milk' ? ok(milk) : c.path === '/stock/adjustments' ? ok({ number: 'ADJ-2' }, 201) : undefined));
  await places();
  await fireEvent.press(screen.getByText('Add an item'));
  await fireEvent.press(await screen.findByText('Phone'));
  expect(await screen.findByText('Phone is tracked by serial. Use the web for this item.')).toBeTruthy();
  await fireEvent.press(await screen.findByText('Milk'));
  await pick('Location', 'Main store');
  await pick('Reason', 'Expired');
  await fireEvent.press(screen.getByText('Review adjustment'));
  expect(screen.queryByText('Remove this stock?')).toBeNull();
  await fireEvent.press(screen.getByLabelText(/^Batch, /));
  expect(screen.queryByText('B-2')).toBeNull();
  await fireEvent.press(await screen.findByText('A-1'));
  await fireEvent.press(screen.getByText('Review adjustment'));
  await fireEvent.press(await screen.findByText('Save adjustment'));
  await waitFor(() => expect(posts('/stock/adjustments')).toHaveLength(1));
  expect(posts('/stock/adjustments')[0]!.body).toEqual({ warehouseId: 'w1', reason: 'expiry', lines: [{ productId: 'Milk', qtyMilli: -1000, batchId: 'k1' }] });
});
