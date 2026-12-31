// @vitest-environment jsdom
/** The questions of sign-up, changed later in the settings. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setupQuestions } from '@godevsflow/shared/industry';
import { RegisterPage } from '../src/app/auth-pages';
import { SetupAnswersPanel } from '../src/app/pages/setup-answers';
import { useTenant, type TenantSession } from '../src/lib/session';
import { answered } from '../src/lib/wake';

answered();
let calls: { path: string; method: string; body: unknown }[] = [];
let items: object[] = [];
let plan: object = {};
const as = (industry: string, grants = ['*']) => useTenant.setState({ status: 'signed-in', branchId: 'b1', session: {
  user: { id: 'u', name: 'Asha', email: 'a@example.test' }, organization: { id: 'org', name: 'Shop', slug: 'shop', industry, currency: 'INR', status: 'active' }, subscription: null,
  grants, activeModules: ['core'], branchAccess: { all: true, branchIds: [] }, branches: [],
} as unknown as TenantSession });
beforeEach(() => {
  calls = []; plan = {};
  items = setupQuestions('dairy').map((q) => ({ ...q, value: q.key === 'stock' ? 'stock_room' : q.options[0]!.value, locked: q.key === 'stock' ? 'You have "Stock room".' : null }));
  vi.stubGlobal('scrollTo', () => undefined);
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const c = { path: url.replace(/^.*\/api\/v1/, ''), method: init.method ?? 'GET', body: init.body ? JSON.parse(String(init.body)) : undefined };
    calls.push(c);
    const body = c.path === '/auth/refresh' ? { accessToken: 't', session: useTenant.getState().session }
      : c.path === '/public/catalog' ? { defaultPlan: 'growth', plans: [{ code: 'starter', name: 'Starter', trialDays: 14, priceMonthlyMinor: 1 }, { code: 'growth', name: 'Growth', trialDays: 14, priceMonthlyMinor: 1, branchesLimit: 5, warehousesLimit: 10, ...plan }], industries: ['retail', 'pharmacy', 'salon', 'footwear'].map((key) => ({ key, name: null, about: null })) }
        : { items };
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const show = (el: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{el}</MemoryRouter></QueryClientProvider>);
const select = (label: string) => screen.getByLabelText(label) as HTMLSelectElement;

it('sends only what changed; what is fixed says why; the expiry days stay in their own panel', async () => {
  as('dairy');
  show(<SetupAnswersPanel />);
  const save = () => screen.getByRole('button', { name: 'Save answers' }) as HTMLButtonElement;
  await screen.findByLabelText('Shops');
  expect(select('Stock is kept').disabled).toBe(true);
  expect(screen.getByText('You have "Stock room".')).toBeTruthy();
  expect(screen.queryByLabelText('Show as expiring soon')).toBeNull();
  expect(save().disabled).toBe(true);
  fireEvent.change(select('Shops'), { target: { value: 'several' } });
  fireEvent.click(save());
  await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')).toMatchObject({ path: '/setup/answers', body: { shops: 'several' } }));
});

it('asks nothing of a person who may not set up the business', () => {
  as('dairy', ['core.organization.view']);
  show(<SetupAnswersPanel />);
  expect(screen.queryByText('About your shop')).toBeNull();
  expect(calls).toEqual([]);
});

it('sign-up asks each trade its own questions, and about dealers only when the plan can', async () => {
  show(<RegisterPage />);
  await screen.findByRole('option', { name: /Growth/ });
  const choose = (v: string) => fireEvent.change(select('Industry'), { target: { value: v } });
  choose('pharmacy');
  expect(select('Shops').value).toBe('one');
  expect(screen.queryByLabelText('You sell to')).toBeNull();
  choose('salon');
  expect(screen.getByText('About your business')).toBeTruthy();
  expect(screen.queryByLabelText('Stock is kept')).toBeNull();
  choose('footwear');
  expect(select('You sell to').value).toBe('retail_only');
  cleanup();
  plan = { dealers: true, branchesLimit: 1 };
  show(<RegisterPage />);
  await screen.findByRole('option', { name: /Growth/ });
  choose('pharmacy');
  expect(select('You sell to').value).toBe('retail_only');
  expect(screen.queryByLabelText('Shops')).toBeNull();
});
