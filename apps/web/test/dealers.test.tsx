// @vitest-environment jsdom
/** Advanced wholesale in the browser: price lists with rules and versions, dealer classes, orders, back orders; several photos and expiry notices. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { StrictMode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { BackOrdersPage, DealerPanel, DealersPage } from '../src/app/modules/sell/DealersPage';
import { PriceListsPage } from '../src/app/modules/sell/PriceListsPage';
import { ReportsPage } from '../src/app/modules/sell/ReportsPage';
import { SalesOrdersPage } from '../src/app/modules/sell/SalesOrdersPage';
import { ExpiryNoticesDialog } from '../src/app/modules/stock/ExpiryNotices';
import { PhotoPanel } from '../src/app/modules/stock/ItemPhoto';
import { TradeSettingsPanel } from '../src/app/pages/settings-trade';
import { useTenant, type TenantSession } from '../src/lib/session';
import { answered } from '../src/lib/wake';

vi.mock('../src/app/modules/documents/shrink', () => ({ shrink: async (f: File) => f, BILL_PHOTO: 2400 }));
answered();

type Call = { path: string; method: string; body: Record<string, unknown> };
let calls: Call[] = [];
let answer: (c: Call) => unknown = () => undefined;
beforeEach(() => {
  calls = []; answer = () => undefined;
  vi.stubGlobal('scrollTo', () => undefined);
  let n = 0;
  URL.createObjectURL = () => `blob:${++n}`; URL.revokeObjectURL = () => undefined;
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const c = { path: url.replace('/api/v1', ''), method: init.method ?? 'GET', body: typeof init.body === 'string' ? JSON.parse(init.body) : {} };
    calls.push(c);
    const a = answer(c);
    return a instanceof Response ? a : new Response(JSON.stringify(a ?? { items: [], total: 0, limit: 50, page: 1 }), { status: 200, headers: { 'content-type': 'application/json' } });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const refused = (message: string) => new Response(JSON.stringify({ error: { code: 'VALIDATION_FAILED', message } }), { status: 422, headers: { 'content-type': 'application/json' } });

const as = (over: Partial<TenantSession> = {}) => useTenant.setState({ status: 'signed-in', branchId: 'b1', session: {
  user: { id: 'u', name: 'Asha', email: 'a@example.test' }, organization: { id: 'org', name: 'Shop', slug: 'shop', industry: 'footwear', currency: 'INR', status: 'active' }, subscription: null,
  grants: ['*'], activeModules: ['core', 'pos', 'catalog', 'crm', 'inventory', 'purchasing', 'wholesale'], branchAccess: { all: true, branchIds: [] }, branches: [{ id: 'b1', name: 'Main', code: 'M', isDefault: true }], navigation: [], ...over,
} as TenantSession });
const GROWTH = ['wholesale.pricelist.view', 'wholesale.pricelist.manage', 'wholesale.order.view', 'wholesale.order.create', 'catalog.product.view'];
const show = (el: React.ReactNode, at = '/') => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={[at]}>{el}</MemoryRouter></QueryClientProvider>);
const put = (path: string) => calls.find((c) => c.method === 'PUT' && c.path === path)?.body;

const row = { id: 'l1', name: 'Dealers', note: null, startsAt: '2026-12-31T18:30:00.000Z', endsAt: '2027-03-31T18:29:59.999Z', minOrderQtyMilli: 12_000, priority: 5, version: 2, itemCount: 2, ruleCount: 1, customerCount: 1, assignedCount: 1, waiting: 1 };
const full = { ...row, items: [{ productId: 'p1', minQtyMilli: 0, priceMinor: 139_000, product: { name: 'Runner', sku: 'R', salePriceMinor: 160_000 } }, { productId: 'p1', minQtyMilli: 24_000, priceMinor: 134_000, product: { name: 'Runner', sku: 'R', salePriceMinor: 160_000 } }],
  rules: [{ categoryId: 'c1', minQtyMilli: 0, discountRate: 800 }], classes: [{ id: 'k1', name: 'Gold' }], assigned: [], customers: [{ id: 'd1', name: 'Pollachi Shoe Mart' }] };
const versions = { items: [
  { id: 'v3', version: 3, status: 'pending', createdAt: '2026-12-26T05:00:00Z', createdByName: 'Vijay', content: { items: [{ productId: 'p1', name: 'Runner', minQtyMilli: 0, priceMinor: 120_000 }] } },
  { id: 'v2', version: 2, status: 'active', createdAt: '2026-12-20T05:00:00Z', content: { items: [] } }, { id: 'v1', version: 1, status: 'replaced', createdAt: '2026-12-01T05:00:00Z', content: { items: [] } }] };
const lists = (c: Call) => (c.path.endsWith('/versions') ? versions : c.path === '/price-lists/l1' && c.method === 'GET' ? full : c.path.startsWith('/price-lists') && c.method === 'GET' ? { items: [row] }
  : c.path === '/categories' ? { items: [{ id: 'c1', name: 'Women' }] } : c.path === '/dealer-classes' ? { items: [{ id: 'k1', name: 'Gold', discountRate: 500, creditLimitMinor: null, creditDays: 45, customerCount: 1, priceLists: [] }, { id: 'k2', name: 'New', discountRate: 200, creditLimitMinor: 5_000_000, creditDays: 15, customerCount: 0, priceLists: [] }] }
  : c.path.startsWith('/price-lists') ? { id: 'l1', version: 4, waiting: true, changed: 0 } : undefined);

it('keeps the days of a price list as they were, whatever else is changed', async () => {
  as(); answer = lists;
  show(<PriceListsPage />, '/app/price-lists?list=l1');
  expect(((await screen.findByLabelText(/^From \(/)) as HTMLInputElement).value).toBe('2027-01-01');
  expect((screen.getByLabelText(/^Until/) as HTMLInputElement).value).toBe('2027-03-31');
  fireEvent.change(screen.getByLabelText('Add a class'), { target: { value: 'k2' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save price list' }));
  await waitFor(() => expect(put('/price-lists/l1')).toBeTruthy());
  expect(put('/price-lists/l1')).toMatchObject({ startsAt: '2027-01-01', endsAt: '2027-03-31', minOrderQtyMilli: 12_000, priority: 5, rules: [{ categoryId: 'c1', minQtyMilli: 0, discountRate: 800 }], classIds: ['k1', 'k2'], customerIds: [] });
});

it('shows a Growth business one price for each item and sends nothing of advanced wholesale', async () => {
  as({ grants: GROWTH }); answer = lists;
  show(<PriceListsPage />, '/app/price-lists?list=l1');
  await screen.findByRole('button', { name: 'Save price list' });
  for (const gone of [/^From \(/, /^Until/, /^Smallest order/, /^Priority/, 'From quantity', 'Add a class']) expect(screen.queryByLabelText(gone)).toBeNull();
  expect(screen.queryByRole('button', { name: /^Versions/ })).toBeNull();
  expect(screen.getAllByLabelText('Price')).toHaveLength(1);
  expect(screen.getByText(/also has 2 rules by quantity or category/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Save price list' }));
  await waitFor(() => expect(put('/price-lists/l1')).toBeTruthy());
  expect(Object.keys(put('/price-lists/l1')!).sort()).toEqual(['items', 'name']);
  expect(calls.some((c) => c.path === '/dealer-classes' || c.path.endsWith('/versions'))).toBe(false);
});

it('compares a waiting version, approves it, and asks for a reason to turn one down', async () => {
  as(); answer = lists;
  show(<PriceListsPage />, '/app/price-lists?list=l1');
  fireEvent.click(await screen.findByRole('button', { name: /^Versions/ }));
  const box = await screen.findByRole('alertdialog', { name: 'Versions of Dealers' });
  fireEvent.click((await within(box).findAllByRole('button', { name: 'Compare' }))[0]!);
  expect(within(box).getByText('₹1,200.00 here', { exact: false })).toBeTruthy();
  expect(within(box).getByText('not in this version')).toBeTruthy();
  fireEvent.click(within(box).getByRole('button', { name: 'Turn down' }));
  expect((within(box).getAllByRole('button', { name: 'Turn down' }).at(-1) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(within(box).getByRole('button', { name: 'Approve' }));
  await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/price-lists/l1/versions/3/approve')).toBe(true));
});

it('makes a dealer class; an empty limit means no limit of the class, not zero', async () => {
  as(); answer = lists;
  show(<DealersPage />);
  fireEvent.click(await screen.findByRole('button', { name: 'New class' }));
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Silver' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save class' }));
  await waitFor(() => expect(calls.find((c) => c.method === 'POST' && c.path === '/dealer-classes')?.body).toEqual({ name: 'Silver', discountRate: 0, creditLimitMinor: null, creditDays: null }));
});

const dealer = { customer: { id: 'd1', discountRate: null, creditLimitMinor: 0, creditDays: 0 }, dealerClass: { id: 'k1', name: 'Gold' }, ownPriceList: null, branches: [], terms: { discountRate: 500, lists: [{ id: 'l1', name: 'Dealers' }], limitMinor: 20_000_000, creditDays: 45 },
  credit: { owedMinor: 5_000_000, onOrderMinor: 2_000_000, limitMinor: 20_000_000, leftMinor: 13_000_000 }, overdueMinor: 1_000_000, openOrders: [{ id: 'o1', number: 'SO-1', date: '2026-12-20', promisedAt: '2026-12-30', totalMinor: 2_000_000 }], unpaid: [], purchases: { bills: 4, totalMinor: 9_000_000, last: '2026-12-20', everyDays: 9 }, topItems: [] };
it('shows what a dealer may still take on credit, and changes the terms', async () => {
  as(); answer = (c) => (c.path === '/customers/d1/dealer' ? dealer : lists(c));
  show(<DealerPanel customerId="d1" />);
  expect(await screen.findByText('₹1,30,000.00')).toBeTruthy();
  expect(screen.getByText('Every 9 days')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'SO-1' }).getAttribute('href')).toBe('/app/sales-orders?id=o1');
  fireEvent.click(screen.getByRole('button', { name: 'Change terms' }));
  await screen.findByRole('option', { name: 'New' });
  fireEvent.change(screen.getByLabelText('Class'), { target: { value: 'k2' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save terms' }));
  await waitFor(() => expect(put('/customers/d1/dealer-terms')).toEqual({ dealerClassId: 'k2', discountRate: null, branchIds: [] }));
});

it('gives free stock to waiting orders of one item', async () => {
  as(); answer = (c) => (c.path.startsWith('/back-orders?') ? { items: [{ productId: 'p1', warehouseId: 'w1', name: 'Runner / 8', sku: 'R8', unit: 'pair', missingMilli: 6000, freeMilli: 4000, incomingMilli: 10_000, orders: [{ id: 'o1', number: 'SO-1', customerName: 'Ooty Walkers', promisedAt: null, missingMilli: 6000 }] }] }
    : c.path === '/warehouses' ? { items: [{ id: 'w1', name: 'Main store' }] } : { orders: 1, qtyMilli: 4000 });
  show(<BackOrdersPage />);
  expect(await screen.findByText('Main store')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Keep Runner / 8' }));
  await waitFor(() => expect(calls.find((c) => c.method === 'POST')).toMatchObject({ path: '/back-orders/allocate', body: { warehouseId: 'w1', productId: 'p1' } }));
});

const order = { id: 'o1', number: 'SO-1', date: '2026-12-20', status: 'fulfilled', branchId: 'b1', warehouseId: 'w1', customerId: 'd1', customerName: 'Ooty Walkers', totalMinor: 500_000, subtotalMinor: 500_000, discountMinor: 0, taxMinor: 0, creditApprovedByName: 'Asha',
  lines: [{ productId: 'p1', name: 'Runner / 8', sku: 'R8', unit: 'pair', qtyMilli: 5000, fulfilledQtyMilli: 5000, returnedQtyMilli: 1000, heldQtyMilli: 0, freeMilli: 0, unitPriceMinor: 100_000, discountRate: 0, taxRate: 500, totalMinor: 500_000, tracking: 'none' }] };
it('takes goods of an order back: only what was delivered and is not back yet, in the state they are in', async () => {
  as(); answer = (c) => (c.path === '/sales-orders/o1' ? { order, bills: [], challans: [], credit: null, history: [{ id: 'h', at: '2026-12-20T05:00:00Z', summary: 'Sales order SO-1 confirmed', actorName: 'Asha' }], customer: null } : c.path.endsWith('/return') ? { creditNotes: [{ number: 'CN-1', totalMinor: 200_000 }] } : undefined);
  show(<SalesOrdersPage />, '/app/sales-orders?id=o1');
  expect(await screen.findByText('Over the credit limit, approved by Asha.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Goods came back' }));
  const box = await screen.findByRole('alertdialog', { name: 'Goods back from SO-1' });
  const amount = within(box).getByLabelText('Return quantity for Runner / 8');
  const go = within(box).getByRole('button', { name: 'Take back' }) as HTMLButtonElement;
  fireEvent.change(within(box).getByLabelText('Reason'), { target: { value: 'Wrong size' } });
  fireEvent.change(amount, { target: { value: '5' } }); fireEvent.blur(amount);
  expect(go.disabled).toBe(true);
  fireEvent.change(amount, { target: { value: '2' } }); fireEvent.blur(amount);
  await waitFor(() => expect(go.disabled).toBe(false));
  fireEvent.click(go);
  await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({ lines: [{ index: 0, qtyMilli: 2000, condition: 'saleable' }], reason: 'Wrong size' }));
  cleanup();
  as({ grants: [...GROWTH, 'pos.sale.refund'] });
  show(<SalesOrdersPage />, '/app/sales-orders?id=o1');
  await screen.findByText('SO-1 confirmed', { exact: false });
  expect(screen.queryByRole('button', { name: 'Goods came back' })).toBeNull();
});

it('lists the dealer reports only for people with the right to them', async () => {
  answer = () => ({ columns: [], rows: [] });
  as(); show(<ReportsPage />);
  expect(await screen.findByRole('tab', { name: 'Sales by dealer' })).toBeTruthy();
  cleanup();
  as({ grants: ['pos.report.view'] }); show(<ReportsPage />);
  await screen.findAllByRole('tab');
  expect(screen.queryByRole('tab', { name: 'Sales by dealer' })).toBeNull();
});

const photos = [{ id: 'aaaaaaaaaaaa', url: '/a.jpg', first: true }, { id: 'bbbbbbbbbbbb', url: '/b.jpg', first: false }];
it('shows chosen photos before they are sent, and keeps the one that failed', async () => {
  as(); let n = 0;
  answer = (c) => (c.method === 'POST' && ++n === 2 ? refused('The picture is broken') : {});
  show(<PhotoPanel id="p1" name="Runner" photos={[]} />);
  const file = (name: string, type = 'image/png') => new File(['x'], name, { type });
  fireEvent.change(screen.getByLabelText('Choose photos'), { target: { files: [file('one.png'), file('two.png'), file('three.png'), file('list.pdf', 'application/pdf')] } });
  expect(await screen.findByRole('img', { name: 'three.png' })).toBeTruthy();
  expect(screen.queryByRole('img', { name: 'list.pdf' })).toBeNull();
  expect(calls).toHaveLength(0);
  fireEvent.click(screen.getByRole('button', { name: 'Leave out three.png' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save photos' }));
  expect(await screen.findByText('The picture is broken')).toBeTruthy();
  expect(calls.filter((c) => c.method === 'POST' && c.path === '/products/p1/photos')).toHaveLength(2);
  expect(screen.queryByRole('img', { name: 'one.png' })).toBeNull();
  expect(screen.getByRole('img', { name: 'two.png' })).toBeTruthy();
});

it('makes another photo the main one, and leaves photos alone without the right to change items', async () => {
  as(); answer = () => ({});
  show(<PhotoPanel id="p1" name="Runner" photos={photos} />);
  expect(screen.queryByRole('button', { name: 'Make main photo' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Show photo 2' }));
  fireEvent.click(screen.getByRole('button', { name: 'Make main photo' }));
  await waitFor(() => expect(put('/products/p1/photos/order')).toEqual({ ids: ['bbbbbbbbbbbb', 'aaaaaaaaaaaa'] }));
  cleanup();
  as({ grants: ['catalog.product.view'] });
  show(<PhotoPanel id="p1" name="Runner" photos={photos} />);
  expect(screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Show photo 1', 'Show photo 2']);
});

it('lets a person choose their own expiry notices, and only a manager those of others', async () => {
  const state = { enabled: true, days: [30, 7], onExpiry: true, emailConfirmed: false, mine: [] };
  as({ grants: ['inventory.stock.view'] }); answer = (c) => (c.path.includes('/settings') || c.method === 'PUT' ? state : undefined);
  show(<ExpiryNoticesDialog onClose={() => undefined} />);
  expect(await screen.findByText(/30, 7 days before its last day and when that day is over/)).toBeTruthy();
  expect(screen.queryByRole('tab', { name: 'Everybody' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  fireEvent.click(screen.getByLabelText('By email'));
  expect(screen.getByText(/not confirmed yet/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(put('/stock/expiry-notices/mine')).toEqual({ items: [{ branchId: null, inApp: true, email: true }] }));
});

it('the settings page stays up when the server does not send the rules yet', async () => {
  as();
  answer = (c) => (c.path === '/settings/business' ? { id: 's', tradeConfig: {} } : undefined);
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><TradeSettingsPanel /></MemoryRouter></QueryClientProvider>);
  await waitFor(() => expect(calls.some((c) => c.path === '/settings/business')).toBe(true));
  expect(screen.getByText('Returns, dates and sizes')).toBeTruthy();
  expect(screen.queryByLabelText(/Goods are taken back/)).toBeNull();
});

it('never shows a chosen picture whose address is already given back, and gives all of them back', async () => {
  as();
  const open = new Set<string>();
  let n = 0;
  URL.createObjectURL = () => { const u = `blob:own-${++n}`; open.add(u); return u; };
  URL.revokeObjectURL = (u) => void open.delete(u);
  // StrictMode starts every part twice, as the development server does.
  const r = render(<StrictMode><QueryClientProvider client={new QueryClient()}><MemoryRouter><PhotoPanel id="p1" name="Runner" photos={[]} /></MemoryRouter></QueryClientProvider></StrictMode>);
  const pic = (name: string) => new File(['x'], name, { type: 'image/png' });
  fireEvent.change(screen.getByLabelText('Choose photos'), { target: { files: [pic('one.png'), pic('two.png')] } });
  for (const name of ['one.png', 'two.png']) expect(open).toContain((await screen.findByAltText<HTMLImageElement>(name)).getAttribute('src'));
  fireEvent.click(screen.getByRole('button', { name: 'Leave out one.png' }));
  expect(open).toContain(screen.getByAltText('two.png').getAttribute('src'));
  r.unmount();
  expect(open.size).toBe(0);
});
