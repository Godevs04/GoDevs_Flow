import { APPROVED_FEATURES } from '@godevsflow/shared/entitlements';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, inject } from 'vitest';
import { createApp } from '../src/app';
import { connectDb, db, disconnectDb } from '../src/db/client';
import { hashPassword } from '../src/lib/auth-tokens';
import { totpAt } from '../src/lib/totp';
import { syncModuleCatalog } from '../src/modules/platform/catalog-sync';

declare module 'vitest' {
  export interface ProvidedContext {
    pgAdminUrl: string;
    pgAppUrl: string;
    pgTemplate: string;
    pgPrefix: string;
  }
}

export const app = createApp();
export const api = () => request(app);
export const PASSWORD = 'Correct-horse-42';

const withDb = (url: string, name: string) => {
  const u = new URL(url);
  u.pathname = `/${name}`;
  return u.toString();
};

async function admin<T>(fn: (c: pg.Client) => Promise<T>) {
  const c = new pg.Client({ connectionString: inject('pgAdminUrl') });
  await c.connect();
  try {
    return await fn(c);
  } finally {
    await c.end();
  }
}

/** The current test file's database (set by useDatabase), for tests that work on the database itself. */
export const testDb = { name: '', adminUrl: () => withDb(inject('pgAdminUrl'), testDb.name) };

/** Each test file gets its own database, copied from the template built in global-setup. */
export function useDatabase() {
  let dbName = '';
  beforeAll(async () => {
    dbName = `${inject('pgPrefix')}${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    await admin(async (c) => {
      // Copies from one template can collide ("source database is being accessed"): retry briefly.
      for (let i = 0; ; i++) {
        try {
          await c.query(`CREATE DATABASE ${dbName} TEMPLATE ${inject('pgTemplate')}`);
          // Creation time, so a later run's setup only sweeps databases of runs that died long ago.
          await c.query(`COMMENT ON DATABASE ${dbName} IS '${Math.floor(Date.now() / 1000)}'`);
          return;
        } catch (e) {
          if (i >= 40 || (e as { code?: string }).code !== '55006') throw e;
          await new Promise((r) => setTimeout(r, 50 + Math.random() * 100));
        }
      }
    });
    testDb.name = dbName;
    await connectDb(withDb(inject('pgAppUrl'), dbName));
    await syncModuleCatalog();
    await db().subscriptionPlan.create({
      data: {
        code: 'growth', name: 'Growth', features: APPROVED_FEATURES.growth, publishedAt: new Date(), priceMonthlyMinor: 249_900, priceAnnualMinor: 2_499_000, trialDays: 14,
        includedModules: ['catalog', 'inventory', 'crm', 'pos', 'purchasing'], usersLimit: 5, branchesLimit: 3, warehousesLimit: 6,
      },
    });
  });
  afterAll(async () => {
    await disconnectDb();
    await admin((c) => c.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`));
  });
}

let seq = 0;
/** Registered for GST in Tamil Nadu unless `gstin` is '' : only a business with a GSTIN is billed with tax. */
export async function registerOrg(overrides: { name?: string; email?: string; industry?: string; gstin?: string } = {}) {
  seq++;
  const email = overrides.email ?? `owner${seq}-${randomUUID().slice(0, 6)}@example.test`;
  const res = await api()
    .post('/api/v1/auth/register')
    .send({
      organization: { name: overrides.name ?? `Test Org ${seq}`, industry: overrides.industry ?? 'other', city: 'Coimbatore', state: 'Tamil Nadu', gstin: overrides.gstin ?? '33AAACT1234F1Z5' },
      owner: { name: `Owner ${seq}`, email, password: PASSWORD },
    });
  if (res.status !== 201) throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
  return {
    token: res.body.accessToken as string,
    session: res.body.session,
    email,
    cookie: res.headers['set-cookie'] as unknown as string[],
    orgId: res.body.session.organization.id as string,
  };
}

/** A business that has switched on nothing yet, to test switching on and off itself. */
export async function bareOrg(overrides: Parameters<typeof registerOrg>[0] = {}) {
  const { runWithTenant } = await import('../src/lib/tenant-context');
  const o = await registerOrg(overrides);
  await runWithTenant({ organizationId: o.orgId }, () => db().moduleEntitlement.updateMany({ data: { status: 'available', activatedAt: null, activatedBy: null } }));
  return o;
}

export const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

export async function login(email: string, password = PASSWORD) {
  const res = await api().post('/api/v1/auth/login').send({ email, password });
  if (res.status !== 200) throw new Error(`login failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.accessToken as string;
}

/** First sign-in of a staff member: password, then setting up an authenticator. */
export async function platformSignIn(email: string, password: string) {
  const post = async (path: string, body: object) => {
    const res = await api().post(`/api/v1/platform/auth/${path}`).send(body);
    if (res.status !== 200) throw new Error(`platform ${path} failed: ${JSON.stringify(res.body)}`);
    return res.body;
  };
  const { challenge } = await post('login', { email, password });
  const { secret } = await post('mfa/setup', { challenge });
  return (await post('mfa/enable', { challenge, code: totpAt(secret, Math.floor(Date.now() / 30_000)) })).accessToken as string;
}

export async function createPlatformUser(role: 'super_admin' | 'operator' | 'support' = 'super_admin') {
  const email = `${role}-${randomUUID().slice(0, 6)}@teamgodevs.test`;
  await db().platformUser.create({ data: { email, name: `Platform ${role}`, role, passwordHash: await hashPassword(PASSWORD) } });
  return platformSignIn(email, PASSWORD);
}

/** Opens the user's cash shift: cash is given back at the counter only out of an open drawer. */
export async function openTill(token: string, branchId: string) {
  const res = await api().post('/api/v1/registers/open').set(auth(token)).send({ branchId, openingFloatMinor: 0 });
  if (res.status !== 201) throw new Error(`open shift failed: ${JSON.stringify(res.body)}`);
}

export async function roleId(token: string, key: string) {
  const res = await api().get('/api/v1/roles').set(auth(token));
  return res.body.items.find((r: { key: string }) => r.key === key).id as string;
}

/** Registers an organisation with every implemented business module active (as a paid plan would). */
export async function businessOrg(overrides: Parameters<typeof registerOrg>[0] = {}) {
  const { MODULE_CATALOG } = await import('@godevsflow/shared/modules');
  const { runWithTenant } = await import('../src/lib/tenant-context');
  const o = await registerOrg(overrides);
  const ids = MODULE_CATALOG.filter((m) => m.implemented && m.id !== 'core').map((m) => m.id);
  await runWithTenant({ organizationId: o.orgId }, async () => {
    for (const moduleId of ids) {
      await db().moduleEntitlement.upsert({
        where: { organizationId_moduleId: { organizationId: o.orgId, moduleId } },
        update: { status: 'activated', source: 'manual', activatedAt: new Date() },
        create: { moduleId, status: 'activated', source: 'manual', activatedAt: new Date() },
      });
    }
  });
  const b = await api().get('/api/v1/branches').set(auth(o.token));
  const branch = b.body.items[0];
  const w = await api().get('/api/v1/warehouses').set(auth(o.token));
  return { ...o, branchId: branch.id as string, warehouseId: w.body.items[0].id as string };
}

export async function product(token: string, body: Record<string, unknown>) {
  const res = await api().post('/api/v1/products').set(auth(token)).send(body);
  if (res.status !== 201) throw new Error(`product failed: ${JSON.stringify(res.body)}`);
  return res.body as { id: string; sku: string; barcode?: string };
}

export async function openingStock(token: string, warehouseId: string, lines: { productId: string; qtyMilli: number; unitCostMinor: number; batchNo?: string; expiryDate?: string }[]) {
  const res = await api().post('/api/v1/stock/adjustments').set(auth(token)).send({ warehouseId, reason: 'opening', lines });
  if (res.status !== 201) throw new Error(`opening failed: ${JSON.stringify(res.body)}`);
  return res.body;
}
