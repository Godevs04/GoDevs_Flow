// @vitest-environment jsdom
/** Billing counter safety: drafts survive a reload, a lost reply never makes a second bill, and cashiers never see each other's bills. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PosPage } from '../src/app/modules/sell/pos/PosPage';
import { request, setToken } from '../src/lib/api';
import { useTenant, type TenantSession } from '../src/lib/session';
import { answered } from '../src/lib/wake';

// The stand-in server is awake; waking up has its own tests in wake.test.tsx.
answered();

const soap = { id: 'p1', name: 'Neem soap', sku: 'NS1', unit: 'pcs', kind: 'standard', tracking: 'none', taxRate: 0, salePriceMinor: 5000, stockMilli: 100_000 };
const session = (user: string): TenantSession => ({
  user: { id: user, name: user, email: `${user}@example.test` },
  organization: { id: 'org', name: 'Shop', slug: 'shop', industry: 'retail', currency: 'INR', status: 'active' },
  subscription: null, grants: ['*'], activeModules: ['core', 'pos', 'catalog', 'crm', 'customization', 'inventory'], branchAccess: { all: true, branchIds: [] },
  branches: [{ id: 'b1', name: 'Main', code: 'M', isDefault: true }], navigation: [],
});

type Reply = { status: number; body: unknown } | 'lost';
let sales: { key: string | null; body: string }[] = [];
let saleReply: () => Reply = () => 'lost';
let other: Record<string, () => Reply> = {};
/** The server's price for a bill of soaps. */
const quote = (body: string) => {
  const lines = (JSON.parse(body) as { lines: { productId: string; qtyMilli: number }[] }).lines.map((l) => ({ ...l, unitPriceMinor: 5000, offerDiscountMinor: 0, discountMinor: 0, totalMinor: (5000 * l.qtyMilli) / 1000 }));
  const totalMinor = lines.reduce((n, l) => n + l.totalMinor, 0);
  return { subtotalMinor: totalMinor, discountMinor: 0, taxableMinor: totalMinor, cgstMinor: 0, sgstMinor: 0, igstMinor: 0, cessMinor: 0, roundOffMinor: 0, totalMinor, interState: false, offers: [], lines };
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  sales = [];
  other = {};
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const path = url.replace('/api/v1', '').split('?')[0]!;
    let r: Reply = { status: 200, body: { items: [], mine: null } };
    if (other[path]) r = other[path]();
    else if (path === '/products') r = { status: 200, body: { items: [soap] } };
    else if (path === '/sales/preview') r = { status: 200, body: quote(String(init.body)) };
    else if (path === '/sales') {
      sales.push({ key: new Headers(init.headers).get('idempotency-key'), body: String(init.body) });
      r = saleReply();
    }
    if (r === 'lost') throw new TypeError('Failed to fetch');
    return json(r.status, r.body);
  }));
  useTenant.setState({ status: 'signed-in', session: session('asha'), branchId: 'b1' });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const open = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><PosPage /></MemoryRouter></QueryClientProvider>);
/** A new tab session: only what the browser itself keeps is left. */
const reload = () => (cleanup(), open());
const onBill = () => screen.queryByLabelText('Quantity of Neem soap') !== null;
const addSoap = async () => {
  fireEvent.click(await screen.findByText('Neem soap'));
  await waitFor(() => expect(onBill()).toBe(true));
};
const pay = async () => {
  fireEvent.click(screen.getByText('Take payment'));
  const complete = (await screen.findByText('Complete sale')).closest('button') as HTMLButtonElement;
  await waitFor(() => expect(complete.disabled).toBe(false));
  fireEvent.click(complete);
};
const saved = { status: 201, body: { id: 's1', number: 'INV/1', totalMinor: 5000, paidMinor: 5000, balanceMinor: 0 } };

it('keeps the bill when the page is reloaded', async () => {
  open();
  await addSoap();
  reload();
  await waitFor(() => expect(onBill()).toBe(true));
});

it('never shows a bill, or bills on hold, to the next cashier on the same computer', async () => {
  open();
  await addSoap();
  fireEvent.click(screen.getByText('Hold'));
  await addSoap();
  useTenant.setState({ session: session('ravi') });
  await waitFor(() => expect(onBill()).toBe(false));
  reload();
  expect(screen.getByText('(0)')).toBeTruthy();
  expect(onBill()).toBe(false);
  useTenant.setState({ session: session('asha') });
  await waitFor(() => expect(onBill()).toBe(true));
  expect(screen.getByText('(1)')).toBeTruthy();
});

it('after a lost reply sends only the very same sale again, even after a reload', async () => {
  saleReply = () => 'lost';
  open();
  await addSoap();
  await pay();
  await screen.findByText('Was this bill saved?');
  reload();
  await screen.findByText('Was this bill saved?');
  saleReply = () => saved;
  fireEvent.click(screen.getByText('Check again'));
  await screen.findByText('Sale saved');
  expect(sales).toHaveLength(2);
  expect(sales[1]).toEqual(sales[0]);
  expect(sales[0]!.key).toBeTruthy();
  reload();
  expect(onBill()).toBe(false);
});

it('opens the bill again after a clear refusal, and a changed bill is a new request', async () => {
  saleReply = () => ({ status: 409, body: { error: { code: 'INSUFFICIENT_STOCK', message: 'Not enough stock' } } });
  open();
  await addSoap();
  await pay();
  await waitFor(() => expect(sales).toHaveLength(1));
  await screen.findByText('Back to bill');
  expect(screen.queryByText('Was this bill saved?')).toBeNull();
  await waitFor(() => expect((screen.getByText('Back to bill').closest('button') as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByText('Back to bill'));
  fireEvent.click(screen.getByLabelText('More'));
  saleReply = () => saved;
  await pay();
  await screen.findByText('Sale saved');
  expect(sales[1]!.key).not.toBe(sales[0]!.key);
});

it('an unconfirmed bill can be put aside, stays marked, and cannot be thrown away', async () => {
  saleReply = () => 'lost';
  open();
  await addSoap();
  await pay();
  fireEvent.click(await screen.findByText('Put aside and start a new bill'));
  await waitFor(() => expect(onBill()).toBe(false));
  fireEvent.click(screen.getByText('(1)'));
  await screen.findByText(/not confirmed/);
  expect(screen.queryByLabelText('Discard held bill')).toBeNull();
  fireEvent.click(screen.getByText('Resume'));
  await screen.findByText('Was this bill saved?');
});

it('a lost connection while renewing the session does not sign the cashier out', async () => {
  other['/products/x'] = () => ({ status: 401, body: { error: { code: 'UNAUTHENTICATED', message: 'Expired' } } });
  other['/auth/refresh'] = () => 'lost';
  setToken('tenant', 't');
  await expect(request('tenant', '/products/x')).rejects.toMatchObject({ code: 'NETWORK' });
  expect(useTenant.getState().session?.user.id).toBe('asha');
});

it('a request started by one person is never repeated as the person who signed in since', async () => {
  let calls = 0;
  other['/expenses'] = () => (calls++, { status: 401, body: { error: { code: 'UNAUTHENTICATED', message: 'Expired' } } });
  other['/auth/refresh'] = () => ({ status: 200, body: { accessToken: 'ravi-token', session: session('ravi') } });
  await expect(request('tenant', '/expenses', { method: 'POST', body: {} })).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  expect(calls).toBe(1);
});
