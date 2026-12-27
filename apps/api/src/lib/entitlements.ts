/**
 * What the current business may use. The one place on the server that answers it: the rules are in
 * packages/shared/src/entitlements, the facts are its subscription, its add-ons and agreed exceptions.
 */
import type { NextFunction, Request, Response } from 'express';
import { pino } from 'pino';
import { featureDef, isFeature, resolveEntitlements, type AddonGrants, type Entitlements, type FeatureId, type FeatureValue, type FeatureValues } from '@godevsflow/shared/entitlements';
import { config } from '../config';
import { db, Prisma, rawExecute } from '../db/client';
import { AppError } from './errors';
import { currentTenant, outsideContext, runWithTenant } from './tenant-context';

const logger = pino({ name: 'entitlements', level: config.isTest ? 'silent' : config.LOG_LEVEL });
interface Sub { features: Prisma.JsonValue; usersLimit: number | null; branchesLimit: number | null; warehousesLimit: number | null }

const running = (now: Date) => ({ startsAt: { lte: now }, OR: [{ endsAt: null }, { endsAt: { gt: now } }] });

/** Runs as the tenant. Pass the subscription when it is already loaded; `without` leaves out add-ons that are about to end. */
export async function loadEntitlements(sub?: Sub | null, now = new Date(), without: string[] = []): Promise<Entitlements> {
  const [s, addons, overrides] = await Promise.all([
    sub === undefined ? db().subscription.findFirst() : sub,
    db().addonSubscription.findMany({ where: { ...running(now), id: { notIn: without } }, select: { grants: true, quantity: true } }),
    // The latest one wins when two run at the same time.
    db().entitlementOverride.findMany({ where: running(now), select: { feature: true, value: true }, orderBy: { id: 'asc' } }),
  ]);
  return resolveEntitlements({
    limits: s ? { users: s.usersLimit, branches: s.branchesLimit, warehouses: s.warehousesLimit } : { users: 0, branches: 0, warehouses: 0 },
    features: (s?.features ?? {}) as FeatureValues,
    addons: addons.map((a) => ({ grants: a.grants as AddonGrants, quantity: a.quantity })),
    overrides: overrides.map((o) => ({ feature: o.feature, value: o.value as FeatureValue })),
  });
}

/** Whether a feature means anything to this business: one that belongs to a module needs the module. Runs as the tenant. */
export async function meantForUs(): Promise<(id: FeatureId) => boolean> {
  const own = new Set((await db().moduleEntitlement.findMany({ select: { moduleId: true } })).map((e) => e.moduleId));
  return (id) => { const m = featureDef(id).module; return !m || own.has(m); };
}

/** Paths that a phone may still use when the plan has no phone app: the account itself, why the app is closed, and leaving. */
const OPEN_ON_PHONE = [/^\/api\/v1\/auth\//, /^\/api\/v1\/account\/(deletion|business-closure)(\/cancel)?$/, /^\/api\/v1\/plan-offers\/mobile\.access$/];
export const openOnPhone = (path: string) => OPEN_ON_PHONE.some((r) => r.test(path));

export function planRequired(feature: FeatureId, message = `${featureDef(feature).name}: not part of your plan.`) {
  return new AppError('PLAN_REQUIRED', message, { feature });
}

/** A route or part of it that needs a feature, whatever the person's role. */
export function requireFeature(feature: FeatureId) {
  return Object.assign((req: Request, _res: Response, next: NextFunction) => {
    if (!req.auth) throw new AppError('UNAUTHENTICATED', 'Sign in to continue');
    if (!req.auth.entitlements.switches.includes(feature)) {
      noteSignal(req.auth.userId, feature, 'refused');
      throw planRequired(feature);
    }
    next();
  }, { guardInfo: {} });
}

/** The calendar month an allowance belongs to, in India time. */
export const usagePeriod = (d = new Date()) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).slice(0, 7);

/** What a customer ran into, once a day for each person and feature. Never delays or breaks the request it belongs to. */
export function noteSignal(userId: string | undefined, feature: string, kind: 'refused' | 'limit' | 'followed') {
  const org = currentTenant()?.organizationId;
  if (!org || !userId || !isFeature(feature)) return;
  const day = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  // Outside the caller's transaction: that one may be about to roll back.
  outsideContext(() => runWithTenant({ organizationId: org }, () => db().upgradeSignal.createMany({ data: [{ feature, kind, userId, day }], skipDuplicates: true })))
    .catch((err: unknown) => logger.warn({ err }, 'signal not saved'));
}

/**
 * Adds to a month's use. `key` names the thing that was used (a run, a message): the same key is never counted twice,
 * however often a job is repeated. Runs as the tenant, in the caller's transaction if there is one.
 */
export async function recordUsage(meter: FeatureId, key: string, quantity = 1, at = new Date()) {
  const org = currentTenant()!.organizationId;
  const period = usagePeriod(at);
  // One statement, so the event and the total cannot differ.
  await rawExecute(Prisma.sql`
    WITH added AS (
      INSERT INTO usage_events (id, "organizationId", meter, period, key, quantity)
      VALUES (gen_random_uuid(), ${org}::uuid, ${meter}, ${period}, ${key.slice(0, 200)}, ${quantity})
      ON CONFLICT ("organizationId", meter, key) DO NOTHING RETURNING quantity)
    INSERT INTO usage_counters ("organizationId", meter, period, quantity, "updatedAt")
    SELECT ${org}::uuid, ${meter}, ${period}, quantity, now() FROM added
    ON CONFLICT ("organizationId", meter, period) DO UPDATE SET quantity = usage_counters.quantity + EXCLUDED.quantity, "updatedAt" = now()`);
}
