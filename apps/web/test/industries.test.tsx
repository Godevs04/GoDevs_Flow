// @vitest-environment jsdom
/** The guided setup, the figures of a trade, exchanges, the item import and buying from the reorder list. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ReorderPage } from '../src/app/modules/buy/ReorderPage';
import { NewPurchasePage } from '../src/app/modules/buy/PurchasesPage';
import { ReportsPage } from '../src/app/modules/sell/ReportsPage';
import { ExchangeDialog } from '../src/app/modules/sell/ExchangeDialog';
import type { Invoice } from '../src/app/modules/sell/shared';
import { ImportDialog } from '../src/app/modules/stock/ImportDialog';
import { ProductsPage } from '../src/app/modules/stock/ProductsPage';
import { SetupGuide, TradeInsights } from '../src/app/pages/trade';
import { useTenant, type TenantSession } from '../src/lib/session';
import { answered } from '../src/lib/wake';

// The stand-in server is awake; waking up has its own tests in wake.test.tsx.
answered();

type Call = { path: string; method: string; body: Record<string, unknown>; headers: Record<string, string> };
let calls: Call[] = [];
let answer: (c: Call) => unknown = () => undefined;
beforeEach(() => {
  calls = [];
  vi.stubGlobal('scrollTo', () => undefined);
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const c = { path: url.replace('/api/v1', ''), method: init.method ?? 'GET', body: init.body ? JSON.parse(String(init.body)) : {}, headers: (init.headers ?? {}) as Record<string, string> };
    calls.push(c);
    const a = answer(c);
    if (a instanceof Response) return a;
    return new Response(JSON.stringify(a ?? { items: [], total: 0, limit: 50, page: 1 }), { status: 200, headers: { 'content-type': 'application/json' } });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const as = (industry: string, over: Partial<TenantSession> = {}) => useTenant.setState({ status: 'signed-in', branchId: 'b1', session: {
  user: { id: 'u', name: 'Asha', email: 'a@example.test' }, organization: { id: 'org', name: 'Shop', slug: 'shop', industry, currency: 'INR', status: 'active' }, subscription: null,
  grants: ['*'], activeModules: ['core', 'pos', 'catalog', 'crm', 'inventory', 'purchasing'], branchAccess: { all: true, branchIds: [] }, branches: [{ id: 'b1', name: 'Main', code: 'M', isDefault: true }], navigation: [], ...over,
} as TenantSession });
const show = (el: React.ReactNode, at = '/') => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={[at]}>{el}</MemoryRouter></QueryClientProvider>);

it('guides a new business step by step, and disappears when the needed steps are done', async () => {
  as('boutique');
  const steps = [{ key: 'items', title: 'Add your designs', detail: 'd', path: '/app/products', optional: false, done: true }, { key: 'stock', title: 'Bring in your stock', detail: 'd', path: '/app/purchases/new', optional: false, done: false }, { key: 'team', title: 'Add your team', detail: 'd', path: '/app/users', optional: true, done: false }];
  answer = () => ({ industry: { key: 'retail', name: 'Retail and boutique', roles: [] }, canApply: false, complete: false, steps });
  show(<SetupGuide />);
  expect(await screen.findByText('1 of 3 done')).toBeTruthy();
  expect(screen.getByRole('link', { current: 'step' }).getAttribute('href')).toBe('/app/purchases/new');
  cleanup();
  answer = () => ({ industry: null, canApply: false, complete: true, steps });
  const { container } = show(<SetupGuide />);
  await waitFor(() => expect(calls.filter((c) => c.path === '/setup/guide')).toHaveLength(2));
  expect(container.textContent).toBe('');
});

it('shows the figures of the trade and links them to the full report', async () => {
  as('supermarket');
  answer = (c) => (c.path.startsWith('/insights') ? { industry: 'supermarket', items: [{ key: 'average_bill', title: 'Average bill', kind: 'money', value: 24_550 }, { key: 'departments', title: 'Sales by department', report: 'departments', rows: [{ name: 'Dairy', note: '40% of sales', value: 90_000, kind: 'money' }] }] } : undefined);
  show(<TradeInsights />);
  expect(await screen.findByText('₹245.50')).toBeTruthy();
  expect(screen.getByText('Dairy')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Full report' }).getAttribute('href')).toBe('/app/reports?r=departments');
});

it('uses the words of the trade and puts its reports first', async () => {
  as('boutique');
  show(<ProductsPage />);
  expect(await screen.findByRole('heading', { name: 'Designs' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'New design' })).toBeTruthy();
  cleanup();
  as('supermarket');
  answer = () => ({ columns: [], rows: [] });
  show(<ReportsPage />);
  const tabs = (await screen.findAllByRole('tab')).map((t) => t.textContent);
  expect(tabs.slice(0, 3)).toEqual(['Department sales', 'Offers given', 'What to reorder']);
  expect(tabs).not.toContain('Size gaps');
});

it('exchanges with the difference the server gives, and never offers cash without a shift', async () => {
  as('boutique');
  const inv = { id: 'x1', number: 'INV/1', branchId: 'b1', lines: [{ name: 'Shirt M', qtyMilli: 1000 }], payments: [] } as unknown as Invoice;
  let preview = { creditMinor: 100_000, totalMinor: 150_000, toPayMinor: 50_000, toGiveBackMinor: 0 };
  const jacket = { id: 'p2', name: 'Jacket', sku: 'J1', unit: 'pcs', taxRate: 500, salePriceMinor: 150_000, priceIncludesTax: true, kind: 'standard', tracking: 'none' };
  answer = (c) => (c.path.endsWith('/preview') ? preview : c.path === '/sales/x1/exchange' ? { sale: { id: 'n1', number: 'INV/2' }, creditNote: { id: 'c', number: 'CN/1' } } : c.path.startsWith('/registers') ? { items: [], mine: null } : c.path.startsWith('/products') ? { items: [jacket] } : undefined);
  const run = async () => {
    show(<ExchangeDialog inv={inv} onClose={() => undefined} />);
    const back = await screen.findByLabelText('Return quantity for Shirt M');
    fireEvent.change(back, { target: { value: '1' } });
    fireEvent.blur(back);
    const pick = screen.getByPlaceholderText('Search item, SKU or barcode');
    fireEvent.focus(pick);
    fireEvent.change(pick, { target: { value: 'jac' } });
    const option = await screen.findByText('Jacket');
    fireEvent.mouseDown(option);
    fireEvent.click(option);
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Wrong size' } });
  };
  await run();
  const pay = await screen.findByRole('button', { name: 'Collect ₹500.00 and exchange' });
  await waitFor(() => expect((pay as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(pay);
  await waitFor(() => expect(calls.some((c) => c.path === '/sales/x1/exchange')).toBe(true));
  const sent = calls.find((c) => c.path === '/sales/x1/exchange')!;
  expect(sent.body).toMatchObject({ returned: [{ index: 0, qtyMilli: 1000 }], lines: [{ productId: 'p2', qtyMilli: 1000 }], payments: [{ method: 'cash', amountMinor: 50_000 }] });
  expect(sent.headers['idempotency-key']).toBeTruthy();
  cleanup();
  preview = { creditMinor: 100_000, totalMinor: 40_000, toPayMinor: 0, toGiveBackMinor: 60_000 };
  await run();
  expect(await screen.findByText(/cash cannot be given back/)).toBeTruthy();
  expect((screen.getByRole('button', { name: 'Give back ₹600.00 and exchange' }) as HTMLButtonElement).disabled).toBe(true);
});

it('checks a spreadsheet first and adds it only when asked', async () => {
  as('supermarket');
  answer = (c) => (c.path === '/products/import' ? { rows: 2, ready: 1, created: c.body.commit ? 1 : 0, newCategories: ['Dairy'], withStock: 0, problems: [{ line: 3, name: 'Oil', problem: 'GST "abc" is not a number we can read' }] } : undefined);
  show(<ImportDialog items="items" onClose={() => undefined} />);
  const file = new File(['Name,GST\nMilk,5\nOil,abc'], 'items.csv', { type: 'text/csv' });
  file.arrayBuffer = async () => new TextEncoder().encode('Name,GST\nMilk,5\nOil,abc').buffer as ArrayBuffer;
  fireEvent.change(screen.getByLabelText('Choose the CSV file'), { target: { files: [file] } });
  expect(await screen.findByText('GST "abc" is not a number we can read')).toBeTruthy();
  expect(calls.filter((c) => c.path === '/products/import').map((c) => c.body.commit)).toEqual([false]);
  fireEvent.click(screen.getByRole('button', { name: 'Add 1 items' }));
  await waitFor(() => expect(calls.filter((c) => c.path === '/products/import').map((c) => c.body.commit)).toEqual([false, true]));
});

it('hands the reorder list to a goods receipt, and offers orders only when the plan has them', async () => {
  as('supermarket', { heldBack: ['purchasing.order.'] } as Partial<TenantSession>);
  const rice = { id: 'p1', name: 'Rice', sku: 'R', unit: 'kg', taxRate: 500, salePriceMinor: 6000, purchasePriceMinor: 5000, priceIncludesTax: true, kind: 'standard', tracking: 'none' };
  answer = (c) => (c.path.startsWith('/reports/reorder') ? { rows: [{ productId: 'p1', name: 'Rice', sku: 'R', unit: 'kg', qty: 1000, level: 5000, coming: 0, suggested: 9000, supplierId: 's1', supplier: 'Kovai Traders', price: 4800 }] } : c.path.startsWith('/products/p1') ? { product: rice } : c.path.startsWith('/suppliers/s1') ? { supplier: { id: 's1', name: 'Kovai Traders' } } : undefined);
  show(<Routes><Route path="/" element={<ReorderPage />} /><Route path="/app/purchases/new" element={<NewPurchasePage />} /></Routes>);
  expect(await screen.findByText('Kovai Traders')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Make an order' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Receive goods' }));
  await screen.findByRole('heading', { name: 'Receive goods' });
  await waitFor(() => expect((within(document.body).getAllByLabelText('Quantity')[0] as HTMLInputElement).value).toMatch(/^9/));
  expect((screen.getByLabelText('Rate before GST') as HTMLInputElement).value).toMatch(/^48/);
});

it('IND-005 an employee who may see no figures gets no error; a fault on the server still shows one', async () => {
  as('supermarket');
  const refuse = (status: number) => new Response(JSON.stringify({ error: { code: 'REFUSED', message: `Refused ${status}`, requestId: 'r' } }), { status, headers: { 'content-type': 'application/json' } });
  answer = (c) => (c.path.startsWith('/insights') ? refuse(403) : undefined);
  const first = show(<TradeInsights />);
  await waitFor(() => expect(first.container.innerHTML).toBe(''));
  expect(calls.some((c) => c.path.startsWith('/insights'))).toBe(true);
  cleanup();
  answer = (c) => (c.path.startsWith('/insights') ? refuse(500) : undefined);
  show(<TradeInsights />);
  expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
});
