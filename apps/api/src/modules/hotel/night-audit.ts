/**
 * Night audit: posting each in-house guest's room night to the folio, by hand or automatically.
 *
 * Posting is idempotent per stay and night (a folio never gets the same night twice). On top of
 * that each branch has one NightAuditRun per business date; the automatic run claims it with
 * `scheduledAt`, so it happens once per date however many API instances run the scheduler.
 *
 * Schedule time (IST, per branch): from 12:00 it audits that day's night (e.g. 23:30 → tonight);
 * before 12:00 it audits the previous night (e.g. 02:00 → last night), like a hotel's audit shift.
 */
import { Router, type Request } from 'express';
import { z } from 'zod';
import { db, inTransaction, isDuplicateKey } from '../../db/client';
import { audit } from '../../lib/audit';
import { notFound } from '../../lib/errors';
import { parse } from '../../lib/http';
import { jobsLogger } from '../../lib/jobs/queue';
import { branchScope } from '../../lib/list';
import { subscriptionStanding } from '../../lib/subscription';
import { currentTenant, runWithTenant, withoutTenant } from '../../lib/tenant-context';
import { uuid } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { addDays, businessDate, postNight, snapshotRooms, TZ } from './hotel.service';

export const nightAuditRouter = Router();

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** HH:MM now in the hotel's time zone. */
export function localTime(now: Date) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
}

/** The night an automatic audit at `at` (HH:MM IST) should post at `now`, or null when not yet due today. */
export function dueNight(at: string, now: Date): string | null {
  if (!HHMM.test(at) || localTime(now) < at) return null;
  const today = businessDate(now);
  return at >= '12:00' ? today : addDays(today, -1);
}

/** Posts `night` to every in-house folio of one branch. Safe to repeat. */
async function postBranchNight(branchId: string, night: string, by: string) {
  const stays = await db().hotelReservation.findMany({ where: { branchId, status: 'checked_in', checkIn: { lte: night }, checkOut: { gt: night } }, select: { id: true } });
  let posted = 0;
  for (const s of stays) if (await postNight(s.id, night, by)) posted++;
  await snapshotRooms([branchId], night);
  return { inHouse: stays.length, posted };
}

const runKey = (branchId: string, night: string) => ({ organizationId_branchId_night: { organizationId: currentTenant()!.organizationId, branchId, night } });

/** Adds one run's numbers to the date's run record (posted and runs add up; inHouse keeps the largest). */
async function recordRun(branchId: string, night: string, r: { inHouse: number; posted: number }, set: { trigger?: 'manual' | 'schedule'; byName?: string }) {
  await inTransaction(async () => {
    const run = await db().nightAuditRun.upsert({
      where: runKey(branchId, night),
      create: { branchId, night, ...set, status: 'done', finishedAt: new Date(), posted: r.posted, runs: 1, inHouse: r.inHouse },
      update: { ...set, status: 'done', finishedAt: new Date(), error: null, posted: { increment: r.posted }, runs: { increment: 1 } },
    });
    if (run.inHouse < r.inHouse) await db().nightAuditRun.updateMany({ where: { id: run.id, inHouse: { lt: r.inHouse } }, data: { inHouse: r.inHouse } });
  });
}

/** Manual audit (front desk button): posts and adds to the date's run record. */
export async function manualAudit(req: Request, branchIds: string[], night: string) {
  const by = `Night audit (${req.auth!.userName})`;
  let inHouse = 0;
  let posted = 0;
  for (const branchId of branchIds) {
    const r = await postBranchNight(branchId, night, by);
    inHouse += r.inHouse;
    posted += r.posted;
    await recordRun(branchId, night, r, { trigger: 'manual', byName: req.auth!.userName });
  }
  return { inHouse, posted };
}

/** Claims the automatic run of a branch's night. False when it already ran (or is running elsewhere). */
async function claim(branchId: string, night: string, now: Date) {
  const stale = new Date(now.getTime() - 30 * 60_000);
  const data = { scheduledAt: now, status: 'running' as const, trigger: 'schedule' as const, byName: 'Night audit (scheduled)' };
  const r = await db().nightAuditRun.updateMany({
    where: { branchId, night, OR: [{ scheduledAt: null }, { status: 'failed' }, { status: 'running', scheduledAt: { lt: stale } }] },
    data,
  });
  if (r.count === 1) return true;
  try {
    await db().nightAuditRun.create({ data: { branchId, night, ...data } });
    return true;
  } catch (err) {
    if (isDuplicateKey(err)) return false; // another instance (or an earlier tick) holds this night
    throw err;
  }
}

/** One branch's automatic audit for `night`, if not already done. Returns null when skipped. */
export async function scheduledAudit(branchId: string, night: string, now = new Date()) {
  if (!(await claim(branchId, night, now))) return null;
  try {
    const r = await postBranchNight(branchId, night, 'Night audit (scheduled)');
    await recordRun(branchId, night, r, {});
    await db().auditLog.create({ data: { actorType: 'system', actorName: 'Night audit (scheduled)', action: 'hotel.night_audit', entity: 'hotelReservation', branchId, summary: `Scheduled night audit ${night}: ${r.posted} room night(s) posted for ${r.inHouse} in-house guest(s)` } });
    return r;
  } catch (err) {
    await db().nightAuditRun.updateMany({ where: { branchId, night }, data: { status: 'failed', error: err instanceof Error ? err.message.slice(0, 300) : 'failed', finishedAt: new Date() } });
    throw err;
  }
}

/**
 * Scheduler tick: audits every enabled branch whose time has come and whose night is not done.
 * Reads schedules across tenants (ids only), then works inside each organisation.
 */
export async function runScheduledNightAudits(now = new Date()) {
  const schedules = await withoutTenant('night-audit scheduler: lists enabled schedules, then re-enters each tenant', () =>
    db().nightAuditSchedule.findMany({ where: { enabled: true }, select: { organizationId: true, branchId: true, localTime: true } }),
  );
  let audited = 0;
  const byOrg = new Map<string, { branchId: string; localTime: string }[]>();
  for (const s of schedules) {
    if (!s.localTime || !dueNight(s.localTime, now)) continue;
    byOrg.set(s.organizationId, [...(byOrg.get(s.organizationId) ?? []), { branchId: s.branchId, localTime: s.localTime }]);
  }
  for (const [organizationId, list] of byOrg) {
    const active = await withoutTenant('night-audit scheduler: organisation status', () => db().organization.findFirst({ where: { id: organizationId, status: 'active' }, select: { id: true } }));
    if (!active) continue;
    await runWithTenant({ organizationId }, async () => {
      // After a lapse nobody can see or correct what it posts. Nights missed can be closed by hand once there is a plan again.
      if (subscriptionStanding(await db().subscription.findFirst()) === 'lapsed') return;
      if (!(await db().moduleEntitlement.findFirst({ where: { moduleId: 'hotel', status: 'activated' }, select: { id: true } }))) return;
      for (const s of list) {
        const night = dueNight(s.localTime, now)!;
        if (!(await db().branch.findFirst({ where: { id: s.branchId, archivedAt: null }, select: { id: true } }))) continue;
        try {
          if (await scheduledAudit(s.branchId, night, now)) audited++;
        } catch (err) {
          jobsLogger.error({ err, organizationId, branchId: s.branchId, night }, 'scheduled night audit failed');
        }
      }
    });
  }
  return audited;
}

// ------------------------------------------------------------------ routes

const bodyBranch = (req: Request) => (typeof req.body?.branchId === 'string' ? req.body.branchId : typeof req.query.branchId === 'string' ? req.query.branchId : undefined);

/** Schedules and the last 14 runs for the branches the user may see. */
nightAuditRouter.get('/hotel/night-audit/schedule', requirePermission('hotel.folio.view'), async (req, res) => {
  const scope = branchScope(req) as { branchId?: string | { in: string[] } };
  const [branches, schedules, runs] = await Promise.all([
    db().branch.findMany({ where: { ...(scope.branchId ? { id: scope.branchId } : {}), archivedAt: null }, select: { id: true, name: true, code: true }, orderBy: { name: 'asc' } }),
    db().nightAuditSchedule.findMany({ where: scope }),
    db().nightAuditRun.findMany({ where: scope, orderBy: { night: 'desc' }, take: 14 }),
  ]);
  const by = new Map(schedules.map((s) => [s.branchId, s]));
  res.json({
    timeZone: TZ,
    now: localTime(new Date()),
    items: branches.map((b) => {
      const s = by.get(b.id);
      return { branchId: b.id, branchName: b.name, enabled: s?.enabled ?? false, localTime: s?.localTime ?? '23:30', updatedByName: s?.updatedByName ?? null, nextNight: s?.enabled ? (dueNight(s.localTime ?? '23:30', new Date()) ?? null) : null };
    }),
    runs: runs.map((r) => ({ id: r.id, branchId: r.branchId, night: r.night, trigger: r.trigger, status: r.status, inHouse: r.inHouse ?? 0, posted: r.posted ?? 0, runs: r.runs ?? 0, byName: r.byName, error: r.error ?? null, finishedAt: r.finishedAt })),
  });
});

nightAuditRouter.put('/hotel/night-audit/schedule', requirePermission('hotel.room.manage', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(z.object({ branchId: uuid, enabled: z.boolean(), localTime: z.string().regex(HHMM, 'Use a 24-hour time like 23:30') }).strict(), req.body);
  const branchId = input.branchId;
  if (!(await db().branch.findFirst({ where: { id: branchId, archivedAt: null }, select: { id: true } }))) throw notFound('Branch');
  const data = { enabled: input.enabled, localTime: input.localTime, updatedByName: req.auth!.userName };
  const s = await db().nightAuditSchedule.upsert({ where: { organizationId_branchId: { organizationId: currentTenant()!.organizationId, branchId } }, create: { branchId, ...data }, update: data });
  await audit(req, { action: 'hotel.night_audit.schedule', entity: 'branch', entityId: branchId, branchId, summary: input.enabled ? `Automatic night audit set for ${input.localTime} IST` : 'Automatic night audit turned off' });
  res.json({ branchId: s.branchId, enabled: s.enabled, localTime: s.localTime });
});
