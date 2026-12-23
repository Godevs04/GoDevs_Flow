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

/**
 * Where the API is. Empty means the same address as the page (local development, the Nginx image). Set VITE_API_ORIGIN at
 * build time when it has its own address, e.g. https://api.godevsflow.in. Both must share one registrable domain:
 * the refresh cookie is SameSite=Strict.
 */
export const API_ORIGIN = (import.meta.env.VITE_API_ORIGIN ?? '').replace(/\/+$/, '');

type Realm = 'tenant' | 'platform';

interface RealmState {
  token: string | null;
  refreshing: Promise<boolean> | null;
  onSession?: (payload: unknown) => void;
  onSignedOut?: () => void;
}

const realms: Record<Realm, RealmState> = {
  tenant: { token: null, refreshing: null },
  platform: { token: null, refreshing: null },
};

const PREFIX: Record<Realm, string> = { tenant: `${API_ORIGIN}/api/v1`, platform: `${API_ORIGIN}/api/v1/platform` };

export function configureRealm(realm: Realm, hooks: Pick<RealmState, 'onSession' | 'onSignedOut'>) {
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

/** Single-flight refresh: concurrent 401s share one refresh request. */
export function refresh(realm: Realm): Promise<boolean> {
  const s = realms[realm];
  s.refreshing ??= (async () => {
    try {
      const res = await fetch(`${PREFIX[realm]}/auth/refresh`, { method: 'POST', credentials: 'include', headers: { 'x-gdf-client': 'web' } });
      if (!res.ok) {
        s.token = null;
        return false;
      }
      const body = await res.json();
      s.token = body.accessToken;
      s.onSession?.(realm === 'tenant' ? body.session : body.user);
      return true;
    } catch {
      return false;
    } finally {
      queueMicrotask(() => (s.refreshing = null));
    }
  })();
  return s.refreshing;
}

export async function request<T>(realm: Realm, path: string, init: { method?: string; body?: unknown; query?: Record<string, string | number | undefined>; headers?: Record<string, string> } = {}): Promise<T> {
  const s = realms[realm];
  const qs = init.query
    ? `?${new URLSearchParams(Object.entries(init.query).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)]))}`
    : '';
  const exec = () =>
    fetch(`${PREFIX[realm]}${path}${qs}`, {
      method: init.method ?? 'GET',
      credentials: 'include',
      headers: {
        ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(s.token ? { authorization: `Bearer ${s.token}` } : {}),
        'x-gdf-client': 'web',
        ...init.headers,
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });

  let res: Response;
  try {
    res = await exec();
  } catch {
    throw new ApiError(0, 'NETWORK', 'Cannot reach the server. Check your connection and try again.');
  }
  if (res.status === 401 && !path.startsWith('/auth/')) {
    if (await refresh(realm)) res = await exec();
    else {
      s.onSignedOut?.();
      throw await parseError(res);
    }
  }
  if (!res.ok) throw await parseError(res);
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

export const tenantApi = {
  get: <T,>(path: string, query?: Record<string, string | number | undefined>) => request<T>('tenant', path, { query }),
  post: <T,>(path: string, body?: unknown, headers?: Record<string, string>) => request<T>('tenant', path, { method: 'POST', body: body ?? {}, headers }),
  patch: <T,>(path: string, body: unknown) => request<T>('tenant', path, { method: 'PATCH', body }),
  put: <T,>(path: string, body: unknown) => request<T>('tenant', path, { method: 'PUT', body }),
  del: <T,>(path: string) => request<T>('tenant', path, { method: 'DELETE' }),
};

export const platformApi = {
  get: <T,>(path: string, query?: Record<string, string | number | undefined>) => request<T>('platform', path, { query }),
  post: <T,>(path: string, body?: unknown) => request<T>('platform', path, { method: 'POST', body: body ?? {} }),
  patch: <T,>(path: string, body: unknown) => request<T>('platform', path, { method: 'PATCH', body }),
  put: <T,>(path: string, body: unknown) => request<T>('platform', path, { method: 'PUT', body }),
};
