import { API_ORIGIN } from './origin';
import { answered, awake } from './wake';

export { API_ORIGIN };

/**
 * HTTP client. Access tokens live in memory only; the refresh token is an httpOnly cookie
 * the browser sends to the refresh endpoint. Each realm (tenant / platform) is independent.
 */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: { fields?: Record<string, string>; permission?: string; [k: string]: unknown },
    readonly requestId?: string,
  ) {
    super(message);
  }
}

export type Realm = 'tenant' | 'platform';

/** `unreachable`: no answer, so nothing is known about the session. Only `refused` means it has ended. */
export type RefreshOutcome = 'ok' | 'refused' | 'unreachable';

interface RealmState {
  token: string | null;
  refreshing: Promise<RefreshOutcome> | null;
  onSession?: (payload: unknown) => void;
  onSignedOut?: () => void;
  /** Who is signed in, so a request started by one person is never repeated as another. */
  identity?: () => string | null;
}

const realms: Record<Realm, RealmState> = {
  tenant: { token: null, refreshing: null },
  platform: { token: null, refreshing: null },
};

const PREFIX: Record<Realm, string> = { tenant: `${API_ORIGIN}/api/v1`, platform: `${API_ORIGIN}/api/v1/platform` };

export function configureRealm(realm: Realm, hooks: Pick<RealmState, 'onSession' | 'onSignedOut' | 'identity'>) {
  Object.assign(realms[realm], hooks);
}

export function setToken(realm: Realm, token: string | null) {
  realms[realm].token = token;
}

/** Current in-memory access token, for non-JSON downloads (CSV, binary) that must carry the same auth. */
export function getAccessToken(realm: Realm) {
  return realms[realm].token;
}

/** Access token for Socket.IO handshakes; refreshes first if missing. */
export async function ensureAccessToken(realm: Realm): Promise<string | null> {
  if (!realms[realm].token) await refresh(realm);
  return realms[realm].token;
}

async function parseError(res: Response): Promise<ApiError> {
  let body: { error?: { code?: string; message?: string; details?: ApiError['details']; requestId?: string } } = {};
  try {
    body = await res.json();
  } catch {
    /* non-JSON error */
  }
  const e = body.error ?? {};
  return new ApiError(res.status, e.code ?? 'NETWORK', e.message ?? `Request failed (${res.status})`, e.details, e.requestId);
}

export const refresh = async (realm: Realm) => (await refreshOutcome(realm)) === 'ok';

/** A server that takes the connection and never answers must not keep a page waiting for ever. */
const REFRESH_TIMEOUT_MS = 20_000;

/**
 * All tabs of the website send the same cookie, and the server takes a cookie that comes a second time for a stolen one and ends the
 * session. So one tab renews at a time; the next one waits and then sends the cookie the first has just received.
 *
 * A tab the browser has frozen could hold its turn for ever, so nobody waits longer than a renewal may take. A browser without this
 * function goes on without a turn, as before.
 */
async function inTurn<T>(realm: Realm, renew: () => Promise<T>): Promise<T> {
  // Not there in old browsers, nor on an address without https.
  const locks = (navigator as { locks?: LockManager }).locks;
  if (!locks) return renew();
  let mine = false;
  try {
    // The limit is for waiting only: once it is this tab's turn, it no longer counts.
    return await locks.request(`gdf-refresh-${realm}`, { signal: AbortSignal.timeout(REFRESH_TIMEOUT_MS) }, () => {
      mine = true;
      return renew();
    });
  } catch (e) {
    if (mine) throw e;
    return renew();
  }
}

/** Changes with every new refresh cookie, which a page cannot see itself. Empty if the server does not send it. */
const RENEWED: Record<Realm, string> = { tenant: 'gdf_rn', platform: 'gdf_prn' };
const renewedMark = (realm: Realm) => document.cookie.split('; ').find((c) => c.startsWith(`${RENEWED[realm]}=`))?.slice(RENEWED[realm].length + 1) ?? '';

const noteKey = (realm: Realm) => `gdf-renewing-${realm}`;
const readNote = (realm: Realm) => {
  try {
    return localStorage.getItem(noteKey(realm));
  } catch {
    return null;
  }
};
const writeNote = (realm: Realm, note: string | null) => {
  try {
    if (note === null) localStorage.removeItem(noteKey(realm));
    else localStorage.setItem(noteKey(realm), note);
  } catch {
    /* storage is switched off: as before */
  }
};

let leaving = false;
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => (leaving = true));
  window.addEventListener('pageshow', () => (leaving = false));
}

/**
 * A page that is left gives its turn back at once, while the browser still finishes its renewal. The next page would then send the used
 * cookie. So each renewal leaves a note with the mark it started from, and the next one waits until that mark has changed.
 *
 * It waits no longer than a renewal may take. Without a mark there is nothing to wait for, and it goes on as before.
 */
async function afterTheOneBefore(realm: Realm, renew: () => Promise<Response>): Promise<Response> {
  for (;;) {
    const [mark, at] = (readNote(realm) ?? '').split(' ');
    const age = Date.now() - Number(at);
    if (!mark || mark !== renewedMark(realm) || !(age >= 0 && age < REFRESH_TIMEOUT_MS)) break;
    await new Promise((r) => setTimeout(r, 50));
  }
  const note = `${renewedMark(realm)} ${Date.now()}`;
  writeNote(realm, note);
  try {
    return await renew();
  } finally {
    // Broken off because the page is being left: the note is for the next page.
    if (!leaving && readNote(realm) === note) writeNote(realm, null);
  }
}

/** Single-flight refresh: concurrent 401s share one refresh request, and the tabs of a browser take turns. */
export function refreshOutcome(realm: Realm): Promise<RefreshOutcome> {
  const s = realms[realm];
  s.refreshing ??= (async () => {
    try {
      // Never given up half-way: see wake.ts.
      if (!(await awake())) return 'unreachable';
      // `keepalive`: the browser finishes this even when the page is left or reloaded meanwhile, and keeps the new cookie. Otherwise the
      // next page would come with the used one, which the server takes for a stolen token.
      const res = await inTurn(realm, () => afterTheOneBefore(realm, () => fetch(`${PREFIX[realm]}/auth/refresh`, { method: 'POST', keepalive: true, credentials: 'include', headers: { 'x-gdf-client': 'web' }, signal: AbortSignal.timeout(REFRESH_TIMEOUT_MS) })));
      if (!res.ok) {
        if (res.status !== 401 && res.status !== 403) return 'unreachable';
        s.token = null;
        return 'refused';
      }
      const body = await res.json();
      answered();
      s.token = body.accessToken;
      s.onSession?.(realm === 'tenant' ? body.session : body.user);
      return 'ok';
    } catch {
      return 'unreachable';
    } finally {
      queueMicrotask(() => (s.refreshing = null));
    }
  })();
  return s.refreshing;
}

export async function request<T>(realm: Realm, path: string, init: { method?: string; body?: unknown; /** A file as it is, in place of `body`. */ text?: string; query?: Record<string, string | number | undefined>; headers?: Record<string, string>; timeoutMs?: number } = {}): Promise<T> {
  const s = realms[realm];
  const qs = init.query
    ? `?${new URLSearchParams(Object.entries(init.query).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)]))}`
    : '';
  const offline = () => new ApiError(0, 'NETWORK', 'Cannot reach the server. Check your connection and try again.');
  const exec = () =>
    fetch(`${PREFIX[realm]}${path}${qs}`, {
      method: init.method ?? 'GET',
      credentials: 'include',
      headers: {
        ...(init.text !== undefined ? { 'content-type': 'text/plain' } : init.body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(s.token ? { authorization: `Bearer ${s.token}` } : {}),
        'x-gdf-client': 'web',
        ...init.headers,
      },
      body: init.text ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined),
      signal: init.timeoutMs ? AbortSignal.timeout(init.timeoutMs) : undefined,
    }).catch(() => {
      throw offline();
    });

  const startedBy = s.identity?.() ?? null;
  const someoneElse = () => startedBy !== null && s.identity?.() !== startedBy;
  const changed = () => new ApiError(401, 'UNAUTHENTICATED', 'Someone else has signed in on this browser. Sign in again to continue.');
  // Nothing has been sent yet when this fails.
  if (!(await awake())) throw offline();
  if (someoneElse()) throw changed();
  let res = await exec();
  if (res.status === 401 && !path.startsWith('/auth/')) {
    const outcome = await refreshOutcome(realm);
    if (outcome === 'unreachable') throw offline();
    if (outcome === 'ok') {
      // Another tab may have signed in as someone else: their session must not carry out this person's request.
      if (someoneElse()) throw changed();
      res = await exec();
    } else {
      s.onSignedOut?.();
      throw await parseError(res);
    }
  }
  if (!res.ok) throw await parseError(res);
  answered();
  if (res.status === 204) return undefined as T;
  // Cut off, or a page of the host instead of the API's answer.
  return (await res.json().catch(() => { throw offline(); })) as T;
}

export const tenantApi = {
  get: <T,>(path: string, query?: Record<string, string | number | undefined>) => request<T>('tenant', path, { query }),
  post: <T,>(path: string, body?: unknown, headers?: Record<string, string>) => request<T>('tenant', path, { method: 'POST', body: body ?? {}, headers }),
  postText: <T,>(path: string, text: string) => request<T>('tenant', path, { method: 'POST', text }),
  patch: <T,>(path: string, body: unknown) => request<T>('tenant', path, { method: 'PATCH', body }),
  put: <T,>(path: string, body: unknown) => request<T>('tenant', path, { method: 'PUT', body }),
  del: <T,>(path: string) => request<T>('tenant', path, { method: 'DELETE' }),
};

/** No clear answer came back, so the server may or may not have carried the request out. */
export const isUncertain = (e: unknown) => e instanceof ApiError && (e.status === 0 || e.status >= 500);

const onceKeys = new Map<string, string>();
export const forgetOnceKeys = () => onceKeys.clear();

/**
 * A create that the server carries out once. After a lost reply, sending the same details again (even from a
 * reopened form) reuses the key, so the server returns the record it already saved. Changed details, or the
 * same details after a clear answer, are a new request.
 */
export async function postOnce<T>(path: string, body: unknown, realm: Realm = 'tenant'): Promise<T> {
  const id = JSON.stringify([realm, path, body]);
  const key = onceKeys.get(id) ?? newKey();
  onceKeys.set(id, key);
  try {
    const out = await request<T>(realm, path, { method: 'POST', body, headers: { 'idempotency-key': key } });
    onceKeys.delete(id);
    return out;
  } catch (e) {
    if (e instanceof ApiError && isUncertain(e)) {
      throw new ApiError(e.status, e.code, 'No reply from the server, so this may already be saved. You can safely send it again as it is. If you change anything, check the list first.', e.details, e.requestId);
    }
    onceKeys.delete(id);
    throw e;
  }
}
export const newKey = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

export const platformApi = {
  get: <T,>(path: string, query?: Record<string, string | number | undefined>) => request<T>('platform', path, { query }),
  post: <T,>(path: string, body?: unknown) => request<T>('platform', path, { method: 'POST', body: body ?? {} }),
  patch: <T,>(path: string, body: unknown) => request<T>('platform', path, { method: 'PATCH', body }),
  put: <T,>(path: string, body: unknown) => request<T>('platform', path, { method: 'PUT', body }),
};
