import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { queryClient } from '@/api/hooks';
import { chooseBranch, signIn, signOut } from '@/session/store';
import NewExpense from '@/app/expenses/new';
import CashShift from '@/app/shift';
import ShiftScreen from '@/app/shift/[id]';
import { calls, offline, server, session, tokens, type Call } from './helpers';

jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() }, useLocalSearchParams: () => ({ id: 's1' }), useIsFocused: () => true, Stack: { Screen: () => null } }));
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } };
type Reply = { status: number; body: unknown };
const open = async (el: ReactElement, replies: (c: Call) => unknown, over = {}) => {
  server((c) => {
    if (c.path === '/auth/login') return { status: 200, body: tokens(1, session(over)) };
    const r = replies(c) as Reply | undefined;
    return r && typeof r.status === 'number' && 'body' in r ? r : { status: 200, body: r ?? { items: [] } };
  });
  await signIn({ email: 'a@b.co', password: 'pw' });
  await chooseBranch('b1');
  await render(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={queryClient}>{el}</QueryClientProvider></SafeAreaProvider>);
};
beforeEach(() => offline(false));
afterEach(async () => { await signOut(); });

const shift = { id: 's1', branchId: 'b1', register: 'Counter 1', status: 'open', openedByName: 'Asha', openedAt: '2026-12-24T04:00:00Z', openingFloatMinor: 50_000, corrections: [], cashMovements: [{ id: 'm1', kind: 'in', amountMinor: 20_000, label: 'Job advances', reason: 'Advance RCT/1 for job JOB/1', at: '2026-12-24T05:00:00Z' }] };
const detail = { shift, expectedCashMinor: 77_700, totals: { byMethod: { cash: 7_700, upi: 1_100 }, bills: 1 }, breakdown: [{ key: 'opening', label: 'Opening float', amountMinor: 50_000 }, { key: 'cash_sales', label: 'Cash sales', amountMinor: 7_700 }, { key: 'job_advance', label: 'Job advances', amountMinor: 20_000 }] };
const list = (mine: unknown, items: unknown[] = []) => ({ items, mine, total: items.length, page: 1, limit: 30 });

test('SHIFT-001 opens a shift with a float at the chosen branch', async () => {
  await open(<CashShift />, (c) => (c.path === '/registers/open' ? { status: 201, body: shift } : c.path.startsWith('/registers') ? list(null) : undefined));
  await fireEvent.changeText(await screen.findByLabelText('Opening float'), '500');
  await fireEvent.press(screen.getByText('Open shift'));
  await waitFor(() => expect(calls.find((c) => c.path === '/registers/open')?.body).toMatchObject({ branchId: 'b1', register: 'Counter 1', openingFloatMinor: 50_000 }));
});

test('SHIFT-002 shows the figures the server worked out, and asks for a reason only when the count differs', async () => {
  await open(<CashShift />, (c) => (c.path === '/registers/s1/close' ? { ...shift, status: 'closed', differenceMinor: -700 } : c.path === '/registers/s1' ? detail : c.path.startsWith('/registers') ? list(shift) : undefined));
  expect((await screen.findAllByText('₹777.00')).length).toBeGreaterThan(0);
  expect(screen.getAllByText('Job advances').length).toBeGreaterThan(0);
  await fireEvent.press(screen.getByText('Close shift'));
  await fireEvent.changeText(await screen.findByLabelText('Cash counted'), '777');
  expect(await screen.findByText(/Balanced/)).toBeTruthy();
  await fireEvent.changeText(screen.getByLabelText('Cash counted'), '770');
  expect(await screen.findByText(/Short ₹7.00/)).toBeTruthy();
  const confirm = () => screen.getAllByText('Close shift').at(-1)!;
  await fireEvent.press(confirm());
  expect(calls.some((c) => c.path === '/registers/s1/close')).toBe(false);
  await fireEvent.changeText(screen.getByLabelText('Reason for the difference'), 'Coins missing');
  await fireEvent.press(confirm());
  await waitFor(() => expect(calls.find((c) => c.path === '/registers/s1/close')?.body).toEqual({ countedCashMinor: 77_000, note: 'Coins missing' }));
});

const closed = { ...detail, shift: { ...shift, status: 'closed', closedAt: '2026-12-24T14:00:00Z', expectedCashMinor: 77_700, countedCashMinor: 77_000, differenceMinor: -700, finalDifferenceMinor: -700, note: 'Coins missing' } };
test.each([[['pos.*'], true], [['pos.register.view'], false]])('SHIFT-003 correcting a closed count with grants %j is offered: %s', async (grants, offered) => {
  await open(<ShiftScreen />, (c) => (c.path === '/registers/s1' ? closed : undefined), { grants });
  expect(await screen.findByText('Short ₹7.00')).toBeTruthy();
  expect(!!screen.queryByText('Correct the count')).toBe(offered);
});

test.each([[{ branchId: 'b1' }, true], [{ branchId: 'b2' }, false], [null, false]])('SHIFT-004 an expense in cash with my shift %j offers the drawer: %s', async (mine, offered) => {
  await open(<NewExpense />, (c) => (c.path.startsWith('/registers') ? list(mine) : undefined));
  await waitFor(() => expect(calls.some((c) => c.path.startsWith('/registers'))).toBe(true));
  if (offered) expect(await screen.findByText('My open drawer')).toBeTruthy();
  else expect(screen.queryByText('My open drawer')).toBeNull();
});
