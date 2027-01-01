/** GST on purchases on the phone: what is confirmed, what is sent, and who sees it. The rules are tested in the API. */
import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { queryClient } from '@/api/hooks';
import { mobileHref } from '@/lib/links';
import { signIn, signOut } from '@/session/store';
import Work from '@/app/(tabs)/work';
import CreditOfAPurchase from '@/app/gst-credit/[id]';
import GstOnPurchases from '@/app/gst-credit/index';
import Money from '@/app/money';
import { useToast } from '@/ui/sheet';
import { calls, offline, server, session, tokens, type Call } from './helpers';

jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() }, useLocalSearchParams: () => ({ id: 'a' }), useIsFocused: () => true, Stack: { Screen: () => null } }));
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } };
const open = async (el: ReactElement, replies: (c: Call) => unknown, over = {}) => {
  server((c) => (c.path === '/auth/login' ? { status: 200, body: tokens(1, session(over)) } : { status: 200, body: replies(c) ?? { items: [] } }));
  await signIn({ email: 'a@b.co', password: 'pw' });
  await render(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={queryClient}>{el}</QueryClientProvider></SafeAreaProvider>);
};
beforeEach(() => offline(false));
afterEach(async () => { await signOut(); });

const month = new Date(Date.now() + 19_800_000).toISOString().slice(0, 7);
const tax = (n: number) => ({ cgst: n / 2, sgst: n / 2, igst: 0, cess: 0 });
const none = { match: { result: 'missing', document: null } };
const credit = (id: string, o: object = {}) => ({
  id, receiptId: `r${id}`, number: `GRN-${id}`, billDate: `${month}-01`, supplierName: `Supplier ${id}`, supplierGstin: 'Y', supplierInvoiceNo: `B-${id}`, bill: tax(18_000), waitingMinor: 18_000, claimedMinor: 0, givenBackMinor: 0, lostMinor: 0,
  claimableMinor: 18_000, toGiveBackMinor: 0, claimAgainMinor: 0, unpaidMinor: 0, claimUntil: '2099-11-30', late: false, match: { result: 'found', document: { month, available: 'yes', reason: null, reverseCharge: false, tax: tax(18_000) } }, entries: [], ...o,
});
const list = (items: object[]) => ({ items, total: items.length, page: 1, limit: 30, summary: { waitingMinor: 36_000, claimedMinor: 0, givenBackMinor: 0, late: { count: 0, amountMinor: 0 }, soon: { count: 0, amountMinor: 0, until: null } } });
const sent = () => calls.filter((c) => c.method === 'POST' && c.path.startsWith('/gst-credits'));

test('several purchases are claimed together, only after every point is confirmed', async () => {
  const rows = [credit('a'), credit('b', none), credit('c', { claimableMinor: 0, match: { result: 'unavailable', document: { month, available: 'no', reason: 'P', reverseCharge: false, tax: tax(18_000) } } })];
  await open(<GstOnPurchases />, (c) => (c.path.startsWith('/gst-credits?') ? list(rows) : c.method === 'POST' ? { ok: true } : undefined));
  expect(await screen.findByText('No credit')).toBeTruthy();
  await fireEvent.press(screen.getByText('Choose several to claim'));
  expect(screen.queryByLabelText(/^Choose: Supplier c/)).toBeNull();
  await fireEvent.press(screen.getByLabelText(/^Choose: Supplier a/));
  await fireEvent.press(screen.getByLabelText(/^Choose: Supplier b/));
  await fireEvent.press(screen.getByText('Claim ₹360.00 of 2 purchases'));
  await fireEvent(screen.getByLabelText('The goods or services have arrived'), 'valueChange', true);
  await fireEvent(screen.getByLabelText('They are for the business, not for private use'), 'valueChange', true);
  await fireEvent.press(screen.getByText('Claim'));
  expect(useToast.getState().toast?.text).toBe('Confirm each point first');
  expect(sent()).toHaveLength(0);
  await fireEvent(screen.getByLabelText('I saw this bill in GSTR-2B on the GST portal'), 'valueChange', true);
  await fireEvent.press(screen.getByText('Claim'));
  await waitFor(() => expect(sent()).toHaveLength(1));
  expect(sent()[0]).toMatchObject({ path: '/gst-credits/claim', body: { items: [{ creditId: 'a', amountMinor: 18_000 }, { creditId: 'b', amountMinor: 18_000 }], returnMonth: month, received: true, forBusiness: true, seenOnPortal: true } });
  expect(sent()[0]!.headers['idempotency-key']).toBeTruthy();
});

test('GST of an unpaid bill is given back, and a claim is taken back with a reason', async () => {
  const c = credit('a', { waitingMinor: 0, claimableMinor: 0, claimedMinor: 18_000, toGiveBackMinor: 9_000, entries: [{ id: 'e1', step: 'claim', returnMonth: month, totalMinor: 18_000, reason: null, takenBack: false, createdAt: `${month}-01T05:00:00Z`, createdByName: 'Asha' }] });
  await open(<CreditOfAPurchase />, (x) => (x.path === '/gst-credits/a' ? c : x.method === 'POST' ? {} : undefined));
  expect(await screen.findByText(/does not work out the interest/)).toBeTruthy();
  await fireEvent.press(screen.getByText('Give back ₹90.00'));
  await fireEvent.press(screen.getByText('Give back'));
  await waitFor(() => expect(sent()[0]).toMatchObject({ path: '/gst-credits/a/give-back', body: { returnMonth: month } }));
  await waitFor(() => expect(screen.queryByText('Give back ₹90.00?')).toBeNull());
  await fireEvent.press(screen.getByText('Tap to take back'));
  await fireEvent.press(screen.getByText('Take back'));
  expect(sent()).toHaveLength(1);
  await fireEvent.changeText(screen.getByLabelText('Reason'), 'Wrong month');
  await fireEvent.press(screen.getByText('Take back'));
  await waitFor(() => expect(sent()[1]).toMatchObject({ path: '/gst-credits/a/unclaim', body: { entryId: 'e1', reason: 'Wrong month' } }));
});

test('someone who may only look gets no buttons, and someone without the right no figures', async () => {
  await open(<CreditOfAPurchase />, (x) => (x.path === '/gst-credits/a' ? credit('a') : undefined), { grants: ['accounting.gst.view'] });
  expect(await screen.findByText('Last day to claim')).toBeTruthy();
  for (const t of ['Claim ₹180.00', 'The goods are gone', 'See the purchase']) expect(screen.queryByText(t)).toBeNull();
  await signOut();
  await open(<GstOnPurchases />, () => undefined, { grants: ['pos.sale.view'] });
  expect(calls.some((c) => c.path.startsWith('/gst-credits'))).toBe(false);
});

test('the menu shows it only where the website does, and Money tells what waits', async () => {
  await open(<Work />, () => undefined);
  expect(await screen.findByText('Expenses')).toBeTruthy();
  expect(screen.queryByText('GST on purchases')).toBeNull();
  await signOut();
  await open(<Work />, () => undefined, { navigation: [{ path: '/app/gst-credit', label: 'GST on purchases', icon: 'Percent', permission: 'accounting.gst.view', moduleId: 'accounting' }] });
  expect((await screen.findAllByText('GST on purchases')).length).toBeGreaterThan(0);
  await signOut();
  const dues = { totalMinor: 0, count: 0, top: [] };
  await open(<Money />, (c) => (c.path.startsWith('/money/summary') ? { from: '2026-12-01', to: '2026-12-23', wholeBusiness: true, moneyInMinor: 0, moneyOutMinor: 0, moneyIn: [], moneyOut: [], cashMinor: 0, bankMinor: 0, expensesMinor: 0, owedToYou: dues, youOwe: dues, gst: { outputTaxMinor: 50_000, inputTaxMinor: 0, waitingTaxMinor: 36_000, netPayableMinor: 50_000, expenseTaxMinor: 0 } } : undefined));
  expect(await screen.findByText('Waiting, not taken off yet')).toBeTruthy();
  expect(screen.getByText('₹360.00')).toBeTruthy();
});

test('a link to one purchase opens it on the phone', () => {
  const id = '01a2a0ac-64c3-702a-be2e-3e86c0a1b2c3';
  expect(mobileHref(`/app/gst-credit?open=${id}`)).toEqual({ pathname: '/gst-credit/[id]', params: { id } });
  expect(mobileHref('/app/gst-credit')).toBe('/gst-credit');
  expect(mobileHref('/app/gst-credit?open=https://evil.test')).toBe('/gst-credit');
});
