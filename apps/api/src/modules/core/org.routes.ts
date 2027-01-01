import { Router, type Request } from 'express';
import { branchSchema, organizationUpdateSchema, warehouseSchema } from '@godevsflow/shared';
import { db, inTransaction, Prisma } from '../../db/client';
import { audit, diff } from '../../lib/audit';
import { AppError, conflict, notFound } from '../../lib/errors';
import { emptied, idParam, isDuplicateKey, parse, parsePatch } from '../../lib/http';
import { uid } from '../../lib/list';
import { requirePermission } from '../../middleware/auth';
import { assertRoomFor } from './limits';
import { assertComposition, assertConfirmed, gstinChangeOf, gstinHistory, recordGstin } from './gst-registration';

export const orgRouter = Router();

/** Two people changing a GSTIN at once would leave a wrong history. */
const unchangedMeanwhile = (read: { gstin: string | null; gstScheme?: string }, locked: unknown) => {
  const now = (locked as { gstin: string | null; gstScheme?: string }[])[0];
  if ((read.gstin ?? null) !== (now?.gstin ?? null) || read.gstScheme !== now?.gstScheme) throw conflict('Somebody else changed the GSTIN just now. Load the page again.');
};

/** Restricts a branch query to the branches the user may see (Prisma where fragment on branches.id). */
export function branchFilter(req: Request): { id?: { in: string[] } } {
  const a = req.auth!.branchAccess;
  return a.all ? {} : { id: { in: [...a.branchIds] } };
}

const dup = (e: unknown, message: string) => {
  if (isDuplicateKey(e)) throw conflict(message, { fields: { code: 'Already used' } });
  throw e;
};

// ---- organisation profile ---------------------------------------------------

const ORG_FIELDS = ['name', 'legalName', 'gstin', 'gstScheme', 'pan', 'phone', 'email', 'timezone', 'address'];

orgRouter.get('/organization', requirePermission('core.organization.view'), async (req, res) => {
  res.json(await db().organization.findUnique({ where: { id: req.auth!.organizationId } }));
});

orgRouter.patch('/organization', requirePermission('core.organization.configure'), async (req, res) => {
  const input = parsePatch(organizationUpdateSchema, req.body);
  const before = await db().organization.findUnique({ where: { id: req.auth!.organizationId } });
  if (!before) throw notFound('Organisation');
  const { address, ...rest } = input;
  const cleared = emptied(rest, ['legalName', 'gstin', 'pan', 'phone', 'email']);
  const change = gstinChangeOf(req);
  const toComposition = rest.gstScheme === 'composition' && before.gstScheme !== 'composition';
  if (toComposition) assertConfirmed(change);
  const org = await inTransaction(async (tx) => {
    const gstin = 'gstin' in rest ? rest.gstin : before.gstin;
    const moved = (before.gstin ?? null) !== (gstin ?? null);
    if (moved || (rest.gstScheme && rest.gstScheme !== before.gstScheme)) {
      unchangedMeanwhile(before, await tx.$queryRaw(Prisma.sql`SELECT gstin, "gstScheme" FROM organizations WHERE id = ${before.id}::uuid FOR UPDATE`));
      await recordGstin(req, { branchId: null, before, after: { gstin, gstScheme: rest.gstScheme ?? before.gstScheme } }, change);
      const copies = moved && before.gstin ? await tx.branch.findMany({ where: { gstin: before.gstin }, select: { id: true }, orderBy: { id: 'asc' } }) : [];
      for (const { id } of copies) await recordGstin(req, { branchId: id, before, after: { gstin } }, change);
    }
    // The first branch got its own copy of the GSTIN at signup. A copy follows, so that a corrected or ended registration holds for every bill.
    if ('gstin' in rest && before.gstin && before.gstin !== rest.gstin) await tx.branch.updateMany({ where: { gstin: before.gstin }, data: { gstin: rest.gstin ?? null } });
    const saved = await tx.organization.update({
      where: { id: before.id },
      data: { ...rest, ...cleared, ...(address ? { address: { ...((before.address as Record<string, unknown> | null) ?? {}), ...address } } : {}) },
    });
    await assertComposition(before.id);
    return saved;
  });
  const changes = diff(before, org, ORG_FIELDS);
  if (Object.keys(changes).length) await audit(req, { action: 'organization.updated', entity: 'organization', entityId: org.id, changes, summary: toComposition ? 'Composition scheme chosen, its conditions confirmed' : 'Organisation profile updated' });
  res.json(org);
});

/** Which GSTIN counted when, for the business and its branches. */
orgRouter.get('/organization/gst-registrations', requirePermission('core.organization.view'), async (_req, res) => {
  res.json({ items: await gstinHistory() });
});

// ---- branches ---------------------------------------------------------------

orgRouter.get('/branches', requirePermission('core.branch.view'), async (req, res) => {
  const includeArchived = req.query.archived === 'true';
  const branches = await db().branch.findMany({
    where: { ...branchFilter(req), ...(includeArchived ? {} : { archivedAt: null }) },
    orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
    include: { _count: { select: { warehouses: { where: { archivedAt: null } } } } },
  });
  res.json({ items: branches.map(({ _count, ...b }) => ({ ...b, warehouseCount: _count.warehouses })) });
});

orgRouter.post('/branches', requirePermission('core.branch.create'), async (req, res) => {
  const input = parse(branchSchema, req.body);
  const b = await inTransaction(async (tx) => {
    await assertRoomFor('branches', req.auth!.userId);
    const created = await tx.branch.create({ data: input });
    await assertComposition(created.organizationId);
    return created;
  }).catch((e: unknown) => dup(e, `Branch code ${input.code} is already used`));
  await audit(req, { action: 'branch.created', entity: 'branch', entityId: b.id, branchId: b.id, summary: `Branch ${b.name} (${b.code}) created` });
  res.status(201).json(b);
});

orgRouter.patch('/branches/:id', requirePermission('core.branch.edit', { branchFrom: (r) => String(r.params.id) }), async (req, res) => {
  const id = idParam(req, 'id', 'Branch');
  const input = parsePatch(branchSchema.partial(), req.body); // `archived` is handled separately below
  const before = await db().branch.findUnique({ where: { id } });
  if (!before) throw notFound('Branch');
  const archive = (req.body as { archived?: unknown } | undefined)?.archived;
  if (archive === true && before.isDefault) throw conflict('The default branch cannot be archived');
  const b = await inTransaction(async (tx) => {
    if (archive === false) {
      await tx.$queryRaw(Prisma.sql`SELECT id FROM branches WHERE "organizationId" = ${before.organizationId}::uuid AND id = ${id}::uuid FOR UPDATE`);
      if ((await tx.branch.findUnique({ where: { id }, select: { archivedAt: true } }))?.archivedAt) await assertRoomFor('branches', req.auth!.userId);
    }
    if ('gstin' in input && (before.gstin ?? null) !== (input.gstin ?? null)) {
      unchangedMeanwhile(before, await tx.$queryRaw(Prisma.sql`SELECT gstin FROM branches WHERE "organizationId" = ${before.organizationId}::uuid AND id = ${id}::uuid FOR UPDATE`));
      await recordGstin(req, { branchId: id, before, after: input }, gstinChangeOf(req));
    }
    const saved = await tx.branch.update({ where: { id }, data: { ...input, ...emptied(input, ['gstin', 'phone']), ...(archive === true ? { archivedAt: new Date() } : archive === false ? { archivedAt: null } : {}) } });
    await assertComposition(before.organizationId);
    return saved;
  })
    .catch((e: unknown) => dup(e, 'Branch code is already used'));
  await audit(req, { action: archive === true ? 'branch.archived' : 'branch.updated', entity: 'branch', entityId: b.id, branchId: b.id, changes: diff(before, b, ['name', 'code', 'gstin', 'phone', 'address', 'archivedAt']) });
  res.json(b);
});

// ---- warehouses -------------------------------------------------------------

orgRouter.get('/warehouses', requirePermission('core.warehouse.view'), async (req, res) => {
  const requested = uid(req.query.branchId);
  const a = req.auth!.branchAccess;
  const branchId = a.all ? requested : requested && a.branchIds.includes(requested) ? requested : { in: [...a.branchIds] };
  res.json({ items: await db().warehouse.findMany({ where: { archivedAt: null, ...(branchId ? { branchId } : {}) }, orderBy: { name: 'asc' } }) });
});

orgRouter.post('/warehouses', requirePermission('core.warehouse.create', { branchFrom: (r) => (r.body as { branchId?: string } | undefined)?.branchId }), async (req, res) => {
  const input = parse(warehouseSchema, req.body);
  const branch = await db().branch.findFirst({ where: { id: input.branchId, archivedAt: null } });
  if (!branch) throw new AppError('VALIDATION_FAILED', 'Choose a valid branch', { fields: { branchId: 'Branch not found' } });
  const w = await inTransaction(async (tx) => {
    await assertRoomFor('warehouses', req.auth!.userId);
    return tx.warehouse.create({ data: input });
  }).catch((e: unknown) => dup(e, `Warehouse code ${input.code} is already used`));
  await audit(req, { action: 'warehouse.created', entity: 'warehouse', entityId: w.id, branchId: branch.id, summary: `Warehouse ${w.name} (${w.code}) created in ${branch.name}` });
  res.status(201).json(w);
});

orgRouter.patch('/warehouses/:id', requirePermission('core.warehouse.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Warehouse');
  const before = await db().warehouse.findUnique({ where: { id } });
  if (!before) throw notFound('Warehouse');
  const a = req.auth!.branchAccess;
  if (!a.all && !a.branchIds.includes(before.branchId)) throw notFound('Warehouse');
  const input = parsePatch(warehouseSchema.omit({ branchId: true }).partial(), req.body);
  const archived = (req.body as { archived?: unknown } | undefined)?.archived === true;
  const w = await inTransaction(async (tx) => {
    if (archived) {
      await tx.$queryRaw(Prisma.sql`SELECT id FROM warehouses WHERE "organizationId" = ${before.organizationId}::uuid AND id = ${id}::uuid FOR UPDATE`);
      const items = (await tx.stockBalance.groupBy({ by: ['productId'], where: { warehouseId: id, qtyMilli: { not: 0 } } })).length;
      if (items) throw conflict(`${before.name} still holds stock of ${items} ${items === 1 ? 'item' : 'items'}. Move it to another place first.`);
      if (await tx.stockTransfer.count({ where: { status: { in: ['requested', 'approved', 'in_transit'] }, OR: [{ fromWarehouseId: id }, { toWarehouseId: id }] } })) throw conflict(`A stock transfer from or to ${before.name} is not finished yet`);
    }
    return tx.warehouse.update({ where: { id }, data: { ...input, ...(archived ? { archivedAt: new Date() } : {}) } });
  })
    .catch((e: unknown) => dup(e, 'Warehouse code is already used'));
  await audit(req, { action: archived ? 'warehouse.archived' : 'warehouse.updated', entity: 'warehouse', entityId: w.id, branchId: w.branchId, changes: diff(before, w, ['name', 'code', 'type', 'archivedAt']) });
  res.json(w);
});
