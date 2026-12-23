import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import { db } from '../src/db/client';
import { withoutTenant } from '../src/lib/tenant-context';
import { listClosures, purgeOrganization } from '../src/modules/core/purge.service';
import { LocalDiskStorage, newStorageKey } from '../src/modules/documents/storage';
import { api, auth, businessOrg, login, openingStock, PASSWORD, product, roleId, testDb, useDatabase } from './helpers';

useDatabase();
const dir = mkdtempSync(join(tmpdir(), 'gdf-purge-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const post = (t: string, path: string, body: object = {}) => api().post(`/api/v1${path}`).set(auth(t)).send(body);
const get = (t: string, path: string) => api().get(`/api/v1${path}`).set(auth(t));

async function cashier(o: Awaited<ReturnType<typeof businessOrg>>) {
  const email = `staff-${randomUUID().slice(0, 8)}@example.test`;
  const u = await post(o.token, '/users', { name: 'Ravi Kumar', email, phone: '9876543210', password: PASSWORD, roleIds: [await roleId(o.token, 'cashier')], branchAccess: { all: true, branchIds: [] } });
  expect(u.status).toBe(201);
  return { id: u.body.id as string, email, token: await login(email) };
}

async function sale(o: Awaited<ReturnType<typeof businessOrg>>, token: string) {
  const p = await product(o.token, { name: 'Pen', kind: 'standard', unit: 'pcs', salePriceMinor: 1000, taxRate: 0 });
  await openingStock(o.token, o.warehouseId, [{ productId: p.id, qtyMilli: 10_000, unitCostMinor: 500 }]);
  const s = await post(token, '/sales', { branchId: o.branchId, lines: [{ productId: p.id, qtyMilli: 1000 }], payments: [{ method: 'cash', amountMinor: 1000 }] });
  expect(s.status).toBe(201);
  return s.body.id as string;
}

describe('deleting your own account', () => {
  it('erases the person, ends every session and keeps the business’s records', async () => {
    const o = await businessOrg();
    const u = await cashier(o);
    const invoice = await sale(o, u.token);
    const second = await login(u.email);
    expect((await get(u.token, '/account/deletion')).body).toMatchObject({ isOwner: false, closure: null });

    const done = await post(u.token, '/account/deletion', { password: PASSWORD, confirm: 'DELETE' });
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ status: 'completed', reference: expect.stringMatching(/^DEL-[0-9A-F]{10}$/) });

    for (const t of [u.token, second]) expect((await get(t, '/auth/me')).status).toBe(401);
    expect((await api().post('/api/v1/auth/login').send({ email: u.email, password: PASSWORD })).status).toBe(401);
    const row = (await withoutTenant('test', () => db().user.findUnique({ where: { id: u.id }, include: { roles: true, branches: true } })))!;
    expect(row).toMatchObject({ name: 'Deleted user', phone: null, status: 'disabled', roles: [], branches: [] });
    expect(JSON.stringify(row)).not.toContain(u.email);
    expect(await withoutTenant('test', () => db().session.count({ where: { subjectId: u.id } }))).toBe(0);
    // The sale is the business's record.
    expect((await get(o.token, `/sales/${invoice}`)).status).toBe(200);
    // The log says it happened without naming the person again.
    const log = (await get(o.token, '/audit-logs?action=user.account_deleted')).body.items[0];
    expect(log.actorName).toBe('Deleted user');
    // The address is free to be used again.
    expect((await post(o.token, '/users', { name: 'New person', email: u.email, password: PASSWORD, roleIds: [await roleId(o.token, 'cashier')], branchAccess: { all: true, branchIds: [] } })).status).toBe(201);
  });

  it('needs the password and the typed confirmation, and never touches the owner', async () => {
    const o = await businessOrg();
    const u = await cashier(o);
    expect((await post(u.token, '/account/deletion', { password: 'wrong', confirm: 'DELETE' })).status).toBe(422);
    expect((await post(u.token, '/account/deletion', { password: PASSWORD })).status).toBe(422);
    expect((await post(o.token, '/account/deletion', { password: PASSWORD, confirm: 'DELETE' })).status).toBe(409);
    expect((await get(u.token, '/auth/me')).status).toBe(200);
    expect((await get(o.token, '/auth/me')).status).toBe(200);
  });
});

describe('closing a business', () => {
  const name = async (t: string) => (await get(t, '/account/deletion')).body.organizationName as string;

  it('is for the owner alone, is scheduled once and can be cancelled', async () => {
    const o = await businessOrg();
    const u = await cashier(o);
    const body = { password: PASSWORD, businessName: await name(o.token) };
    expect((await post(u.token, '/account/business-closure', body)).status).toBe(403);
    expect((await post(u.token, '/account/business-closure/cancel')).status).toBe(403);
    expect((await post(o.token, '/account/business-closure', { ...body, businessName: 'Something else' })).status).toBe(422);
    expect((await post(o.token, '/account/business-closure', { ...body, password: 'wrong' })).status).toBe(422);

    const both = await Promise.all([post(o.token, '/account/business-closure', body), post(o.token, '/account/business-closure', body)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 201]);
    expect(both[0]!.body.reference).toBe(both[1]!.body.reference);
    const days = (new Date(both[0]!.body.dueAt).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThanOrEqual(30);
    // Work goes on until then.
    expect((await get(u.token, '/auth/me')).status).toBe(200);
    expect((await post(o.token, '/account/business-closure/cancel')).status).toBe(204);
    expect((await get(o.token, '/account/deletion')).body.closure).toBeNull();
    expect((await post(o.token, '/account/business-closure/cancel')).status).toBe(409);
  });

  it('erases everything of that business after the grace period, and nothing of any other', async () => {
    const [o, other] = [await businessOrg(), await businessOrg()];
    const u = await cashier(o);
    await sale(o, u.token);
    const kept = await sale(other, other.token);
    const { reference } = (await post(o.token, '/account/business-closure', { password: PASSWORD, businessName: await name(o.token) })).body;
    const files = new LocalDiskStorage(dir);
    const key = newStorageKey(o.orgId);
    await files.put(key, Buffer.from('x'));
    const c = new pg.Client({ connectionString: testDb.adminUrl() });
    await c.connect();
    try {
      const owner = (await c.query('SELECT "ownerUserId" AS id FROM organizations WHERE id = $1', [o.orgId])).rows[0].id;
      await c.query(`INSERT INTO job_runs (id, "organizationId", type, label, status, "startedBy", "fileStorageKey", "updatedAt") VALUES ($1, $2, 'export', 'Export', 'succeeded', $3, $4, now())`, [randomUUID(), o.orgId, owner, key]);

      await expect(purgeOrganization(c, reference, files)).rejects.toThrow('grace period');
      expect(await listClosures(c)).toMatchObject([{ reference, due: false }]);
      await c.query(`UPDATE account_deletion_requests SET "dueAt" = now() - interval '1 day' WHERE reference = $1`, [reference]);
      // Too late to cancel once it is due.
      expect((await post(o.token, '/account/business-closure/cancel')).status).toBe(409);
      const r = await purgeOrganization(c, reference, files);
      expect(r.files).toBe(1);
      expect(await files.exists(key)).toBe(false);

      const tables = (await c.query<{ t: string }>(`SELECT c.table_name AS t FROM information_schema.columns c JOIN information_schema.tables b USING (table_schema, table_name) WHERE c.table_schema = 'public' AND c.column_name = 'organizationId' AND b.table_type = 'BASE TABLE'`)).rows;
      const left: string[] = [];
      for (const { t } of tables) if ((await c.query(`SELECT 1 FROM "${t}" WHERE "organizationId" = $1 LIMIT 1`, [o.orgId])).rowCount) left.push(t);
      expect(left).toEqual(['account_deletion_requests']);
      expect((await c.query('SELECT name, gstin, phone, status FROM organizations WHERE id = $1', [o.orgId])).rows).toEqual([{ name: 'Closed business', gstin: null, phone: null, status: 'suspended' }]);
      await expect(purgeOrganization(c, reference, files)).rejects.toThrow('completed');
    } finally {
      await c.end();
    }
    expect((await get(o.token, '/auth/me')).status).toBe(401);
    expect((await get(other.token, `/sales/${kept}`)).status).toBe(200);
  });
});
