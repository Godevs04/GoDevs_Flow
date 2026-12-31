import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { queryClient } from '@/api/hooks';
import ReportScreen from '@/app/reports/[key]';
import { chooseBranch, signIn, signOut } from '@/session/store';
import { calls, offline, server, session, tokens } from './helpers';

jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() }, useLocalSearchParams: () => ({ key: 'sales-register' }), useIsFocused: () => true, Stack: { Screen: () => null } }));
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } };
const columns = [{ key: 'number', label: 'Bill' }, { key: 'total', label: 'Amount', money: true }];
const page = (from: number, n: number) => Array.from({ length: n }, (_, i) => ({ number: `INV/${from + i}`, total: 100 }));
const open = async (reply: (query: string) => unknown) => {
  server((c) => {
    if (c.path === '/auth/login') return { status: 200, body: tokens(1, session({ grants: ['pos.*'] })) };
    if (c.path.startsWith('/reports/sales-register')) return { status: 200, body: reply(JSON.stringify(c)) };
    return { status: 200, body: { items: [] } };
  });
  await signIn({ email: 'a@b.co', password: 'pw' });
  await chooseBranch('b1');
  await render(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={queryClient}><ReportScreen /></QueryClientProvider></SafeAreaProvider>);
};
const asked = () => calls.filter((c) => c.path.startsWith('/reports/sales-register')).length;
beforeEach(() => { offline(false); jest.clearAllMocks(); });
afterEach(async () => { await signOut(); });

test('REP-001 the sums are those of the whole period, and the next bills come when the end is reached', async () => {
  await open((q) => ({ columns, count: 24_310, totals: { taxable: 5_000_000, tax: 900_000, total: 5_900_000, balance: 0 }, ...(q.includes('second') ? { rows: page(51, 50), next: null } : { rows: page(1, 50), next: 'second' }) }));
  expect(await screen.findByText('Whole period: 24,310 bills')).toBeTruthy();
  expect(screen.getByText(/59,000/)).toBeTruthy();
  expect(asked()).toBe(1);
  const list = screen.getByTestId('report-rows');
  await fireEvent(list, 'endReached');
  await waitFor(() => expect(list.props.data).toHaveLength(100));
  expect(new Set(list.props.data.map((r: { number: string }) => r.number)).size).toBe(100);
  // Nothing follows the last page.
  await fireEvent(list, 'endReached');
  expect(asked()).toBe(2);
});

test('REP-002 a server that knows no pages still shows its rows', async () => {
  await open(() => ({ columns, rows: page(1, 3), totals: { taxable: 1, tax: 1, total: 1 } }));
  expect(await screen.findByText('INV/1')).toBeTruthy();
  expect(screen.queryByText(/Whole period/)).toBeNull();
});
