/** Prices agreed with dealers. The list is chosen on the customer, or on the list for customers and classes (crm/dealer-terms.ts). */
import { Router } from 'express';
import { z } from 'zod';
import { db } from '../../db/client';
import { audit } from '../../lib/audit';
import { ctxFrom } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, isDuplicateKey, parse } from '../../lib/http';
import { optStr } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { deliver } from '../customization/notify.service';
import { notifyRolesWith } from '../customization/workflow.service';
import { decide, listSchema, mustWait, restore, saveList, type Saved } from './price-lists.service';

export const priceListsRouter = Router();
const sameName = (e: unknown): never => { throw isDuplicateKey(e) ? new AppError('VALIDATION_FAILED', 'A price list with this name exists', { fields: { name: 'Already exists' } }) : e; };
const versionParam = (v: unknown) => { const n = Number(v); if (!Number.isInteger(n) || n < 0) throw notFound('Version'); return n; };
const view = requirePermission('wholesale.pricelist.view'), manage = requirePermission('wholesale.pricelist.manage'), approve = requirePermission('wholesale.pricelist.approve');

const summary = (s: Saved, verb: string) => `Price list ${s.name}: ${verb}, ${s.changed.length} prices new or changed${s.waiting ? ', waiting for approval' : ''}`;
const changesOf = (s: Saved) => Object.fromEntries(s.changed.slice(0, 50).map((c) => [`${c.productId}:${c.minQtyMilli / 1000}`, { from: c.from, to: c.to }]));
const tellApprovers = (s: Saved, userId?: string) => (s.waiting ? notifyRolesWith('wholesale.pricelist.approve', { event: 'approval.requested', title: `Price list ${s.name} waits for approval`, body: `${s.changed.length} prices new or changed`, link: `/app/price-lists?list=${s.id}` }, { exceptUserId: userId }) : undefined);

priceListsRouter.get('/price-lists', view, async (_req, res) => {
  const items = await db().priceList.findMany({ where: { archivedAt: null }, orderBy: [{ priority: 'desc' }, { name: 'asc' }], include: { _count: { select: { items: true, rules: true, customers: { where: { archivedAt: null } }, assignments: true, versions: { where: { status: 'pending' } } } } } });
  res.json({ items: items.map(({ _count, ...l }) => ({ ...l, itemCount: _count.items, ruleCount: _count.rules, customerCount: _count.customers, assignedCount: _count.assignments, waiting: _count.versions })) });
});
priceListsRouter.get('/price-lists/:id', view, async (req, res) => {
  const l = await db().priceList.findFirst({
    where: { id: idParam(req, 'id', 'Price list'), archivedAt: null }, include: {
      items: { orderBy: [{ productId: 'asc' }, { minQtyMilli: 'asc' }], include: { product: { select: { name: true, sku: true, unit: true, salePriceMinor: true, wholesalePriceMinor: true, mrpMinor: true, variantGroupId: true } } } },
      rules: { orderBy: { id: 'asc' }, include: { category: { select: { name: true } } } },
      assignments: { select: { dealerClass: { select: { id: true, name: true } }, customer: { select: { id: true, name: true } } } },
      customers: { where: { archivedAt: null }, select: { id: true, name: true, phone: true }, orderBy: { name: 'asc' }, take: 200 },
    },
  });
  if (!l) throw notFound('Price list');
  const { assignments, ...rest } = l;
  res.json({ ...rest, classes: assignments.flatMap((a) => a.dealerClass ?? []), assigned: assignments.flatMap((a) => a.customer ?? []) });
});
priceListsRouter.post('/price-lists', manage, async (req, res) => {
  const s = await saveList(await ctxFrom(req), null, parse(listSchema, req.body)).catch(sameName);
  await audit(req, { action: 'price_list.created', entity: 'priceList', entityId: s.id, summary: summary(s, 'made') });
  await tellApprovers(s, req.auth!.userId);
  res.status(201).json(s);
});
/** Saves the list as a whole. Bills and orders already made keep their prices. */
priceListsRouter.put('/price-lists/:id', manage, async (req, res) => {
  const s = await saveList(await ctxFrom(req), idParam(req, 'id', 'Price list'), parse(listSchema, req.body)).catch(sameName);
  await audit(req, { action: 'price_list.changed', entity: 'priceList', entityId: s.id, summary: summary(s, 'changed'), changes: changesOf(s) });
  await tellApprovers(s, req.auth!.userId);
  res.json({ id: s.id, version: s.version, waiting: s.waiting, changed: s.changed.length });
});
priceListsRouter.delete('/price-lists/:id', manage, async (req, res) => {
  const id = idParam(req, 'id', 'Price list');
  // Taking a list away changes prices as much as changing it does.
  if (mustWait(await ctxFrom(req))) throw new AppError('FORBIDDEN', 'Price changes need an approval here. Ask somebody who approves them to remove the list.', { permission: 'wholesale.pricelist.approve' });
  const using = await db().customer.count({ where: { archivedAt: null, OR: [{ priceListId: id }, { listAssignments: { some: { priceListId: id } } }] } });
  if (using) throw new AppError('INVALID_STATE', `${using} ${using === 1 ? 'customer has' : 'customers have'} this list. Give them another one first.`);
  const classes = await db().priceListAssignment.findMany({ where: { priceListId: id, dealerClass: { archivedAt: null } }, select: { dealerClass: { select: { name: true } } } });
  if (classes.length) throw new AppError('INVALID_STATE', `This list is for ${classes.map((c) => c.dealerClass!.name).join(', ')}. Take the class off the list first.`);
  const r = await db().priceList.updateMany({ where: { id, archivedAt: null }, data: { archivedAt: new Date() } });
  if (!r.count) throw notFound('Price list');
  await audit(req, { action: 'price_list.removed', entity: 'priceList', entityId: id, summary: 'Price list removed' });
  res.status(204).end();
});

// Versions are a part of advanced wholesale: the right to see dealer terms is held back without it.
priceListsRouter.get('/price-lists/:id/versions', view, requirePermission('wholesale.dealer.view'), async (req, res) => {
  const id = idParam(req, 'id', 'Price list');
  if (!(await db().priceList.findFirst({ where: { id }, select: { id: true } }))) throw notFound('Price list');
  const items = await db().priceListVersion.findMany({ where: { priceListId: id }, orderBy: { version: 'desc' }, take: 100 });
  const names = new Map((await db().product.findMany({ where: { id: { in: [...new Set(items.flatMap((v) => ((v.content as { items?: { productId: string }[] }).items ?? []).map((i) => i.productId)))] } }, select: { id: true, name: true, sku: true } })).map((p) => [p.id, p]));
  res.json({ items: items.map((v) => { const c = v.content as { items?: { productId: string }[] }; return { ...v, content: { ...c, items: (c.items ?? []).map((i) => ({ ...i, name: names.get(i.productId)?.name ?? 'Removed item', sku: names.get(i.productId)?.sku ?? null })) } }; }) });
});
for (const [path, yes] of [['approve', true], ['reject', false]] as const) {
  priceListsRouter.post(`/price-lists/:id/versions/:version/${path}`, approve, async (req, res) => {
    const { note } = parse(z.object({ note: yes ? optStr(300) : z.string().trim().min(3, 'Give a reason').max(300) }), req.body ?? {});
    const d = await decide(await ctxFrom(req), idParam(req, 'id', 'Price list'), versionParam(req.params.version), yes, note).catch(sameName);
    await audit(req, { action: yes ? 'price_list.approved' : 'price_list.rejected', entity: 'priceList', entityId: d.id, summary: `Price list ${d.name}: version ${d.version} ${yes ? 'approved' : 'turned down'}${note ? `, ${note}` : ''}` });
    if (d.createdBy) await deliver([{ kind: 'user', id: d.createdBy }], { event: 'approval.decided', title: `Price list ${d.name} ${yes ? 'approved' : 'turned down'}`, body: note, link: `/app/price-lists?list=${d.id}` }, ['in_app'], { exceptUserId: req.auth!.userId });
    res.json({ id: d.id, version: d.version, status: yes ? 'active' : 'rejected' });
  });
}
priceListsRouter.post('/price-lists/:id/versions/:version/restore', manage, requirePermission('wholesale.dealer.view'), async (req, res) => {
  const v = versionParam(req.params.version);
  const s = await restore(await ctxFrom(req), idParam(req, 'id', 'Price list'), v).catch(sameName);
  await audit(req, { action: 'price_list.changed', entity: 'priceList', entityId: s.id, summary: summary(s, `version ${v} brought back`), changes: changesOf(s) });
  await tellApprovers(s, req.auth!.userId);
  res.json({ id: s.id, version: s.version, waiting: s.waiting, changed: s.changed.length });
});
