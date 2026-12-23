import { api, refresh } from '@/api/client';
import { queryClient, keepWithin } from '@/api/hooks';
import { chooseBranch, lock, restore, setBiometric, signIn, signOut, unlock, useSession } from '@/session/store';
import { useCart } from '@/features/sales/cart';
import * as Local from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';
import { calls, fail, files, offline, server, session, store, tokens } from './helpers';

const REFRESH = 'gdf.refresh';
beforeEach(async () => {
  offline(false);
  server(() => ({ status: 204 }));
  await signOut();
  store.clear();
  files.set('/doc/installed', '');
});
const login = async (s = session()) => {
  server((c) => (c.path === '/auth/login' ? { status: 200, body: tokens(1, s) } : { status: 200, body: {} }));
  await signIn({ email: 'asha@example.test', password: 'pw' });
};

test('AUTH-001 sign-in stores only the refresh token, and never the password', async () => {
  await login();
  expect(useSession.getState().status).toBe('signed-in');
  expect(store.get(REFRESH)).toBe('refresh-1');
  const saved = [...store.values()].join();
  expect(saved).not.toContain('access-1');
  expect(saved).not.toContain('"pw"');
  expect(calls[0]!.headers['x-gdf-client']).toBe('mobile');
  expect(calls[0]!.path).not.toContain('?');
});

test('AUTH-002 a wrong password shows the server message and stays signed out', async () => {
  server(() => fail(401, 'UNAUTHENTICATED', 'Email or password is incorrect'));
  await expect(signIn({ email: 'a@b.co', password: 'x' })).rejects.toThrow('Email or password is incorrect');
  expect(useSession.getState().status).toBe('signed-out');
  expect(calls).toHaveLength(1);
});

test('AUTH-003/004 expired access: many requests share one refresh, then all succeed with the new token', async () => {
  await login();
  server((c) => {
    if (c.path === '/auth/refresh') return new Promise((ok) => setTimeout(() => ok({ status: 200, body: tokens(2) }), 10));
    return c.headers.authorization === 'Bearer access-2' ? { status: 200, body: { ok: true } } : fail(401, 'UNAUTHENTICATED');
  });
  await Promise.all(['/a', '/b', '/c', '/d'].map((p) => api.get(p)));
  const refreshes = calls.filter((c) => c.path === '/auth/refresh');
  expect(refreshes).toHaveLength(1);
  expect(refreshes[0]!.body).toEqual({ refreshToken: 'refresh-1' });
  expect(store.get(REFRESH)).toBe('refresh-2');
});

test('AUTH-005 a refused refresh ends the session and wipes the token and the cache', async () => {
  await login();
  queryClient.setQueryData(['org-a', 'x'], 1);
  server(() => fail(401, 'UNAUTHENTICATED'));
  await expect(api.get('/a')).rejects.toBeTruthy();
  expect(useSession.getState()).toMatchObject({ status: 'signed-out', session: null });
  expect(store.has(REFRESH)).toBe(false);
  expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
});

test.each([['a lost connection', 'network' as const], ['a server fault', fail(503, 'INTERNAL')], ['a rate limit', fail(429, 'RATE_LIMITED')]])('AUTH-005 %s during refresh keeps the session', async (_n, reply) => {
  await login();
  server((c) => (c.path === '/auth/refresh' ? reply : fail(401, 'UNAUTHENTICATED')));
  await expect(api.get('/a')).rejects.toMatchObject({ code: 'NETWORK', uncertain: false });
  expect(useSession.getState().status).toBe('signed-in');
  expect(store.get(REFRESH)).toBe('refresh-1');
});

test('AUTH-006 sign-out clears the phone and revokes the token on the server', async () => {
  await login();
  useCart.setState({ billDiscountMinor: 500 });
  await signOut();
  expect(calls.at(-1)).toMatchObject({ path: '/auth/logout', body: { refreshToken: 'refresh-1' } });
  expect(store.has(REFRESH)).toBe(false);
  expect(useCart.getState().billDiscountMinor).toBe(0);
});

test('AUTH-007 a suspended business shows why', async () => {
  await login();
  server(() => fail(403, 'TENANT_SUSPENDED', 'This business is suspended'));
  expect(await refresh()).toBe('rejected');
  expect(useSession.getState().notice).toBe('This business is suspended');
});

test('AUTH-008 app lock: a cold start asks first and sends nothing until unlocked', async () => {
  await login();
  expect(await setBiometric(true)).toBeNull();
  lock();
  expect(useSession.getState().status).toBe('locked');
  (Local.authenticateAsync as jest.Mock).mockResolvedValueOnce({ success: false });
  expect(await unlock()).toBe(false);
  expect(useSession.getState().status).toBe('locked');
  useSession.setState({ session: null });
  server((c) => (c.path === '/auth/refresh' ? { status: 200, body: tokens(3) } : { status: 200, body: {} }));
  await restore();
  expect(useSession.getState().status).toBe('locked');
  expect(calls).toHaveLength(0);
  expect(await unlock()).toBe(true);
  expect(useSession.getState().status).toBe('signed-in');
});

test('session restore: offline keeps the token and offers a retry', async () => {
  await login();
  useSession.setState({ session: null });
  offline(true);
  await restore();
  expect(useSession.getState().status).toBe('restore-failed');
  expect(store.get(REFRESH)).toBe('refresh-1');
});

test('a token left in the keychain by an earlier install is not used', async () => {
  store.set(REFRESH, 'old');
  files.delete('/doc/installed');
  await restore();
  expect(store.has(REFRESH)).toBe(false);
  expect(useSession.getState().status).toBe('signed-out');
});

test('TEN-002/004 a late reply from the previous business is dropped', async () => {
  await login();
  let answer!: (v: { status: number; body: unknown }) => void;
  server((c) => (c.path === '/slow' ? new Promise((ok) => { answer = ok; }) : c.path === '/auth/login' ? { status: 200, body: tokens(9, session({}, 'org-b')) } : { status: 204 }));
  const slow = api.get('/slow').then(() => 'delivered', (e) => e.code);
  await new Promise((r) => setTimeout(r, 5));
  await signIn({ email: 'a@b.co', password: 'pw' });
  answer({ status: 200, body: { secret: 'org-a' } });
  expect(await slow).toBe('CANCELLED');
  expect(useSession.getState().session?.organization.id).toBe('org-b');
});

test('TEN-003 the branch choice is remembered per business, and dropped when access is removed', async () => {
  await login();
  await chooseBranch('b2');
  await signOut();
  await login();
  expect(useSession.getState().branchId).toBe('b2');
  await signOut();
  await login(session({ branches: [{ id: 'b1', name: 'Main', code: 'MN', isDefault: true }] }));
  expect(useSession.getState().branchId).toBe('b1');
});

test('TEN-004 previous results stay on screen only within the same business, user and branch', () => {
  const keep = keepWithin(['org-a', 'u', 'b1']);
  expect(keep('data', { queryKey: ['org-a', 'u', 'b1', '/x', { q: 'a' }] })).toBe('data');
  expect(keep('data', { queryKey: ['org-a', 'u', 'b2', '/x', {}] })).toBeUndefined();
  expect(keep('data', { queryKey: ['org-b', 'u', 'b1', '/x', {}] })).toBeUndefined();
});

test('secure storage that fails leads to sign-in, not an endless splash screen', async () => {
  const get = SecureStore.getItemAsync as jest.Mock;
  get.mockRejectedValue(new Error('keychain unavailable'));
  await restore();
  get.mockImplementation(async (k: string) => store.get(k) ?? null);
  expect(useSession.getState().status).toBe('signed-out');
  expect(useSession.getState().notice).toContain('Sign in again');
});
