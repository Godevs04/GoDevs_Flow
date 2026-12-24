import * as Network from 'expo-network';
import type { Session } from '@/api/types';
import { forgetAnswer } from '@/api/wake';

export const store = (globalThis as unknown as { __store: Map<string, string> }).__store;
export const files = (globalThis as unknown as { __files: Map<string, string> }).__files;

export const session = (over: Partial<Session> = {}, org = 'org-a', user = 'user-1'): Session => ({
  user: { id: user, name: 'Asha Rao', email: 'asha@example.test' }, organization: { id: org, name: `Business ${org}`, slug: org, industry: 'retail', currency: 'INR', status: 'active' },
  subscription: null, grants: ['*'], activeModules: ['core', 'pos', 'catalog', 'inventory', 'crm'], branchAccess: { all: true, branchIds: [] },
  branches: [{ id: 'b1', name: 'Main', code: 'MN', isDefault: true }, { id: 'b2', name: 'North', code: 'NO', isDefault: false }], navigation: [], ...over,
});
export const tokens = (n: number, s = session()) => ({ accessToken: `access-${n}`, refreshToken: `refresh-${n}`, session: s });

export interface Call { path: string; method: string; body: unknown; headers: Record<string, string> }
export const calls: Call[] = [];
type Reply = { status: number; body?: unknown } | 'network' | Promise<{ status: number; body?: unknown }>;
const HEALTHY = { status: 200, body: { status: 'ok' } };

/** Replaces fetch with a scripted server that also records every request. */
export function server(handler: (c: Call) => Reply, health: () => Reply = () => HEALTHY) {
  calls.length = 0;
  globalThis.fetch = jest.fn(async (url: string, init: RequestInit) => {
    // "Are you awake?" is not one of the requests the tests count.
    const asked = String(url).endsWith('/api/healthz');
    const c: Call = { path: asked ? '/healthz' : String(url).split('/api/v1')[1]!, method: init.method ?? 'GET', body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body ?? undefined, headers: init.headers as Record<string, string> };
    if (!asked) calls.push(c);
    const reply = asked ? health() : handler(c);
    const aborted = new Promise<never>((_, no) => init.signal?.addEventListener('abort', () => no(new Error('aborted'))));
    const r = await Promise.race([reply, aborted]);
    if (r === 'network') throw new TypeError('Network request failed');
    return { ok: r.status < 400, status: r.status, json: async () => r.body, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer } as unknown as Response;
  }) as never;
}
export const fail = (status: number, code: string, message = code, details?: unknown) => ({ status, body: { error: { code, message, details, requestId: 'req-1' } } });
export const offline = (on: boolean) => (Network.getNetworkStateAsync as jest.Mock).mockResolvedValue({ isConnected: !on });
/** As if the app had just been opened and nobody had used the server for a while. */
export const quiet = forgetAnswer;
