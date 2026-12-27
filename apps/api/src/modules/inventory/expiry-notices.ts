/**
 * Notices about batches that expire. The business chooses the days (for example 30, 15 and 7 before, and when the last day
 * is over); each batch at each stock location is told once per step, however often the timer runs. People choose for
 * themselves, or somebody who may change the settings chooses for them, a branch or all, in the app or by email too.
 * A notice changes nothing about selling: an expired batch stays blocked.
 */
import { readTradeConfig } from '@godevsflow/shared/industry';
import { evaluate } from '@godevsflow/shared/permissions';
import { Router } from 'express';
import { z } from 'zod';
import { db, inTransaction, type Prisma } from '../../db/client';
import { audit } from '../../lib/audit';
import { AppError } from '../../lib/errors';
import { parse } from '../../lib/http';
import { jobsLogger } from '../../lib/jobs/queue';
import { branchScope, page } from '../../lib/list';
import { requireTenant, runWithTenant, withoutTenant } from '../../lib/tenant-context';
import { uuid } from '../../lib/z';
import { loadTenantAuth, requirePermission, type TenantAuth } from '../../middleware/auth';
import { deliver } from '../customization/notify.service';

const DAY = 86_400_000;
const VIEW = 'inventory.stock.view';
const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
/** Whole days until the last day of sale: 0 on that day, less than 0 when it is over. */
export const daysLeft = (expiry: Date, now: Date) => Math.round((+startOf(expiry) - +startOf(now)) / DAY);

/** The step a batch has reached: the smallest one, so that late starters are told once and not for every step they missed. */
export function stepFor(left: number, days: readonly number[], onExpiry: boolean): number | null {
  if (left < 0) return onExpiry ? 0 : null;
  const reached = days.filter((d) => left <= d);
  return reached.length ? Math.min(...reached) : null;
}

/** People who may see the stock of a branch now; rights are read afresh, a notice must not tell more than the app would. */
async function whoMaySee(userIds: string[], organizationId: string) {
  const may = new Map<string, TenantAuth>();
  for (const id of new Set(userIds)) {
    const auth = await loadTenantAuth(id, organizationId).catch((e: unknown) => { if (e instanceof AppError) return null; throw e; });
    if (auth) may.set(id, auth);
  }
  return (userId: string, branchId: string) => { const a = may.get(userId); return !!a && evaluate(a, VIEW, { branchId }).allowed; };
}

const line = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Runs as the tenant. Returns how many notices were made. */
export async function sendExpiryNoticesHere(now = new Date()): Promise<number> {
  const { organizationId } = requireTenant();
  const rules = readTradeConfig((await db().businessSettings.findFirst({ select: { tradeConfig: true } }))?.tradeConfig).expiryNotices;
  if (!rules.enabled) return 0;
  const furthest = new Date(+startOf(now) + (Math.max(0, ...rules.days) + 1) * DAY);
  const stock = await db().stockBalance.findMany({
    where: { qtyMilli: { gt: 0 }, batch: { expiryDate: { lt: furthest } } },
    select: { warehouseId: true, batchId: true, qtyMilli: true, warehouse: { select: { branchId: true, name: true, branch: { select: { name: true } } } }, batch: { select: { batchNo: true, expiryDate: true, product: { select: { name: true } } } } },
  });
  const known = new Set((await db().expiryNotice.findMany({ where: { batchId: { in: stock.map((s) => s.batchId!) } }, select: { batchId: true, warehouseId: true, stepDays: true, expiryDate: true } })).map((n) => `${n.batchId}:${n.warehouseId}:${n.stepDays}:${+n.expiryDate}`));
  const due = stock.flatMap((s) => {
    const expiryDate = s.batch!.expiryDate!;
    const left = daysLeft(expiryDate, now);
    const step = stepFor(left, rules.days, rules.onExpiry);
    return step === null || known.has(`${s.batchId}:${s.warehouseId}:${step}:${+expiryDate}`) ? [] : [{ ...s, expiryDate, left, step }];
  });
  if (!due.length) return 0;
  const org = await db().organization.findUniqueOrThrow({ where: { id: organizationId }, select: { ownerUserId: true } });

  let made = 0;
  for (const branchId of new Set(due.map((d) => d.warehouse.branchId))) {
    const here = due.filter((d) => d.warehouse.branchId === branchId);
    // One transaction per branch: the notices and the messages are kept together or not at all, and a second run finds the notices.
    made += await inTransaction(async () => {
      const chosen = await db().expirySubscription.findMany({ where: { OR: [{ branchId }, { branchId: null }] } });
      const maySee = await whoMaySee([...chosen.map((w) => w.userId), ...(org.ownerUserId ? [org.ownerUserId] : [])], organizationId);
      const allowed = chosen.filter((w) => maySee(w.userId, branchId));
      // Nobody is chosen for this branch: the owner is told, in the app.
      const wanted = allowed.length ? allowed : org.ownerUserId && maySee(org.ownerUserId, branchId) ? [{ userId: org.ownerUserId, inApp: true, email: false }] : [];
      // Nobody can be told now (the plan has lapsed, say): nothing is noted, so that it is told later.
      if (!wanted.length) return 0;
      const rows = await db().expiryNotice.createManyAndReturn({ data: here.map((d) => ({ batchId: d.batchId!, warehouseId: d.warehouseId, stepDays: d.step, expiryDate: d.expiryDate, qtyMilli: d.qtyMilli })), skipDuplicates: true, select: { id: true, batchId: true, warehouseId: true } });
      if (!rows.length) return 0;
      const fresh = new Set(rows.map((r) => `${r.batchId}:${r.warehouseId}`));
      const news = here.filter((d) => fresh.has(`${d.batchId}:${d.warehouseId}`)).sort((a, b) => a.left - b.left || (a.batch!.product.name < b.batch!.product.name ? -1 : 1));
      const ways = new Map<string, { inApp: boolean; email: boolean }>();
      for (const w of wanted) { const x = ways.get(w.userId); ways.set(w.userId, { inApp: w.inApp || !!x?.inApp, email: w.email || !!x?.email }); }

      const over = news.filter((d) => d.left < 0).length;
      const soon = news.length - over;
      const title = `${[over && `${line(over, 'batch has', 'batches have')} expired`, soon && `${line(soon, 'batch expires', 'batches expire')} soon`].filter(Boolean).join(', ')} at ${here[0]!.warehouse.branch.name}`;
      const says = (left: number) => (left < -1 ? `expired ${-left} days ago` : left === -1 ? 'expired yesterday' : left === 0 ? 'today is the last day' : left === 1 ? '1 day left' : `${left} days left`);
      const body = news.slice(0, 6).map((d) => `${d.batch!.product.name.slice(0, 50)}, batch ${d.batch!.batchNo}: ${says(d.left)}`).join('; ') + (news.length > 6 ? `; and ${news.length - 6} more` : '') + (over ? '. Expired stock cannot be billed. Take it off the shelf.' : '.');
      let told = 0;
      for (const channels of [['in_app'], ['email'], ['in_app', 'email']] as const) {
        const people = [...ways].filter(([, w]) => w.inApp === (channels as readonly string[]).includes('in_app') && w.email === (channels as readonly string[]).includes('email')).map(([id]) => ({ kind: 'user' as const, id }));
        if (people.length) told += await deliver(people, { event: 'stock.expiring', title, body, link: '/app/expiry' }, channels);
      }
      await db().expiryNotice.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { recipients: told } });
      return rows.length;
    });
  }
  return made;
}

/** The timer: every business that switched the notices on, each on its own; a failure in one does not hold up the others. */
export async function sendExpiryNotices(now = new Date()) {
  const orgs = await withoutTenant('expiry notices: businesses that switched them on', () => db().businessSettings.findMany({
    where: { tradeConfig: { path: ['expiryNotices', 'enabled'], equals: true }, organization: { status: 'active' } }, select: { organizationId: true },
  }));
  let notices = 0;
  for (const { organizationId } of orgs) {
    try { notices += await runWithTenant({ organizationId }, () => sendExpiryNoticesHere(now)); }
    catch (err) { jobsLogger.error({ err, organizationId }, 'expiry notices failed'); }
  }
  return { businesses: orgs.length, notices };
}

// ---------------------------------------------------------------- settings and history

export const expiryNoticesRouter = Router();
const choice = z.object({ branchId: uuid.nullable().default(null), inApp: z.boolean().default(true), email: z.boolean().default(false) }).refine((c) => c.inApp || c.email, 'Choose the app, email, or both');
const mineSchema = z.object({ items: z.array(choice).max(50) });
const peopleSchema = z.object({ items: z.array(choice.and(z.object({ userId: uuid }))).max(200) });
const PERSON = { id: true, userId: true, branchId: true, inApp: true, email: true, user: { select: { name: true, emailVerifiedAt: true } }, branch: { select: { name: true } } } satisfies Prisma.ExpirySubscriptionSelect;
const same = (items: { userId?: string; branchId: string | null }[]) => new Set(items.map((i) => `${i.userId ?? ''}:${i.branchId ?? ''}`)).size !== items.length;

async function state(req: { auth?: TenantAuth }) {
  const auth = req.auth!;
  const manage = evaluate(auth, 'core.organization.configure').allowed;
  const [s, rows, me] = await Promise.all([
    db().businessSettings.findFirst({ select: { tradeConfig: true } }),
    db().expirySubscription.findMany({ where: manage ? {} : { userId: auth.userId }, select: PERSON, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
    db().user.findUniqueOrThrow({ where: { id: auth.userId }, select: { emailVerifiedAt: true } }),
  ]);
  const out = rows.map(({ user, branch, ...r }) => ({ ...r, name: user.name, emailConfirmed: Boolean(user.emailVerifiedAt), branchName: branch?.name ?? null }));
  return { ...readTradeConfig(s?.tradeConfig).expiryNotices, emailConfirmed: Boolean(me.emailVerifiedAt), mine: out.filter((r) => r.userId === auth.userId), ...(manage ? { people: out } : {}) };
}

expiryNoticesRouter.get('/stock/expiry-notices/settings', requirePermission(VIEW), async (req, res) => res.json(await state(req)));

/** What I want to be told. An empty list: nothing. */
expiryNoticesRouter.put('/stock/expiry-notices/mine', requirePermission(VIEW), async (req, res) => {
  const { items } = parse(mineSchema, req.body);
  if (same(items)) throw new AppError('VALIDATION_FAILED', 'Each branch once');
  const auth = req.auth!;
  for (const i of items) if (i.branchId && !evaluate(auth, VIEW, { branchId: i.branchId }).allowed) throw new AppError('FORBIDDEN', 'You do not work at this branch');
  await inTransaction(async () => {
    await db().expirySubscription.deleteMany({ where: { userId: auth.userId } });
    if (items.length) await db().expirySubscription.createMany({ data: items.map((i) => ({ ...i, userId: auth.userId })) });
  });
  res.json(await state(req));
});

/** Who is told, for the whole business. */
expiryNoticesRouter.put('/stock/expiry-notices/people', requirePermission('core.organization.configure'), async (req, res) => {
  const { items } = parse(peopleSchema, req.body);
  if (same(items)) throw new AppError('VALIDATION_FAILED', 'Each person once per branch');
  const auth = req.auth!;
  const [people, branches, maySee] = [await db().user.findMany({ where: { id: { in: items.map((i) => i.userId) }, status: 'active' }, select: { id: true, name: true } }), await db().branch.findMany({ select: { id: true, name: true } }), await whoMaySee(items.map((i) => i.userId), auth.organizationId)];
  for (const i of items) {
    const who = people.find((p) => p.id === i.userId);
    const where = branches.find((b) => b.id === i.branchId);
    if (!who || (i.branchId && !where)) throw new AppError('VALIDATION_FAILED', 'Choose people and branches of this business');
    if (i.branchId ? !maySee(who.id, i.branchId) : !branches.some((b) => maySee(who.id, b.id))) throw new AppError('VALIDATION_FAILED', `${who.name} may not see the stock${where ? ` of ${where.name}` : ''}`);
  }
  await inTransaction(async () => {
    await db().expirySubscription.deleteMany({});
    if (items.length) await db().expirySubscription.createMany({ data: items });
    await audit(req, { action: 'settings.updated', entity: 'expirySubscription', summary: items.length ? `Expiry notices go to ${[...new Set(items.map((i) => people.find((p) => p.id === i.userId)!.name))].join(', ')}`.slice(0, 300) : 'Expiry notices go to the owner only' });
  });
  res.json(await state(req));
});

expiryNoticesRouter.get('/stock/expiry-notices', requirePermission(VIEW), async (req, res) => {
  const { limit, skip, page: p } = page(req);
  const where: Prisma.ExpiryNoticeWhereInput = { warehouse: branchScope(req) };
  const [rows, total] = await Promise.all([
    db().expiryNotice.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip, take: limit, select: { id: true, stepDays: true, expiryDate: true, qtyMilli: true, recipients: true, createdAt: true, batch: { select: { id: true, batchNo: true, product: { select: { id: true, name: true, unit: true } } } }, warehouse: { select: { name: true, branch: { select: { name: true } } } } } }),
    db().expiryNotice.count({ where }),
  ]);
  res.json({ items: rows, total, page: p, limit });
});
