/**
 * Saving a price list. What is saved is kept as a version, so it can be seen and brought back. Where the business asks for
 * it, a change by somebody who may not approve prices waits; until it is approved the list stays exactly as it was.
 */
import { z } from 'zod';
import { db, inTransaction, Prisma, rawQuery } from '../../db/client';
import type { Ctx } from '../../lib/context';
import { planRequired } from '../../lib/entitlements';
import { AppError, notFound } from '../../lib/errors';
import { jsonValue } from '../../lib/json';
import { requireTenant } from '../../lib/tenant-context';
import { minor, optDay, optStr, rate, uuid } from '../../lib/z';
import { assertPriceMrp } from '../catalog/mrp';
import { hasAdvanced } from './dealer-terms';

const qty = z.number().int().min(0).max(1_000_000_000);
const twice = <T>(a: T[], key: (x: T) => string) => new Set(a.map(key)).size !== a.length;
export const listSchema = z.object({
  name: z.string().trim().min(2, 'At least 2 characters').max(80), note: optStr(300), startsAt: optDay, endsAt: optDay,
  minOrderQtyMilli: qty.nullable().optional(),
  /** The higher one is asked first when several lists are for a customer. */
  priority: z.number().int().min(-1000).max(1000).default(0),
  items: z.array(z.object({ productId: uuid, minQtyMilli: qty.default(0), priceMinor: minor })).max(3000).refine((a) => !twice(a, (x) => `${x.productId}:${x.minQtyMilli}`), 'An item has two prices for the same quantity'),
  /** Discounts by category; no category: everything. */
  rules: z.array(z.object({ categoryId: uuid.nullable().default(null), minQtyMilli: qty.default(0), discountRate: rate })).max(300).default([]).refine((a) => !twice(a, (x) => `${x.categoryId}:${x.minQtyMilli}`), 'A category has two discounts for the same quantity'),
  classIds: z.array(uuid).max(100).default([]).transform((a) => [...new Set(a)]),
  customerIds: z.array(uuid).max(1000).default([]).transform((a) => [...new Set(a)]),
}).refine((l) => !l.startsAt || !l.endsAt || l.startsAt <= l.endsAt, { message: 'The end is before the start', path: ['endsAt'] });
export type ListInput = z.infer<typeof listSchema>;

const day = (d: Date | null) => d?.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const LIST_CONTENT = { items: { select: { productId: true, minQtyMilli: true, priceMinor: true }, orderBy: [{ productId: 'asc' }, { minQtyMilli: 'asc' }] }, rules: { select: { categoryId: true, minQtyMilli: true, discountRate: true }, orderBy: { id: 'asc' } }, assignments: { select: { customerId: true, dealerClassId: true } } } as const satisfies Prisma.PriceListInclude;
const stored = (id: string) => db().priceList.findFirst({ where: { id, archivedAt: null }, include: LIST_CONTENT });
type Stored = NonNullable<Awaited<ReturnType<typeof stored>>>;
/** A list as it would be typed in again. */
const contentOf = (l: Stored): ListInput => ({
  name: l.name, note: l.note ?? undefined, startsAt: day(l.startsAt), endsAt: day(l.endsAt), minOrderQtyMilli: l.minOrderQtyMilli, priority: l.priority,
  items: l.items.map((i) => ({ productId: i.productId, minQtyMilli: i.minQtyMilli, priceMinor: i.priceMinor })), rules: l.rules.map((r) => ({ categoryId: r.categoryId, minQtyMilli: r.minQtyMilli, discountRate: r.discountRate })),
  classIds: l.assignments.flatMap((a) => a.dealerClassId ?? []), customerIds: l.assignments.flatMap((a) => a.customerId ?? []),
});

const isAdvanced = (l: ListInput) => Boolean(l.startsAt || l.endsAt || l.minOrderQtyMilli || l.priority || l.rules.length || l.classIds.length || l.customerIds.length || l.items.some((i) => i.minQtyMilli > 0));

async function check(input: ListInput) {
  const found = async (ids: string[], n: Promise<{ id: string }[]>, message: string, field: string) => { if ((await n).length !== new Set(ids).size) throw new AppError('VALIDATION_FAILED', message, { fields: { [field]: 'Not found' } }); };
  const products = new Map((await db().product.findMany({ where: { id: { in: [...new Set(input.items.map((i) => i.productId))] } } })).map((p) => [p.id, p]));
  input.items.forEach((i, n) => {
    const p = products.get(i.productId);
    if (!p) throw new AppError('VALIDATION_FAILED', `The item on line ${n + 1} was not found`, { fields: { [`items.${n}.productId`]: 'Not found' } });
    assertPriceMrp(p, i.priceMinor, `items.${n}.priceMinor`);
  });
  const cats = input.rules.flatMap((r) => r.categoryId ?? []);
  await found(cats, db().category.findMany({ where: { id: { in: cats }, archivedAt: null }, select: { id: true } }), 'A category was not found', 'rules');
  await found(input.classIds, db().dealerClass.findMany({ where: { id: { in: input.classIds }, archivedAt: null }, select: { id: true } }), 'A dealer class was not found', 'classIds');
  await found(input.customerIds, db().customer.findMany({ where: { id: { in: input.customerIds }, archivedAt: null }, select: { id: true } }), 'A customer was not found', 'customerIds');
}

async function lockList(id: string) {
  await rawQuery(Prisma.sql`SELECT id FROM price_lists WHERE "organizationId" = ${requireTenant().organizationId}::uuid AND id = ${id}::uuid FOR UPDATE`);
  const l = await stored(id);
  if (!l) throw notFound('Price list');
  return l;
}
const head = (l: ListInput) => ({ name: l.name, note: l.note ?? null, priority: l.priority, minOrderQtyMilli: l.minOrderQtyMilli || null, startsAt: l.startsAt ? new Date(`${l.startsAt}T00:00:00`) : null, endsAt: l.endsAt ? new Date(`${l.endsAt}T23:59:59.999`) : null });

async function write(id: string, l: ListInput, version: number) {
  await db().priceList.update({ where: { id }, data: { ...head(l), version } });
  await db().priceListItem.deleteMany({ where: { priceListId: id } });
  await db().priceListRule.deleteMany({ where: { priceListId: id } });
  await db().priceListAssignment.deleteMany({ where: { priceListId: id } });
  if (l.items.length) await db().priceListItem.createMany({ data: l.items.map((i) => ({ ...i, priceListId: id })) });
  if (l.rules.length) await db().priceListRule.createMany({ data: l.rules.map((r) => ({ ...r, priceListId: id })) });
  if (l.classIds.length || l.customerIds.length) await db().priceListAssignment.createMany({ data: [...l.classIds.map((dealerClassId) => ({ priceListId: id, dealerClassId })), ...l.customerIds.map((customerId) => ({ priceListId: id, customerId }))] });
}

/** The name of a removed list is free again; the old one stays for the record. */
async function freeName(name: string) {
  const old = await db().priceList.findFirst({ where: { name, archivedAt: { not: null } }, select: { id: true } });
  if (old) await db().priceList.update({ where: { id: old.id }, data: { name: `${name}~${Date.now()}` } });
}
export const mustWait = (ctx: Ctx) => hasAdvanced(ctx) && ctx.settings.trade.wholesale.approvePrices && !ctx.can('wholesale.pricelist.approve');
const nextVersion = async (id: string) => ((await db().priceListVersion.aggregate({ where: { priceListId: id }, _max: { version: true } }))._max.version ?? 0) + 1;
const by = (ctx: Ctx) => ({ createdBy: ctx.userId ?? null, createdByName: ctx.userName ?? null });

export interface Saved { id: string; name: string; waiting: boolean; version: number; changed: { productId: string; minQtyMilli: number; from: number | null; to: number }[] }

export async function saveList(ctx: Ctx, id: string | null, input: ListInput, note?: string): Promise<Saved> {
  const advanced = hasAdvanced(ctx);
  if (!advanced && isAdvanced(input)) throw planRequired('wholesale.advanced', 'Dates, prices by quantity, discounts by category, smallest orders and lists for classes are part of advanced wholesale, which is not in your plan.');
  return inTransaction(async (tx) => {
    const before = id ? await lockList(id) : null;
    // A plan without them must not lose what a list already has: those parts stay stored, and out of use.
    if (before && !advanced) {
      const kept = contentOf(before);
      input = { ...kept, name: input.name, note: input.note, items: [...input.items, ...kept.items.filter((i) => i.minQtyMilli > 0)] };
    }
    await check(input);
    if (before?.name !== input.name) await freeName(input.name);
    const wait = mustWait(ctx);
    const listId = id ?? (await tx.priceList.create({ data: { name: input.name, version: 0 } })).id;
    // A list that is older than its versions: what it was until now is the first one.
    if (before && advanced && !(await tx.priceListVersion.count({ where: { priceListId: listId } }))) await tx.priceListVersion.create({ data: { priceListId: listId, version: before.version, status: 'active', content: jsonValue(contentOf(before))!, note: 'As it was before' } });
    const version = advanced ? await nextVersion(listId) : (before?.version ?? 0) + (before ? 0 : 1);
    if (advanced) {
      // Of one person's drafts only the latest is worth deciding on.
      if (wait) await tx.priceListVersion.updateMany({ where: { priceListId: listId, status: 'pending', createdBy: ctx.userId }, data: { status: 'replaced' } });
      else await tx.priceListVersion.updateMany({ where: { priceListId: listId, status: 'active' }, data: { status: 'replaced' } });
      await tx.priceListVersion.create({ data: { priceListId: listId, version, status: wait ? 'pending' : 'active', content: jsonValue(input)!, note: note ?? null, ...by(ctx) } });
    }
    if (!wait) await write(listId, input, version);
    const old = new Map(before?.items.map((i) => [`${i.productId}:${i.minQtyMilli}`, i.priceMinor]));
    const changed = input.items.flatMap((i) => { const from = old.get(`${i.productId}:${i.minQtyMilli}`) ?? null; return from === i.priceMinor ? [] : [{ productId: i.productId, minQtyMilli: i.minQtyMilli, from, to: i.priceMinor }]; });
    return { id: listId, name: input.name, waiting: wait, version, changed };
  });
}

/** Puts a waiting change into force, or turns it down. */
export async function decide(ctx: Ctx, id: string, version: number, approve: boolean, note?: string) {
  return inTransaction(async (tx) => {
    const list = await lockList(id);
    const v = await tx.priceListVersion.findUnique({ where: { priceListId_version: { priceListId: id, version } } });
    if (!v) throw notFound('Version');
    if (v.status !== 'pending') throw new AppError('INVALID_STATE', 'This change is already decided');
    if (approve && version < list.version) throw new AppError('INVALID_STATE', 'The list was changed after this was asked for. Turn it down, and have it made again on the present list.');
    const decided = { decidedBy: ctx.userId ?? null, decidedByName: ctx.userName ?? null, decidedAt: new Date(), decisionNote: note ?? null };
    if (approve) {
      const input = listSchema.parse(v.content);
      await check(input);
      if (list.name !== input.name) await freeName(input.name);
      await tx.priceListVersion.updateMany({ where: { priceListId: id, status: 'active' }, data: { status: 'replaced' } });
      await write(id, input, version);
    }
    await tx.priceListVersion.update({ where: { id: v.id }, data: { status: approve ? 'active' : 'rejected', ...decided } });
    return { id, name: list.name, version, createdBy: v.createdBy };
  });
}

/** An earlier version again, as a new change: it is checked and, if need be, approved like any other. */
export async function restore(ctx: Ctx, id: string, version: number) {
  const v = await db().priceListVersion.findUnique({ where: { priceListId_version: { priceListId: id, version } } });
  if (!v) throw notFound('Version');
  return saveList(ctx, id, listSchema.parse(v.content), `Version ${version} again`);
}
