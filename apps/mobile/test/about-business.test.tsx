/** The questions of sign-up, changed on the phone. */
import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { setupQuestions } from '@godevsflow/shared/industry';
import { queryClient } from '@/api/hooks';
import AboutBusiness from '@/app/about-business';
import type { Session } from '@/api/types';
import { signIn, signOut } from '@/session/store';
import { calls, fail, offline, server, session, tokens, type Call } from './helpers';

jest.mock('expo-router', () => ({ router: { push: jest.fn(), back: jest.fn() }, useLocalSearchParams: () => ({}), useIsFocused: () => true }));
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } };
const items = setupQuestions('footwear', { dealers: true }).map((q) => ({ ...q, value: q.key === 'shops' ? 'several' : q.options[0]!.value, locked: q.key === 'shops' ? 'You have 2. Add or close them under Branches.' : null }));
const open = async (over: Partial<Session> = {}, save: (c: Call) => { status: number; body?: unknown } = () => ({ status: 200, body: { items } })) => {
  const mine = session(over);
  server((c) => (c.path === '/auth/login' || c.path === '/auth/refresh' ? { status: 200, body: tokens(1, mine) } : c.path === '/auth/logout' ? { status: 204 } : c.method === 'PATCH' ? save(c) : { status: 200, body: { items } }));
  await signIn({ email: 'a@b.co', password: 'pw' });
  await render(<SafeAreaProvider initialMetrics={metrics}><QueryClientProvider client={queryClient}><AboutBusiness /></QueryClientProvider></SafeAreaProvider>);
};
const save = () => screen.getByRole('button', { name: 'Save' });
beforeEach(() => offline(false));
afterEach(async () => { await signOut(); queryClient.clear(); });

test('sends only what changed, and what is fixed says why', async () => {
  await open();
  expect(await screen.findByText('You have 2. Add or close them under Branches.')).toBeTruthy();
  expect(save()).toBeDisabled();
  await fireEvent.press(screen.getByText('UK'));
  await fireEvent.press(screen.getByText('EU'));
  await fireEvent.press(save());
  await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')).toMatchObject({ path: '/setup/answers', body: { sizeSystem: 'EU' } }));
});

test('a refusal is shown with its reason, and the choice stays', async () => {
  await open({}, () => fail(409, 'INVALID_STATE', 'Finish these first: 1 sales orders not finished'));
  await fireEvent.press(await screen.findByText('Customers in the shop'));
  await fireEvent.press(screen.getByText('Customers and dealers'));
  await fireEvent.press(save());
  expect(await screen.findByText('Finish these first: 1 sales orders not finished')).toBeTruthy();
  expect(screen.getAllByText('Customers and dealers').length).toBeGreaterThan(0);
});

test('without the right to set up the business nothing is asked for', async () => {
  await open({ grants: ['pos.*'] });
  expect(calls.some((c) => c.path.startsWith('/setup/answers'))).toBe(false);
  expect(screen.queryByText('Sizes are in')).toBeNull();
});
