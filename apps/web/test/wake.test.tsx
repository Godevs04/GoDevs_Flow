// @vitest-environment jsdom
/** A server that was idle needs about a minute to start. Nobody is signed out by that, nothing is sent twice, and the page says what is going on. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

type Answer = 'held' | 'lost' | 'host page' | 'up';
let answers: () => Answer = () => 'up';
let sent: string[] = [];
const refreshReply = () => new Response(JSON.stringify({ accessToken: 't', session: { user: { id: 'u' }, organization: { id: 'o' }, branches: [], activeModules: [], grants: [], navigation: [] } }), { status: 200 });

beforeEach(() => {
  // Each test starts like a freshly opened page.
  vi.resetModules();
  vi.useFakeTimers();
  sent = [];
  answers = () => 'up';
  localStorage.clear();
  // The browser's own clock is not under the test's control.
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => { const c = new AbortController(); setTimeout(() => c.abort(), ms); return c.signal; });
  vi.stubGlobal('fetch', vi.fn((url: string, init: RequestInit = {}) => {
    const path = url.replace('/api', '');
    sent.push(`${init.method ?? 'GET'} ${path}`);
    const a = answers();
    if (a === 'held') return new Promise((_, no) => init.signal?.addEventListener('abort', () => no(new Error('timeout'))));
    if (a === 'lost') return Promise.reject(new TypeError('Failed to fetch'));
    if (a === 'host page') return Promise.resolve(new Response('<html>Service waking up</html>', { status: 200, headers: { 'content-type': 'text/html' } }));
    if (path === '/healthz') return Promise.resolve(new Response('{"status":"ok"}'));
    return Promise.resolve(path === '/v1/auth/refresh' ? refreshReply() : new Response('{"items":[]}'));
  }));
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

it.each(['held', 'lost', 'host page'] as const)('nothing but the harmless question is sent until the server is up (%s)', async (asleep) => {
  const { request } = await import('../src/lib/api');
  answers = () => asleep;
  const saved = request('tenant', '/customers', { method: 'POST', body: { name: 'Asha' } });
  await wait(55_000);
  expect(new Set(sent)).toEqual(new Set(['GET /healthz']));
  answers = () => 'up';
  await wait(25_000);
  await saved;
  expect(sent.filter((x) => x !== 'GET /healthz')).toEqual(['POST /v1/customers']);
});

it('requests made at the same time share one question, and a server in use is not asked again', async () => {
  const { tenantApi } = await import('../src/lib/api');
  await Promise.all([tenantApi.get('/a'), tenantApi.get('/b'), tenantApi.get('/c')]);
  await tenantApi.get('/d');
  expect(sent.filter((x) => x === 'GET /healthz')).toHaveLength(1);
  await wait(11 * 60_000);
  await tenantApi.get('/e');
  expect(sent.filter((x) => x === 'GET /healthz')).toHaveLength(2);
});

it('gives up in the end, says that nothing was sent, and the next try starts anew', async () => {
  const { request } = await import('../src/lib/api');
  answers = () => 'lost';
  const failed = request('tenant', '/sales', { method: 'POST', body: {} }).catch((e: unknown) => e);
  await wait(110_000);
  expect(await failed).toMatchObject({ status: 0, code: 'NETWORK' });
  expect(sent.some((x) => x.includes('/sales'))).toBe(false);
  answers = () => 'up';
  await request('tenant', '/sales', { method: 'POST', body: {} });
  expect(sent.at(-1)).toBe('POST /v1/sales');
});

it('a request that waited is not sent as the person who signed in meanwhile', async () => {
  const { request } = await import('../src/lib/api');
  const { useTenant } = await import('../src/lib/session');
  const as = (id: string) => useTenant.setState({ status: 'signed-in', session: { user: { id }, organization: { id: 'o' }, branches: [] } as never });
  as('asha');
  answers = () => 'lost';
  const old = request('tenant', '/expenses', { method: 'POST', body: {} }).catch((e: unknown) => e);
  await wait(5_000);
  as('ravi');
  answers = () => 'up';
  await wait(5_000);
  expect(await old).toMatchObject({ code: 'UNAUTHENTICATED' });
  expect(sent.some((x) => x.includes('/expenses'))).toBe(false);
});

/** The real gate in front of the app, with a small page behind it. */
async function open(path: string) {
  const { Unreachable, Splash, useRestoreSession } = await import('../src/app/restore-session');
  const { ServerNotice } = await import('../src/app/ServerNotice');
  const { GuestApp } = await import('../src/app/GuestApp');
  const { useTenant } = await import('../src/lib/session');
  function Inside() {
    const s = useRestoreSession();
    if (s === 'unknown') return <Splash />;
    if (s === 'unreachable') return <Unreachable onRetry={() => useTenant.setState({ status: 'unknown' })} />;
    return <p>{s === 'signed-in' ? 'The workspace' : 'Signed out'}</p>;
  }
  render(<RouterProvider router={createMemoryRouter([{ path: '/app', element: <><Inside /><ServerNotice /></> }, { path: '*', element: <GuestApp /> }], { initialEntries: [path] })} />);
}

it('a signed-in person waits with an explanation and then comes in, without signing in again', async () => {
  answers = () => 'held';
  await open('/app');
  await wait(3_000);
  expect(screen.queryByText(/The server is starting/)).toBeNull();
  await wait(2_000);
  expect(screen.getByText(/The server is starting.*about a minute/)).toBeTruthy();
  await wait(50_000);
  answers = () => 'up';
  await wait(25_000);
  expect(screen.getByText('The workspace')).toBeTruthy();
  expect(screen.queryByText(/The server is starting/)).toBeNull();
  expect(sent.filter((x) => x.includes('/auth/refresh'))).toHaveLength(1);
});

it('a server that never answers signs nobody out, and "Try again" works', async () => {
  answers = () => 'lost';
  await open('/app');
  await wait(110_000);
  expect(screen.getByRole('heading', { name: 'Cannot reach the server' })).toBeTruthy();
  expect(screen.queryByText('Signed out')).toBeNull();
  answers = () => 'up';
  fireEvent.click(screen.getAllByRole('button', { name: 'Try again' })[0]!);
  await wait(1_000);
  expect(screen.getByText('The workspace')).toBeTruthy();
});

it('the sign-in form shows after five seconds, with the reason why it cannot be sent yet', async () => {
  answers = () => 'held';
  await open('/login');
  await wait(6_000);
  expect(screen.getByRole('heading', { name: 'Sign in' })).toBeTruthy();
  expect(screen.getByText(/The server is starting/)).toBeTruthy();
});

it('the prices on the homepage arrive after the server has started, and a fault is not asked again and again', async () => {
  const { QueryClient } = await import('@tanstack/react-query');
  const { catalogQuery } = await import('../src/home/catalog-query');
  const client = new QueryClient();
  answers = () => 'lost';
  const first = client.fetchQuery({ ...catalogQuery, retry: false }).catch((e: unknown) => e);
  await wait(6_000);
  expect(await first).toBeInstanceOf(Error);
  const before = sent.filter((x) => x.includes('catalog')).length;
  answers = () => (sent.at(-1) === 'GET /healthz' ? 'up' : 'lost');
  await wait(120_000);
  const again = sent.filter((x) => x.includes('catalog')).length - before;
  expect(again).toBeGreaterThan(0);
  expect(again).toBeLessThanOrEqual(2);
});

it('a staff code that got lost on the way is sent again once the server answers, not at once', async () => {
  let lose = true;
  const codes: string[] = [];
  vi.stubGlobal('fetch', vi.fn((url: string, init: RequestInit = {}) => {
    const path = url.replace('/api', '');
    sent.push(`${init.method ?? 'GET'} ${path}`);
    if (path.endsWith('/mfa/verify')) codes.push((JSON.parse(init.body as string) as { code: string }).code);
    if (lose && (path.endsWith('/mfa/verify') || codes.length > 0)) return Promise.reject(new TypeError('Failed to fetch'));
    if (path === '/healthz') return Promise.resolve(new Response('{"status":"ok"}'));
    if (path.endsWith('/auth/login')) return Promise.resolve(new Response('{"mfa":"code","challenge":"c"}'));
    return Promise.resolve(new Response('{"error":{"code":"UNAUTHENTICATED","message":"That code is not right."}}', { status: 401 }));
  }));
  const { PlatformLoginPage } = await import('../src/platform/PlatformLogin');
  render(<RouterProvider router={createMemoryRouter([{ path: '/', element: <PlatformLoginPage /> }])} />);
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'staff@example.com' } });
  fireEvent.change(document.querySelector('input[type=password]')!, { target: { value: 'a-long-password' } });
  fireEvent.submit(document.querySelector('form')!);
  await wait(100);
  fireEvent.change(screen.getByLabelText('6-digit code'), { target: { value: '123456' } });
  fireEvent.submit(document.querySelector('form')!);
  await wait(7_000);
  // The server is still away: only the harmless question is repeated.
  expect(codes).toEqual(['123456']);
  expect(screen.queryByRole('alert')).toBeNull();
  lose = false;
  await wait(5_000);
  expect(codes).toEqual(['123456', '123456']);
  // A clear answer is shown and nothing more is sent.
  expect(screen.getByRole('alert').textContent).toBe('That code is not right.');
});
