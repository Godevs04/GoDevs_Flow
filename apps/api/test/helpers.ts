import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, inject } from 'vitest';
import { createApp } from '../src/app';
import { hashPassword } from '../src/lib/auth-tokens';
import { syncIndexes } from '../src/db';
import { PlatformUser, SubscriptionPlan } from '../src/models';
import { syncModuleCatalog } from '../src/modules/platform/catalog-sync';

declare module 'vitest' {
  export interface ProvidedContext {
    mongoUri: string;
  }
}

export const app = createApp();
export const api = () => request(app);
export const PASSWORD = 'Correct-horse-42';

/** Each test file gets its own database on the shared replica set. */
export function useDatabase() {
  beforeAll(async () => {
    const uri = inject('mongoUri');
    const dbName = `t_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    await mongoose.connect(uri, { dbName });
    await syncIndexes();
    await syncModuleCatalog();
    await SubscriptionPlan.create({
      code: 'growth', name: 'Growth', priceMonthlyMinor: 249_900, priceAnnualMinor: 2_499_000, trialDays: 14,
      includedModules: ['catalog', 'inventory', 'crm', 'pos', 'purchasing'], limits: { users: 5, branches: 3, warehouses: 6 },
    });
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
}

let seq = 0;
export async function registerOrg(overrides: { name?: string; email?: string; industry?: string } = {}) {
  seq++;
  const email = overrides.email ?? `owner${seq}-${randomUUID().slice(0, 6)}@example.test`;
  const res = await api()
    .post('/api/v1/auth/register')
    .send({
      organization: { name: overrides.name ?? `Test Org ${seq}`, industry: overrides.industry ?? 'retail', city: 'Coimbatore', state: 'Tamil Nadu' },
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

export const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

export async function login(email: string, password = PASSWORD) {
  const res = await api().post('/api/v1/auth/login').send({ email, password });
  if (res.status !== 200) throw new Error(`login failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.accessToken as string;
}

export async function createPlatformUser(role: 'super_admin' | 'operator' | 'support' = 'super_admin') {
  const email = `${role}-${randomUUID().slice(0, 6)}@teamgodevs.test`;
  await PlatformUser.create({ email, name: `Platform ${role}`, role, passwordHash: await hashPassword(PASSWORD) });
  const res = await api().post('/api/v1/platform/auth/login').send({ email, password: PASSWORD });
  if (res.status !== 200) throw new Error(`platform login failed: ${JSON.stringify(res.body)}`);
  return res.body.accessToken as string;
}

export async function roleId(token: string, key: string) {
  const res = await api().get('/api/v1/roles').set(auth(token));
  return res.body.items.find((r: { key: string }) => r.key === key)._id as string;
}
