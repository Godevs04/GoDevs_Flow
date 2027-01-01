// @vitest-environment jsdom
/** Staff two-step sign-in, the simple money screens on Starter, and cash refunds without an open shift. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Gate } from '../src/app/Gate';
import { MoneyPage } from '../src/app/modules/money/MoneyPage';
import { NoShiftNotice, useNoShift } from '../src/app/modules/sell/CashShift';
import { usePlatform, useTenant, type TenantSession } from '../src/lib/session';
import { PlatformLoginPage } from '../src/platform/PlatformLogin';
import { answered } from '../src/lib/wake';

// The stand-in server is awake; waking up has its own tests in wake.test.tsx.
answered();

vi.mock('qrcode', () => ({ default: { toDataURL: async () => 'data:image/png;base64,AA==' } }));

let calls: { path: string; body: Record<string, string> }[] = [];
let replies: Record<string, { status: number; body: unknown }[]> = {};
beforeEach(() => {
  calls = [];
  replies = {};
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const path = url.replace('/api/v1', '').split('?')[0]!;
    calls.push({ path, body: init.body ? JSON.parse(String(init.body)) : {} });
    const queue = replies[path] ?? [];
    const r = (queue.length > 1 ? queue.shift() : queue[0]) ?? { status: 404, body: {} };
    return new Response(JSON.stringify(r.body), { status: r.status, headers: { 'content-type': 'application/json' } });
  }));
  usePlatform.setState({ status: 'signed-out', user: null });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const show = (el: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{el}</MemoryRouter></QueryClientProvider>);
const session = (over: Partial<TenantSession> = {}): TenantSession => ({
  user: { id: 'u', name: 'Asha', email: 'a@example.test' }, organization: { id: 'org', name: 'Shop', slug: 'shop', industry: 'retail', currency: 'INR', status: 'active' }, subscription: null,
  grants: ['*'], activeModules: ['core', 'pos', 'catalog', 'crm', 'inventory', 'purchasing'], branchAccess: { all: true, branchIds: [] }, branches: [{ id: 'b1', name: 'Main', code: 'M', isDefault: true }], navigation: [], ...over,
});
const signIn = async () => {
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'staff@example.test' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'a-password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  return screen.findByLabelText('6-digit code');
};
const user = { userId: 's', name: 'Staff', email: 'staff@example.test', role: 'support' as const };

it('asks staff for a code after the password, and signs in only with a right one', async () => {
  replies['/platform/auth/login'] = [{ status: 200, body: { mfa: 'code', challenge: 'ch' } }];
  replies['/platform/auth/mfa/verify'] = [{ status: 401, body: { error: { code: 'UNAUTHENTICATED', message: 'That code is not right' } } }, { status: 200, body: { accessToken: 't', user } }];
  show(<PlatformLoginPage />);
  const code = await signIn();
  expect(usePlatform.getState().user).toBeNull();
  fireEvent.change(code, { target: { value: '12 34x56' } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  expect((await screen.findByRole('alert')).textContent).toContain('not right');
  expect(usePlatform.getState().user).toBeNull();
  fireEvent.change(screen.getByLabelText('6-digit code'), { target: { value: '654321' } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  await waitFor(() => expect(usePlatform.getState().user).toEqual(user));
  expect(calls.filter((c) => c.path.endsWith('verify')).map((c) => c.body)).toEqual([{ challenge: 'ch', code: '123456' }, { challenge: 'ch', code: '654321' }]);
});

it('sets up a phone the first time, and lets nobody in before the recovery codes are saved', async () => {
  replies['/platform/auth/login'] = [{ status: 200, body: { mfa: 'setup', challenge: 'ch' } }];
  replies['/platform/auth/mfa/setup'] = [{ status: 200, body: { secret: 'ABCDEFGH', otpauthUrl: 'otpauth://x' } }];
  replies['/platform/auth/mfa/enable'] = [{ status: 200, body: { accessToken: 't', user, recoveryCodes: ['AAAAA-BBBBB', 'CCCCC-DDDDD'] } }];
  show(<PlatformLoginPage />);
  const code = await signIn();
  expect(await screen.findByText('ABCD EFGH')).toBeTruthy();
  expect(calls.filter((c) => c.path.endsWith('setup'))).toHaveLength(1);
  fireEvent.change(code, { target: { value: '123456' } });
  fireEvent.click(screen.getByRole('button', { name: 'Turn on and sign in' }));
  expect(await screen.findByText('AAAAA-BBBBB')).toBeTruthy();
  const go = screen.getByRole<HTMLButtonElement>('button', { name: 'Continue to the console' });
  expect(go.disabled).toBe(true);
  expect(usePlatform.getState().user).toBeNull();
  fireEvent.click(screen.getByLabelText('I have saved these codes'));
  fireEvent.click(go);
  expect(usePlatform.getState().user).toEqual(user);
});

it('returns to the password when the sign-in took too long', async () => {
  replies['/platform/auth/login'] = [{ status: 200, body: { mfa: 'code', challenge: 'ch' } }];
  replies['/platform/auth/mfa/verify'] = [{ status: 401, body: { error: { code: 'UNAUTHENTICATED', message: 'This sign-in has expired. Start again.', details: { restart: true } } } }];
  show(<PlatformLoginPage />);
  fireEvent.change(await signIn(), { target: { value: '123456' } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  expect((await screen.findByRole('alert')).textContent).toContain('expired');
  expect(screen.getByLabelText('Password')).toBeTruthy();
});

it('opens the everyday money screens on Starter and keeps the accounting ones closed', () => {
  useTenant.setState({ status: 'signed-in', session: session(), branchId: 'b1' });
  show(<><Gate permission="accounting.summary.view"><p>money</p></Gate><Gate permission="accounting.expense.view"><p>expenses</p></Gate><Gate permission="accounting.journal.view"><p>journals</p></Gate></>);
  expect(screen.queryByText('money')).toBeTruthy();
  expect(screen.queryByText('expenses')).toBeTruthy();
  expect(screen.queryByText('journals')).toBeNull();
  expect(screen.getAllByText('This module is not active for your organisation')).toHaveLength(1);
});

it('shows GST on expenses apart from the GST to pay, and no cash balance to branch staff', async () => {
  useTenant.setState({ status: 'signed-in', session: session(), branchId: 'b1' });
  const none = { totalMinor: 0, count: 0, top: [] };
  replies['/money/summary'] = [{ status: 200, body: { from: '', to: '', wholeBusiness: false, moneyInMinor: 100, moneyOutMinor: 0, moneyIn: [{ kind: 'sales_invoice', label: 'Sales', amountMinor: 100 }], moneyOut: [], cashMinor: null, bankMinor: null, expensesMinor: 0, owedToYou: none, youOwe: none, gst: { outputTaxMinor: 10_000, inputTaxMinor: 2_000, netPayableMinor: 8_000, expenseTaxMinor: 1_800 } } }];
  show(<MoneyPage />);
  expect((await screen.findByText('Estimated GST to pay')).parentElement!.textContent).toContain('80.00');
  expect(screen.getByText(/It is not taken off above/)).toBeTruthy();
  expect(screen.queryByText('Cash')).toBeNull();
});

it('warns about a cash refund only when there is certainly no shift open at that branch', async () => {
  useTenant.setState({ status: 'signed-in', session: session(), branchId: 'b1' });
  const Probe = ({ branch }: { branch: string }) => (useNoShift(branch) ? <NoShiftNotice>No shift.</NoShiftNotice> : <span>fine</span>);
  replies['/registers'] = [{ status: 200, body: { mine: { branchId: 'b1' } } }];
  show(<Probe branch="b2" />);
  expect((await screen.findByRole('link', { name: 'Open a shift' })).getAttribute('href')).toBe('/app/registers');
  cleanup();
  show(<Probe branch="b1" />);
  await waitFor(() => expect(calls.length).toBe(2));
  expect(screen.queryByRole('alert')).toBeNull();
});
