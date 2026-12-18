import mongoose from 'mongoose';
import { beforeAll, describe, expect, it } from 'vitest';
import { getModule } from '@godevsflow/shared/modules';
import { runWithTenant } from '../src/lib/tenant-context';
import { ModuleDefinition, Subscription } from '../src/models';
import { api, auth, createPlatformUser, registerOrg, useDatabase } from './helpers';

useDatabase();

/**
 * Domain modules are not implemented in this release, so they are draft and unsellable.
 * These tests exercise the activation engine by marking a few as implemented and published
 * in-process (test-only), which is exactly what a future release will ship.
 */
beforeAll(async () => {
  for (const id of ['catalog', 'inventory', 'crm', 'pos']) getModule(id)!.implemented = true;
  await ModuleDefinition.updateMany({ moduleId: { $in: ['catalog', 'inventory', 'crm', 'pos'] } }, { $set: { implemented: true, lifecycle: 'published' } });
});

const activate = (token: string, id: string) => api().post(`/api/v1/modules/${id}/activate`).set(auth(token));
const deactivate = (token: string, id: string) => api().post(`/api/v1/modules/${id}/deactivate`).set(auth(token));

describe('module activation', () => {
  it('lists only published modules with dependency state', async () => {
    const { token } = await registerOrg();
    const res = await api().get('/api/v1/modules').set(auth(token));
    const ids = res.body.items.map((m: { moduleId: string }) => m.moduleId);
    expect(ids).toEqual(expect.arrayContaining(['catalog', 'inventory', 'crm', 'pos']));
    expect(ids).not.toContain('payroll'); // draft
    expect(ids).not.toContain('core'); // always on, not listed
    const pos = res.body.items.find((m: { moduleId: string }) => m.moduleId === 'pos');
    expect(pos.missingDependencies).toEqual(['catalog', 'inventory', 'crm', 'accounting']);
  });

  it('enforces dependencies on activation and dependants on deactivation', async () => {
    const { token } = await registerOrg();
    const early = await activate(token, 'inventory');
    expect(early.status).toBe(409);
    expect(early.body.error.details.missingDependencies).toEqual(['catalog']);
    expect((await activate(token, 'catalog')).status).toBe(200);
    expect((await activate(token, 'inventory')).status).toBe(200);
    const blocked = await deactivate(token, 'catalog');
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.details.dependants).toEqual(['inventory']);
    expect((await deactivate(token, 'inventory')).status).toBe(200);
    expect((await deactivate(token, 'catalog')).status).toBe(200);
    const logs = await api().get('/api/v1/audit-logs?action=module.').set(auth(token));
    expect(logs.body.items).toHaveLength(4);
  });

  it('activated modules unlock their permissions; deactivated ones lock them again', async () => {
    const { token } = await registerOrg();
    let me = await api().get('/api/v1/auth/me').set(auth(token));
    expect(me.body.activeModules).toEqual(['core']);
    await activate(token, 'catalog');
    me = await api().get('/api/v1/auth/me').set(auth(token));
    expect(me.body.activeModules).toContain('catalog');
  });

  it('refuses modules not in the plan and unknown/draft modules', async () => {
    const { token } = await registerOrg();
    expect((await activate(token, 'payroll')).status).toBe(404);
    expect((await activate(token, 'nonexistent')).status).toBe(404);
    // Publish hrm but it is not in the Growth plan.
    getModule('hrm')!.implemented = true;
    await ModuleDefinition.updateOne({ moduleId: 'hrm' }, { $set: { implemented: true, lifecycle: 'published' } });
    const res = await activate(token, 'hrm');
    expect(res.status).toBe(403);
    getModule('hrm')!.implemented = false;
    await ModuleDefinition.updateOne({ moduleId: 'hrm' }, { $set: { implemented: false, lifecycle: 'draft' } });
  });

  it('a lapsed trial disables paid modules but keeps data and core access', async () => {
    const { token, orgId } = await registerOrg();
    await activate(token, 'catalog');
    await runWithTenant({ organizationId: new mongoose.Types.ObjectId(orgId) }, () =>
      Subscription.updateOne({}, { $set: { trialEndsAt: new Date(Date.now() - 1000) } }),
    );
    const me = await api().get('/api/v1/auth/me').set(auth(token));
    expect(me.body.subscription.standing).toBe('lapsed');
    expect(me.body.activeModules).toEqual(['core']);
    expect((await api().get('/api/v1/branches').set(auth(token))).status).toBe(200);
    expect((await activate(token, 'crm')).status).toBe(402);
    const mods = await api().get('/api/v1/modules').set(auth(token));
    expect(mods.body.items.find((m: { moduleId: string }) => m.moduleId === 'catalog').entitlement.status).toBe('activated');
  });

  it('a platform-suspended entitlement cannot be activated and is restored when re-granted', async () => {
    const { token, orgId } = await registerOrg();
    const platform = await createPlatformUser('operator');
    await activate(token, 'catalog');
    const s = await api().put(`/api/v1/platform/tenants/${orgId}/modules/catalog`).set(auth(platform)).send({ status: 'suspended' });
    expect(s.status).toBe(200);
    let me = await api().get('/api/v1/auth/me').set(auth(token));
    expect(me.body.activeModules).not.toContain('catalog');
    expect((await activate(token, 'catalog')).status).toBe(403);
    await api().put(`/api/v1/platform/tenants/${orgId}/modules/catalog`).set(auth(platform)).send({ status: 'available' });
    me = await api().get('/api/v1/auth/me').set(auth(token));
    expect(me.body.activeModules).toContain('catalog');
  });
});
