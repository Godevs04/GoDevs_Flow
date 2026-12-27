/**
 * What was agreed with a dealer, from the customer, its class and the price lists that are for it. Every place that needs a
 * dealer's price, discount or credit limit asks here, so the counter, an order and a report cannot differ.
 *
 * Price of a line: the first price list that knows the item. The customer's lists come before those of its class; among them
 * the higher priority, then the later start. Within a list: the item, its design, its category (the closest one), everything.
 * No list knows the item: the discount of the customer, or else of the class, on the usual price. Discounts are never added up.
 */
import { db, type Prisma } from '../../db/client';

interface Held { heldBack: readonly string[] }
export const hasLists = (ctx: Held) => !ctx.heldBack.includes('wholesale.pricelist.');
/** Classes, steps by quantity, category discounts, dates and priorities are a feature of their own. */
export const hasAdvanced = (ctx: Held) => !ctx.heldBack.includes('wholesale.dealer.');

export interface PartyTerms { id?: string; priceListId?: string | null; dealerClassId?: string | null; discountRate?: number | null }
const LIST = { id: true, name: true, minOrderQtyMilli: true, priority: true, startsAt: true, rules: { select: { categoryId: true, minQtyMilli: true, discountRate: true } } } as const satisfies Prisma.PriceListSelect;
const find = (where: Prisma.PriceListWhereInput) => db().priceList.findMany({ where, select: LIST });
export type RunningList = Awaited<ReturnType<typeof find>>[number];

/** The price lists that count for a customer now, the first one first. */
export async function listsFor(ctx: Held, c: PartyTerms | null | undefined, now = new Date()): Promise<RunningList[]> {
  if (!c || !hasLists(ctx)) return [];
  const running = { archivedAt: null, AND: [{ OR: [{ startsAt: null }, { startsAt: { lte: now } }] }, { OR: [{ endsAt: null }, { endsAt: { gte: now } }] }] } satisfies Prisma.PriceListWhereInput;
  if (!hasAdvanced(ctx)) {
    const own = c.priceListId ? await find({ id: c.priceListId, ...running }) : [];
    return own.map((l) => ({ ...l, rules: [], minOrderQtyMilli: null }));
  }
  const forMe: Prisma.PriceListWhereInput[] = [];
  if (c.priceListId) forMe.push({ id: c.priceListId });
  if (c.id) forMe.push({ assignments: { some: { customerId: c.id } } });
  const own = forMe.length ? await find({ ...running, OR: forMe }) : [];
  const ofClass = c.dealerClassId ? await find({ ...running, id: { notIn: own.map((l) => l.id) }, assignments: { some: { dealerClass: { id: c.dealerClassId, archivedAt: null } } } }) : [];
  const order = (a: RunningList, b: RunningList) => b.priority - a.priority || Number(b.startsAt ?? 0) - Number(a.startsAt ?? 0) || (a.id < b.id ? 1 : -1);
  return [...own.sort(order), ...ofClass.sort(order)];
}

/** Discount on the usual price where no list has the item, in basis points. */
export async function dealerDiscount(ctx: Held, c: PartyTerms | null | undefined): Promise<number> {
  if (!c || !hasAdvanced(ctx)) return 0;
  if (c.discountRate != null) return c.discountRate;
  return c.dealerClassId ? (await db().dealerClass.findFirst({ where: { id: c.dealerClassId, archivedAt: null }, select: { discountRate: true } }))?.discountRate ?? 0 : 0;
}

/** Credit limit and days: the customer's own, or else those of the class. */
export async function creditTerms(ctx: Held, c: { creditLimitMinor: number; creditDays: number; dealerClassId?: string | null }) {
  const cls = hasAdvanced(ctx) && c.dealerClassId && (!c.creditLimitMinor || !c.creditDays) ? await db().dealerClass.findFirst({ where: { id: c.dealerClassId, archivedAt: null }, select: { creditLimitMinor: true, creditDays: true } }) : null;
  return { limitMinor: c.creditLimitMinor || cls?.creditLimitMinor || 0, days: c.creditDays || cls?.creditDays || 0 };
}

export const less = (minor: number, rate: number) => Math.round((minor * (10_000 - rate)) / 10_000);
