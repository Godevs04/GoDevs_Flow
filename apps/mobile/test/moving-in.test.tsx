/** Moving in on the phone: where it stands, one balance by hand, old bills on the pages of people, and payments on them. */
import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { queryClient } from '@/api/hooks';
import type { Session } from '@/api/types';
import Customer from '@/app/customers/[id]';
import MovingIn from '@/app/moving-in';
import Supplier from '@/app/suppliers/[id]';
import { mobileHref } from '@/lib/links';
import { chooseBranch, signIn, signOut } from '@/session/store';
import { calls, fail, offline, server, session, tokens, type Call } from './helpers';

let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), dismissTo: jest.fn() }, useLocalSearchParams: () => mockParams, useIsFocused: () => true, Stack: { Screen: () => null } }));
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } };
const ok = (body: unknown, status = 200) => ({ status, body });
const page = (items: unknown[]) => ({ items, total: items.length, page: 1, limit: 30 });
type Reply = { status: number; body?: unknown } | 'network' | undefined;
const start = async (replies: (c: Call) => Reply, over: Partial<Session> = {}) => {
  server((c) => (c.path === '/auth/login' ? ok(tokens(1, session({ activeModules: ['core', 'pos', 'catalog', 'inventory', 'crm', 'purchasing', 'accounting'], ...over }))) : replies(c) ?? ok(page([]))));
  await signIn({ email: 'a@b.co', password: 'pw' });
  await chooseBranch('b1');
};
const show = (el: ReactElement) => render(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={queryClient}>{el}</QueryClientProvider></SafeAreaProvider>);
beforeEach(() => { mockParams = {}; offline(false); jest.clearAllMocks(); });
afterEach(async () => { await signOut(); });
const posts = (path: string) => calls.filter((c) => c.method === 'POST' && c.path === path);

const sum = (count = 0, amountMinor = 0, openMinor = amountMinor) => ({ count, amountMinor, openMinor });
const open = { status: 'open', startDate: '2027-01-01', finishedAt: null, differenceReason: null, customers: { bills: sum(2, 1_250_000, 800_000), advances: sum(1, 200_000) }, suppliers: { bills: sum(1, 600_000), advances: sum() }, stockMinor: 100_000 };
const lines = [{ key: 'customers', name: 'Customers owe you in all', oursMinor: 1_250_000, oldMinor: 1_300_000, differenceMinor: -50_000 }, { key: 'stock', name: 'Stock at cost', oursMinor: 100_000, oldMinor: 100_000, differenceMinor: 0 }, { key: 'netWorth', name: 'Net worth', oursMinor: 550_000, oldMinor: null, differenceMinor: null }];
const state = (s: object, more: object = {}) => (c: Call): Reply => (c.path === '/opening' ? ok(s) : c.path === '/opening/reconciliation' ? ok({ bookedOn: '2026-12-31T18:29:59.000Z', lines, finishedWith: null, ...more }) : undefined);
const old = (over: object = {}) => ({ id: 'o1', kind: 'bill', number: '1021', date: '2026-11-14T00:00:00.000Z', dueDate: null, amountMinor: 800_000, paidMinor: 0, balanceMinor: 800_000, ...over });

test('MOV-001 before the start date it says to begin on the website, and asks for no comparison', async () => {
  await start(state({ ...open, status: 'not_started', startDate: null }));
  await show(<MovingIn />);
  expect(await screen.findByText(/Begin on the website/)).toBeTruthy();
  expect(screen.queryByText('Add what a customer owes')).toBeNull();
  expect(calls.some((c) => c.path === '/opening/reconciliation')).toBe(false);
});

test('MOV-002 shows the totals and what differs from the old program', async () => {
  await start(state(open));
  await show(<MovingIn />);
  expect(await screen.findByText('Differs by −₹500.00')).toBeTruthy();
  expect(screen.getByText('Equal')).toBeTruthy();
  expect(screen.getByText('Not compared yet')).toBeTruthy();
  expect(screen.getByText('2 old bills, ₹8,000.00 still open')).toBeTruthy();
});

test('MOV-003 after finishing nothing can be added, and the kept comparison is shown', async () => {
  await start(state({ ...open, status: 'finished', finishedAt: '2027-01-01T08:00:00.000Z', differenceReason: 'A wrong bill' }, { finishedWith: [lines[1]] }));
  await show(<MovingIn />);
  expect(await screen.findByText(/Reason given for what differs: A wrong bill/)).toBeTruthy();
  await screen.findByText('Equal');
  expect(screen.queryByText('Add what a customer owes')).toBeNull();
  expect(screen.queryByText('Net worth')).toBeNull();
});

test('MOV-004 without the right it is refused and nothing is asked of the server', async () => {
  await start(state(open), { grants: ['crm.customer.view'] });
  await show(<MovingIn />);
  expect(calls.some((c) => c.path.startsWith('/opening'))).toBe(false);
  expect(screen.queryByText('Opening stock')).toBeNull();
});

test('MOV-005 one balance by hand; a message of the server lands on its field, and a lost reply is sent again under the same key', async () => {
  let n = 0;
  await start((c) => (c.path.startsWith('/customers') ? ok(page([{ id: 'c1', name: 'Ravi Stores', phone: '9876500001', balanceMinor: 0 }]))
    : c.path === '/opening/bills' ? (++n === 1 ? fail(422, 'VALIDATION_FAILED', 'Check the details', { fields: { number: 'This bill is booked already' } }) : n === 2 ? 'network' : ok({ id: 'x' }, 201)) : state(open)(c)));
  await show(<MovingIn />);
  await fireEvent.press(await screen.findByText('Add what a customer owes'));
  await fireEvent.press(await screen.findByText('Ravi Stores'));
  await fireEvent.changeText(await screen.findByLabelText('Amount still open'), '450.50');
  await fireEvent.changeText(screen.getByLabelText('Old number (optional)'), '1044');
  await fireEvent.press(screen.getByText('Save ₹450.50'));
  expect(await screen.findByText('This bill is booked already')).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText(/^Old number/), '1045');
  await fireEvent.press(screen.getByText('Save ₹450.50'));
  expect(await screen.findByText(/safely send it again/)).toBeTruthy();
  await fireEvent.press(screen.getByText('Save ₹450.50'));
  await waitFor(() => expect(posts('/opening/bills')).toHaveLength(3));
  const [first, second, third] = posts('/opening/bills');
  expect(third!.body).toEqual({ party: 'customer', partyId: 'c1', kind: 'bill', amountMinor: 45_050, number: '1045' });
  expect(third!.headers['idempotency-key']).toBe(second!.headers['idempotency-key']);
  expect(second!.headers['idempotency-key']).not.toBe(first!.headers['idempotency-key']);
  await waitFor(() => expect(screen.queryByLabelText('Amount still open')).toBeNull());
});

test('MOV-006 a customer pays one old bill', async () => {
  mockParams = { id: 'c1' };
  const c1 = { id: 'c1', name: 'Ravi Stores', balanceMinor: 1_250_000, creditLimitMinor: 0, loyaltyPoints: 0, group: null, priceTier: 'retail' };
  await start((c) => (c.path === '/customers/c1' ? ok({ customer: c1, invoices: [], receipts: [], stats: { spent: 0, visits: 0 }, oldBills: [old(), old({ id: 'o2', number: '1044', amountMinor: 450_000, balanceMinor: 450_000 }), old({ id: 'o3', number: '0900', paidMinor: 800_000, balanceMinor: 0 })] })
    : c.path === '/customers/c1/receipts' ? ok({ number: 'RCP-1' }, 201) : undefined));
  await show(<Customer />);
  expect(await screen.findByText('From before your start')).toBeTruthy();
  expect(screen.getByText('Paid')).toBeTruthy();
  await fireEvent.press(screen.getByText('1044'));
  expect(await screen.findByText(/Settles the old bill 1044 first/)).toBeTruthy();
  await fireEvent.press(screen.getByText('Record ₹4,500.00'));
  await waitFor(() => expect(posts('/customers/c1/receipts')).toHaveLength(1));
  expect(posts('/customers/c1/receipts')[0]!.body).toMatchObject({ openingBillId: 'o2', amountMinor: 450_000, method: 'cash', branchId: 'b1' });
});

const kumar = { id: 's1', name: 'Kumar Mills', phone: null, gstin: null, balanceMinor: 700_000, paymentTermsDays: 0, notes: null };
const supplier = (c: Call): Reply => (c.path === '/suppliers/s1' ? ok({ supplier: kumar, orders: [], payments: [], oldBills: [old({ number: 'K-9', date: '2026-12-12T00:00:00.000Z', amountMinor: 600_000, balanceMinor: 600_000 })], receipts: [{ id: 'r1', number: 'GRN-1', date: '2027-01-01T05:00:00.000Z', status: 'posted', totalMinor: 100_000, balanceMinor: 100_000 }] })
  : c.path === '/suppliers/s1/payments' ? ok({ number: 'PAY-1', fromDrawer: false }, 201) : undefined);

test('MOV-007 a supplier is paid, the old bill first', async () => {
  mockParams = { id: 's1' };
  await start(supplier);
  await show(<Supplier />);
  await fireEvent.press(await screen.findByText('Pay supplier'));
  expect(await screen.findByText('Old bill K-9')).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText('Amount'), '6500');
  expect(screen.getByText('₹500.00 of ₹1,000.00')).toBeTruthy();
  await fireEvent.press(screen.getByText('Record ₹6,500.00'));
  await waitFor(() => expect(posts('/suppliers/s1/payments')).toHaveLength(1));
  expect(posts('/suppliers/s1/payments')[0]!.body).toEqual({ amountMinor: 650_000, method: 'bank', branchId: 'b1' });
});

test('MOV-008 who may not pay suppliers sees the old bills, without a way to pay', async () => {
  mockParams = { id: 's1' };
  await start(supplier, { grants: ['purchasing.supplier.view'] });
  await show(<Supplier />);
  expect(await screen.findByText('K-9')).toBeTruthy();
  expect(screen.queryByText('Pay supplier')).toBeNull();
  await fireEvent.press(screen.getByText('K-9'));
  expect(screen.queryByText('Settles, oldest first')).toBeNull();
});

test('MOV-009 the address in a notification opens the screen', () => { expect(mobileHref('/app/settings/moving-in')).toBe('/moving-in'); });
