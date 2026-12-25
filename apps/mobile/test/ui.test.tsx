import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ApiError } from '@/api/client';
import { queryClient } from '@/api/hooks';
import { signIn, signOut, useSession } from '@/session/store';
import { Button, ListItem, StatusBadge } from '@/ui/base';
import { FilterChips, PasswordInput, SelectField, TextInput } from '@/ui/inputs';
import { ConfirmationDialog } from '@/ui/sheet';
import { ErrorState } from '@/ui/states';
import Approvals, { payloadRows } from '@/app/(tabs)/approvals';
import Work from '@/app/(tabs)/work';
import NewLeave from '@/app/leave/new';
import SignIn from '@/app/sign-in';
import Checkout from '@/app/pos/checkout';
import { addToCart, clearCart } from '@/features/sales/cart';
import { usePending } from '@/features/sales/submit';
import { calls, fail, offline, server, session, tokens } from './helpers';

jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), dismissTo: jest.fn() }, useLocalSearchParams: () => ({}), useIsFocused: () => true }));
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } };
const show = (el: ReactElement) => render(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={queryClient}>{el}</QueryClientProvider></SafeAreaProvider>);
const enter = async (s = session()) => {
  server((c) => (c.path === '/auth/login' ? { status: 200, body: tokens(1, s) } : { status: 204 }));
  await signIn({ email: 'a@b.co', password: 'pw' });
};
beforeEach(() => offline(false));
afterEach(async () => { await signOut(); });

test('buttons: loading and disabled do nothing and say so', async () => {
  const press = jest.fn();
  const { rerender } = await show(<Button label="Save" onPress={press} loading />);
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  await rerender(<Button label="Save" onPress={press} disabled />);
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  expect(press).not.toHaveBeenCalled();
});

test('inputs: errors are read out with the label, and passwords can be shown', async () => {
  await show(<><TextInput label="Amount" error="Enter an amount" /><PasswordInput label="Password" value="x" /></>);
  expect(screen.getByLabelText('Amount, Enter an amount')).toBeTruthy();
  expect(screen.getByLabelText('Password').props.secureTextEntry).toBe(true);
  await fireEvent.press(screen.getByRole('button', { name: 'Show password' }));
  expect(screen.getByLabelText('Password').props.secureTextEntry).toBe(false);
});

test('select, chips and rows', async () => {
  const pick = jest.fn();
  await show(<><SelectField label="Reason" value="" options={[{ value: 'd', label: 'Damage' }]} onChange={pick} /><FilterChips label="Show" value="a" options={[{ value: 'a', label: 'All' }, { value: 'b', label: 'Low' }]} onChange={pick} /><ListItem title="A very long customer name that wraps" badge={<StatusBadge label="Paid" tone="positive" />} /></>);
  await fireEvent.press(screen.getByLabelText('Reason, Choose'));
  await fireEvent.press(screen.getByText('Damage'));
  await fireEvent.press(screen.getByRole('radio', { name: 'Low' }));
  expect(pick.mock.calls).toEqual([['d'], ['b']]);
  expect(screen.getByText('Paid')).toBeTruthy();
});

test('confirmation cannot be dismissed or repeated while it is working', async () => {
  const yes = jest.fn(), close = jest.fn();
  await show(<ConfirmationDialog open title="Void?" confirm="Void invoice" loading onConfirm={yes} onClose={close} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Void invoice' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
  expect(yes).not.toHaveBeenCalled();
  expect(close).not.toHaveBeenCalled();
});

test.each([[new ApiError(0, 'OFFLINE', 'x'), 'You are offline'], [new ApiError(403, 'FORBIDDEN', 'x'), 'No access'], [new ApiError(404, 'NOT_FOUND', 'x'), 'Not found'], [new ApiError(500, 'INTERNAL', 'x'), 'This did not load']])('DASH-003 error screens name the problem', async (e, title) => {
  await show(<ErrorState error={e} onRetry={() => undefined} />);
  expect(screen.getByText(title)).toBeTruthy();
});

test('AUTH-002 sign-in checks the form before sending, then shows the server message', async () => {
  server(() => fail(401, 'UNAUTHENTICATED', 'Email or password is incorrect'));
  await show(<SignIn />);
  await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
  await waitFor(() => expect(screen.getByText('Enter your password')).toBeTruthy());
  expect(calls).toHaveLength(0);
  await fireEvent.changeText(screen.getByLabelText(/^Email/), 'a@b.co');
  await fireEvent.changeText(screen.getByLabelText(/^Password/), 'wrong');
  await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
  await waitFor(() => expect(screen.getByText('Email or password is incorrect')).toBeTruthy());
});

test('TEN-001 one email in two businesses asks which to open', async () => {
  server((c) => ((c.body as { organizationSlug?: string }).organizationSlug === 'two' ? { status: 200, body: tokens(1, session({}, 'two')) } : fail(409, 'CONFLICT', 'Choose', { organizations: [{ name: 'One', slug: 'one' }, { name: 'Two', slug: 'two' }] })));
  await show(<SignIn />);
  await fireEvent.changeText(screen.getByLabelText(/^Email/), 'a@b.co');
  await fireEvent.changeText(screen.getByLabelText(/^Password/), 'pw');
  await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
  await waitFor(() => screen.getByText('Two'));
  await fireEvent.press(screen.getByText('Two'));
  await waitFor(() => expect(useSession.getState().session?.organization.id).toBe('two'));
});

test('RBAC-002 Work lists only what the role allows', async () => {
  await enter(session({ grants: ['pos.sale.view'] }));
  await show(<Work />);
  expect(screen.getByText('Sales')).toBeTruthy();
  expect(screen.queryByText('New sale')).toBeNull();
  expect(screen.queryByText('Customers')).toBeNull();
});

test('approval details: ids are hidden, money and quantities are formatted', () => {
  expect(payloadRows({ amountMinor: 150000, qtyMilli: 2000, employeeId: 'x', department: 'Store', nested: {} })).toEqual([{ label: 'Amount', value: '₹1,500.00' }, { label: 'Qty', value: '2' }, { label: 'Department', value: 'Store' }]);
});

test('PUR-002 a request already decided elsewhere shows the reason and stays open', async () => {
  await enter();
  const task = { id: 't1', kind: 'approval', status: 'pending', workflowName: 'Big orders', entityLabel: 'PO 1', summary: 'Order needs approval', link: null, note: null, payload: {}, branchId: null, requestedByName: 'Ravi', createdAt: new Date().toISOString(), assignee: { name: 'Asha' }, canDecide: true };
  server((c) => (c.method === 'POST' ? fail(409, 'INVALID_STATE', 'This request is already approved') : { status: 200, body: { items: [task], total: 1, page: 1, limit: 30, counts: { mine: 1, tasks: 0 } } }));
  await show(<Approvals />);
  await waitFor(() => screen.getByText('Order needs approval'));
  await fireEvent.press(screen.getByText('Order needs approval'));
  await fireEvent.press(screen.getByRole('button', { name: 'Approve' }));
  await waitFor(() => expect(screen.getByText('This request is already approved')).toBeTruthy());
  expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1);
});

test('SALE-007 a form sent again unchanged reuses its key; changed details get a new one', async () => {
  await enter(session({ activeModules: ['core', 'hrm'] }));
  server((c) => (c.method === 'POST' ? 'network' : { status: 200, body: { items: [], balances: [{ id: 'e1', name: 'Meena', code: 'E1', leaveBalance: { casual: 12000 } }] } }));
  await show(<NewLeave />);
  await fireEvent.press(await screen.findByLabelText(/^Employee/));
  await fireEvent.press(await screen.findByText('Meena'));
  const send = async (n: number) => {
    await fireEvent.press(screen.getByRole('button', { name: 'Send request' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'POST')).toHaveLength(n));
    await waitFor(() => expect(screen.getByText(/safely send it again as it is/)).toBeTruthy());
  };
  await fireEvent.changeText(screen.getByLabelText(/^Reason/), 'Family function');
  await send(1);
  await send(2);
  await fireEvent.changeText(screen.getByLabelText(/^Reason/), 'Hospital visit');
  await send(3);
  const keys = calls.filter((c) => c.method === 'POST').map((c) => c.headers['idempotency-key']);
  expect(keys[0]).toBeTruthy();
  expect(keys[1]).toBe(keys[0]);
  expect(keys[2]).not.toBe(keys[0]);
});

describe('checkout', () => {
  const totals = { subtotalMinor: 10000, discountMinor: 0, taxableMinor: 9524, cgstMinor: 238, sgstMinor: 238, igstMinor: 0, cessMinor: 0, roundOffMinor: 0, totalMinor: 10000, lines: [{ productId: 'p1', unitPriceMinor: 10000 }] };
  beforeEach(async () => {
    await enter();
    clearCart();
    usePending.setState({ pending: null, phase: 'idle', busy: false });
    useSession.setState({ branchId: 'b1' });
    addToCart({ id: 'p1', name: 'Tea', sku: 'T', unit: 'pcs', tracking: 'none', salePriceMinor: 1, drug: null } as never);
  });
  test('SALE-009 charges the server total, and keeps the form with the reason when refused', async () => {
    server((c) => (c.path === '/sales/preview' ? { status: 200, body: totals } : fail(409, 'INSUFFICIENT_STOCK', 'Only 0 pcs of Tea in stock')));
    await show(<Checkout />);
    await waitFor(() => screen.getByRole('button', { name: 'Take ₹100.00' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Take ₹100.00' }));
    expect(screen.getByText('Billing from Main')).toBeTruthy();
    await waitFor(() => expect(screen.getByText('Only 0 pcs of Tea in stock. This is the stock of Main. Nothing was billed. To bill from another branch, change it on Home.')).toBeTruthy());
    expect(screen.getByText('Tea')).toBeTruthy();
  });
  test('SALE-010 a lost reply offers only a check, and warns against billing again', async () => {
    server((c) => (c.path === '/sales/preview' ? { status: 200, body: totals } : 'network'));
    await show(<Checkout />);
    await waitFor(() => screen.getByRole('button', { name: 'Take ₹100.00' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Take ₹100.00' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Check and finish this sale' })).toBeTruthy());
    expect(screen.queryByRole('button', { name: /^Take/ })).toBeNull();
    expect(calls.filter((c) => c.path === '/sales')).toHaveLength(1);
  });
});
