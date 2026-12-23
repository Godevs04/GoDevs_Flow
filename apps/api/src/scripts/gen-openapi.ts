/**
 * Generates the OpenAPI 3.1 description of the API (openapi.json) that the Swagger UI at /api/docs serves.
 *
 *   pnpm --filter @godevsflow/api docs:openapi           write openapi.json
 *   pnpm --filter @godevsflow/api docs:openapi --check   fail if openapi.json is out of date (CI)
 *
 * Nothing is maintained by hand. The app is loaded without a database and every route is read from the
 * Express router: its path, method, the permission its guard requires and whether it needs a tenant or a
 * platform session. Request bodies and query strings come from the Zod schema each handler validates with:
 * the handler is called once with a marker body, and `parse()` reports the schema it was given and stops
 * the handler there (see setSchemaProbe in lib/http.ts). A handler that reads the database before it
 * validates cannot be probed without one; those routes are listed without a body schema.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { z } from 'zod';

type Fn = ((...args: unknown[]) => unknown) & { guardInfo?: { permissions?: string[]; anyOf?: boolean; platformRoles?: string[]; ownerOnly?: boolean } };
interface Layer { handle: Fn & { stack?: Layer[] }; route?: Route; rawPath?: string }
interface Route { path: string; methods: Record<string, boolean>; stack: Layer[]; module?: string }

const OUT = fileURLToPath(new URL('../../openapi.json', import.meta.url));
const check = process.argv.includes('--check');

// ---- 1. Record the module folder each route is declared in, before the app is built. ----
// The prototype that owns route() (each router function sits a level or two below it).
let proto = Object.getPrototypeOf(express.Router()) as { route: (path: string) => Route };
while (!Object.prototype.hasOwnProperty.call(proto, 'route')) proto = Object.getPrototypeOf(proto) as typeof proto;
const origRoute = proto.route;
proto.route = function (this: unknown, path: string) {
  const route = origRoute.call(this, path);
  route.module = /src[/\\]modules[/\\]([^/\\]+)[/\\]/.exec(new Error().stack ?? '')?.[1];
  return route;
};

// No database: point the client at a closed local port so any query a handler runs before validating fails at once.
process.env.DATABASE_URL = 'postgresql://openapi-probe@127.0.0.1:1/none';
process.env.LOG_LEVEL = 'silent';

const { createApp } = await import('../app');
const { authenticate, authenticatePlatform } = await import('../middleware/auth');
const { setSchemaProbe } = await import('../lib/http');

// ---- 2. Walk the router tree. ----
type Auth = 'public' | 'tenant' | 'platform';
interface Op { method: string; path: string; params: string[]; module: string; auth: Auth; guard?: Fn['guardInfo']; handlers: Fn[] }
const ops: Op[] = [];
const app = createApp() as unknown as { router: { stack: Layer[] } };

function walk(stack: Layer[], prefix: string, inherited: Auth) {
  let auth = inherited;
  for (const layer of stack) {
    if (layer.handle === (authenticate as unknown)) { auth = 'tenant'; continue; }
    if (layer.handle === (authenticatePlatform as unknown)) { auth = 'platform'; continue; }
    if (layer.route) {
      const r = layer.route;
      let routeAuth = auth;
      if (r.stack.some((l) => l.handle === (authenticate as unknown))) routeAuth = 'tenant';
      if (r.stack.some((l) => l.handle === (authenticatePlatform as unknown))) routeAuth = 'platform';
      const guard = r.stack.find((l) => l.handle.guardInfo)?.handle.guardInfo;
      const handlers = r.stack.map((l) => l.handle).filter((h) => !h.guardInfo && h !== (authenticate as unknown) && h !== (authenticatePlatform as unknown));
      // Multi-path routes (e.g. the /api/v1/docs redirect) are aliases, not API operations.
      if (typeof r.path !== 'string') continue;
      const full = (prefix + r.path).replace(/\/+/g, '/');
      for (const m of Object.keys(r.methods).filter((k) => r.methods[k] && k !== '_all')) {
        ops.push({ method: m, path: full, params: [...full.matchAll(/:(\w+)/g)].map((x) => x[1]!), module: r.module ?? full.split('/')[3] ?? 'api', auth: routeAuth, guard, handlers });
      }
    } else if (layer.handle.stack) {
      walk(layer.handle.stack, prefix + (layer.rawPath && layer.rawPath !== '/' ? layer.rawPath : ''), auth);
    }
  }
}
walk(app.router.stack, '', 'public');
const apiOps = ops.filter((o) => o.path.startsWith('/api/v1/'));

// ---- 3. Probe each handler for the schema it validates with. ----
const CAPTURED = Symbol('captured');
const silentLog = new Proxy({}, { get: () => () => undefined });
const OID = '00000000-0000-7000-8000-000000000001';
async function probe(op: Op) {
  const BODY = {}, QUERY = {};
  const found: { body?: z.ZodType; query?: z.ZodType; partial?: boolean } = {};
  setSchemaProbe((schema, input, partial) => {
    if (input === BODY && !found.body) { found.body = schema; found.partial = partial; throw CAPTURED; }
    if (input === QUERY && !found.query) found.query = schema;
  });
  const probeId = OID;
  const req = {
    method: op.method.toUpperCase(), path: op.path, url: op.path, originalUrl: op.path, body: BODY, query: QUERY,
    params: Object.fromEntries(op.params.map((p) => [p, OID])), headers: {}, cookies: {}, signedCookies: {},
    app: { get: () => undefined }, get: () => undefined, header: () => undefined, ip: '127.0.0.1', id: 'openapi-probe', log: silentLog,
    auth: { userId: probeId, userName: 'probe', email: 'probe@example.invalid', organizationId: probeId, organizationName: 'probe', roleIds: [], standing: 'active', entitledModules: [], grants: ['*'], activeModules: [], branchAccess: { all: true, branchIds: [] } },
    platform: { userId: probeId, name: 'probe', email: 'probe@example.invalid', role: 'super_admin' },
  };
  const res: unknown = new Proxy({}, { get: (_t, k) => (k === 'headersSent' ? false : k === 'locals' ? {} : () => res) });
  const run = async () => {
    for (const h of op.handlers) {
      let advanced = false;
      await h(req, res, () => { advanced = true; });
      if (!advanced) return;
    }
  };
  // A referenced timer: with no database connected nothing else keeps the process alive while a handler waits.
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([run().catch(() => undefined), new Promise((r) => { timer = setTimeout(r, 1500); })]);
  clearTimeout(timer);
  setSchemaProbe(null);
  return found;
}

const jsonSchema = (s: z.ZodType) => {
  try {
    const out = z.toJSONSchema(s, { io: 'input', unrepresentable: 'any', reused: 'inline' }) as Record<string, unknown>;
    delete out.$schema;
    return out;
  } catch {
    return {};
  }
};

// ---- 4. Assemble the document. ----
const ERROR = { $ref: '#/components/responses/Error' };
const paths: Record<string, Record<string, unknown>> = {};
const tags = new Set<string>();
let withBody = 0, bodyRoutes = 0;
const usedIds = new Set<string>();
for (const op of apiOps.sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method))) {
  const found = await probe(op);
  const path = op.path.slice('/api/v1'.length).replace(/:(\w+)/g, '{$1}');
  const tag = op.path.startsWith('/api/v1/platform') ? 'platform' : op.module;
  tags.add(tag);
  const g = op.guard;
  const rule = g?.permissions ? `Requires permission ${g.permissions.map((p) => `\`${p}\``).join(g.anyOf ? ' or ' : ' and ')}.${g.ownerOnly ? ' Only the owner of the business.' : ''}`
    : g?.platformRoles ? `Platform roles: ${g.platformRoles.join(', ')}.`
    : op.auth === 'public' ? 'No session needed (public or signed link).' : 'Any signed-in user; the handler checks ownership.';
  let id = `${op.method}${path.replace(/\{(\w+)\}/g, 'By_$1').replace(/[^A-Za-z0-9]+(.)?/g, (_m, c: string | undefined) => (c ? c.toUpperCase() : ''))}`;
  while (usedIds.has(id)) id += '_';
  usedIds.add(id);

  const parameters: unknown[] = op.params.map((p) => ({ name: p, in: 'path', required: true, schema: { type: 'string' } }));
  if (found.query) {
    const q = jsonSchema(found.query) as { properties?: Record<string, unknown>; required?: string[] };
    for (const [name, schema] of Object.entries(q.properties ?? {})) parameters.push({ name, in: 'query', required: q.required?.includes(name) ?? false, schema });
  }
  const operation: Record<string, unknown> = {
    tags: [tag], operationId: id, description: rule,
    ...(op.auth === 'tenant' ? { security: [{ tenantSession: [] }] } : op.auth === 'platform' ? { security: [{ platformSession: [] }] } : { security: [] }),
    ...(parameters.length ? { parameters } : {}),
    responses: {
      200: { description: 'OK', content: { 'application/json': { schema: {} } } },
      ...(op.auth === 'tenant' ? { 401: ERROR, 402: ERROR, 403: ERROR } : op.auth === 'platform' ? { 401: ERROR, 403: ERROR } : {}),
      404: ERROR,
      ...(found.body || found.query || op.params.length ? { 422: ERROR } : {}),
    },
  };
  if (['post', 'put', 'patch'].includes(op.method)) {
    bodyRoutes++;
    if (found.body) {
      withBody++;
      const schema = jsonSchema(found.body);
      if (found.partial) delete schema.required;
      operation.requestBody = { required: true, content: { 'application/json': { schema } } };
    } else {
      if (process.env.OPENAPI_DEBUG) console.error('no body schema:', op.method.toUpperCase(), op.path);
      operation.requestBody = { required: false, description: 'No body schema could be read from this route. Most such routes (approve, cancel, sign-out) take no body; the rest load a record before validating — see the route file.', content: { 'application/json': { schema: { type: 'object' } } } };
    }
  }
  (paths[path] ??= {})[op.method] = operation;
}

const doc = {
  openapi: '3.1.0',
  info: {
    title: 'GoDevsFlow API',
    version: (JSON.parse(readFileSync(fileURLToPath(new URL('../../package.json', import.meta.url)), 'utf8')) as { version: string }).version,
    description: [
      'Generated from the route code by `pnpm --filter @godevsflow/api docs:openapi`; do not edit by hand.',
      '',
      '**Signing in.** Call `POST /auth/login` (tenant users) or `POST /platform/auth/login` (TeamGoDevs operators), copy the `accessToken` from the response, and paste it under **Authorize**. Tenant and platform tokens are separate.',
      '',
      '**Conventions.** Money is in integer paise (`…Minor` fields). Lists take `page`, `limit` (default 50, at most 100) and `q`. Every tenant route only ever sees the signed-in organisation. Money-moving POSTs accept an `Idempotency-Key` header so a retried request is not applied twice. Errors look like `{ "error": { "code", "message", "details", "requestId" } }`: 401 not signed in, 402 subscription lapsed, 403 no permission or module off, 404 not found (also for another organisation’s ids), 409 conflict, 422 invalid input (`details.fields` names each field), 429 too many requests.',
    ].join('\n'),
  },
  servers: [{ url: '/api/v1' }],
  tags: [...tags].sort().map((name) => ({ name })),
  paths,
  components: {
    securitySchemes: {
      tenantSession: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT', description: 'Access token from POST /auth/login' },
      platformSession: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT', description: 'Access token from POST /platform/auth/login' },
    },
    responses: {
      Error: {
        description: 'Error',
        content: { 'application/json': { schema: { type: 'object', properties: { error: { type: 'object', properties: { code: { type: 'string' }, message: { type: 'string' }, details: {}, requestId: { type: 'string' } }, required: ['code', 'message'] } } } } },
      },
    },
  },
};

const text = `${JSON.stringify(doc, null, 1)}\n`;
const summary = `${apiOps.length} operations; request body schema for ${withBody} of ${bodyRoutes} POST/PUT/PATCH`;
if (check) {
  let current = '';
  try { current = readFileSync(OUT, 'utf8'); } catch { /* missing */ }
  if (current !== text) {
    console.error(`openapi.json is out of date (${summary}). Run: pnpm --filter @godevsflow/api docs:openapi`);
    process.exit(1);
  }
  console.log(`openapi.json is up to date (${summary})`);
} else {
  writeFileSync(OUT, text);
  console.log(`openapi.json: ${summary}`);
}
process.exit(0);
