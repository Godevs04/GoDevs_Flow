import { describe, expect, it } from 'vitest';
import { db, Prisma, rawQuery, TenantIsolationError } from '../src/db/client';
import { newId } from '../src/lib/ids';
import { runWithTenant, withoutTenant } from '../src/lib/tenant-context';
import { api, auth, registerOrg, useDatabase } from './helpers';

useDatabase();

describe('tenant guard (structural enforcement in code)', () => {
  it('throws when a tenant model is queried without tenant context', async () => {
    await expect(db().branch.findMany()).rejects.toBeInstanceOf(TenantIsolationError);
    await expect(db().branch.count()).rejects.toBeInstanceOf(TenantIsolationError);
    await expect(db().branch.groupBy({ by: ['code'] })).rejects.toBeInstanceOf(TenantIsolationError);
    await expect(db().branch.create({ data: { name: 'X', code: 'X' } })).rejects.toBeInstanceOf(TenantIsolationError);
  });

  it('refuses a filter that targets another organisation', async () => {
    const a = newId();
    const b = newId();
    await expect(runWithTenant({ organizationId: a }, () => db().branch.findMany({ where: { organizationId: b } }))).rejects.toBeInstanceOf(TenantIsolationError);
    await expect(runWithTenant({ organizationId: a }, () => db().branch.findUnique({ where: { organizationId_code: { organizationId: b, code: 'MAIN' } } }))).rejects.toBeInstanceOf(TenantIsolationError);
  });

  it('refuses to write a row belonging to another organisation, or to move one', async () => {
    const a = newId();
    const b = newId();
    await expect(runWithTenant({ organizationId: a }, () => db().branch.create({ data: { organizationId: b, name: 'X', code: 'X' } }))).rejects.toBeInstanceOf(TenantIsolationError);
    await expect(runWithTenant({ organizationId: a }, () => db().branch.updateMany({ data: { organizationId: b } }))).rejects.toBeInstanceOf(TenantIsolationError);
  });

  it('only sees its own records, including in aggregates', async () => {
    const A = await registerOrg();
    const B = await registerOrg();
    const all = await withoutTenant('test', () => db().user.count());
    const mine = await runWithTenant({ organizationId: A.orgId }, () => db().user.count());
    const grouped = await runWithTenant({ organizationId: A.orgId }, () => db().user.groupBy({ by: ['organizationId'], _count: true }));
    expect(all).toBeGreaterThanOrEqual(2);
    expect(mine).toBe(1);
    expect(grouped).toHaveLength(1);
    expect(B.orgId).not.toBe(A.orgId);
  });
});

describe('row-level security (database enforcement)', () => {
  it('hides other organisations from raw SQL that forgets to filter', async () => {
    const A = await registerOrg();
    const B = await registerOrg();
    const rows = await runWithTenant({ organizationId: A.orgId }, () => rawQuery<{ organizationId: string }>(Prisma.sql`SELECT "organizationId" FROM users`));
    expect(rows.map((r) => r.organizationId)).toEqual([A.orgId]);
    const theirs = await runWithTenant({ organizationId: A.orgId }, () => rawQuery<{ n: number }>(Prisma.sql`SELECT count(*)::int AS n FROM branches WHERE "organizationId" = ${B.orgId}::uuid`));
    expect(theirs[0]!.n).toBe(0);
    const orgs = await runWithTenant({ organizationId: A.orgId }, () => rawQuery<{ id: string }>(Prisma.sql`SELECT id FROM organizations`));
    expect(orgs.map((o) => o.id)).toEqual([A.orgId]);
  });

  it('sees nothing at all without a tenant context or an explicit bypass', async () => {
    await registerOrg();
    expect(await rawQuery<{ n: number }>(Prisma.sql`SELECT count(*)::int AS n FROM users`)).toEqual([{ n: 0 }]);
  });

  it("rejects a raw write into another organisation's rows", async () => {
    const A = await registerOrg();
    const B = await registerOrg();
    await expect(runWithTenant({ organizationId: A.orgId }, () => rawQuery(Prisma.sql`INSERT INTO branches (id, "organizationId", name, code, "updatedAt") VALUES (${newId()}::uuid, ${B.orgId}::uuid, 'Sneaky', 'SNK', now())`))).rejects.toThrow(/row-level security/);
    const changed = await runWithTenant({ organizationId: A.orgId }, () => rawQuery<{ id: string }>(Prisma.sql`UPDATE branches SET name = 'Hijacked' WHERE "organizationId" = ${B.orgId}::uuid RETURNING id`));
    expect(changed).toHaveLength(0);
  });

  it("blocks references to another organisation's records (composite foreign keys)", async () => {
    const A = await registerOrg();
    const B = await registerOrg();
    const bBranch = (await api().get('/api/v1/branches').set(auth(B.token))).body.items[0].id as string;
    await expect(runWithTenant({ organizationId: A.orgId }, () => db().warehouse.create({ data: { name: 'W', code: 'W-X', branchId: bBranch } }))).rejects.toMatchObject({ code: 'P2003' });
  });

  it('keeps the audit trail append-only for the application role', async () => {
    const A = await registerOrg();
    await expect(runWithTenant({ organizationId: A.orgId }, () => rawQuery(Prisma.sql`UPDATE audit_logs SET summary = 'edited'`))).rejects.toThrow(/permission denied/);
    await expect(runWithTenant({ organizationId: A.orgId }, () => rawQuery(Prisma.sql`DELETE FROM audit_logs`))).rejects.toThrow(/permission denied/);
  });
});

describe('HTTP tenant isolation', () => {
  it("returns 404 for another tenant's branch, warehouse, user and role ids", async () => {
    const A = await registerOrg();
    const B = await registerOrg();
    const branchA = (await api().get('/api/v1/branches').set(auth(A.token))).body.items[0].id;
    const whA = (await api().get('/api/v1/warehouses').set(auth(A.token))).body.items[0].id;
    const userA = (await api().get('/api/v1/users').set(auth(A.token))).body.items[0].id;
    const roleA = (await api().get('/api/v1/roles').set(auth(A.token))).body.items.find((r: { key: string }) => r.key === 'cashier').id;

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
    const roleA = (await api().get('/api/v1/roles').set(auth(A.token))).body.items.find((r: { key: string }) => r.key === 'cashier').id;
    const branchA = (await api().get('/api/v1/branches').set(auth(A.token))).body.items[0].id;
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
