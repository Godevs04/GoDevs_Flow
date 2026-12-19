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
import { Types } from 'mongoose';
import { z } from 'zod';
import { audit } from '../../lib/audit';
import { notFound } from '../../lib/errors';
import { isDuplicateKey, parse } from '../../lib/http';
import { jobsLogger } from '../../lib/jobs/queue';
import { branchScope } from '../../lib/list';
import { runWithTenant, withoutTenant } from '../../lib/tenant-context';
import { objectId } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { AuditLog, Branch, ModuleEntitlement, Organization } from '../../models';
import { HotelReservation } from '../../models/hotel';
import { NightAuditRun, NightAuditSchedule } from '../../models/jobs';
import { addDays, businessDate, postNight, snapshotRooms, TZ, type Stay } from './hotel.service';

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
async function postBranchNight(branchId: Types.ObjectId, night: string, by: string) {
  const stays = await HotelReservation.find({ branchId, status: 'checked_in', checkIn: { $lte: night }, checkOut: { $gt: night } }).lean();
  let posted = 0;
  for (const s of stays) if (await postNight(undefined, s as Stay, night, by)) posted++;
  await snapshotRooms([branchId], night);
  return { inHouse: stays.length, posted };
}

const recordOpts = { upsert: true, setDefaultsOnInsert: false } as const;

/** Manual audit (front desk button): posts and adds to the date's run record. */
export async function manualAudit(req: Request, branchIds: Types.ObjectId[], night: string) {
  const by = `Night audit (${req.auth!.userName})`;
  let inHouse = 0;
  let posted = 0;
  for (const branchId of branchIds) {
    const r = await postBranchNight(branchId, night, by);
    inHouse += r.inHouse;
    posted += r.posted;
    await NightAuditRun.updateOne({ branchId, night }, { $set: { trigger: 'manual', status: 'done', byName: req.auth!.userName, finishedAt: new Date() }, $inc: { posted: r.posted, runs: 1 }, $max: { inHouse: r.inHouse }, $unset: { error: 1 } }, recordOpts);
  }
  return { inHouse, posted };
}

/** Claims the automatic run of a branch's night. False when it already ran (or is running elsewhere). */
async function claim(branchId: Types.ObjectId, night: string, now: Date) {
  const stale = new Date(now.getTime() - 30 * 60_000);
  try {
    const r = await NightAuditRun.updateOne(
      { branchId, night, $or: [{ scheduledAt: null }, { status: 'failed' }, { status: 'running', scheduledAt: { $lt: stale } }] },
      { $set: { scheduledAt: now, status: 'running', trigger: 'schedule', byName: 'Night audit (scheduled)' } },
      recordOpts,
    );
    return r.modifiedCount + r.upsertedCount === 1;
  } catch (err) {
    if (isDuplicateKey(err)) return false; // another instance (or an earlier tick) holds this night
    throw err;
  }
}

/** One branch's automatic audit for `night`, if not already done. Returns null when skipped. */
export async function scheduledAudit(branchId: Types.ObjectId, night: string, now = new Date()) {
  if (!(await claim(branchId, night, now))) return null;
  try {
    const r = await postBranchNight(branchId, night, 'Night audit (scheduled)');
    await NightAuditRun.updateOne({ branchId, night }, { $set: { status: 'done', finishedAt: new Date() }, $inc: { posted: r.posted, runs: 1 }, $max: { inHouse: r.inHouse }, $unset: { error: 1 } });
    await AuditLog.create([{ actorType: 'system', actorName: 'Night audit (scheduled)', action: 'hotel.night_audit', entity: 'hotelReservation', branchId, summary: `Scheduled night audit ${night}: ${r.posted} room night(s) posted for ${r.inHouse} in-house guest(s)` }]);
    return r;
  } catch (err) {
    await NightAuditRun.updateOne({ branchId, night }, { $set: { status: 'failed', error: err instanceof Error ? err.message.slice(0, 300) : 'failed', finishedAt: new Date() } });
    throw err;
  }
}

/**
 * Scheduler tick: audits every enabled branch whose time has come and whose night is not done.
 * Reads schedules across tenants (ids only), then works inside each organisation.
 */
export async function runScheduledNightAudits(now = new Date()) {
  const schedules = await withoutTenant('night-audit scheduler: lists enabled schedules, then re-enters each tenant', () =>
    NightAuditSchedule.find({ enabled: true }, { organizationId: 1, branchId: 1, localTime: 1 }).lean(),
  );
  let audited = 0;
  const byOrg = new Map<string, { branchId: Types.ObjectId; localTime: string }[]>();
  for (const s of schedules) {
    if (!s.localTime || !dueNight(s.localTime, now)) continue;
    byOrg.set(String(s.organizationId), [...(byOrg.get(String(s.organizationId)) ?? []), { branchId: s.branchId as Types.ObjectId, localTime: s.localTime }]);
  }
  for (const [org, list] of byOrg) {
    const organizationId = new Types.ObjectId(org);
    const active = await withoutTenant('night-audit scheduler: organisation status', () => Organization.exists({ _id: organizationId, status: 'active' }));
    if (!active) continue;
    await runWithTenant({ organizationId }, async () => {
      if (!(await ModuleEntitlement.exists({ moduleId: 'hotel', status: 'activated' }))) return;
      for (const s of list) {
        const night = dueNight(s.localTime, now)!;
        if (!(await Branch.exists({ _id: s.branchId, archivedAt: null }))) continue;
        try {
          if (await scheduledAudit(s.branchId, night, now)) audited++;
        } catch (err) {
          jobsLogger.error({ err, organizationId: org, branchId: String(s.branchId), night }, 'scheduled night audit failed');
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
  const scope = branchScope(req);
  const [branches, schedules, runs] = await Promise.all([
    Branch.find({ ...(scope.branchId ? { _id: scope.branchId } : {}), archivedAt: null }, { name: 1, code: 1 }).sort({ name: 1 }).lean(),
    NightAuditSchedule.find(scope).lean(),
    NightAuditRun.find(scope).sort({ night: -1 }).limit(14).lean(),
  ]);
  const by = new Map(schedules.map((s) => [String(s.branchId), s]));
  res.json({
    timeZone: TZ,
    now: localTime(new Date()),
    items: branches.map((b) => {
      const s = by.get(String(b._id));
      return { branchId: b._id, branchName: b.name, enabled: s?.enabled ?? false, localTime: s?.localTime ?? '23:30', updatedByName: s?.updatedByName ?? null, nextNight: s?.enabled ? (dueNight(s.localTime ?? '23:30', new Date()) ?? null) : null };
    }),
    runs: runs.map((r) => ({ _id: r._id, branchId: r.branchId, night: r.night, trigger: r.trigger, status: r.status, inHouse: r.inHouse ?? 0, posted: r.posted ?? 0, runs: r.runs ?? 0, byName: r.byName, error: r.error ?? null, finishedAt: r.finishedAt })),
  });
});

nightAuditRouter.put('/hotel/night-audit/schedule', requirePermission('hotel.room.manage', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(z.object({ branchId: objectId, enabled: z.boolean(), localTime: z.string().regex(HHMM, 'Use a 24-hour time like 23:30') }).strict(), req.body);
  const branchId = new Types.ObjectId(input.branchId);
  if (!(await Branch.exists({ _id: branchId, archivedAt: null }))) throw notFound('Branch');
  const s = await NightAuditSchedule.findOneAndUpdate({ branchId }, { $set: { enabled: input.enabled, localTime: input.localTime, updatedByName: req.auth!.userName } }, { upsert: true, returnDocument: 'after' }).lean();
  await audit(req, { action: 'hotel.night_audit.schedule', entity: 'branch', entityId: branchId, branchId, summary: input.enabled ? `Automatic night audit set for ${input.localTime} IST` : 'Automatic night audit turned off' });
  res.json({ branchId: s!.branchId, enabled: s!.enabled, localTime: s!.localTime });
});
