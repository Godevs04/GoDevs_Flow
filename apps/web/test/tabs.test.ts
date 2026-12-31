// @vitest-environment jsdom
/** Two tabs send the same cookie. They must renew one after the other, or the server ends the session as stolen. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

/** The server's rule: each cookie works once; a used one ends the session. */
let cookie = 1;
let known = 1;
let ended = false;
let atOnce = 0;
let most = 0;
const renew = async () => {
  const sent = cookie;
  most = Math.max(most, ++atOnce);
  await new Promise((r) => setTimeout(r, 50));
  atOnce--;
  if (ended || sent !== known) { ended = true; return new Response('{"error":{"code":"UNAUTHENTICATED"}}', { status: 401 }); }
  cookie = ++known;
  return new Response(JSON.stringify({ accessToken: `t${known}`, session: {}, user: {} }));
};

/** What the browser gives all its tabs: one holder at a time, the others in order. */
function browserLocks() {
  const held = new Map<string, Promise<unknown>>();
  return {
    request: (name: string, o: { signal: AbortSignal }, fn: () => Promise<unknown>) => new Promise((yes, no) => {
      let over = false;
      o.signal.addEventListener('abort', () => { over = true; no(new DOMException('waited too long', 'AbortError')); });
      const turn = (held.get(name) ?? Promise.resolve()).then(async () => { if (over) return; const run = fn(); run.then(yes, no); await run.catch(() => undefined); });
      held.set(name, turn);
    }),
    hold: (name: string) => { held.set(name, new Promise(() => undefined)); },
  };
}
/** Every tab has its own copy of the program. */
const tab = async () => { vi.resetModules(); return import('../src/lib/api'); };

beforeEach(() => {
  vi.useFakeTimers();
  cookie = known = 1; ended = false; atOnce = most = 0;
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => { const c = new AbortController(); setTimeout(() => c.abort(), ms); return c.signal; });
  vi.stubGlobal('fetch', vi.fn((url: string) => (url.endsWith('/healthz') ? Promise.resolve(new Response('{"status":"ok"}')) : renew())));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); Reflect.deleteProperty(navigator, 'locks'); });
const give = (locks: unknown) => Object.defineProperty(navigator, 'locks', { value: locks, configurable: true });

it.each([2, 10])('%i tabs renew one after the other and all stay signed in', async (n) => {
  give(browserLocks());
  const tabs = [];
  for (let i = 0; i < n; i++) tabs.push(await tab());
  const all = Promise.all(tabs.map((t) => t.refreshOutcome('tenant')));
  await vi.advanceTimersByTimeAsync(5_000);
  expect(await all).toEqual(Array(n).fill('ok'));
  expect({ ended, most }).toEqual({ ended: false, most: 1 });
});

it('a frozen tab holds the others up for the length of one renewal, not for ever', async () => {
  const locks = browserLocks();
  locks.hold('gdf-refresh-tenant');
  give(locks);
  const t = await tab();
  let out: string | undefined;
  void t.refreshOutcome('tenant').then((o) => { out = o; });
  await vi.advanceTimersByTimeAsync(19_000);
  expect(out).toBeUndefined();
  await vi.advanceTimersByTimeAsync(2_000);
  expect(out).toBe('ok');
});

it('the staff website has a turn of its own', async () => {
  const locks = browserLocks();
  locks.hold('gdf-refresh-tenant');
  give(locks);
  const t = await tab();
  const out = t.refreshOutcome('platform');
  await vi.advanceTimersByTimeAsync(1_000);
  expect(await out).toBe('ok');
});

it('a browser without this function renews as before, and a refusal still ends the session', async () => {
  const t = await tab();
  const ok = t.refreshOutcome('tenant');
  await vi.advanceTimersByTimeAsync(1_000);
  expect(await ok).toBe('ok');
  cookie = 1; // a used one, as a thief would send it
  give(browserLocks());
  const no = t.refreshOutcome('tenant');
  await vi.advanceTimersByTimeAsync(1_000);
  expect(await no).toBe('refused');
  expect(t.getAccessToken('tenant')).toBeNull();
});
