// @vitest-environment jsdom
/** Packs and offers at the counter, the cash question, the setup review and changing the kind of business. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ExpensesPage } from '../src/app/modules/money/ExpensesPage';
import { OffersPage } from '../src/app/modules/sell/OffersPage';
import { PosPage } from '../src/app/modules/sell/pos/PosPage';
import { IndustryPage, SetupDialog } from '../src/app/pages/IndustryPage';
import { useTenant, type TenantSession } from '../src/lib/session';
import { answered } from '../src/lib/wake';

// The stand-in server is awake; waking up has its own tests in wake.test.tsx.
answered();

type Call = { path: string; method: string; body: Record<string, unknown>; key: string | null };
let calls: Call[] = [];
let answer: (c: Call) => { status: number; body: unknown } | undefined = () => undefined;
const ok = (body: unknown) => ({ status: 200, body });
const err = (code: string, message: string, details?: object) => ({ status: 409, body: { error: { code, message, details } } });
beforeEach(() => {
  calls = [];
  localStorage.clear();
  sessionStorage.clear();
  vi.stubGlobal('scrollTo', () => undefined);
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const c = { path: url.replace('/api/v1', ''), method: init.method ?? 'GET', body: init.body ? JSON.parse(String(init.body)) : {}, key: new Headers(init.headers).get('idempotency-key') };
    calls.push(c);
    const r = c.path === '/auth/refresh' ? ok({ accessToken: 't', session: useTenant.getState().session }) : answer(c) ?? ok({ items: [], total: 0, limit: 25, page: 1, mine: null });
    return new Response(JSON.stringify(r.body), { status: r.status, headers: { 'content-type': 'application/json' } });
  }));
  useTenant.setState({ status: 'signed-in', branchId: 'b1', session: {
    user: { id: 'u', name: 'Asha', email: 'a@example.test' }, organization: { id: 'org', name: 'Shop', slug: 'shop', industry: 'supermarket', currency: 'INR', status: 'active' }, subscription: null,
    grants: ['*'], activeModules: ['core', 'pos', 'catalog', 'crm', 'inventory', 'purchasing', 'accounting', 'customization'], branchAccess: { all: true, branchIds: [] }, branches: [{ id: 'b1', name: 'Main', code: 'M', isDefault: true }], navigation: [],
  } as TenantSession });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const show = (el: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{el}</MemoryRouter></QueryClientProvider>);
const sent = (path: string) => calls.filter((c) => c.path === path && c.method === 'POST');

const soap = { id: 'p1', name: 'Neem soap', sku: 'NS1', unit: 'pcs', kind: 'standard', tracking: 'none', taxRate: 0, priceIncludesTax: true, salePriceMinor: 5000, stockMilli: 100_000, packs: [{ id: 'k1', name: 'case', sizeMilli: 24_000, salePriceMinor: 110_000, forSale: true, forPurchase: true }] };
const totals = (totalMinor: number, offers: object[] = [], off = 0) => ({ subtotalMinor: totalMinor + off, discountMinor: off, taxableMinor: totalMinor, cgstMinor: 0, sgstMinor: 0, igstMinor: 0, cessMinor: 0, roundOffMinor: 0, totalMinor, interState: false, offers, lines: [{ productId: 'p1', unitPriceMinor: 5000, qtyMilli: 1000, offerDiscountMinor: off, discountMinor: off, totalMinor }] });

it('charges the total the server gives with its offers, and sells by the case', async () => {
  answer = (c) => (c.path.startsWith('/products?') ? ok({ items: [soap] }) : c.path === '/sales/preview' ? ok(totals(4000, [{ promotionId: 'o', name: 'Soap week', kind: 'amount', times: 1, savingMinor: 1000 }], 1000)) : c.path === '/sales' ? { status: 201, body: { id: 's1', number: 'INV/1', totalMinor: 4000, paidMinor: 4000, balanceMinor: 0 } } : undefined);
  show(<PosPage />);
  fireEvent.click(await screen.findByText('Neem soap'));
  expect(await screen.findByText('Soap week')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Unit for Neem soap'), { target: { value: 'k1' } });
  await waitFor(() => expect(sent('/sales/preview').at(-1)?.body.lines).toMatchObject([{ productId: 'p1', unitId: 'k1', qtyMilli: 1000, unitPriceMinor: 110_000 }]));
  fireEvent.click(screen.getByText('Take payment'));
  const done = (await screen.findByText('Complete sale')).closest('button') as HTMLButtonElement;
  await waitFor(() => expect(done.disabled).toBe(false));
  fireEvent.click(done);
  await screen.findByText('Sale saved');
  expect(sent('/sales')[0]!.body).toMatchObject({ expectedTotalMinor: 4000, lines: [{ unitId: 'k1', qtyMilli: 1000 }], payments: [{ method: 'cash', amountMinor: 4000 }] });
});

it('when an offer ended meanwhile, saves nothing and asks for the new total', async () => {
  let total = 4000;
  answer = (c) => {
    if (c.path.startsWith('/products?')) return ok({ items: [soap] });
    if (c.path === '/sales/preview') return ok(totals(total));
    if (c.path === '/sales') { total = 5000; return err('INVALID_STATE', 'The total has changed', { totalChanged: true, totalMinor: 5000 }); }
    return undefined;
  };
  show(<PosPage />);
  fireEvent.click(await screen.findByText('Neem soap'));
  fireEvent.click(await screen.findByText('Take payment'));
  const done = () => screen.getByText('Complete sale').closest('button') as HTMLButtonElement;
  await waitFor(() => expect(done().disabled).toBe(false));
  const before = sent('/sales/preview').length;
  fireEvent.click(done());
  await waitFor(() => expect(sent('/sales/preview').length).toBeGreaterThan(before));
  expect(screen.queryByText('Was this bill saved?')).toBeNull();
  expect((await screen.findAllByText('₹50.00')).length).toBeGreaterThan(0);
  expect(sent('/sales')).toHaveLength(1);
});

it('saves an offer as a draft with exactly the rules of its kind', async () => {
  answer = (c) => (c.path.startsWith('/products?') ? ok({ items: [soap] }) : c.path === '/promotions' && c.method === 'POST' ? { status: 201, body: { id: 'o1' } } : c.path === '/promotions/o1' ? err('NOT_FOUND', 'x') : undefined);
  show(<OffersPage />);
  fireEvent.click((await screen.findAllByRole('button', { name: 'New offer' }))[0]!);
  fireEvent.change(await screen.findByLabelText(/^Name/), { target: { value: 'Soap three' } });
  const save = screen.getByRole('button', { name: 'Save as draft' }) as HTMLButtonElement;
  expect(save.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText('How many'), { target: { value: '3' } });
  fireEvent.change(screen.getByLabelText('Price for all of them'), { target: { value: '120' } });
  expect(screen.getByText(/3 for ₹120/)).toBeTruthy();
  const picker = screen.getByPlaceholderText('Search item, SKU or barcode');
  fireEvent.focus(picker);
  fireEvent.change(picker, { target: { value: 'Neem' } });
  // The list from before typing shows the same item for a moment; clicking that one would do nothing.
  await waitFor(() => expect(calls.some((c) => c.path.includes('q=Neem'))).toBe(true));
  const option = await screen.findByRole('option', { name: /Neem soap/ });
  fireEvent.mouseDown(option);
  fireEvent.click(option);
  fireEvent.click(save);
  await waitFor(() => expect(sent('/promotions')).toHaveLength(1));
  expect(sent('/promotions')[0]!.body).toMatchObject({ name: 'Soap three', kind: 'multi_buy', onBill: false, buyQty: 3, priceMinor: 12_000, startsOn: null, endsOn: null, fromMinute: null, branchIds: [], customers: 'all', items: [{ role: 'buy', productId: 'p1', qty: 1 }] });
});

it('asks before the same cash leaves the drawer twice, and sends the answer', async () => {
  answer = (c) => {
    if (c.path === '/expenses/categories') return ok({ items: [{ id: 'a1', code: '6100', name: 'Rent' }] });
    if (c.path.startsWith('/registers')) return ok({ items: [], mine: { id: 's1', branchId: 'b1', status: 'open', register: 'Counter 1' } });
    if (c.path === '/expenses' && c.method === 'POST') return c.body.cashMovementId ? { status: 201, body: { id: 'e1', number: 'EXP/1' } } : err('CONFLICT', 'Same money?', { cashMatch: { id: 'm1', amountMinor: 50_000, reason: 'Auto for delivery', at: '2026-12-24T05:00:00Z' } });
    return undefined;
  };
  show(<ExpensesPage />);
  fireEvent.click((await screen.findAllByRole('button', { name: 'Record expense' }))[0]!);
  const category = await screen.findByLabelText('Expense account');
  await waitFor(() => expect(category.querySelectorAll('option').length).toBeGreaterThan(1));
  fireEvent.change(category, { target: { value: 'a1' } });
  fireEvent.change(screen.getByLabelText('Bill total (incl. GST)'), { target: { value: '500' } });
  fireEvent.click(screen.getAllByRole('button', { name: 'Record expense' }).at(-1)!);
  expect(await screen.findByText('Auto for delivery')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Yes, the same' }));
  await waitFor(() => expect(sent('/expenses')).toHaveLength(2));
  expect(sent('/expenses')[1]!.body).toMatchObject({ amountMinor: 50_000, cashMovementId: 'm1' });
});

it('leaves changed roles alone unless they are ticked', async () => {
  answer = (c) => (c.path === '/setup/industry' && c.method === 'GET' ? ok({ industry: { key: 'supermarket', name: 'Supermarket and grocery' }, isNew: true, categories: [], roles: { missing: [], behind: [{ key: 'cashier', name: 'Cashier', adds: ['pos.promotion.view'] }, { key: 'manager', name: 'Manager', adds: ['pos.promotion.manage'] }] } }) : c.path === '/setup/industry' ? ok({ changed: true }) : undefined);
  const close = vi.fn();
  show(<SetupDialog onClose={close} />);
  const cashier = (await screen.findByLabelText(/Cashier/)) as HTMLInputElement;
  expect(cashier.checked).toBe(false);
  fireEvent.click(cashier);
  fireEvent.click(screen.getByRole('button', { name: 'Apply setup' }));
  await waitFor(() => expect(sent('/setup/industry')[0]?.body).toEqual({ updateRoles: ['cashier'] }));
});

const preview = { from: { key: 'supermarket', name: 'Supermarket and grocery' }, to: { key: 'boutique', name: 'Retail and boutique', ready: true }, rule: { allowed: true, reason: 'Free during the trial.', nextFreeAt: null }, canChange: true, blockers: [] as object[], modulesOn: [{ id: 'boutique', name: 'Boutique' }], modulesOff: [{ id: 'supermarket', name: 'Supermarket' }], words: [{ from: 'Department', to: 'Collection' }], categories: [], rolesMissing: [], records: { bills: 1200, items: 80, customers: 9, stockMovements: 4000, journals: 2100 } };
it.each([[false], [true]])('changes the kind of business only after the preview is confirmed (open work: %s)', async (blocked) => {
  answer = (c) => (c.path === '/setup/industry/change' && c.method === 'GET' ? ok({ rule: preview.rule, history: [], choices: [{ key: 'supermarket', name: 'x', ready: true }, { key: 'boutique', name: 'x', ready: true }] }) : c.path === '/setup/industry/preview' ? ok(blocked ? { ...preview, canChange: false, blockers: [{ module: 'Supermarket', count: 2, message: 'open orders' }] } : preview) : c.path === '/setup/industry/change' ? ok({ name: 'Retail and boutique' }) : undefined);
  show(<IndustryPage />);
  fireEvent.change(await screen.findByLabelText('Change to'), { target: { value: 'boutique' } });
  expect(await screen.findByText(/1,200 bills/)).toBeTruthy();
  const go = screen.getByRole('button', { name: /^Change to/ }) as HTMLButtonElement;
  expect(go.disabled).toBe(true);
  fireEvent.click(screen.getByRole('checkbox'));
  if (blocked) {
    expect(screen.getByRole('alert').textContent).toContain('2 open orders');
    expect(go.disabled).toBe(true);
    return;
  }
  fireEvent.click(go);
  await waitFor(() => expect(sent('/setup/industry/change')[0]?.body).toEqual({ from: 'supermarket', industry: 'boutique', confirm: true }));
});
