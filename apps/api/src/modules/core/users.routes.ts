import { Router, type Request } from 'express';
import { Types } from 'mongoose';
import {
  hasGrant, listQuerySchema, PERMISSION_RESOURCES, roleSchema, userCreateSchema, userUpdateSchema,
} from '@godevsflow/shared';
import { audit, diff } from '../../lib/audit';
import { hashPassword, revokeAllForSubject } from '../../lib/auth-tokens';
import { AppError, conflict, forbidden, notFound } from '../../lib/errors';
import { escapeRegex, idParam, isDuplicateKey, parse, parsePatch } from '../../lib/http';
import { requirePermission } from '../../middleware/auth';
import { Branch, Organization, Role, Subscription, User } from '../../models';

export const usersRouter = Router();

/** Prevents privilege escalation: an actor may only hand out permissions they hold themselves. */
function assertCanGrant(req: Request, permissions: string[]) {
  const mine = req.auth!.grants;
  const excess = permissions.filter((p) => !hasGrant(mine, p) && !(p.endsWith('.*') && mine.includes('*')));
  if (excess.length) throw forbidden('You cannot grant permissions you do not hold', { permissions: excess });
}

async function assertAssignableRoles(req: Request, roleIds: string[]) {
  const roles = await Role.find({ _id: { $in: roleIds.map((id) => new Types.ObjectId(id)) }, archivedAt: null }).lean();
  if (roles.length !== new Set(roleIds).size) throw new AppError('VALIDATION_FAILED', 'One or more roles were not found', { fields: { roleIds: 'Unknown role' } });
  for (const r of roles) assertCanGrant(req, r.permissions);
  return roles;
}

async function assertBranchesExist(ids: string[]) {
  if (!ids.length) return;
  const n = await Branch.countDocuments({ _id: { $in: ids.map((id) => new Types.ObjectId(id)) } });
  if (n !== new Set(ids).size) throw new AppError('VALIDATION_FAILED', 'One or more branches were not found', { fields: { branchAccess: 'Unknown branch' } });
}

function assertBranchAccessWithinActor(req: Request, access: { all: boolean; branchIds: string[] }) {
  const mine = req.auth!.branchAccess;
  if (mine.all) return;
  if (access.all || access.branchIds.some((b) => !mine.branchIds.includes(b))) {
    throw forbidden('You can only grant access to branches you can access');
  }
}

const publicUser = (u: Record<string, unknown>) => {
  const { passwordHash: _ph, failedLoginCount: _f, ...rest } = u;
  return rest;
};

// ---- users ------------------------------------------------------------------

usersRouter.get('/users', requirePermission('core.user.view'), async (req, res) => {
  const { page, pageSize, q } = parse(listQuerySchema, req.query);
  const filter: Record<string, unknown> = {};
  if (q) filter.$or = [{ name: new RegExp(escapeRegex(q), 'i') }, { email: new RegExp(escapeRegex(q), 'i') }];
  if (req.query.status === 'active' || req.query.status === 'disabled') filter.status = req.query.status;
  const [items, total] = await Promise.all([
    User.find(filter).sort({ name: 1 }).skip((page - 1) * pageSize).limit(pageSize).lean(),
    User.countDocuments(filter),
  ]);
  res.json({ items: items.map(publicUser), page, pageSize, total });
});

usersRouter.post('/users', requirePermission('core.user.create'), async (req, res) => {
  const input = parse(userCreateSchema, req.body);
  const sub = await Subscription.findOne({}).lean();
  const limit = sub?.limits?.users;
  if (limit != null && (await User.countDocuments({ status: 'active' })) >= limit) {
    throw new AppError('LIMIT_REACHED', `Your plan allows ${limit} active users. Upgrade to add more.`, { kind: 'users', limit });
  }
  const roles = await assertAssignableRoles(req, input.roleIds);
  assertBranchAccessWithinActor(req, input.branchAccess);
  await assertBranchesExist(input.branchAccess.branchIds);
  try {
    const { password, ...rest } = input;
    const u = await User.create({ ...rest, passwordHash: await hashPassword(password) });
    await audit(req, {
      action: 'user.created', entity: 'user', entityId: u._id,
      summary: `${u.name} added with role ${roles.map((r) => r.name).join(', ')}`,
      changes: { roles: roles.map((r) => r.key), branchAccess: input.branchAccess },
    });
    res.status(201).json(publicUser(u.toObject()));
  } catch (e) {
    if (isDuplicateKey(e)) throw conflict('A user with this email already exists', { fields: { email: 'Already exists' } });
    throw e;
  }
});

usersRouter.patch('/users/:id', requirePermission('core.user.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'User');
  const input = parse(userUpdateSchema, req.body);
  const u = await User.findById(id);
  if (!u) throw notFound('User');
  const isSelf = u._id.equals(req.auth!.userId);
  const org = await Organization.findById(req.auth!.organizationId, { ownerUserId: 1 }).lean();
  const isOwnerAccount = org?.ownerUserId?.equals(u._id);

  if (isSelf && input.status === 'disabled') throw conflict('You cannot disable your own account');
  if (isOwnerAccount && (input.status === 'disabled' || input.roleIds)) throw conflict("The organisation owner's access cannot be changed here");
  // Editing a user who holds more permissions than you is an escalation path.
  const currentRoles = await Role.find({ _id: { $in: u.roleIds } }).lean();
  for (const r of currentRoles) assertCanGrant(req, r.permissions);
  if (input.roleIds) await assertAssignableRoles(req, input.roleIds);
  if (input.branchAccess) {
    assertBranchAccessWithinActor(req, input.branchAccess);
    await assertBranchesExist(input.branchAccess.branchIds);
  }

  const before = u.toObject();
  u.set(input);
  await u.save();
  const changes = diff(before, u.toObject(), ['name', 'phone', 'roleIds', 'branchAccess', 'status']);
  if (input.status === 'disabled' && before.status !== 'disabled') await revokeAllForSubject(u._id, 'user_disabled');
  if (Object.keys(changes).length) {
    const action = changes.roleIds ? 'user.roles_changed' : changes.status ? `user.${input.status}` : 'user.updated';
    await audit(req, { action, entity: 'user', entityId: u._id, changes, summary: `${u.name} updated` });
  }
  res.json(publicUser(u.toObject()));
});

// ---- roles ------------------------------------------------------------------

usersRouter.get('/permissions/catalog', requirePermission('core.role.view'), (req, res) => {
  res.json({ modules: PERMISSION_RESOURCES, activeModules: req.auth!.activeModules });
});

usersRouter.get('/roles', requirePermission('core.role.view'), async (_req, res) => {
  const roles = await Role.find({ archivedAt: null }).sort({ system: -1, name: 1 }).lean();
  const counts = await User.aggregate<{ _id: Types.ObjectId; n: number }>([{ $unwind: '$roleIds' }, { $group: { _id: '$roleIds', n: { $sum: 1 } } }]);
  const byRole = new Map(counts.map((c) => [String(c._id), c.n]));
  res.json({ items: roles.map((r) => ({ ...r, userCount: byRole.get(String(r._id)) ?? 0 })) });
});

usersRouter.post('/roles', requirePermission('core.role.manage'), async (req, res) => {
  const input = parse(roleSchema, req.body);
  assertCanGrant(req, input.permissions);
  const key = `custom_${input.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 30)}_${Date.now().toString(36)}`;
  const r = await Role.create({ ...input, key, system: false });
  await audit(req, { action: 'role.created', entity: 'role', entityId: r._id, summary: `Role ${r.name} created`, changes: { permissions: r.permissions } });
  res.status(201).json(r);
});

usersRouter.patch('/roles/:id', requirePermission('core.role.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Role');
  const input = parsePatch(roleSchema.partial(), req.body);
  const r = await Role.findOne({ _id: id, archivedAt: null });
  if (!r) throw notFound('Role');
  if (r.locked) throw conflict('The Owner role cannot be edited');
  assertCanGrant(req, r.permissions);
  if (input.permissions) assertCanGrant(req, input.permissions);
  const before = r.toObject();
  r.set(input);
  await r.save();
  const changes = diff(before, r.toObject(), ['name', 'description', 'permissions']);
  if (changes.permissions) {
    const from = new Set(before.permissions);
    const to = new Set(r.permissions);
    changes.permissions = { from: [...from].filter((p) => !to.has(p)), to: [...to].filter((p) => !from.has(p)) };
  }
  await audit(req, { action: 'role.permissions_changed', entity: 'role', entityId: r._id, summary: `Role ${r.name} updated`, changes });
  res.json(r);
});

usersRouter.delete('/roles/:id', requirePermission('core.role.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Role');
  const r = await Role.findOne({ _id: id, archivedAt: null });
  if (!r) throw notFound('Role');
  if (r.system) throw conflict('Built-in roles cannot be deleted');
  const inUse = await User.countDocuments({ roleIds: r._id });
  if (inUse) throw conflict(`This role is assigned to ${inUse} user(s). Reassign them first.`);
  r.archivedAt = new Date();
  await r.save();
  await audit(req, { action: 'role.deleted', entity: 'role', entityId: r._id, summary: `Role ${r.name} deleted` });
  res.status(204).end();
});
