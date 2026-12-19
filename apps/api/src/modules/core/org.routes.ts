import { Router, type Request } from 'express';
import { Types } from 'mongoose';
import { branchSchema, organizationUpdateSchema, warehouseSchema } from '@godevsflow/shared';
import { audit, diff } from '../../lib/audit';
import { AppError, conflict, notFound } from '../../lib/errors';
import { idParam, isDuplicateKey, parse, parsePatch } from '../../lib/http';
import { requirePermission } from '../../middleware/auth';
import { Branch, Organization, Subscription, Warehouse } from '../../models';

export const orgRouter = Router();

/** Restricts a branch query to the branches the user may see. */
export function branchFilter(req: Request): Record<string, unknown> {
  const a = req.auth!.branchAccess;
  return a.all ? {} : { _id: { $in: a.branchIds.map((id) => new Types.ObjectId(id)) } };
}

async function assertWithinLimit(kind: 'branches' | 'warehouses', current: number) {
  const sub = await Subscription.findOne({}).lean();
  const limit = sub?.limits?.[kind];
  if (limit != null && current >= limit) {
    throw new AppError('LIMIT_REACHED', `Your plan allows ${limit} ${kind}. Upgrade to add more.`, { kind, limit });
  }
}

// ---- organisation profile ---------------------------------------------------

const ORG_FIELDS = ['name', 'legalName', 'gstin', 'pan', 'phone', 'email', 'timezone', 'address'];

orgRouter.get('/organization', requirePermission('core.organization.view'), async (req, res) => {
  const org = await Organization.findById(req.auth!.organizationId).lean();
  res.json(org);
});

orgRouter.patch('/organization', requirePermission('core.organization.configure'), async (req, res) => {
  const input = parse(organizationUpdateSchema, req.body);
  const org = await Organization.findById(req.auth!.organizationId);
  if (!org) throw notFound('Organisation');
  const before = org.toObject();
  const { address, ...rest } = input;
  org.set(rest);
  if (address) org.set('address', { ...(before.address ?? {}), ...address });
  await org.save();
  const changes = diff(before, org.toObject(), ORG_FIELDS);
  if (Object.keys(changes).length) await audit(req, { action: 'organization.updated', entity: 'organization', entityId: org._id, changes, summary: 'Organisation profile updated' });
  res.json(org);
});

// ---- branches ---------------------------------------------------------------

orgRouter.get('/branches', requirePermission('core.branch.view'), async (req, res) => {
  const includeArchived = req.query.archived === 'true';
  const branches = await Branch.find({ ...branchFilter(req), ...(includeArchived ? {} : { archivedAt: null }) }).sort({ isDefault: -1, name: 1 }).lean();
  const counts = await Warehouse.aggregate<{ _id: Types.ObjectId; n: number }>([
    { $match: { archivedAt: null } },
    { $group: { _id: '$branchId', n: { $sum: 1 } } },
  ]);
  const byBranch = new Map(counts.map((c) => [String(c._id), c.n]));
  res.json({ items: branches.map((b) => ({ ...b, warehouseCount: byBranch.get(String(b._id)) ?? 0 })) });
});

orgRouter.post('/branches', requirePermission('core.branch.create'), async (req, res) => {
  const input = parse(branchSchema, req.body);
  await assertWithinLimit('branches', await Branch.countDocuments({ archivedAt: null }));
  try {
    const b = await Branch.create(input);
    await audit(req, { action: 'branch.created', entity: 'branch', entityId: b._id, branchId: b._id, summary: `Branch ${b.name} (${b.code}) created` });
    res.status(201).json(b);
  } catch (e) {
    if (isDuplicateKey(e)) throw conflict(`Branch code ${input.code} is already used`, { fields: { code: 'Already used' } });
    throw e;
  }
});

orgRouter.patch('/branches/:id', requirePermission('core.branch.edit', { branchFrom: (r) => String(r.params.id) }), async (req, res) => {
  const id = idParam(req, 'id', 'Branch');
  const input = parsePatch(branchSchema.partial(), req.body); // `archived` is handled separately below
  const b = await Branch.findById(id);
  if (!b) throw notFound('Branch');
  const before = b.toObject();
  const archive = req.body?.archived;
  if (archive === true) {
    if (b.isDefault) throw conflict('The default branch cannot be archived');
    b.archivedAt = new Date();
  } else if (archive === false) b.archivedAt = undefined;
  b.set(input);
  try {
    await b.save();
  } catch (e) {
    if (isDuplicateKey(e)) throw conflict('Branch code is already used', { fields: { code: 'Already used' } });
    throw e;
  }
  await audit(req, { action: archive === true ? 'branch.archived' : 'branch.updated', entity: 'branch', entityId: b._id, branchId: b._id, changes: diff(before, b.toObject(), ['name', 'code', 'gstin', 'phone', 'address', 'archivedAt']) });
  res.json(b);
});

// ---- warehouses -------------------------------------------------------------

orgRouter.get('/warehouses', requirePermission('core.warehouse.view'), async (req, res) => {
  const filter: Record<string, unknown> = { archivedAt: null };
  if (typeof req.query.branchId === 'string' && Types.ObjectId.isValid(req.query.branchId)) filter.branchId = new Types.ObjectId(req.query.branchId);
  const a = req.auth!.branchAccess;
  if (!a.all) filter.branchId = filter.branchId && a.branchIds.includes(String(filter.branchId)) ? filter.branchId : { $in: a.branchIds.map((x) => new Types.ObjectId(x)) };
  res.json({ items: await Warehouse.find(filter).sort({ name: 1 }).lean() });
});

orgRouter.post('/warehouses', requirePermission('core.warehouse.create', { branchFrom: (r) => r.body?.branchId }), async (req, res) => {
  const input = parse(warehouseSchema, req.body);
  const branch = await Branch.findOne({ _id: input.branchId, archivedAt: null });
  if (!branch) throw new AppError('VALIDATION_FAILED', 'Choose a valid branch', { fields: { branchId: 'Branch not found' } });
  await assertWithinLimit('warehouses', await Warehouse.countDocuments({ archivedAt: null }));
  try {
    const w = await Warehouse.create(input);
    await audit(req, { action: 'warehouse.created', entity: 'warehouse', entityId: w._id, branchId: branch._id, summary: `Warehouse ${w.name} (${w.code}) created in ${branch.name}` });
    res.status(201).json(w);
  } catch (e) {
    if (isDuplicateKey(e)) throw conflict(`Warehouse code ${input.code} is already used`, { fields: { code: 'Already used' } });
    throw e;
  }
});

orgRouter.patch('/warehouses/:id', requirePermission('core.warehouse.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Warehouse');
  const w = await Warehouse.findById(id);
  if (!w) throw notFound('Warehouse');
  const a = req.auth!.branchAccess;
  if (!a.all && !a.branchIds.includes(String(w.branchId))) throw notFound('Warehouse');
  const input = parsePatch(warehouseSchema.omit({ branchId: true }).partial(), req.body);
  const before = w.toObject();
  w.set(input);
  if (req.body?.archived === true) w.archivedAt = new Date();
  try {
    await w.save();
  } catch (e) {
    if (isDuplicateKey(e)) throw conflict('Warehouse code is already used', { fields: { code: 'Already used' } });
    throw e;
  }
  await audit(req, { action: req.body?.archived ? 'warehouse.archived' : 'warehouse.updated', entity: 'warehouse', entityId: w._id, branchId: w.branchId, changes: diff(before, w.toObject(), ['name', 'code', 'type', 'archivedAt']) });
  res.json(w);
});
