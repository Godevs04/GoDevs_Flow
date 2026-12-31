/** Adding and changing suppliers, own report dates, and the note about an unconfirmed email. */
import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { ReactElement } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { queryClient } from '@/api/hooks';
import type { Session } from '@/api/types';
import Profile from '@/app/(tabs)/profile';
import ReportScreen from '@/app/reports/[key]';
import Supplier from '@/app/suppliers/[id]';
import Suppliers from '@/app/suppliers/index';
import { SupplierSheet } from '@/features/receiving/SupplierSheet';
import { clearOrder, useOrder } from '@/features/orders/draft';
import { isoDay } from '@/lib/format';
import { chooseBranch, signIn, signOut } from '@/session/store';
import { rangeQuery } from '@/ui/DateRange';
import { calls, fail, files, offline, server, session, tokens, type Call } from './helpers';

let mockParams: Record<string, string> = {};
let mockDay = '';
jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), dismissTo: jest.fn() }, useLocalSearchParams: () => mockParams, useIsFocused: () => true, Stack: { Screen: ({ options }: { options?: { headerRight?: () => unknown } }) => options?.headerRight?.() ?? null } }));
jest.mock('@react-native-community/datetimepicker', () => {
  const { Text } = jest.requireActual('react-native');
  return { __esModule: true, default: ({ onChange }: { onChange: (e: object, d: Date) => void }) => <Text onPress={() => onChange({ type: 'set' }, new Date(`${mockDay}T12:00:00`))}>calendar</Text> };
});
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } };
const page = (items: unknown[]) => ({ items, total: items.length, page: 1, limit: 30 });
const ok = (body: unknown, status = 200) => ({ status, body });
const all = { activeModules: ['core', 'pos', 'catalog', 'inventory', 'crm', 'purchasing'] };
const start = async (replies: (c: Call) => { status: number; body?: unknown } | 'network' | undefined, over: Partial<Session> = {}) => {
  server((c) => (c.path === '/auth/login' ? ok(tokens(1, session({ ...all, ...over }))) : replies(c) ?? (c.path === '/custom-fields/supplier' ? ok({ fields: [] }) : ok(page([])))));
  await signIn({ email: 'a@b.co', password: 'pw' });
  await chooseBranch('b1');
};
const show = (el: ReactElement) => render(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={queryClient}>{el}</QueryClientProvider></SafeAreaProvider>);
beforeEach(() => { mockParams = {}; offline(false); jest.clearAllMocks(); files.clear(); clearOrder(); });
afterEach(async () => { await signOut(); });
const sent = (method: string) => calls.filter((c) => c.method === method && c.path.startsWith('/suppliers'));

const anbu = { id: 's1', name: 'Anbu Traders', phone: '9876543210', email: 'anbu@example.test', gstin: null, address: { city: 'Salem' }, balanceMinor: 0, paymentTermsDays: 30, notes: null, custom: {} };
const detail = (c: Call) => (c.method === 'GET' && c.path === '/suppliers/s1' ? ok({ supplier: anbu, orders: [], receipts: [], payments: [] }) : undefined);

test('SUP-001 a new supplier is saved with what the website asks for, and opens', async () => {
  await start((c) => (c.method === 'POST' ? ok({ ...anbu, id: 's2', name: 'Mani Stores' }, 201) : undefined));
  await show(<Suppliers />);
  await fireEvent.press(await screen.findByText('Add a supplier'));
  await fireEvent.changeText(await screen.findByLabelText('Business name'), ' Mani Stores ');
  await fireEvent.changeText(screen.getByLabelText('GSTIN (optional)'), '33aaacm1234a1z5');
  await fireEvent.changeText(screen.getByLabelText('Payment terms in days (optional)'), '15');
  await fireEvent.changeText(screen.getByLabelText('PIN code (optional)'), '636001');
  await fireEvent.press(screen.getByText('Save supplier'));
  await waitFor(() => expect(router.push).toHaveBeenCalledWith({ pathname: '/suppliers/[id]', params: { id: 's2' } }));
  expect(sent('POST')[0]!.body).toMatchObject({ name: 'Mani Stores', gstin: '33AAACM1234A1Z5', paymentTermsDays: 15, address: { postalCode: '636001' } });
});

test('SUP-002 the server message lands on its field and the form stays', async () => {
  await start((c) => (c.method === 'POST' ? fail(422, 'VALIDATION_FAILED', 'Check the details', { fields: { gstin: 'This GSTIN is not valid', 'address.postalCode': 'Six digits' } }) : undefined));
  await show(<Suppliers />);
  await fireEvent.press(await screen.findByText('Add a supplier'));
  await fireEvent.changeText(await screen.findByLabelText('Business name'), 'Mani');
  await fireEvent.changeText(screen.getByLabelText('Payment terms in days (optional)'), '400');
  expect(screen.getByText('Whole days, up to 365')).toBeTruthy();
  await fireEvent.press(screen.getByText('Save supplier'));
  expect(sent('POST')).toHaveLength(0);
  await fireEvent.changeText(screen.getByLabelText(/^Payment terms in days/), '');
  await fireEvent.press(screen.getByText('Save supplier'));
  expect(await screen.findByText('This GSTIN is not valid')).toBeTruthy();
  expect(screen.getByText('Six digits')).toBeTruthy();
  expect(screen.getByDisplayValue('Mani')).toBeTruthy();
});

test('SUP-003 an edit sends only what changed, and an emptied field is sent as empty', async () => {
  mockParams = { id: 's1' };
  await start((c) => (c.method === 'PATCH' ? ok(anbu) : detail(c)));
  await show(<Supplier />);
  await fireEvent.press(await screen.findByLabelText('Edit supplier'));
  await fireEvent.changeText(await screen.findByLabelText('Email (optional)'), '');
  await fireEvent.press(screen.getByText('Save supplier'));
  await waitFor(() => expect(sent('PATCH')).toHaveLength(1));
  expect(sent('PATCH')[0]).toMatchObject({ path: '/suppliers/s1' });
  expect(sent('PATCH')[0]!.body).toEqual({ email: '' });
});

test('SUP-004 roles: no adding, changing or ordering without the right', async () => {
  mockParams = { id: 's1' };
  await start(detail, { grants: ['purchasing.supplier.view'] });
  const list = await show(<Suppliers />);
  expect(await screen.findByLabelText('Search name or phone')).toBeTruthy();
  expect(screen.queryByText('Add a supplier')).toBeNull();
  await list.unmount();
  await show(<Supplier />);
  expect((await screen.findAllByText('Anbu Traders')).length).toBeGreaterThan(0);
  expect(screen.queryByLabelText('Edit supplier')).toBeNull();
  expect(screen.queryByText('New purchase order')).toBeNull();
});

test('SUP-005 a supplier starts an order, and one added while choosing is chosen', async () => {
  mockParams = { id: 's1' };
  await start((c) => (c.method === 'POST' ? ok({ ...anbu, id: 's2', name: 'Mani' }, 201) : detail(c)));
  const page1 = await show(<Supplier />);
  await fireEvent.press(await screen.findByText('New purchase order'));
  await waitFor(() => expect(router.push).toHaveBeenCalledWith('/purchase-orders/edit'));
  expect(useOrder.getState()).toMatchObject({ supplier: { id: 's1', name: 'Anbu Traders' }, branchId: 'b1' });
  await page1.unmount();
  const pick = jest.fn();
  await show(<SupplierSheet open onClose={jest.fn()} onPick={pick} />);
  await fireEvent.press(await screen.findByText('Add a supplier'));
  await fireEvent.changeText(await screen.findByLabelText('Business name'), 'Mani');
  await fireEvent.press(screen.getByText('Save supplier'));
  await waitFor(() => expect(pick).toHaveBeenCalledWith(expect.objectContaining({ id: 's2', name: 'Mani' })));
});

const asked = () => calls.filter((c) => c.path.startsWith('/reports/payments')).at(-1)!.path;
const choose = async (field: RegExp, day: string) => { mockDay = day; await fireEvent.press(screen.getByLabelText(field)); await fireEvent.press(await screen.findByText('calendar')); await fireEvent.press(screen.getByText('Use this')); };
test('REP-010 own dates start from the period shown, and are never the wrong way round', async () => {
  mockParams = { key: 'payments' };
  await start((c) => (c.path.startsWith('/reports/') ? ok({ columns: [], rows: [] }) : undefined));
  await show(<ReportScreen />);
  await fireEvent.press(await screen.findByText('Last month'));
  const last = rangeQuery('last');
  await fireEvent.press(screen.getByText('Own dates'));
  await waitFor(() => expect(asked()).toContain(`from=${last.from}&to=${last.to}`));
  await choose(/^From, /, '2024-02-10');
  await waitFor(() => expect(asked()).toContain(`from=2024-02-10&to=${last.to}`));
  await choose(/^To, /, '2024-02-29');
  await waitFor(() => expect(asked()).toContain('from=2024-02-10&to=2024-02-29'));
  await choose(/^From, /, '2024-03-05');
  await waitFor(() => expect(asked()).toContain('from=2024-03-05&to=2024-03-05'));
  await fireEvent.press(screen.getByText('Today'));
  await waitFor(() => expect(asked()).toContain(`from=${isoDay()}&to=${isoDay()}`));
  expect(screen.queryByLabelText(/^From, /)).toBeNull();
});

const NOTE = /Please confirm your email/;
const mail = (r: { status: number; body?: unknown }) => (c: Call) => (c.path === '/auth/verify-email/send' ? r : c.path === '/auth/refresh' ? ok(tokens(2, session(all))) : undefined);
test('AUTH-020 the email note shows only while the server asks for it, and a new link is confirmed', async () => {
  await start(mail(ok({ status: 'sent' }, 202)));
  const plain = await show(<Profile />);
  expect(await screen.findByText('App lock')).toBeTruthy();
  expect(screen.queryByText(NOTE)).toBeNull();
  await plain.unmount();
  await signOut();
  await start(mail(ok({ status: 'sent' }, 202)), { confirmEmail: true });
  await show(<Profile />);
  expect(await screen.findByText(NOTE)).toBeTruthy();
  await fireEvent.press(screen.getByText('Send the link again'));
  expect(await screen.findByText(/A new link is on its way to asha@example.test/)).toBeTruthy();
  expect(screen.queryByText('Send the link again')).toBeNull();
});

test('AUTH-023 staff, who never got a link, are asked because of their alerts', async () => {
  await start(mail(ok({ status: 'sent' }, 202)), { confirmEmail: true, grants: ['crm.*'] });
  await show(<Profile />);
  expect(await screen.findByText(/To get alerts by email, confirm your address/)).toBeTruthy();
  await fireEvent.press(screen.getByText('Send me a link'));
  expect(await screen.findByText(/A link is on its way/)).toBeTruthy();
});

test('AUTH-021 an address confirmed meanwhile removes the note', async () => {
  await start(mail(ok({ status: 'confirmed' })), { confirmEmail: true });
  await show(<Profile />);
  await fireEvent.press(await screen.findByText('Send the link again'));
  await waitFor(() => expect(screen.queryByText(NOTE)).toBeNull());
  expect(screen.queryByText('Send the link again')).toBeNull();
});

test.each([[409, 'CONFLICT', 'Email is not set up here yet'], [429, 'RATE_LIMITED', 'We have already sent you several messages']])('AUTH-022 a refusal (%s) is shown in the words of the server', async (status, code, message) => {
  await start(mail(fail(status, code, message)), { confirmEmail: true });
  await show(<Profile />);
  await fireEvent.press(await screen.findByText('Send the link again'));
  expect(await screen.findByText(message)).toBeTruthy();
  expect(screen.getByText('Send the link again')).toBeTruthy();
});
