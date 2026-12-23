/** Offers the counter gives by itself. Working them out is in packages/shared/src/billing/offers.ts; bills keep their own copy of what was given. */
import { offerText, type OfferRule } from '@godevsflow/shared/billing';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { db, inTransaction, type Prisma } from '../../db/client';
import { audit } from '../../lib/audit';
import { AppError, notFound } from '../../lib/errors';
import { idParam, parse } from '../../lib/http';
import { page, search, uid } from '../../lib/list';
import { dateStr, minor, uuid } from '../../lib/z';
import { requireAnyPermission, requirePermission } from '../../middleware/auth';

export const promotionsRouter = Router();

const count = z.number().int().min(1).max(1000);
const minute = z.number().int().min(0).max(1440);
const target = z.object({ role: z.enum(['buy', 'get']).default('buy'), productId: uuid.nullish(), categoryId: uuid.nullish(), qty: count.default(1) })
  .refine((t) => Boolean(t.productId) !== Boolean(t.categoryId), 'Choose an item or a category');
const schema = z.object({
  name: z.string().trim().min(2, 'At least 2 characters').max(80),
  kind: z.enum(['multi_buy', 'buy_get', 'bundle', 'percent', 'amount']),
  onBill: z.boolean().default(false),
  buyQty: count.nullish(), getQty: count.nullish(), minQty: count.nullish(), maxPerBill: count.nullish(),
  priceMinor: minor.nullish(), amountMinor: minor.nullish(), maxDiscountMinor: minor.nullish(), minBillMinor: minor.nullish(),
  rate: z.number().int().min(1).max(10_000, 'At most 100%').nullish(),
  /** First and last day, both included. */
  startsOn: dateStr.nullish(), endsOn: dateStr.nullish(),
  days: z.array(z.number().int().min(0).max(6)).max(7).default([]),
  fromMinute: minute.nullish(), toMinute: minute.nullish(),
  branchIds: z.array(uuid).max(200).default([]),
  customers: z.enum(['all', 'registered', 'retail', 'wholesale']).default('all'),
  priority: z.number().int().min(0).max(100).default(0),
  items: z.array(target).max(200).default([]),
});
type Input = z.infer<typeof schema>;
const bad = (field: string, message: string) => new AppError('VALIDATION_FAILED', message, { fields: { [field]: message } });

/** Keeps only what this kind of offer uses, and refuses one that could never be given. */
async function columns(input: Input) {
  const { startsOn, endsOn, items, ...x } = input;
  const need = <K extends keyof Input>(k: K, message: string) => { const v = input[k]; if (v == null || v === 0) throw bad(k, message); return v as NonNullable<Input[K]>; };
  const only = { buyQty: null as number | null, getQty: null as number | null, priceMinor: null as number | null, rate: null as number | null, amountMinor: null as number | null, minQty: null as number | null, maxDiscountMinor: null as number | null, onBill: false };
  if (x.kind === 'multi_buy') { only.buyQty = need('buyQty', 'Enter how many'); if (only.buyQty < 2) throw bad('buyQty', 'At least 2'); only.priceMinor = need('priceMinor', 'Enter the price for them'); }
  if (x.kind === 'buy_get') { only.buyQty = need('buyQty', 'Enter how many to buy'); only.getQty = need('getQty', 'Enter how many they get'); only.rate = x.rate ?? 10_000; }
  if (x.kind === 'bundle') only.priceMinor = need('priceMinor', 'Enter the price of the set');
  if (x.kind === 'percent') only.rate = need('rate', 'Enter the percentage');
  if (x.kind === 'amount') only.amountMinor = need('amountMinor', 'Enter the amount');
  if (x.kind === 'percent' || x.kind === 'amount') { only.onBill = x.onBill; only.maxDiscountMinor = x.maxDiscountMinor || null; only.minQty = x.onBill ? null : x.minQty ?? null; }

  const buy = items.filter((i) => i.role === 'buy');
  const get = items.filter((i) => i.role === 'get');
  if (get.length && x.kind !== 'buy_get') throw bad('items', 'Only a buy-and-get offer has items to get');
  if (x.kind === 'multi_buy' && !buy.length) throw bad('items', 'Choose the items or categories');
  if (x.kind === 'buy_get' && !buy.length) throw bad('items', 'Choose what the customer buys');
  if (x.kind === 'bundle' && (!buy.length || buy.reduce((a, i) => a + i.qty, 0) < 2)) throw bad('items', 'A set needs at least two units');
  if (only.onBill && items.length) throw bad('items', 'An offer on the bill counts every item');

  const [products, categories, branches] = await Promise.all([
    db().product.findMany({ where: { id: { in: items.flatMap((i) => i.productId ?? []) }, status: 'active' }, select: { id: true, name: true, taxRate: true, cessRate: true } }),
    db().category.findMany({ where: { id: { in: items.flatMap((i) => i.categoryId ?? []) }, archivedAt: null }, select: { id: true } }),
    db().branch.count({ where: { id: { in: x.branchIds }, archivedAt: null } }),
  ]);
  const known = new Set([...products, ...categories].map((r) => r.id));
  if (items.some((i) => !known.has((i.productId ?? i.categoryId)!))) throw bad('items', 'An item or category is no longer in your list');
  if (branches !== new Set(x.branchIds).size) throw bad('branchIds', 'A branch is not in your list');
  // One price for goods taxed at different rates would need a rule for splitting it, so a set holds one rate.
  if (['multi_buy', 'buy_get', 'bundle'].includes(x.kind) && new Set(products.map((p) => `${p.taxRate}/${p.cessRate}`)).size > 1) throw bad('items', 'Items sold together at one price must have the same GST rate');

  const day = (d: string, plus = 0) => { const t = new Date(`${d}T00:00:00`); t.setDate(t.getDate() + plus); return t; };
  if (startsOn && endsOn && endsOn < startsOn) throw bad('endsOn', 'Ends before it starts');
  if ((x.fromMinute == null) !== (x.toMinute == null)) throw bad('toMinute', 'Enter both times, or neither');
  if (x.fromMinute != null && x.fromMinute === x.toMinute) throw bad('toMinute', 'The times are the same');
  return {
    head: { ...x, ...only, maxPerBill: only.onBill ? null : x.maxPerBill ?? null, minBillMinor: x.minBillMinor || null, fromMinute: x.fromMinute ?? null, toMinute: x.toMinute ?? null, days: [...new Set(x.days)].sort(), branchIds: [...new Set(x.branchIds)], startsAt: startsOn ? day(startsOn) : null, endsAt: endsOn ? day(endsOn, 1) : null },
    items: items.map((i) => ({ role: i.role, productId: i.productId ?? null, categoryId: i.categoryId ?? null, qty: x.kind === 'bundle' ? i.qty : 1 })),
  };
}

const INCLUDE = { items: { include: { product: { select: { name: true } }, category: { select: { name: true } } }, orderBy: { id: 'asc' } } } as const satisfies Prisma.PromotionInclude;
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
type Row = NonNullable<Awaited<ReturnType<typeof find>>>;
const find = (id: string) => db().promotion.findUnique({ where: { id }, include: INCLUDE });

function out(p: Row, now = new Date()) {
  const { organizationId: _o, items, startsAt, endsAt, ...x } = p;
  return {
    ...x, startsOn: startsAt && ymd(startsAt), endsOn: endsAt && ymd(new Date(+endsAt - 1)), text: offerText(p as OfferRule),
    state: x.status !== 'active' ? x.status : endsAt && endsAt <= now ? 'over' : startsAt && startsAt > now ? 'scheduled' : 'running',
    items: items.map((i) => ({ role: i.role, productId: i.productId, categoryId: i.categoryId, qty: i.qty, name: i.product?.name ?? i.category?.name ?? '' })),
  };
}

/** People limited to some branches see offers that run there, and change only those that run nowhere else. */
const mine = (req: Request): Prisma.PromotionWhereInput => { const a = req.auth!.branchAccess; return a.all ? {} : { OR: [{ branchIds: { isEmpty: true } }, { branchIds: { hasSome: [...a.branchIds] } }] }; };
function assertOwn(req: Request, branchIds: string[]) {
  const a = req.auth!.branchAccess;
  if (!a.all && (!branchIds.length || branchIds.some((b) => !a.branchIds.includes(b)))) throw new AppError('FORBIDDEN', 'You can set offers for your own branches only', { fields: { branchIds: 'Choose your branches' } });
}
async function own(req: Request) {
  const p = await db().promotion.findFirst({ where: { id: idParam(req, 'id', 'Offer'), ...mine(req) }, include: INCLUDE });
  if (!p) throw notFound('Offer');
  return p;
}

promotionsRouter.get('/promotions', requirePermission('pos.promotion.view'), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const status = ['draft', 'active', 'paused', 'ended'].find((s) => s === req.query.status) as Row['status'] | undefined;
  const where: Prisma.PromotionWhereInput = { AND: [mine(req), search(req, ['name']), status ? { status } : {}] };
  const [items, total] = await Promise.all([db().promotion.findMany({ where, include: INCLUDE, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip, take: limit }), db().promotion.count({ where })]);
  const now = new Date();
  res.json({ items: items.map((x) => out(x, now)), total, page: p, limit });
});

/** What the counter can tell customers about: offers on today at a branch. */
promotionsRouter.get('/promotions/today', requireAnyPermission(['pos.sale.create', 'pos.promotion.view']), async (req, res) => {
  const branchId = uid(req.query.branchId);
  const now = new Date();
  const rows = await db().promotion.findMany({
    where: { AND: [mine(req), { status: 'active' }, { OR: [{ startsAt: null }, { startsAt: { lte: now } }] }, { OR: [{ endsAt: null }, { endsAt: { gt: now } }] }, branchId ? { OR: [{ branchIds: { isEmpty: true } }, { branchIds: { has: branchId } }] } : {}] },
    include: INCLUDE, orderBy: [{ priority: 'desc' }, { name: 'asc' }], take: 100,
  });
  res.json({ items: rows.filter((r) => !r.days.length || r.days.includes(now.getDay())).map((r) => { const o = out(r, now); return { id: o.id, name: o.name, text: o.text, customers: o.customers, fromMinute: o.fromMinute, toMinute: o.toMinute, endsOn: o.endsOn, items: o.items.map((i) => i.name) }; }) });
});

promotionsRouter.get('/promotions/:id', requirePermission('pos.promotion.view'), async (req, res) => {
  const p = await own(req);
  const given = await db().salesInvoicePromotion.aggregate({ where: { promotionId: p.id, invoice: { status: { not: 'void' }, ...(req.auth!.branchAccess.all ? {} : { branchId: { in: [...req.auth!.branchAccess.branchIds] } }) } }, _count: { _all: true }, _sum: { savingMinor: true } });
  res.json({ ...out(p), given: { bills: given._count._all, savingMinor: Number(given._sum.savingMinor ?? 0) } });
});

promotionsRouter.post('/promotions', requirePermission('pos.promotion.manage'), async (req, res) => {
  const input = parse(schema, req.body);
  assertOwn(req, input.branchIds);
  const { head, items } = await columns(input);
  const p = await db().promotion.create({ data: { ...head, createdBy: req.auth!.userId, createdByName: req.auth!.userName, items: { create: items } }, include: INCLUDE });
  await audit(req, { action: 'promotion.created', entity: 'promotion', entityId: p.id, summary: `Offer ${p.name}: ${offerText(p as OfferRule)}` });
  res.status(201).json(out(p));
});

promotionsRouter.put('/promotions/:id', requirePermission('pos.promotion.manage'), async (req, res) => {
  const before = await own(req);
  assertOwn(req, before.branchIds);
  if (before.status === 'ended') throw new AppError('INVALID_STATE', 'This offer has ended. Make a new one.');
  const input = parse(schema, req.body);
  assertOwn(req, input.branchIds);
  const { head, items } = await columns(input);
  const p = await inTransaction(async (tx) => {
    const done = await tx.promotion.updateMany({ where: { id: before.id, status: { not: 'ended' } }, data: head });
    if (done.count !== 1) throw new AppError('CONFLICT', 'This offer changed meanwhile. Reload and try again.');
    await tx.promotionItem.deleteMany({ where: { promotionId: before.id } });
    if (items.length) await tx.promotionItem.createMany({ data: items.map((i) => ({ ...i, promotionId: before.id })) });
    return (await find(before.id))!;
  });
  await audit(req, { action: 'promotion.updated', entity: 'promotion', entityId: p.id, summary: `Offer ${p.name}: ${offerText(before as OfferRule)} is now ${offerText(p as OfferRule)}` });
  res.json(out(p));
});

const FLOW: Record<string, string[]> = { draft: ['active', 'ended'], active: ['paused', 'ended'], paused: ['active', 'ended'], ended: [] };
promotionsRouter.post('/promotions/:id/status', requirePermission('pos.promotion.manage'), async (req, res) => {
  const { status } = parse(z.object({ status: z.enum(['active', 'paused', 'ended']) }), req.body);
  const p = await own(req);
  assertOwn(req, p.branchIds);
  if (!FLOW[p.status]!.includes(status)) throw new AppError('INVALID_STATE', p.status === 'ended' ? 'This offer has ended. Make a new one.' : `This offer is already ${p.status}`);
  if (status === 'active' && p.endsAt && p.endsAt <= new Date()) throw new AppError('INVALID_STATE', 'The last day of this offer has passed. Change the dates first.');
  const done = await db().promotion.updateMany({ where: { id: p.id, status: p.status }, data: { status } });
  if (done.count !== 1) throw new AppError('CONFLICT', 'This offer changed meanwhile. Reload and try again.');
  await audit(req, { action: `promotion.${status === 'active' ? 'started' : status}`, entity: 'promotion', entityId: p.id, summary: `Offer ${p.name} ${status === 'active' ? 'started' : status}` });
  res.json(out((await find(p.id))!));
});
