/** A server that was idle needs about a minute to start. The app waits, says so, and sends nothing twice. */
import { act, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { api, refresh } from '@/api/client';
import { useServer } from '@/api/wake';
import { restore, signIn, useSession } from '@/session/store';
import { ServerNotice } from '@/ui/server-notice';
import { calls, files, offline, quiet, server, session, store, tokens } from './helpers';

type Health = Parameters<typeof server>[1];
const never = () => new Promise<never>(() => undefined);
const page = () => ({ status: 200, body: undefined });
const wait = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const all = (health: Health) => server((c) => (c.path.startsWith('/auth/') ? { status: 200, body: tokens(2) } : { status: 200, body: { id: 'x' } }), health);

beforeEach(async () => {
  jest.useRealTimers();
  offline(false);
  all(undefined);
  await signIn({ email: 'asha@example.test', password: 'pw' });
  files.set('/doc/installed', '');
  jest.useFakeTimers();
  quiet();
});
afterEach(() => jest.useRealTimers());

test.each([['holds the request', never], ['sends a page of the host', page], ['answers 503', () => ({ status: 503 })]])('a save waits until the server is up, and goes out once (%s)', async (_n, asleep) => {
  all(asleep);
  const saved = api.post('/customers', { name: 'Ravi' });
  await wait(55_000);
  expect(calls).toHaveLength(0);
  expect(useServer.getState().state).toBe('starting');
  all(undefined);
  await wait(25_000);
  await expect(saved).resolves.toEqual({ id: 'x' });
  expect(calls.map((c) => c.path)).toEqual(['/customers']);
  expect(useServer.getState().state).toBe('ok');
});

test('opening the app: the sign-in is renewed once, only after the server has started', async () => {
  useSession.setState({ session: null });
  all(never);
  const done = restore();
  await wait(60_000);
  expect(calls).toHaveLength(0);
  expect(useSession.getState().status).toBe('restoring');
  all(undefined);
  await wait(25_000);
  await done;
  expect(calls.filter((c) => c.path === '/auth/refresh')).toHaveLength(1);
  expect(useSession.getState().status).toBe('signed-in');
});

test('without a connection it does not wait for a server, keeps the sign-in, and says that nothing was sent', async () => {
  all(() => 'network');
  const failed = api.post('/sales', {}).catch((e: unknown) => e);
  await wait(10_000);
  expect(await failed).toMatchObject({ code: 'NETWORK', uncertain: false });
  expect(calls).toHaveLength(0);
  const r = refresh();
  await wait(10_000);
  expect(await r).toBe('unreachable');
  expect(store.get('gdf.refresh')).toBe('refresh-2');
});

test('a save that waited is dropped when another business signs in meanwhile', async () => {
  all(never);
  const old = api.post('/expenses', { amount: 1 }).catch((e: { code: string }) => e.code);
  await wait(5_000);
  server((c) => (c.path === '/auth/login' ? { status: 200, body: tokens(9, session({}, 'org-b')) } : { status: 200, body: {} }));
  const other = signIn({ email: 'a@b.co', password: 'pw' });
  await wait(25_000);
  await other;
  expect(await old).toBe('CANCELLED');
  expect(calls.some((c) => c.path === '/expenses')).toBe(false);
});

test('a server in use is not asked again', async () => {
  const health = jest.fn(() => ({ status: 200, body: { status: 'ok' } }));
  all(health);
  await Promise.all([api.get('/a'), api.get('/b')]);
  await wait(9 * 60_000);
  await api.get('/c');
  await wait(9 * 60_000);
  await api.get('/d');
  expect(health).toHaveBeenCalledTimes(1);
  await wait(11 * 60_000);
  await api.get('/e');
  expect(health).toHaveBeenCalledTimes(2);
});

test('the message appears only while the server starts', async () => {
  await render(<SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } }}><ServerNotice /></SafeAreaProvider>);
  expect(screen.queryByText(/The server is starting/)).toBeNull();
  await act(async () => { useServer.setState({ state: 'starting' }); });
  expect(screen.getByText(/about a minute/)).toBeTruthy();
  await act(async () => { useServer.setState({ state: 'ok' }); });
  expect(screen.queryByText(/The server is starting/)).toBeNull();
});
