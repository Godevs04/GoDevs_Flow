import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';
import { runWithTenant, withoutTenant } from '../src/lib/tenant-context';
import { TenantIsolationError } from '../src/lib/tenant-plugin';
import { Branch, User } from '../src/models';
import { api, auth, registerOrg, useDatabase } from './helpers';

useDatabase();

describe('tenant plugin (structural enforcement)', () => {
  it('throws when a tenant model is queried without tenant context', async () => {
    await expect(Branch.find({})).rejects.toBeInstanceOf(TenantIsolationError);
    await expect(Branch.countDocuments({})).rejects.toBeInstanceOf(TenantIsolationError);
    await expect(Branch.aggregate([{ $match: {} }])).rejects.toBeInstanceOf(TenantIsolationError);
    await expect(Branch.create({ name: 'X', code: 'X' })).rejects.toThrow();
  });

  it('refuses a filter that targets another organisation', async () => {
    const a = new mongoose.Types.ObjectId();
    const b = new mongoose.Types.ObjectId();
    await expect(runWithTenant({ organizationId: a }, () => Branch.find({ organizationId: b }))).rejects.toBeInstanceOf(TenantIsolationError);
  });

  it('refuses to save a document belonging to another organisation', async () => {
    const a = new mongoose.Types.ObjectId();
    const b = new mongoose.Types.ObjectId();
    await expect(runWithTenant({ organizationId: a }, () => Branch.create({ organizationId: b, name: 'X', code: 'X' }))).rejects.toBeInstanceOf(TenantIsolationError);
  });

  it('only sees its own records, including in aggregates', async () => {
    const A = await registerOrg();
    const B = await registerOrg();
    const orgA = new mongoose.Types.ObjectId(A.orgId);
    const all = await withoutTenant('test', () => User.countDocuments({}));
    const mine = await runWithTenant({ organizationId: orgA }, () => User.countDocuments({}));
    const agg = await runWithTenant({ organizationId: orgA }, () => User.aggregate([{ $count: 'n' }]));
    expect(all).toBeGreaterThanOrEqual(2);
    expect(mine).toBe(1);
    expect(agg[0].n).toBe(1);
    expect(B.orgId).not.toBe(A.orgId);
  });
});

describe('HTTP tenant isolation', () => {
  it("returns 404 for another tenant's branch, warehouse, user and role ids", async () => {
    const A = await registerOrg();
    const B = await registerOrg();
    const branchA = (await api().get('/api/v1/branches').set(auth(A.token))).body.items[0]._id;
    const whA = (await api().get('/api/v1/warehouses').set(auth(A.token))).body.items[0]._id;
    const userA = (await api().get('/api/v1/users').set(auth(A.token))).body.items[0]._id;
    const roleA = (await api().get('/api/v1/roles').set(auth(A.token))).body.items.find((r: { key: string }) => r.key === 'cashier')._id;

    expect((await api().patch(`/api/v1/branches/${branchA}`).set(auth(B.token)).send({ name: 'Hijacked' })).status).toBe(404);
    expect((await api().patch(`/api/v1/warehouses/${whA}`).set(auth(B.token)).send({ name: 'Hijacked' })).status).toBe(404);
    expect((await api().patch(`/api/v1/users/${userA}`).set(auth(B.token)).send({ name: 'Hijacked' })).status).toBe(404);
    expect((await api().patch(`/api/v1/roles/${roleA}`).set(auth(B.token)).send({ name: 'Hijacked' })).status).toBe(404);
    expect((await api().delete(`/api/v1/roles/${roleA}`).set(auth(B.token))).status).toBe(404);

    // Nothing changed for A.
    const branches = (await api().get('/api/v1/branches').set(auth(A.token))).body.items;
    expect(branches[0].name).toBe('Main branch');
  });

  it('cannot assign another tenant\'s role or branch to its own user', async () => {
    const A = await registerOrg();
    const B = await registerOrg();
    const roleA = (await api().get('/api/v1/roles').set(auth(A.token))).body.items.find((r: { key: string }) => r.key === 'cashier')._id;
    const branchA = (await api().get('/api/v1/branches').set(auth(A.token))).body.items[0]._id;
    const res = await api().post('/api/v1/users').set(auth(B.token)).send({
      name: 'Mixer', email: `mix-${Date.now()}@example.test`, password: 'Correct-horse-42', roleIds: [roleA], branchAccess: { all: false, branchIds: [branchA] },
    });
    expect(res.status).toBe(422);
  });

  it('search never crosses tenants', async () => {
    const A = await registerOrg();
    const B = await registerOrg();
    const res = await api().get(`/api/v1/users?q=${encodeURIComponent(A.email)}`).set(auth(B.token));
    expect(res.body.total).toBe(0);
    const logs = await api().get('/api/v1/audit-logs').set(auth(B.token));
    expect(logs.body.items.every((l: { organizationId: string }) => l.organizationId === B.orgId)).toBe(true);
  });

  it('a tenant token cannot be used for platform routes', async () => {
    const A = await registerOrg();
    expect((await api().get('/api/v1/platform/tenants').set(auth(A.token))).status).toBe(401);
  });

  it('malformed ids are 404, not 500', async () => {
    const A = await registerOrg();
    expect((await api().patch('/api/v1/branches/not-an-id').set(auth(A.token)).send({})).status).toBe(404);
  });
});
