import { describe, expect, it } from 'vitest';
import { config, envSchema } from '../src/config';
import { api, useDatabase } from './helpers';

useDatabase();

/** The website (Vercel) and the API (its own server) have different addresses, so the browser asks before it sends. */
describe('requests from the website on another address', () => {
  const preflight = (origin: string) => api().options('/api/v1/documents').set({ origin, 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization,content-type,x-gdf-client,x-file-name' });

  it('lets the configured website sign in, upload with a file name and read download names', async () => {
    const origin = config.corsOrigins[0]!;
    const r = await preflight(origin);
    expect(r.status).toBe(204);
    expect(r.headers['access-control-allow-origin']).toBe(origin);
    expect(r.headers['access-control-allow-credentials']).toBe('true');
    for (const h of ['authorization', 'x-gdf-client', 'x-file-name', 'idempotency-key']) expect(r.headers['access-control-allow-headers']).toContain(h);
    const get = await api().get('/healthz').set({ origin });
    expect(get.headers['access-control-expose-headers']).toContain('content-disposition');
  });

  it('gives no other website permission', async () => {
    expect((await preflight('https://godevsflow.com.evil.example')).headers['access-control-allow-origin']).toBeUndefined();
  });

  it('tells hosts in between to keep nothing, and answers "are you awake?" to anybody without a sign-in', async () => {
    const awake = await api().get('/api/healthz');
    expect([awake.status, awake.body, awake.headers['cache-control']]).toEqual([200, { status: 'ok' }, 'no-store']);
    expect((await api().get('/api/v1/products')).headers['cache-control']).toBe('private, no-cache');
    expect((await api().get('/api/v1/public/catalog')).headers['cache-control']).toBe('public, max-age=300');
  });

  it('starts only with plain addresses, never with a wildcard', () => {
    const ok = (CORS_ORIGINS: string) => envSchema.safeParse({ CORS_ORIGINS }).success;
    expect(envSchema.parse({ CORS_ORIGINS: 'https://godevsflow.com, http://localhost:5173' }).CORS_ORIGINS).toEqual(['https://godevsflow.com', 'http://localhost:5173']);
    for (const bad of ['*', 'https://*.godevsflow.com', 'https://godevsflow.com/', 'godevsflow.com', 'https://godevsflow.com,*', ',']) expect(ok(bad), bad).toBe(false);
  });
});
