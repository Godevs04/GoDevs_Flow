/** Packs and offers when billing, the question about cash taken twice, and the setup review. */
import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { ReactElement } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { queryClient } from '@/api/hooks';
import type { InvoicePrint, Product } from '@/api/types';
import Checkout from '@/app/pos/checkout';
import Pos from '@/app/pos/index';
import { addToCart, clearCart, lineKey, pricedBody, saleBody, setQty, useCart } from '@/features/sales/cart';
import { CashSheet } from '@/features/sales/ShiftSheets';
import { invoiceHtml } from '@/features/sales/share';
import type { Shift } from '@/features/sales/shift';
import { usePending } from '@/features/sales/submit';
import { SetupGuide } from '@/features/home/Trade';
import { chooseBranch, signIn, signOut } from '@/session/store';
import { calls, fail, offline, server, session, tokens, type Call } from './helpers';

jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), dismissTo: jest.fn() }, useLocalSearchParams: () => ({}), useIsFocused: () => true, Stack: { Screen: () => null } }));
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } };
type Reply = { status: number; body: unknown };
const open = async (el: ReactElement, replies: (c: Call) => unknown, first?: () => void) => {
  server((c) => {
    if (c.path === '/auth/login') return { status: 200, body: tokens(1, session()) };
    const r = replies(c) as Reply | undefined;
    return r && typeof r.status === 'number' && 'body' in r ? r : { status: 200, body: r ?? { items: [], total: 0, page: 1, limit: 40 } };
  });
  await signIn({ email: 'a@b.co', password: 'pw' });
  await chooseBranch('b1');
  first?.();
  await render(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={queryClient}>{el}</QueryClientProvider></SafeAreaProvider>);
};
beforeEach(() => { offline(false); jest.clearAllMocks(); clearCart(); usePending.setState({ pending: null, phase: 'idle', busy: false }); });
afterEach(async () => { await signOut(); });

const chips = { id: 'p1', name: 'Chips', sku: 'C1', unit: 'pcs', tracking: 'none', isWeighed: false, salePriceMinor: 5000, taxRate: 0, priceIncludesTax: true, trackInventory: true, stockMilli: 90_000, drug: null, packs: [{ id: 'k1', name: 'case', sizeMilli: 20_000, salePriceMinor: 96_000, forSale: true, forPurchase: true }, { id: 'k2', name: 'pallet', sizeMilli: 900_000, forSale: false, forPurchase: true }] } as unknown as Product;

test('PACK-001 loose and by the case are two lines, and the server is told which', () => {
  addToCart(chips);
  addToCart(chips, { unitId: 'k1' });
  addToCart(chips, { unitId: 'k1' });
  const { lines } = useCart.getState();
  expect(lines.map((l) => [lineKey(l), l.qtyMilli, l.product.salePriceMinor])).toEqual([['p1', 1000, 5000], ['p1:k1', 2000, 96_000]]);
  expect(pricedBody(useCart.getState(), 'b1').lines).toEqual([{ productId: 'p1', qtyMilli: 1000 }, { productId: 'p1', unitId: 'k1', qtyMilli: 2000 }]);
  expect(saleBody(useCart.getState(), 'b1', 197_000, { method: 'upi' }).expectedTotalMinor).toBe(197_000);
  setQty('p1', 0);
  expect(useCart.getState().lines.map(lineKey)).toEqual(['p1:k1']);
});

test('PACK-002 tapping an item sold in packs asks which, and offers only packs for sale', async () => {
  await open(<Pos />, (c) => (c.path.startsWith('/products?') ? { items: [chips], total: 1, page: 1, limit: 40 } : c.path.startsWith('/promotions/today') ? { items: [{ id: 'o', name: 'Party', text: 'Any 3 for ₹135', customers: 'all', fromMinute: 1080, toMinute: 1200, endsOn: null, items: ['Chips'] }] } : undefined));
  await fireEvent.press(await screen.findByText('Chips'));
  expect(screen.queryByText('1 pallet')).toBeNull();
  await fireEvent.press(await screen.findByText('1 case'));
  expect(useCart.getState().lines.map(lineKey)).toEqual(['p1:k1']);
  await fireEvent.press(await screen.findByText('Offers today (1)'));
  expect(await screen.findByText('Any 3 for ₹135')).toBeTruthy();
  expect(screen.getByText('18:00 to 20:00')).toBeTruthy();
});

const totals = (totalMinor: number, off = 0) => ({ subtotalMinor: totalMinor + off, discountMinor: off, taxableMinor: totalMinor, cgstMinor: 0, sgstMinor: 0, igstMinor: 0, cessMinor: 0, roundOffMinor: 0, totalMinor, offers: off ? [{ name: 'Party', times: 1, savingMinor: off }] : [], lines: [{ productId: 'p1', unitPriceMinor: 5000, offerDiscountMinor: off }] });
test('OFFER-001 shows the offers of the server, and a changed total is not billed', async () => {
  let ended = false;
  await open(<Checkout />, (c) => {
    if (c.path === '/sales/preview') return ended ? totals(15_000) : totals(13_500, 1500);
    if (c.path === '/sales') { ended = true; return fail(409, 'INVALID_STATE', 'The total has changed', { totalChanged: true, totalMinor: 15_000 }); }
    return undefined;
  }, () => addToCart(chips, { qtyMilli: 3000 }));
  expect(await screen.findByText('Party')).toBeTruthy();
  await fireEvent.press(await screen.findByText('Take ₹135.00'));
  expect(await screen.findByText(/A price or offer has changed.* Nothing was billed\./)).toBeTruthy();
  expect(await screen.findByText('Take ₹150.00')).toBeTruthy();
  expect(calls.filter((c) => c.path === '/sales')).toHaveLength(1);
  expect(calls.find((c) => c.path === '/sales')?.body).toMatchObject({ expectedTotalMinor: 13_500 });
});

test('the printed bill names packs and offers', () => {
  const line = { lineNo: 1, productId: 'p1', name: 'Chips', sku: 'C1', unit: 'pcs', qtyMilli: 40_000, unitPriceMinor: 4800, packName: 'case', packQtyMilli: 2000, packPriceMinor: 96_000, discountMinor: 0, taxRate: 0, totalMinor: 192_000, serialNos: [] };
  const html = invoiceHtml({ invoice: { id: 'i', number: 'INV/1', kind: 'invoice', date: '2026-12-23T05:00:00Z', status: 'paid', customer: null, ...totals(192_000), offers: [{ name: 'Tea <b>', times: 1, savingMinor: 500 }], paidMinor: 192_000, balanceMinor: 0, payments: [], lines: [line] }, seller: { name: 'Shop' } } as unknown as InvoicePrint);
  expect(html).toContain('2 case');
  expect(html).toContain('40 pcs');
  expect(html).toContain('₹960.00');
  expect(html).toContain('Offer: Tea &lt;b&gt;');
});

const shift = { id: 's1', branchId: 'b1', register: 'Counter 1', status: 'open' } as Shift;
test.each([
  ['cashMatch', 'Yes, the same', undefined, 'closes'],
  ['cashMatch', 'No, other money', { separateCash: true }, 'closes'],
  ['paidMatch', 'Yes, the same', undefined, 'drops'],
])('SHIFT-010 %s answered "%s"', async (kind, answer, extra, end) => {
  const onClose = jest.fn();
  await open(<CashSheet shift={shift} kind="out" onClose={onClose} />, (c) => (c.path === '/registers/s1/cash' && !(c.body as { separateCash?: boolean; cashMovementId?: string }).separateCash && !(c.body as { cashMovementId?: string }).cashMovementId ? fail(409, 'CONFLICT', 'Same money?', { [kind]: { id: 'm1', amountMinor: 50_000, reason: 'Paid Acme', at: '2026-12-24T05:00:00Z' } }) : shift));
  await fireEvent.changeText(screen.getByLabelText('Amount'), '500');
  await fireEvent.changeText(screen.getByLabelText('Reason'), 'Acme');
  await fireEvent.press(screen.getByText('Record'));
  expect(await screen.findByText('Paid Acme')).toBeTruthy();
  await fireEvent.press(screen.getByText(answer));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  const sent = calls.filter((c) => c.path === '/registers/s1/cash');
  expect(sent).toHaveLength(end === 'drops' ? 1 : 2);
  if (end === 'closes') expect(sent[1]!.body).toMatchObject(extra ?? { cashMovementId: 'm1' });
});

test('SETUP-001 shows what the setup adds and never changes existing roles from the phone', async () => {
  await open(<SetupGuide />, (c) => (c.path === '/setup/guide' ? { industry: { key: 'supermarket', name: 'Supermarket and grocery' }, canApply: true, complete: true, steps: [] } : c.path === '/setup/industry' && c.method === 'GET' ? { isNew: true, categories: [], roles: { missing: [{ key: 'stock_helper', name: 'Stock helper', description: 'Counts stock' }], behind: [{ key: 'cashier', name: 'Cashier' }] } } : c.path === '/setup/industry' ? { changed: true } : undefined));
  await fireEvent.press(await screen.findByText('See and apply'));
  expect(await screen.findByText('Stock helper')).toBeTruthy();
  expect(screen.getByText(/stay as they are: Cashier/)).toBeTruthy();
  await fireEvent.press(screen.getAllByText('Apply setup').at(-1)!);
  await waitFor(() => expect(calls.find((c) => c.path === '/setup/industry' && c.method === 'POST')?.body).toEqual({ updateRoles: [] }));
  expect(router.push).not.toHaveBeenCalled();
});
