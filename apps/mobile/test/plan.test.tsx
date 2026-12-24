import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { api } from '@/api/client';
import { queryClient } from '@/api/hooks';
import NotIncluded from '@/app/not-included';
import Plan from '@/app/plan';
import type { Session } from '@/api/types';
import { appClosed, signIn, signOut, useSession } from '@/session/store';
import { fail, offline, server, session, tokens, type Call } from './helpers';

jest.mock('expo-router', () => ({ router: { push: jest.fn(), back: jest.fn() }, useLocalSearchParams: () => ({}), useIsFocused: () => true }));
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } };
const plan = (...switches: NonNullable<Session['entitlements']>['switches']): Partial<Session> => ({ entitlements: { switches, limits: {} } });
const note = { benefit: 'Run the business from your phone.', dataNote: '', offers: [{ kind: 'plan', name: 'Growth', priceMonthlyMinor: 249900 }, { kind: 'addon', name: 'Phone extra' }], canDecide: true };
const show = (ui: React.ReactElement) => render(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={queryClient}>{ui}</QueryClientProvider></SafeAreaProvider>);
const enter = async (first: Partial<Session>, reply: (c: Call) => ReturnType<Parameters<typeof server>[0]>) => {
  server((c) => (c.path === '/auth/login' ? { status: 200, body: tokens(1, session(first)) } : c.path === '/auth/logout' ? { status: 204 } : reply(c)));
  await signIn({ email: 'a@b.co', password: 'pw' });
};
const closed = () => appClosed(useSession.getState().session);
beforeEach(() => offline(false));
afterEach(async () => { await signOut(); });

test('a plan without the phone app: says why, names the plan, shows no price and no way to buy', async () => {
  await enter(plan(), () => ({ status: 200, body: note }));
  expect(closed()).toBe(true);
  await show(<NotIncluded />);
  expect(await screen.findByText(/Run the business from your phone\. Included in Growth\./)).toBeTruthy();
  expect(screen.getByText(/all its records are safe/)).toBeTruthy();
  expect(screen.queryByText(/₹|2,?499|price/i)).toBeNull();
  expect(screen.queryByRole('button', { name: /upgrade|buy|compare/i })).toBeNull();
  expect(screen.getByRole('button', { name: 'Delete account' })).toBeTruthy();
});

test('after a change of plan, checking again opens the app without signing in again', async () => {
  await enter(plan(), (c) => ({ status: 200, body: c.path === '/auth/refresh' ? tokens(2, session(plan('mobile.access'))) : note }));
  await show(<NotIncluded />);
  await fireEvent.press(screen.getByRole('button', { name: 'Check again' }));
  await waitFor(() => expect(closed()).toBe(false));
  expect(useSession.getState().status).toBe('signed-in');
});

test('a plan changed while the app is open closes it at the next request, and keeps the sign-in', async () => {
  await enter(plan('mobile.access'), () => fail(403, 'PLAN_REQUIRED', 'Your plan does not include the phone app.', { feature: 'mobile.access' }));
  expect(closed()).toBe(false);
  await expect(api.get('/products')).rejects.toMatchObject({ code: 'PLAN_REQUIRED' });
  expect(closed()).toBe(true);
  expect(useSession.getState().status).toBe('signed-in');
});

test('another missing feature does not close the app', async () => {
  await enter(plan('mobile.access'), () => fail(403, 'PLAN_REQUIRED', 'Purchase orders: not part of your plan.', { feature: 'purchasing.orders' }));
  await expect(api.get('/purchase-orders')).rejects.toMatchObject({ code: 'PLAN_REQUIRED' });
  expect(closed()).toBe(false);
});

test('plan and use: figures with a full limit explained, nothing to buy', async () => {
  await enter({ ...plan('mobile.access'), subscription: { planCode: 'growth', status: 'active', currentPeriodEnd: '2027-01-31T00:00:00.000Z', standing: 'good' } }, () => ({ status: 200, body: {
    features: [{ id: 'mobile.access', name: 'Android and iPhone app', on: true }, { id: 'api.public_access', name: 'Public API', on: false }],
    limits: [{ id: 'users', name: 'Users', kind: 'limit', used: 5, limit: 5, level: 'full', atLimit: 'refuse' }, { id: 'branches', name: 'Branches', kind: 'limit', used: 2, limit: null, level: 'ok', atLimit: 'refuse' }],
    addons: [{ id: 'a', name: 'Extra users', quantity: 2, endsAt: null }],
  } }));
  await show(<Plan />);
  expect(await screen.findByText(/Users: full/)).toBeTruthy();
  expect(screen.getByLabelText('Users: 5 of 5')).toBeTruthy();
  expect(screen.getByLabelText('Branches: 2')).toBeTruthy();
  expect(screen.getByText('2 × Extra users')).toBeTruthy();
  expect(screen.queryByText('Public API')).toBeNull();
  expect(screen.queryByText(/₹/)).toBeNull();
});
