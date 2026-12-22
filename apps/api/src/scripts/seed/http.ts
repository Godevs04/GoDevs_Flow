import { once } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createApp } from '../../app';
import { setClock } from './clock';

let server: Server | null = null;
let base = '';

export async function startApi() {
  server = createApp().listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
}

export async function stopApi() {
  if (server) await new Promise<void>((r) => server!.close(() => r()));
  server = null;
}

export class SeedHttpError extends Error {
  constructor(readonly status: number, readonly body: { error?: { code?: string; message?: string; details?: unknown } }, readonly path: string) {
    super(`${path} → ${status} ${body?.error?.code ?? ''}: ${body?.error?.message ?? JSON.stringify(body)}${body?.error?.details ? ` ${JSON.stringify(body.error.details)}` : ''}`);
  }
  get code() {
    return this.body?.error?.code;
  }
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export class Api {
  constructor(public token: string, readonly email: string, private readonly password?: string) {}
  /**
   * A token lives 15 minutes of real time. Seeding one business over a slow link (a cloud database) can take
   * longer, so an expired session signs in again and the request is retried once. A 401 is returned before
   * the handler runs, so the retried request has not been applied.
   */
  async relogin() {
    if (!this.password) return false;
    this.token = (await login(this.email, this.password, new Date())).token;
    return true;
  }
  async req<T = any>(method: string, path: string, body?: unknown, retried = false): Promise<T> {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { authorization: `Bearer ${this.token}`, 'x-gdf-client': 'web', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    const json = text ? JSON.parse(text) : undefined;
    if (res.status === 401 && !retried && (await this.relogin())) return this.req<T>(method, path, body, true);
    if (!res.ok) throw new SeedHttpError(res.status, json, `${method} ${path}`);
    return json as T;
  }
  get<T = any>(path: string) {
    return this.req<T>('GET', path);
  }
  post<T = any>(path: string, body: unknown = {}) {
    return this.req<T>('POST', path, body);
  }
  put<T = any>(path: string, body: unknown) {
    return this.req<T>('PUT', path, body);
  }
  patch<T = any>(path: string, body: unknown) {
    return this.req<T>('PATCH', path, body);
  }
}

/** Signs in at real time (so the session and token are valid now), then restores the seed clock. */
export async function login(email: string, password: string, restore: Date | null): Promise<Api> {
  setClock(null);
  const res = await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-gdf-client': 'web' }, body: JSON.stringify({ email, password }) });
  const json = await res.json();
  setClock(restore);
  if (!res.ok) throw new Error(`login ${email} failed: ${JSON.stringify(json)}`);
  return new Api(json.accessToken, email, password);
}

/** Raw-body upload (documents) as `api`: file name in a header, metadata in the query string. */
export async function postRaw<T = any>(api: Api, path: string, data: Uint8Array, mime: string, fileName: string, retried = false): Promise<T> {
  const res = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${api.token}`, 'x-gdf-client': 'web', 'content-type': mime, 'x-file-name': encodeURIComponent(fileName) },
    body: data as Uint8Array<ArrayBuffer>,
  });
  const text = await res.text();
  const json = text ? JSON.parse(text) : undefined;
  if (res.status === 401 && !retried && (await api.relogin())) return postRaw<T>(api, path, data, mime, fileName, true);
  if (!res.ok) throw new SeedHttpError(res.status, json, `POST ${path}`);
  return json as T;
}
