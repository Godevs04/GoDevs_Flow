import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { queryClient } from '@/api/hooks';
import { signIn, signOut } from '@/session/store';
import CustomerScreen from '@/app/customers/[id]';
import NewExpense from '@/app/expenses/new';
import Money from '@/app/money';
import ReturnItems from '@/app/sales/return/[id]';
import { calls, offline, server, session, tokens, type Call } from './helpers';

jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() }, useLocalSearchParams: () => ({ id: 'x1' }), useIsFocused: () => true, Stack: { Screen: () => null } }));
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } };
const open = async (el: ReactElement, replies: (c: Call) => unknown, over = {}) => {
  server((c) => (c.path === '/auth/login' ? { status: 200, body: tokens(1, session(over)) } : { status: 200, body: replies(c) ?? { items: [] } }));
  await signIn({ email: 'a@b.co', password: 'pw' });
  await render(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={queryClient}>{el}</QueryClientProvider></SafeAreaProvider>);
};
beforeEach(() => offline(false));
afterEach(async () => { await signOut(); });

const none = { totalMinor: 0, count: 0, top: [] };
test('ACC-010 Money works on Starter and keeps GST on expenses apart', async () => {
  await open(<Money />, (c) => (c.path.startsWith('/money/summary') ? { from: '2026-12-01', to: '2026-12-23', wholeBusiness: true, moneyInMinor: 105_000, moneyOutMinor: 11_800, moneyIn: [{ kind: 'sales_invoice', label: 'Sales', amountMinor: 105_000 }], moneyOut: [], cashMinor: 93_200, bankMinor: 0, expensesMinor: 11_800, owedToYou: none, youOwe: none, gst: { outputTaxMinor: 10_000, inputTaxMinor: 2_000, netPayableMinor: 8_000, expenseTaxMinor: 1_800 } } : undefined));
  expect(await screen.findByText('GST on expenses, not claimed')).toBeTruthy();
  expect(screen.getByText('₹80.00')).toBeTruthy();
  expect(screen.getByText('₹932.00')).toBeTruthy();
});

test('ACC-011 an expense needs only the list of categories, never the accounts', async () => {
  await open(<NewExpense />, (c) => (c.path === '/expenses/categories' ? { items: [{ id: 'a1', code: '6100', name: 'Rent' }] } : undefined), { grants: ['accounting.expense.create'] });
  await waitFor(() => expect(calls.some((c) => c.path === '/expenses/categories')).toBe(true));
  expect(calls.some((c) => c.path.startsWith('/accounts'))).toBe(false);
});

const bill = { id: 'x1', number: 'INV/1', kind: 'invoice', branchId: 'b1', status: 'paid', totalMinor: 5000, balanceMinor: 0, customerId: null, lines: [{ lineNo: 1, name: 'Soap', unit: 'pcs', qtyMilli: 1000, serialNos: [] }], payments: [{ method: 'cash', amountMinor: 5000 }] };
test.each([[null, true], [{ branchId: 'b2' }, true], [{ branchId: 'b1' }, false]])('SALE-020 cash refund with my shift %j warns: %s', async (mine, warns) => {
  await open(<ReturnItems />, (c) => (c.path === '/registers' ? { items: [], mine } : c.path === '/sales/x1' ? { invoice: bill } : undefined));
  await screen.findByText('Items to return');
  await waitFor(() => expect(calls.some((c) => c.path === '/registers')).toBe(true));
  if (warns) expect(await screen.findByText(/no cash shift open at this branch/)).toBeTruthy();
  else expect(screen.queryByText(/no cash shift open/)).toBeNull();
});

const customer = { customer: { id: 'x1', name: 'Meena', phone: '', email: '', balanceMinor: 0, creditLimitMinor: 0, priceTier: 'retail', loyaltyPoints: 0 }, invoices: [], stats: { spent: 0, visits: 0 }, receipts: [{ id: 'r1', number: 'RCT/1', date: '2026-12-20T00:00:00Z', method: 'cash', amountMinor: 500, voidedAt: null, allocations: [] }] };
test.each([[['*'], true], [['crm.*', 'pos.*'], false]])('PAY-010 cancelling a receipt with grants %j is offered: %s', async (grants, offered) => {
  await open(<CustomerScreen />, (c) => (c.path === '/customers/x1' ? customer : undefined), { grants });
  await fireEvent.press(await screen.findByText('RCT/1'));
  expect(!!screen.queryByText('Cancel this receipt?')).toBe(offered);
});
