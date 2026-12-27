/**
 * HTTP client for the GoDevsFlow API.
 *
 * - The access token lives in memory only. The refresh token is handed to `vault` (secure storage).
 * - Refresh is single-flight: the server treats a reused refresh token as theft and ends the session.
 * - Every sign-in or sign-out starts a new "epoch". Replies that belong to an earlier one are dropped, so
 *   data of the previous organisation can never land in the next one.
 * - After a quiet time nothing is sent before the server has answered a harmless question (wake.ts).
 * - Nothing here repeats a write. A write that gets no reply is reported as `uncertain`.
 */
import { API_BASE } from '@/lib/env';
import type { Session } from './types';
import { answered, awake, isOffline } from './wake';

export type ErrorDetails = { fields?: Record<string, string>; organizations?: { name: string; slug: string }[]; [k: string]: unknown };

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: ErrorDetails,
    readonly requestId?: string,
    /** The request may have been carried out even though no usable reply arrived. */
    readonly uncertain = false,
  ) {
    super(message);
  }
}

export interface Vault {
  read(): Promise<string | null>;
  write(token: string): Promise<void>;
  clear(): Promise<void>;
}

export type RefreshResult = 'ok' | 'rejected' | 'unreachable';
type TokenReply = { accessToken: string; refreshToken: string; session: Session };

interface Hooks {
  vault: Vault;
  onSession: (s: Session) => void;
  /** The server ended the session; `reason` is safe to show. */
  onRejected: (reason: ApiError) => void;
  /** The plan no longer includes the phone app. The sign-in itself stays good. */
  onAppClosed: () => void;
}

let hooks: Hooks | null = null;
let accessToken: string | null = null;
let epoch = 0;
let inFlight = new AbortController();
let refreshing: Promise<RefreshResult> | null = null;

export const configureClient = (h: Hooks) => {
  hooks = h;
};

/** Forgets the access token, cancels open requests and drops any late replies. */
export function newEpoch() {
  epoch++;
  accessToken = null;
  refreshing = null;
  inFlight.abort();
  inFlight = new AbortController();
}

const READ_TIMEOUT = 20_000;
/** Longer than the server's own 30 s limit, so a slow save normally ends with a real answer. */
const WRITE_TIMEOUT = 40_000;

const cancelled = () => new ApiError(0, 'CANCELLED', 'Request cancelled');

async function parseError(res: Response, write: boolean): Promise<ApiError> {
  let e: { code?: string; message?: string; details?: ErrorDetails; requestId?: string } = {};
  try {
    e = ((await res.json()) as { error?: typeof e }).error ?? {};
  } catch {
    /* not JSON, for example a proxy's error page */
  }
  const down = res.status >= 500;
  return new ApiError(
    res.status, e.code ?? (down ? 'UNAVAILABLE' : 'UNKNOWN'),
    e.message ?? (down ? 'The server is not available right now. Try again in a moment.' : `Request failed (${res.status})`),
    e.details, e.requestId, write && down,
  );
}

/** A file as the request body. */
export interface Upload { bytes: Uint8Array; type: string; name: string }
type Init = { method?: string; body?: unknown; file?: Upload; headers?: Record<string, string>; signal?: AbortSignal; auth?: boolean; /** Survives sign-out. */ detached?: boolean; /** The reply is a file. */ bytes?: boolean };

async function send(path: string, init: Init): Promise<Response> {
  const method = init.method ?? 'GET';
  const write = method !== 'GET';
  // Taken before any waiting: a request must not go out for the person who signs in meanwhile.
  const session = init.detached ? new AbortController().signal : inFlight.signal;
  if (await isOffline()) throw new ApiError(0, 'OFFLINE', 'You are offline. Nothing was sent.');
  if (!(await awake())) throw new ApiError(0, 'NETWORK', 'The server does not answer. Nothing was sent. Try again in a moment.');
  if (session.aborted || init.signal?.aborted) throw cancelled();
  const ctl = new AbortController();
  const abort = () => ctl.abort();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctl.abort();
  }, write ? WRITE_TIMEOUT : READ_TIMEOUT);
  init.signal?.addEventListener('abort', abort);
  session.addEventListener('abort', abort);
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      method,
      // The app holds its own token; never mix in cookies the platform may have stored.
      credentials: 'omit',
      signal: ctl.signal,
      headers: {
        accept: 'application/json',
        'x-gdf-client': 'mobile',
        ...(init.file ? { 'content-type': init.file.type, 'x-file-name': encodeURIComponent(init.file.name) } : init.body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(init.auth !== false && accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
        ...init.headers,
      },
      body: init.file ? (init.file.bytes as unknown as BodyInit) : init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
    if (res.status < 500) answered();
    return res;
  } catch {
    if (timedOut) throw new ApiError(0, 'TIMEOUT', 'The server took too long to answer.', undefined, undefined, write);
    if (ctl.signal.aborted) throw cancelled();
    throw new ApiError(0, 'NETWORK', 'Cannot reach the server. Check your connection.', undefined, undefined, write);
  } finally {
    clearTimeout(timer);
    init.signal?.removeEventListener('abort', abort);
    session.removeEventListener('abort', abort);
  }
}

async function accept(reply: TokenReply) {
  // Save the new token before using the session: the old one is already spent on the server.
  await hooks!.vault.write(reply.refreshToken);
  accessToken = reply.accessToken;
  hooks!.onSession(reply.session);
}

/** Exchanges the stored refresh token. Concurrent callers share one request. */
export function refresh(): Promise<RefreshResult> {
  if (refreshing) return refreshing;
  const mine = epoch;
  const run = (async (): Promise<RefreshResult> => {
    const token = await hooks!.vault.read();
    if (!token) return 'rejected';
    try {
      const res = await send('/auth/refresh', { method: 'POST', body: { refreshToken: token }, auth: false });
      if (mine !== epoch) return 'unreachable';
      if (res.ok) {
        await accept((await res.json()) as TokenReply);
        return 'ok';
      }
      const err = await parseError(res, false);
      // Rate limits and server faults say nothing about the session: keep it.
      if (res.status === 429 || res.status >= 500) return 'unreachable';
      await hooks!.vault.clear();
      if (mine === epoch) hooks!.onRejected(err);
      return 'rejected';
    } catch {
      return 'unreachable';
    }
  })();
  refreshing = run;
  void run.finally(() => {
    if (refreshing === run) refreshing = null;
  });
  return run;
}

export async function request<T>(path: string, init: Init = {}): Promise<T> {
  const mine = epoch;
  const write = (init.method ?? 'GET') !== 'GET';
  let res = await send(path, init);
  if (mine !== epoch) throw cancelled();
  if (res.status === 401 && init.auth !== false) {
    // A 401 is refused before any work is done, so repeating the request once is safe, even for a write.
    const r = await refresh();
    if (mine !== epoch) throw cancelled();
    if (r === 'unreachable') throw new ApiError(0, 'NETWORK', 'Cannot reach the server. Check your connection.');
    if (r === 'rejected') throw await parseError(res, false);
    res = await send(path, init);
    if (mine !== epoch) throw cancelled();
  }
  if (!res.ok) {
    const err = await parseError(res, write);
    if (err.code === 'PLAN_REQUIRED' && err.details?.feature === 'mobile.access' && mine === epoch) hooks?.onAppClosed();
    throw err;
  }
  if (res.status === 204) return undefined as T;
  let body: T;
  try {
    body = (init.bytes ? new Uint8Array(await res.arrayBuffer()) : await res.json()) as T;
  } catch {
    throw new ApiError(res.status, 'NETWORK', 'The reply was cut off.', undefined, undefined, write);
  }
  if (mine !== epoch) throw cancelled();
  return body;
}

export async function signIn(input: { email: string; password: string; organizationSlug?: string }) {
  newEpoch();
  const reply = await request<TokenReply>('/auth/login', { method: 'POST', body: input, auth: false });
  await accept(reply);
}

/** Ends the session on the server. Best effort: the phone forgets its tokens either way. */
export async function revoke(refreshToken: string) {
  await send('/auth/logout', { method: 'POST', body: { refreshToken }, auth: false, detached: true }).catch(() => undefined);
}

export async function realtimeToken() {
  if (!accessToken) await refresh();
  return accessToken;
}

export type Query = Record<string, string | number | boolean | undefined | null>;
export function withQuery(path: string, q?: Query) {
  const parts = Object.entries(q ?? {}).filter(([, v]) => v !== undefined && v !== null && v !== '');
  return parts.length ? `${path}?${parts.map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&')}` : path;
}

export const api = {
  get: <T>(path: string, q?: Query, signal?: AbortSignal) => request<T>(withQuery(path, q), { signal }),
  post: <T>(path: string, body: unknown = {}, headers?: Record<string, string>) => request<T>(path, { method: 'POST', body, headers }),
  patch: <T>(path: string, body: unknown) => request<T>(path, { method: 'PATCH', body }),
  put: <T>(path: string, body: unknown) => request<T>(path, { method: 'PUT', body }),
  del: (path: string) => request<undefined>(path, { method: 'DELETE' }),
  download: (path: string) => request<Uint8Array>(path, { bytes: true }),
  upload: <T>(method: 'PUT' | 'POST', path: string, file: Upload, q?: Query) => request<T>(withQuery(path, q), { method, file }),
};
