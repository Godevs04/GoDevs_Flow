import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { queryClient } from '@/api/hooks';
import InvoiceScreen from '@/app/sales/[id]';
import { chooseBranch, signIn, signOut } from '@/session/store';
import { calls, offline, server, session, tokens } from './helpers';

jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() }, useLocalSearchParams: () => ({ id: 'v1' }), useIsFocused: () => true, Stack: { Screen: () => null } }));
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } };
const invoice = {
  id: 'v1', kind: 'invoice', number: 'INV/HO/26-27/00041', date: '2026-12-31T05:00:00Z', status: 'credit', branchId: 'b1', totalMinor: 105_000, balanceMinor: 105_000, payments: [], offers: [], taxBreakup: [], subtotalMinor: 100_000, taxableMinor: 100_000, lineDiscountMinor: 0, billDiscountMinor: 0, discountMinor: 0, cgstMinor: 2_500, sgstMinor: 2_500, igstMinor: 0, cessMinor: 0, taxMinor: 5_000, roundOffMinor: 0, changeMinor: 0,
  lines: [{ lineNo: 1, name: 'Ponni rice', qtyMilli: 1_000, returnedQtyMilli: 0, unitPriceMinor: 100_000, totalMinor: 105_000, taxRate: 500, serialNos: [] }],
};
const open = async (reply: { status: number; body: unknown }) => {
  server((c) => {
    if (c.path === '/auth/login') return { status: 200, body: tokens(1, session({ grants: ['pos.*'] })) };
    if (c.path === '/sales/v1/void') return reply;
    return { status: 200, body: c.path === '/sales/v1' ? { invoice, returns: [] } : { items: [], mine: null } };
  });
  await signIn({ email: 'a@b.co', password: 'pw' });
  await chooseBranch('b1');
  await render(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={queryClient}><InvoiceScreen /></QueryClientProvider></SafeAreaProvider>);
  await fireEvent.press(await screen.findByText('Void this invoice'));
  await fireEvent.changeText(await screen.findByLabelText('Reason'), 'Billed twice');
  await fireEvent.press(screen.getByText('Void invoice'));
  await waitFor(() => expect(calls.some((c) => c.path === '/sales/v1/void')).toBe(true));
};
beforeEach(() => { offline(false); jest.clearAllMocks(); });
afterEach(async () => { await signOut(); });

test('VOID-001 names the challan that was cancelled with the bill, and the e-way bill that is still to be cancelled', async () => {
  await open({ status: 200, body: { ...invoice, status: 'void', cancelledChallans: [{ id: 'c1', number: 'DC/HO/26-27/00007', ewayBillNo: '331234567890' }] } });
  expect(await screen.findByText('Cancelled with it: challan DC/HO/26-27/00007. Cancel e-way bill 331234567890 on the government portal too.')).toBeTruthy();
});

test('VOID-002 goods on the road: says what to do and where', async () => {
  await open({ status: 409, body: { error: { code: 'INVALID_STATE', message: 'Goods of INV/HO/26-27/00041 are on the road with DC/HO/26-27/00007.', details: { reason: 'goods_on_the_road', challans: [] } } } });
  expect(await screen.findByText(/are on the road with DC\/HO\/26-27\/00007\. Dispatch is on the website\./)).toBeTruthy();
  expect(screen.getByText('Return items')).toBeTruthy();
});
