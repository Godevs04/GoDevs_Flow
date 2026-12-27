import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { ReactElement } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { queryClient } from '@/api/hooks';
import { SetupGuide, TradeInsights } from '@/features/home/Trade';
import { GROUPS } from '@/features/modules';
import { reportsFor } from '@/features/reports';
import { chooseBranch, signIn, signOut } from '@/session/store';
import Exchange from '@/app/sales/exchange/[id]';
import ClaimScreen from '@/app/supplier-claims/[id]';
import Warranty from '@/app/warranty';
import { calls, fail, offline, server, session, tokens, type Call } from './helpers';

jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() }, useLocalSearchParams: () => ({ id: 'x1' }), useIsFocused: () => true, Stack: { Screen: () => null } }));
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } };
const open = async (el: ReactElement, replies: (c: Call) => unknown, over = {}) => {
  server((c) => {
    if (c.path === '/auth/login') return { status: 200, body: tokens(1, session(over)) };
    const r = replies(c);
    if (typeof r === 'number') return fail(r, 'REFUSED');
    return r === 'network' ? 'network' : { status: 200, body: r ?? { items: [], total: 0, page: 1, limit: 30 } };
  });
  await signIn({ email: 'a@b.co', password: 'pw' });
  await chooseBranch('b1');
  await render(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={queryClient}>{el}</QueryClientProvider></SafeAreaProvider>);
};
const org = (industry: string) => ({ organization: { ...session().organization, industry } });
beforeEach(() => { offline(false); jest.clearAllMocks(); });
afterEach(async () => { await signOut(); });

const step = (key: string, over = {}) => ({ key, title: `Step ${key}`, detail: 'Why.', path: `/app/${key}`, optional: false, done: false, ...over });
test('IND-001 the guide opens steps the app has and sends the others to the website', async () => {
  await open(<SetupGuide />, (c) => (c.path === '/setup/guide' ? { industry: { key: 'retail', name: 'Retail and boutique' }, canApply: false, complete: false, steps: [step('items', { done: true }), step('sizes'), step('shift')] } : undefined));
  expect(await screen.findByText('1 of 3 done')).toBeTruthy();
  expect(screen.getByText('Why. Do this on the website.')).toBeTruthy();
  await fireEvent.press(screen.getByText('Step shift'));
  expect(router.push).toHaveBeenCalledWith('/shift');
});

test('IND-002 a finished guide is gone', async () => {
  await open(<SetupGuide />, (c) => (c.path === '/setup/guide' ? { industry: null, canApply: false, complete: true, steps: [step('items', { done: true })] } : undefined));
  await waitFor(() => expect(calls.some((c) => c.path === '/setup/guide')).toBe(true));
  expect(screen.queryByText(/Set up your/)).toBeNull();
});

test('IND-003 shows the figures of the trade as the server gives them', async () => {
  await open(<TradeInsights />, (c) => (c.path.startsWith('/insights') ? { industry: 'supermarket', items: [{ key: 'average_bill', title: 'Average bill', kind: 'money', value: 24_550, note: '40 bills in 7 days' }, { key: 'expiring', title: 'Expiring within 30 days', report: 'expiring', rows: [{ name: 'Milk', note: '5 days left', value: 8000, kind: 'qty', unit: 'pcs' }] }, { key: 'reorder', title: 'Time to reorder', rows: [], empty: 'Everything is above its reorder level.' }] } : undefined), org('supermarket'));
  expect(await screen.findByText('₹245.50')).toBeTruthy();
  expect(screen.getByText('Milk')).toBeTruthy();
  expect(screen.getByText('Everything is above its reorder level.')).toBeTruthy();
});

test('IND-005 an employee who may see no figures gets no warning', async () => {
  await open(<TradeInsights />, (c) => (c.path.startsWith('/insights') ? 403 : undefined), org('supermarket'));
  await waitFor(() => expect(calls.some((c) => c.path.startsWith('/insights'))).toBe(true));
  await waitFor(() => expect(screen.queryByLabelText('Loading')).toBeNull());
  expect(screen.queryByText('The figures for your trade did not load.')).toBeNull();
});

test('IND-006 figures that fail for another reason say so', async () => {
  await open(<TradeInsights />, (c) => (c.path.startsWith('/insights') ? 400 : undefined), org('supermarket'));
  expect(await screen.findByText('The figures for your trade did not load.')).toBeTruthy();
});

test('IND-004 puts the reports of the trade first, in its own words, and leaves out those it does not use', () => {
  const all = () => true;
  expect(reportsFor('supermarket', all).slice(0, 3).map((r) => r.label)).toEqual(['Department sales', 'Offers given', 'What to reorder']);
  expect(reportsFor('retail', all).map((r) => r.key)).not.toContain('expiring');
  expect(reportsFor('retail', all).map((r) => r.key)).toContain('size-gaps');
  expect(reportsFor('electronics', (p) => p === 'electronics.warranty.view').map((r) => r.key)).toEqual(['warranty-ending']);
  const labels = GROUPS.flatMap((g) => g.entries.map((e) => e.label));
  expect(new Set(labels).size).toBe(labels.length);
});

const bill = { id: 'x1', number: 'INV/1', kind: 'invoice', branchId: 'b1', status: 'paid', totalMinor: 100_000, balanceMinor: 0, customerId: null, lines: [{ lineNo: 1, name: 'Shirt M', unit: 'pcs', qtyMilli: 1000, serialNos: [] }], payments: [{ method: 'cash', amountMinor: 100_000 }] };
const jacket = { id: 'p2', name: 'Jacket', sku: 'J1', unit: 'pcs', tracking: 'none', kind: 'standard', trackInventory: true, stockMilli: 5000, salePriceMinor: 150_000, taxRate: 500, priceIncludesTax: true };
async function exchange(preview: object, reply: unknown, mine: unknown = null) {
  await open(<Exchange />, (c) => (c.path === '/sales/x1' ? { invoice: bill } : c.path.endsWith('/preview') ? preview : c.path === '/sales/x1/exchange' ? (typeof reply === 'function' ? reply() : reply) : c.path.startsWith('/products?') ? { items: [jacket], total: 1, page: 1, limit: 40 } : c.path === '/registers' ? { items: [], mine } : undefined));
  await fireEvent.changeText(await screen.findByLabelText('Shirt M'), '1');
  await fireEvent.press(screen.getByText('Choose the new item'));
  await fireEvent.press(await screen.findByText('Jacket'));
  await fireEvent.changeText(screen.getByLabelText('Reason'), 'Wrong size');
}
const saved = { sale: { id: 'n1', number: 'INV/2' }, creditNote: { id: 'c1', number: 'CN/1' } };

test('SALE-030 an exchange collects exactly the difference the server gives', async () => {
  await exchange({ creditMinor: 100_000, totalMinor: 150_000, toPayMinor: 50_000, toGiveBackMinor: 0 }, saved);
  await fireEvent.press(await screen.findByText('Collect ₹500.00 and exchange'));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith({ pathname: '/sales/[id]', params: { id: 'n1' } }));
  const sent = calls.find((c) => c.path === '/sales/x1/exchange')!;
  expect(sent.body).toEqual({ returned: [{ index: 0, qtyMilli: 1000 }], lines: [{ productId: 'p2', qtyMilli: 1000 }], expectedTotalMinor: 150_000, reason: 'Wrong size', restock: true, payments: [{ method: 'cash', amountMinor: 50_000 }], refundMethod: 'cash' });
  expect(sent.headers['idempotency-key']).toBeTruthy();
});

test('SALE-031 after a lost reply the same exchange is sent again, not a second one', async () => {
  let n = 0;
  await exchange({ creditMinor: 100_000, totalMinor: 150_000, toPayMinor: 50_000, toGiveBackMinor: 0 }, () => (n++ ? saved : 'network'));
  await fireEvent.press(await screen.findByText('Collect ₹500.00 and exchange'));
  await fireEvent.press(await screen.findByText('Check and finish this exchange'));
  await waitFor(() => expect(router.replace).toHaveBeenCalled());
  const sent = calls.filter((c) => c.path === '/sales/x1/exchange');
  expect(sent).toHaveLength(2);
  expect(sent[1]!.headers['idempotency-key']).toBe(sent[0]!.headers['idempotency-key']);
  expect(sent[1]!.body).toEqual(sent[0]!.body);
});

test('SALE-032 cash cannot be given back in an exchange without an open shift', async () => {
  await exchange({ creditMinor: 100_000, totalMinor: 40_000, toPayMinor: 0, toGiveBackMinor: 60_000 }, saved);
  await fireEvent.press(await screen.findByText('Give back ₹600.00 and exchange'));
  expect(screen.getByText(/or give it back another way/)).toBeTruthy();
  await act(async () => { await Promise.resolve(); });
  expect(calls.some((c) => c.path === '/sales/x1/exchange')).toBe(false);
});

const claim = { id: 'x1', number: 'CLM/1', status: 'approved', supplierName: 'Acme', productName: 'Phone', serialNo: 'IMEI1', jobNumber: null, problem: 'No charge', reference: null, expectedAt: null, createdAt: '2026-12-20T05:00:00Z', result: null, replacementSerialNo: null, creditMinor: null, next: ['closed'], history: [{ at: '2026-12-20T05:00:00Z', status: 'open' }] };
test('CLM-001 closing a claim needs its result', async () => {
  await open(<ClaimScreen />, (c) => (c.path.startsWith('/claims/x1') ? claim : undefined), { ...org('electronics'), activeModules: ['core', 'electronics'] });
  await fireEvent.press(await screen.findByText('Close claim'));
  await fireEvent.press(screen.getAllByText('Close claim').at(-1)!);
  expect(calls.some((c) => c.path.endsWith('/status'))).toBe(false);
  await fireEvent.press(await screen.findByLabelText(/How it ended/));
  await fireEvent.press(await screen.findByText('Repaired'));
  await fireEvent.press(screen.getAllByText('Close claim').at(-1)!);
  await waitFor(() => expect(calls.find((c) => c.path.endsWith('/status'))?.body).toEqual({ status: 'closed', result: 'repaired' }));
});

test.each([[['*'], true], [['electronics.claim.view'], false]])('CLM-002 with grants %j the claim can be moved: %s', async (grants, offered) => {
  await open(<ClaimScreen />, (c) => (c.path.startsWith('/claims/x1') ? claim : undefined), { ...org('electronics'), grants, activeModules: ['core', 'electronics'] });
  await screen.findByText('Phone');
  expect(!!screen.queryByText('Close claim')).toBe(offered);
});

test('WAR-001 looks a unit up by its number', async () => {
  await open(<Warranty />, (c) => (c.path === '/warranty/IMEI1' ? { serial: { serialNo: 'IMEI1', status: 'sold' }, product: { name: 'Phone', sku: 'P1' }, invoice: { id: 'i1', number: 'INV/9', date: '2026-06-01T05:00:00Z', customer: { name: 'Kavitha', phone: '98' } }, jobs: [], warranty: { until: '2027-06-01T00:00:00Z', active: true, daysLeft: 160 } } : undefined), org('electronics'));
  await fireEvent.changeText(screen.getByLabelText('Serial or IMEI'), 'imei1 ');
  await fireEvent.press(screen.getByText('Look up'));
  expect(await screen.findByText('Under warranty')).toBeTruthy();
  expect(screen.getByText('Kavitha, 98')).toBeTruthy();
});
