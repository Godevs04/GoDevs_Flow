import { describe, expect, it } from 'vitest';
import { db } from '../src/db/client';
import { api, auth, createPlatformUser, PASSWORD, registerOrg, useDatabase } from './helpers';

useDatabase();

describe('platform auth', () => {
  it('rejects tenant credentials and tokens', async () => {
    const { email, token } = await registerOrg();
    expect((await api().post('/api/v1/platform/auth/login').send({ email, password: PASSWORD })).status).toBe(401);
    expect((await api().get('/api/v1/platform/overview').set(auth(token))).status).toBe(401);
  });

  it('platform tokens cannot call tenant routes', async () => {
    const p = await createPlatformUser();
    expect((await api().get('/api/v1/branches').set(auth(p))).status).toBe(401);
  });

  it('role gates platform actions', async () => {
    const support = await createPlatformUser('support');
    const { orgId } = await registerOrg();
    expect((await api().get('/api/v1/platform/tenants').set(auth(support))).status).toBe(200);
    expect((await api().post(`/api/v1/platform/tenants/${orgId}/suspend`).set(auth(support)).send({ reason: 'test reason' })).status).toBe(403);
    expect((await api().post('/api/v1/platform/plans').set(auth(support)).send({})).status).toBe(403);
  });
});

describe('tenant administration', () => {
  it('lists tenants with subscription and user counts, without business records', async () => {
    const p = await createPlatformUser();
    const { orgId } = await registerOrg({ name: 'Annapoorna Mess' });
    const list = await api().get('/api/v1/platform/tenants?q=Annapoorna').set(auth(p));
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0]).toMatchObject({ name: 'Annapoorna Mess', activeUsers: 1, subscription: { status: 'trialing' } });
    const detail = await api().get(`/api/v1/platform/tenants/${orgId}`).set(auth(p));
    expect(detail.body.usage).toEqual({ users: 1, branches: 1, warehouses: 1 });
    expect(JSON.stringify(detail.body)).not.toContain('passwordHash');
  });

  it('suspension blocks tenant users immediately and reactivation restores login', async () => {
    const p = await createPlatformUser();
    const { orgId, token, email } = await registerOrg();
    const s = await api().post(`/api/v1/platform/tenants/${orgId}/suspend`).set(auth(p)).send({ reason: 'Payment overdue 30 days' });
    expect(s.status).toBe(200);
    expect((await api().get('/api/v1/auth/me').set(auth(token))).status).toBe(401); // sessions revoked
    const login = await api().post('/api/v1/auth/login').send({ email, password: PASSWORD });
    expect(login.status).toBe(403);
    expect(login.body.error.code).toBe('TENANT_SUSPENDED');
    await api().post(`/api/v1/platform/tenants/${orgId}/reactivate`).set(auth(p));
    expect((await api().post('/api/v1/auth/login').send({ email, password: PASSWORD })).status).toBe(200);
    const logs = await api().get('/api/v1/platform/audit-logs?action=tenant.').set(auth(p));
    expect(logs.body.items.map((l: { action: string }) => l.action)).toEqual(['tenant.reactivated', 'tenant.suspended']);
  });

  it('assigning a paid subscription updates limits and standing', async () => {
    const p = await createPlatformUser();
    const { orgId, token } = await registerOrg();
    const plan = await api().post('/api/v1/platform/plans').set(auth(p)).send({
      code: 'enterprise-x', name: 'Enterprise X', priceMonthlyMinor: 999_900, priceAnnualMinor: 9_999_000, trialDays: 0,
      includedModules: ['catalog'], limits: { users: 100, branches: 20, warehouses: 40 }, status: 'active',
    });
    expect(plan.status).toBe(201);
    const end = new Date(Date.now() + 30 * 86_400_000).toISOString();
    const res = await api().put(`/api/v1/platform/tenants/${orgId}/subscription`).set(auth(p)).send({ planId: plan.body.id, status: 'active', interval: 'monthly', currentPeriodEnd: end, reason: 'Contract 1' });
    expect(res.status).toBe(200);
    const sub = await api().get('/api/v1/subscription').set(auth(token));
    expect(sub.body).toMatchObject({ standing: 'good', subscription: { planCode: 'enterprise-x', limits: { users: 100 } } });
    const overview = await api().get('/api/v1/platform/overview').set(auth(p));
    expect(overview.body.mrrMinor).toBe(999_900);
  });
});

describe('plans and module catalogue', () => {
  it('validates plans and rejects unknown modules', async () => {
    const p = await createPlatformUser();
    const bad = await api().post('/api/v1/platform/plans').set(auth(p)).send({
      code: 'x1', name: 'X', priceMonthlyMinor: 1.5, priceAnnualMinor: -1, trialDays: 7, includedModules: ['teleport'], limits: { users: 1, branches: 1, warehouses: 1 },
    });
    expect(bad.status).toBe(422);
    const unknown = await api().post('/api/v1/platform/plans').set(auth(p)).send({
      code: 'x2', name: 'X two', priceMonthlyMinor: 100, priceAnnualMinor: 1000, trialDays: 7, includedModules: ['teleport'], limits: { users: 1, branches: 1, warehouses: 1 },
    });
    expect(unknown.status).toBe(422);
  });

  it('cannot publish a module that is not implemented in this release', async () => {
    const p = await createPlatformUser();
    // Every pack ships in this build, so record one as unbuilt (as an older release would) for the check.
    const draft = 'agriculture';
    await db().moduleDefinition.update({ where: { moduleId: draft }, data: { implemented: false, lifecycle: 'draft' } });
    const res = await api().patch(`/api/v1/platform/modules/${draft}`).set(auth(p)).send({ lifecycle: 'published' });
    expect(res.status).toBe(409);
    const price = await api().patch(`/api/v1/platform/modules/${draft}`).set(auth(p)).send({ priceMonthlyMinor: 49_900 });
    expect(price.status).toBe(200);
    const core = await api().patch('/api/v1/platform/modules/core').set(auth(p)).send({ lifecycle: 'draft' });
    expect(core.status).toBe(409);
  });
});
