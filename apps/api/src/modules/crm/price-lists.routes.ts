/** Prices agreed with dealers, by item or for a whole design, also from a quantity on. The list is chosen on the customer. */
import { Router } from 'express';
import { z } from 'zod';
import { db, inTransaction } from '../../db/client';
import { audit } from '../../lib/audit';
import { AppError, notFound } from '../../lib/errors';
import { idParam, isDuplicateKey, parse } from '../../lib/http';
import { minor, optDay, optStr, uuid } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { assertPriceMrp } from '../catalog/mrp';

export const priceListsRouter = Router();
const listSchema = z.object({
  name: z.string().trim().min(2, 'At least 2 characters').max(80), note: optStr(300), startsAt: optDay, endsAt: optDay,
  minOrderQtyMilli: z.number().int().min(0).max(1_000_000_000).nullable().optional(),
  items: z.array(z.object({ productId: uuid, minQtyMilli: z.number().int().min(0).max(1_000_000_000).default(0), priceMinor: minor })).max(3000)
    .refine((a) => new Set(a.map((x) => `${x.productId}:${x.minQtyMilli}`)).size === a.length, 'An item has two prices for the same quantity'),
}).refine((l) => !l.startsAt || !l.endsAt || l.startsAt <= l.endsAt, { message: 'The end is before the start', path: ['endsAt'] });
type ListInput = z.infer<typeof listSchema>;

const headOf = ({ items: _i, startsAt, endsAt, note, minOrderQtyMilli, name }: ListInput) => ({ name, note: note ?? null, minOrderQtyMilli: minOrderQtyMilli || null, startsAt: startsAt ? new Date(`${startsAt}T00:00:00`) : null, endsAt: endsAt ? new Date(`${endsAt}T23:59:59.999`) : null });
async function checkItems(items: ListInput['items']) {
  const products = new Map((await db().product.findMany({ where: { id: { in: [...new Set(items.map((i) => i.productId))] } } })).map((p) => [p.id, p]));
  items.forEach((i, n) => {
    const p = products.get(i.productId);
    if (!p) throw new AppError('VALIDATION_FAILED', `The item on line ${n + 1} was not found`, { fields: { [`items.${n}.productId`]: 'Not found' } });
    assertPriceMrp(p, i.priceMinor, `items.${n}.priceMinor`);
  });
}
const sameName = (e: unknown): never => { throw isDuplicateKey(e) ? new AppError('VALIDATION_FAILED', 'A price list with this name exists', { fields: { name: 'Already exists' } }) : e; };

priceListsRouter.get('/price-lists', requirePermission('wholesale.pricelist.view'), async (_req, res) => {
  const items = await db().priceList.findMany({ where: { archivedAt: null }, orderBy: { name: 'asc' }, include: { _count: { select: { items: true, customers: true } } } });
  res.json({ items: items.map(({ _count, ...l }) => ({ ...l, itemCount: _count.items, customerCount: _count.customers })) });
});
priceListsRouter.get('/price-lists/:id', requirePermission('wholesale.pricelist.view'), async (req, res) => {
  const l = await db().priceList.findFirst({ where: { id: idParam(req, 'id', 'Price list'), archivedAt: null }, include: { items: { orderBy: [{ productId: 'asc' }, { minQtyMilli: 'asc' }], include: { product: { select: { name: true, sku: true, unit: true, salePriceMinor: true, wholesalePriceMinor: true, mrpMinor: true, variantGroupId: true } } } }, customers: { where: { archivedAt: null }, select: { id: true, name: true, phone: true }, orderBy: { name: 'asc' }, take: 200 } } });
  if (!l) throw notFound('Price list');
  res.json(l);
});
priceListsRouter.post('/price-lists', requirePermission('wholesale.pricelist.manage'), async (req, res) => {
  const input = parse(listSchema, req.body);
  await checkItems(input.items);
  const l = await inTransaction(async (tx) => {
    // The name of a removed list is free again; the old one stays for the record.
    const old = await tx.priceList.findFirst({ where: { name: input.name, archivedAt: { not: null } }, select: { id: true } });
    if (old) await tx.priceList.update({ where: { id: old.id }, data: { name: `${input.name}~${Date.now()}` } });
    return tx.priceList.create({ data: { ...headOf(input), items: { create: input.items } } });
  }).catch(sameName);
  await audit(req, { action: 'price_list.created', entity: 'priceList', entityId: l.id, summary: `Price list ${l.name} made with ${input.items.length} prices` });
  res.status(201).json(l);
});
/** Saves the list as a whole. Bills and orders already made keep their prices. */
priceListsRouter.put('/price-lists/:id', requirePermission('wholesale.pricelist.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Price list');
  const input = parse(listSchema, req.body);
  await checkItems(input.items);
  const before = await db().priceList.findFirst({ where: { id, archivedAt: null }, include: { items: { select: { productId: true, minQtyMilli: true, priceMinor: true } } } });
  if (!before) throw notFound('Price list');
  await inTransaction(async (tx) => {
    await tx.priceList.update({ where: { id }, data: headOf(input) });
    await tx.priceListItem.deleteMany({ where: { priceListId: id } });
    if (input.items.length) await tx.priceListItem.createMany({ data: input.items.map((i) => ({ ...i, priceListId: id })) });
  }).catch(sameName);
  const old = new Map(before.items.map((i) => [`${i.productId}:${i.minQtyMilli}`, i.priceMinor]));
  const changed = input.items.filter((i) => old.get(`${i.productId}:${i.minQtyMilli}`) !== i.priceMinor);
  await audit(req, { action: 'price_list.changed', entity: 'priceList', entityId: id, summary: `Price list ${input.name}: ${changed.length} prices new or changed, ${input.items.length} in all`, changes: Object.fromEntries(changed.slice(0, 50).map((i) => [`${i.productId}:${i.minQtyMilli / 1000}`, { from: old.get(`${i.productId}:${i.minQtyMilli}`) ?? null, to: i.priceMinor }])) });
  res.json({ id, changed: changed.length });
});
priceListsRouter.delete('/price-lists/:id', requirePermission('wholesale.pricelist.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Price list');
  const using = await db().customer.count({ where: { priceListId: id, archivedAt: null } });
  if (using) throw new AppError('INVALID_STATE', `${using} ${using === 1 ? 'customer has' : 'customers have'} this list. Give them another one first.`);
  const r = await db().priceList.updateMany({ where: { id, archivedAt: null }, data: { archivedAt: new Date() } });
  if (!r.count) throw notFound('Price list');
  await audit(req, { action: 'price_list.removed', entity: 'priceList', entityId: id, summary: 'Price list removed' });
  res.status(204).end();
});
