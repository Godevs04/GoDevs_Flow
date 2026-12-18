import { describe, expect, it } from 'vitest';
import { api, auth, login, PASSWORD, registerOrg, roleId, useDatabase } from './helpers';

useDatabase();

async function addUser(ownerToken: string, roleKey: string, branchAccess: { all: boolean; branchIds: string[] } = { all: true, branchIds: [] }) {
  const email = `${roleKey}-${Math.random().toString(36).slice(2, 8)}@example.test`;
  const res = await api().post('/api/v1/users').set(auth(ownerToken)).send({
    name: `User ${roleKey}`, email, password: PASSWORD, roleIds: [await roleId(ownerToken, roleKey)], branchAccess,
  });
  if (res.status !== 201) throw new Error(JSON.stringify(res.body));
  return { id: res.body._id as string, token: await login(email) };
}

describe('RBAC enforcement', () => {
  it('denies operations outside the role and names the missing permission', async () => {
    const owner = await registerOrg();
    const cashier = await addUser(owner.token, 'auditor');
    const res = await api().post('/api/v1/branches').set(auth(cashier.token)).send({ name: 'North', code: 'NORTH' });
    expect(res.status).toBe(403);
    expect(res.body.error.details.permission).toBe('core.branch.create');
    // Auditor can read.
    expect((await api().get('/api/v1/branches').set(auth(cashier.token))).status).toBe(200);
  });

  it('navigation only lists what the user may open', async () => {
    const owner = await registerOrg();
    const auditor = await addUser(owner.token, 'auditor');
    const me = await api().get('/api/v1/auth/me').set(auth(auditor.token));
    const paths = me.body.navigation.map((n: { path: string }) => n.path);
    expect(paths).toContain('/app/audit');
    expect(paths).not.toContain('/app/modules');
  });

  it('custom roles take effect on the next request', async () => {
    const owner = await registerOrg();
    const role = await api().post('/api/v1/roles').set(auth(owner.token)).send({ name: 'Branch clerk', permissions: ['core.branch.view'] });
    expect(role.status).toBe(201);
    const email = `clerk-${Date.now()}@example.test`;
    const u = await api().post('/api/v1/users').set(auth(owner.token)).send({ name: 'Clerk', email, password: PASSWORD, roleIds: [role.body._id], branchAccess: { all: true, branchIds: [] } });
    const token = await login(email);
    expect((await api().post('/api/v1/branches').set(auth(token)).send({ name: 'East', code: 'EAST' })).status).toBe(403);
    await api().patch(`/api/v1/roles/${role.body._id}`).set(auth(owner.token)).send({ permissions: ['core.branch.view', 'core.branch.create'] });
    expect((await api().post('/api/v1/branches').set(auth(token)).send({ name: 'East', code: 'EAST' })).status).toBe(201);
    expect(u.status).toBe(201);
    const logs = await api().get('/api/v1/audit-logs?action=role.').set(auth(owner.token));
    expect(logs.body.items.map((l: { action: string }) => l.action)).toEqual(expect.arrayContaining(['role.created', 'role.permissions_changed']));
  });

  it('prevents privilege escalation through roles and user edits', async () => {
    const owner = await registerOrg();
    const limitedRole = await api().post('/api/v1/roles').set(auth(owner.token)).send({ name: 'Role admin', permissions: ['core.role.view', 'core.role.manage', 'core.user.view', 'core.user.edit', 'core.user.create'] });
    const email = `ra-${Date.now()}@example.test`;
    await api().post('/api/v1/users').set(auth(owner.token)).send({ name: 'RA', email, password: PASSWORD, roleIds: [limitedRole.body._id], branchAccess: { all: true, branchIds: [] } });
    const token = await login(email);

    // Cannot create a role with permissions it lacks.
    const r1 = await api().post('/api/v1/roles').set(auth(token)).send({ name: 'Sneaky', permissions: ['core.module.configure'] });
    expect(r1.status).toBe(403);
    // Cannot widen its own role.
    const r2 = await api().patch(`/api/v1/roles/${limitedRole.body._id}`).set(auth(token)).send({ permissions: ['core.*'] });
    expect(r2.status).toBe(403);
    // Cannot assign Org Admin to anyone.
    const r3 = await api().post('/api/v1/users').set(auth(token)).send({ name: 'Xavier', email: `x-${Date.now()}@example.test`, password: PASSWORD, roleIds: [await roleId(owner.token, 'org_admin')], branchAccess: { all: true, branchIds: [] } });
    expect(r3.status).toBe(403);
    // Nobody can create a role with '*'.
    expect((await api().post('/api/v1/roles').set(auth(owner.token)).send({ name: 'God', permissions: ['*'] })).status).toBe(422);
  });

  it('protects the Owner role and the owner account', async () => {
    const owner = await registerOrg();
    const ownerRole = await roleId(owner.token, 'owner');
    expect((await api().patch(`/api/v1/roles/${ownerRole}`).set(auth(owner.token)).send({ permissions: [] })).status).toBe(409);
    expect((await api().delete(`/api/v1/roles/${ownerRole}`).set(auth(owner.token))).status).toBe(409);
    const me = (await api().get('/api/v1/users').set(auth(owner.token))).body.items[0]._id;
    expect((await api().patch(`/api/v1/users/${me}`).set(auth(owner.token)).send({ status: 'disabled' })).status).toBe(409);
  });

  it('refuses to delete a role that is in use', async () => {
    const owner = await registerOrg();
    await addUser(owner.token, 'cashier');
    const role = await api().post('/api/v1/roles').set(auth(owner.token)).send({ name: 'Temp', permissions: ['core.branch.view'] });
    await api().post('/api/v1/users').set(auth(owner.token)).send({ name: 'Temp user', email: `t-${Date.now()}@example.test`, password: PASSWORD, roleIds: [role.body._id], branchAccess: { all: true, branchIds: [] } });
    expect((await api().delete(`/api/v1/roles/${role.body._id}`).set(auth(owner.token))).status).toBe(409);
  });
});

describe('branch-level access', () => {
  it('restricts branch-scoped users to their branches', async () => {
    const owner = await registerOrg();
    const north = await api().post('/api/v1/branches').set(auth(owner.token)).send({ name: 'North', code: 'NORTH' });
    const main = (await api().get('/api/v1/branches').set(auth(owner.token))).body.items.find((b: { code: string }) => b.code === 'MAIN')._id;
    const role = await api().post('/api/v1/roles').set(auth(owner.token)).send({ name: 'Site lead', permissions: ['core.branch.view', 'core.warehouse.view', 'core.warehouse.edit', 'core.warehouse.create'] });
    const email = `lead-${Date.now()}@example.test`;
    await api().post('/api/v1/users').set(auth(owner.token)).send({ name: 'Lead', email, password: PASSWORD, roleIds: [role.body._id], branchAccess: { all: false, branchIds: [north.body._id] } });
    const mgr = { token: await login(email) };

    const branches = await api().get('/api/v1/branches').set(auth(mgr.token));
    expect(branches.body.items.map((b: { code: string }) => b.code)).toEqual(['NORTH']);

    const whs = await api().get('/api/v1/warehouses').set(auth(mgr.token));
    expect(whs.body.items).toHaveLength(0); // MAIN-ST belongs to MAIN
    const mainWh = (await api().get('/api/v1/warehouses').set(auth(owner.token))).body.items[0]._id;
    // Out-of-scope records are invisible (404), and creating into another branch is refused (403).
    expect((await api().patch(`/api/v1/warehouses/${mainWh}`).set(auth(mgr.token)).send({ name: 'Renamed' })).status).toBe(404);
    expect((await api().post('/api/v1/warehouses').set(auth(mgr.token)).send({ name: 'Back room', code: 'BR', branchId: main })).status).toBe(403);
    expect((await api().post('/api/v1/warehouses').set(auth(mgr.token)).send({ name: 'North store', code: 'N-ST', branchId: north.body._id })).status).toBe(201);
  });

  it('a branch-scoped admin cannot grant all-branch access', async () => {
    const owner = await registerOrg();
    const north = await api().post('/api/v1/branches').set(auth(owner.token)).send({ name: 'North', code: 'NORTH' });
    const admin = await addUser(owner.token, 'org_admin', { all: false, branchIds: [north.body._id] });
    const res = await api().post('/api/v1/users').set(auth(admin.token)).send({
      name: 'Everywhere', email: `ev-${Date.now()}@example.test`, password: PASSWORD, roleIds: [await roleId(owner.token, 'cashier')], branchAccess: { all: true, branchIds: [] },
    });
    expect(res.status).toBe(403);
  });
});

describe('plan limits', () => {
  it('enforces the branch limit from the subscription', async () => {
    const owner = await registerOrg();
    // Growth test plan allows 3 branches; MAIN exists.
    expect((await api().post('/api/v1/branches').set(auth(owner.token)).send({ name: 'B2', code: 'B2' })).status).toBe(201);
    expect((await api().post('/api/v1/branches').set(auth(owner.token)).send({ name: 'B3', code: 'B3' })).status).toBe(201);
    const over = await api().post('/api/v1/branches').set(auth(owner.token)).send({ name: 'B4', code: 'B4' });
    expect(over.status).toBe(409);
    expect(over.body.error.code).toBe('LIMIT_REACHED');
  });

  it('rejects duplicate branch codes with a field error', async () => {
    const owner = await registerOrg();
    const dup = await api().post('/api/v1/branches').set(auth(owner.token)).send({ name: 'Again', code: 'main' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.details.fields.code).toBeDefined();
  });
});
