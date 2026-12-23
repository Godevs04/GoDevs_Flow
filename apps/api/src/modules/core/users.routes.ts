import { Router, type Request } from 'express';
import { hasGrant, listQuerySchema, PERMISSION_RESOURCES, roleSchema, userCreateSchema, userUpdateSchema } from '@godevsflow/shared';
import { db, inTransaction, Prisma } from '../../db/client';
import { audit, diff } from '../../lib/audit';
import { refreshLiveAccess } from '../../realtime';
import { hashPassword, revokeAllForSubject } from '../../lib/auth-tokens';
import { AppError, conflict, forbidden, notFound } from '../../lib/errors';
import { idParam, isDuplicateKey, parse, parsePatch } from '../../lib/http';
import { requirePermission } from '../../middleware/auth';
import { assertRoomFor } from './limits';

export const usersRouter = Router();

const USER_INCLUDE = { roles: { select: { roleId: true } }, branches: { select: { branchId: true } } } as const;
const ROLE_INCLUDE = { permissions: { select: { permission: true } } } as const;

type UserRow = { roles: { roleId: string }[]; branches: { branchId: string }[]; allBranches: boolean; passwordHash: string; failedLoginCount: number };
/** API shape: roleIds and branchAccess as before; never the password hash. */
function publicUser<T extends UserRow>(u: T) {
  const { passwordHash: _ph, failedLoginCount: _f, roles, branches, allBranches, ...rest } = u;
  return { ...rest, roleIds: roles.map((r) => r.roleId), branchAccess: { all: allBranches, branchIds: branches.map((b) => b.branchId) } };
}
function publicRole<T extends { permissions: { permission: string }[] }>(r: T) {
  const { permissions, ...rest } = r;
  return { ...rest, permissions: permissions.map((p) => p.permission) };
}

/** Prevents privilege escalation: an actor may only hand out permissions they hold themselves. */
export function assertCanGrant(req: Request, permissions: string[]) {
  const mine = req.auth!.grants;
  const excess = permissions.filter((p) => !hasGrant(mine, p) && !(p.endsWith('.*') && mine.includes('*')));
  if (excess.length) throw forbidden('You cannot grant permissions you do not hold', { permissions: excess });
}

async function assertAssignableRoles(req: Request, roleIds: string[]) {
  const roles = await db().role.findMany({ where: { id: { in: roleIds }, archivedAt: null }, include: ROLE_INCLUDE });
  if (roles.length !== new Set(roleIds).size) throw new AppError('VALIDATION_FAILED', 'One or more roles were not found', { fields: { roleIds: 'Unknown role' } });
  for (const r of roles) assertCanGrant(req, r.permissions.map((p) => p.permission));
  return roles;
}

async function assertBranchesExist(ids: string[]) {
  if (!ids.length) return;
  const n = await db().branch.count({ where: { id: { in: ids } } });
  if (n !== new Set(ids).size) throw new AppError('VALIDATION_FAILED', 'One or more branches were not found', { fields: { branchAccess: 'Unknown branch' } });
}

function assertBranchAccessWithinActor(req: Request, access: { all: boolean; branchIds: string[] }) {
  const mine = req.auth!.branchAccess;
  if (mine.all) return;
  if (access.all || access.branchIds.some((b) => !mine.branchIds.includes(b))) throw forbidden('You can only grant access to branches you can access');
}

// ---- users ------------------------------------------------------------------

usersRouter.get('/users', requirePermission('core.user.view'), async (req, res) => {
  const { page, pageSize, q } = parse(listQuerySchema, req.query);
  const status = req.query.status === 'active' || req.query.status === 'disabled' ? req.query.status : undefined;
  const where: Prisma.UserWhereInput = {
    ...(q ? { OR: [{ name: { contains: q, mode: 'insensitive' } }, { email: { contains: q, mode: 'insensitive' } }] } : {}),
    ...(status ? { status } : {}),
  };
  const [items, total] = await Promise.all([
    db().user.findMany({ where, orderBy: { name: 'asc' }, skip: (page - 1) * pageSize, take: pageSize, include: USER_INCLUDE }),
    db().user.count({ where }),
  ]);
  res.json({ items: items.map(publicUser), page, pageSize, total });
});

usersRouter.post('/users', requirePermission('core.user.create'), async (req, res) => {
  const input = parse(userCreateSchema, req.body);
  const roles = await assertAssignableRoles(req, input.roleIds);
  assertBranchAccessWithinActor(req, input.branchAccess);
  await assertBranchesExist(input.branchAccess.branchIds);
  const { password, roleIds, branchAccess, ...rest } = input;
  const passwordHash = await hashPassword(password);
  const u = await inTransaction(async (tx) => {
    await assertRoomFor('users', req.auth!.userId);
    const created = await tx.user.create({
      data: {
        ...rest, passwordHash, allBranches: branchAccess.all,
        roles: { create: roleIds.map((roleId) => ({ roleId })) },
        branches: { create: branchAccess.all ? [] : branchAccess.branchIds.map((branchId) => ({ branchId })) },
      },
      include: USER_INCLUDE,
    });
    await audit(req, {
      action: 'user.created', entity: 'user', entityId: created.id,
      summary: `${created.name} added with role ${roles.map((r) => r.name).join(', ')}`,
      changes: { roles: roles.map((r) => r.key), branchAccess },
    });
    return created;
  }).catch((e: unknown) => {
    if (isDuplicateKey(e)) throw conflict('A user with this email already exists', { fields: { email: 'Already exists' } });
    throw e;
  });
  res.status(201).json(publicUser(u));
});

usersRouter.patch('/users/:id', requirePermission('core.user.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'User');
  const input = parse(userUpdateSchema, req.body);
  const u = await db().user.findUnique({ where: { id }, include: { ...USER_INCLUDE, roles: { include: { role: { include: ROLE_INCLUDE } } } } });
  if (!u) throw notFound('User');
  const isSelf = u.id === req.auth!.userId;
  const org = await db().organization.findUnique({ where: { id: req.auth!.organizationId }, select: { ownerUserId: true } });
  const isOwnerAccount = org?.ownerUserId === u.id;

  if (isSelf && input.status === 'disabled') throw conflict('You cannot disable your own account');
  if (isOwnerAccount && (input.status === 'disabled' || input.roleIds)) throw conflict("The organisation owner's access cannot be changed here");
  // Editing a user who holds more permissions than you is an escalation path.
  for (const ur of u.roles) assertCanGrant(req, ur.role.permissions.map((p) => p.permission));
  if (input.roleIds) await assertAssignableRoles(req, input.roleIds);
  if (input.branchAccess) {
    assertBranchAccessWithinActor(req, input.branchAccess);
    await assertBranchesExist(input.branchAccess.branchIds);
  }

  const before = publicUser(u);
  const { roleIds, branchAccess, ...scalar } = input;
  const after = await inTransaction(async (tx) => {
    if (input.status === 'active') {
      // Read again under the lock, so switching the same person on twice counts once.
      await tx.$queryRaw(Prisma.sql`SELECT id FROM users WHERE "organizationId" = ${req.auth!.organizationId}::uuid AND id = ${id}::uuid FOR UPDATE`);
      if ((await tx.user.findUnique({ where: { id }, select: { status: true } }))?.status !== 'active') await assertRoomFor('users', req.auth!.userId);
    }
    if (roleIds) {
      await tx.userRole.deleteMany({ where: { userId: id } });
      await tx.userRole.createMany({ data: roleIds.map((roleId) => ({ userId: id, roleId })) });
    }
    if (branchAccess) {
      await tx.userBranch.deleteMany({ where: { userId: id } });
      if (!branchAccess.all) await tx.userBranch.createMany({ data: branchAccess.branchIds.map((branchId) => ({ userId: id, branchId })) });
    }
    const updated = await tx.user.update({ where: { id }, data: { ...scalar, ...(branchAccess ? { allBranches: branchAccess.all } : {}) }, include: USER_INCLUDE });
    const view = publicUser(updated);
    const changes = diff(before, view, ['name', 'phone', 'roleIds', 'branchAccess', 'status']);
    if (Object.keys(changes).length) {
      const action = changes.roleIds ? 'user.roles_changed' : changes.status ? `user.${input.status}` : 'user.updated';
      await audit(req, { action, entity: 'user', entityId: id, changes, summary: `${updated.name} updated` });
    }
    return view;
  });
  if (input.status === 'disabled' && before.status !== 'disabled') await revokeAllForSubject(id, 'user_disabled');
  if (roleIds || branchAccess || input.status) await refreshLiveAccess(req.auth!.organizationId, id);
  res.json(after);
});

// ---- roles ------------------------------------------------------------------

usersRouter.get('/permissions/catalog', requirePermission('core.role.view'), (req, res) => {
  res.json({ modules: PERMISSION_RESOURCES, activeModules: req.auth!.activeModules });
});

usersRouter.get('/roles', requirePermission('core.role.view'), async (_req, res) => {
  const roles = await db().role.findMany({
    where: { archivedAt: null },
    orderBy: [{ system: 'desc' }, { name: 'asc' }],
    include: { ...ROLE_INCLUDE, _count: { select: { users: true } } },
  });
  res.json({ items: roles.map(({ _count, ...r }) => ({ ...publicRole(r), userCount: _count.users })) });
});

usersRouter.post('/roles', requirePermission('core.role.manage'), async (req, res) => {
  const input = parse(roleSchema, req.body);
  assertCanGrant(req, input.permissions);
  const key = `custom_${input.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 30)}_${Date.now().toString(36)}`;
  const { permissions, ...rest } = input;
  const r = await inTransaction(async (tx) => {
    const created = await tx.role.create({ data: { ...rest, key, system: false, permissions: { create: [...new Set(permissions)].map((permission) => ({ permission })) } }, include: ROLE_INCLUDE });
    await audit(req, { action: 'role.created', entity: 'role', entityId: created.id, summary: `Role ${created.name} created`, changes: { permissions } });
    return publicRole(created);
  });
  res.status(201).json(r);
});

usersRouter.patch('/roles/:id', requirePermission('core.role.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Role');
  const input = parsePatch(roleSchema.partial(), req.body);
  const found = await db().role.findFirst({ where: { id, archivedAt: null }, include: ROLE_INCLUDE });
  if (!found) throw notFound('Role');
  if (found.locked) throw conflict('The Owner role cannot be edited');
  const before = publicRole(found);
  assertCanGrant(req, before.permissions);
  if (input.permissions) assertCanGrant(req, input.permissions);
  const { permissions, ...rest } = input;
  const r = await inTransaction(async (tx) => {
    if (permissions) {
      await tx.rolePermission.deleteMany({ where: { roleId: id } });
      await tx.rolePermission.createMany({ data: [...new Set(permissions)].map((permission) => ({ roleId: id, permission })) });
    }
    const after = publicRole(await tx.role.update({ where: { id }, data: rest, include: ROLE_INCLUDE }));
    const changes = diff(before, after, ['name', 'description', 'permissions']);
    if (changes.permissions) {
      const from = new Set(before.permissions);
      const to = new Set(after.permissions);
      changes.permissions = { from: [...from].filter((p) => !to.has(p)), to: [...to].filter((p) => !from.has(p)) };
    }
    await audit(req, { action: 'role.permissions_changed', entity: 'role', entityId: id, summary: `Role ${after.name} updated`, changes });
    return after;
  });
  if (permissions) await refreshLiveAccess(req.auth!.organizationId);
  res.json(r);
});

usersRouter.delete('/roles/:id', requirePermission('core.role.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Role');
  const r = await db().role.findFirst({ where: { id, archivedAt: null } });
  if (!r) throw notFound('Role');
  if (r.system) throw conflict('Built-in roles cannot be deleted');
  const inUse = await db().userRole.count({ where: { roleId: id } });
  if (inUse) throw conflict(`This role is assigned to ${inUse} user(s). Reassign them first.`);
  await inTransaction(async (tx) => {
    await tx.role.update({ where: { id }, data: { archivedAt: new Date() } });
    await audit(req, { action: 'role.deleted', entity: 'role', entityId: id, summary: `Role ${r.name} deleted` });
  });
  res.status(204).end();
});
