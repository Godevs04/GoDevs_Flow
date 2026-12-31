/**
 * User-started background jobs ("job runs"): heavy exports and similar work that should not hold
 * an HTTP request open. A run is recorded per tenant (type, status, progress, result summary or
 * file, error, timings) and is visible only to the user who started it.
 *
 * The worker re-loads the user's permissions when it runs, so a role change or a disabled account
 * between "start" and "run" is honoured; results are stored through the document storage adapter
 * (local disk or S3) under a random key and downloaded through a short-lived signed link.
 */
import type { Request } from 'express';
import { evaluate } from '@godevsflow/shared/permissions';
import { db, inTransaction, Prisma, rawQuery } from '../../db/client';
import { AppError } from '../../lib/errors';
import { isUuid } from '../../lib/list';
import { defineJob, enqueue, jobsLogger, jobsMode } from '../../lib/jobs/queue';
import { runWithTenant, withoutTenant } from '../../lib/tenant-context';
import { loadTenantAuth, type TenantAuth } from '../../middleware/auth';
import { newStorageKey, storage } from '../documents/storage';

/** Result files stay downloadable for this long. */
export const RESULT_TTL_MS = 24 * 3_600_000;

export interface TrackedJobOutput {
  summary: string;
  rows?: number;
  file?: { filename: string; contentType: string; data: Buffer };
}

export interface TrackedJobContext {
  auth: TenantAuth;
  runId: string;
  progress(pct: number): Promise<void>;
}

export interface TrackedJobDef<I> {
  /** Validates and normalises the stored input (it comes back from a JSON column). */
  parse: (raw: unknown) => I;
  /** Every one of these must be granted, at start and again when the job runs. */
  permissions: (input: I) => string[];
  /** At least one of these must be granted as well (e.g. either export permission). */
  anyOf?: (input: I) => string[];
  label: (input: I) => string;
  run: (input: I, ctx: TrackedJobContext) => Promise<TrackedJobOutput>;
}

const tracked = new Map<string, TrackedJobDef<never>>();

export function defineTrackedJob<I>(type: string, def: TrackedJobDef<I>) {
  tracked.set(type, def as unknown as TrackedJobDef<never>);
}

/** Returns the first permission the user lacks for this job, or null. */
function missingPermission<I>(auth: TenantAuth, def: TrackedJobDef<I>, input: I): string | null {
  for (const p of def.permissions(input)) if (!evaluate(auth, p).allowed) return p;
  const any = def.anyOf?.(input) ?? [];
  if (any.length && !any.some((p) => evaluate(auth, p).allowed)) return any[0]!;
  return null;
}

/** Starts a tracked job for the signed-in user. Permission is checked now and again at run time. */
export async function startTrackedJob<I>(req: Request, type: string, input: I) {
  const def = tracked.get(type) as TrackedJobDef<I> | undefined;
  if (!def) throw new AppError('VALIDATION_FAILED', 'Unknown job type', { fields: { type: 'Unknown' } });
  input = def.parse(input);
  const missing = missingPermission(req.auth!, def, input);
  if (missing) throw new AppError('FORBIDDEN', 'You do not have permission to run this export', { permission: missing });
  const { organizationId, userId, userName } = req.auth!;
  const saved = JSON.parse(JSON.stringify(input ?? {})) as Prisma.InputJsonValue;
  const { run, fresh } = await inTransaction(async (tx) => {
    // One start at a time for each person, so that two quick presses cannot both count four or both miss the other.
    await rawQuery(Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`job-runs:${organizationId}:${userId}`}, 0))::text`);
    await failDeadRunsOf(userId);
    const live = { startedBy: userId, status: { in: ['queued', 'running'] } } satisfies Prisma.JobRunWhereInput;
    // The same export is already being made: show that one instead of making it twice.
    const same = await tx.jobRun.findFirst({ where: { ...live, type, input: { equals: saved } }, orderBy: { createdAt: 'desc' } });
    if (same) return { run: same, fresh: false };
    if ((await tx.jobRun.count({ where: live })) >= 5) throw new AppError('CONFLICT', 'You already have 5 exports in progress. Wait for one to finish.');
    return { run: await tx.jobRun.create({ data: { type, label: def.label(input), input: saved, startedBy: userId, startedByName: userName } }), fresh: true };
  });
  if (fresh) {
    try {
      await enqueue('job.run', { organizationId, runId: run.id });
    } catch (err) {
      // Nobody will ever work on it. Say so now rather than after a wait.
      jobsLogger.error({ err, runId: run.id }, 'job run could not be queued');
      await db().jobRun.updateMany({ where: { id: run.id, status: 'queued' }, data: { status: 'failed', error: 'The export could not be started. Try again in a moment.', finishedAt: new Date() } });
    }
  }
  return (await db().jobRun.findUnique({ where: { id: run.id } }))!;
}

/**
 * A run lives in the memory of the server that works on it. When that server stops, nobody finishes the run and nobody says so: it
 * would show "Working" for ever and take one of its owner's five places. So the server signs the run every 20 seconds, and a
 * run without a signature for two minutes is dead. The time of the last change serves as the signature.
 */
const SIGN_MS = 20_000;
const DEAD_MS = 2 * 60_000;
/** Waiting its turn is not dead: with Redis a run may wait behind others. In-process it starts at once. */
const WAIT_MS = 15 * 60_000;
export const DEAD_MESSAGE = 'The server restarted while this file was being made. Start the export again.';

const dead = (now: number): Prisma.JobRunWhereInput => ({
  OR: [
    { status: 'running', updatedAt: { lt: new Date(now - DEAD_MS) } },
    { status: 'queued', updatedAt: { lt: new Date(now - (jobsMode() === 'redis' ? WAIT_MS : DEAD_MS)) } },
  ],
});
const failDead = (where: Prisma.JobRunWhereInput, now: number) =>
  // The condition is part of the write: a run that was signed or finished in the meantime stays as it is.
  db().jobRun.updateMany({ where: { AND: [where, dead(now)] }, data: { status: 'failed', error: DEAD_MESSAGE, finishedAt: new Date(now) } }).then((r) => r.count);

/** Ends the dead runs of one person. Called when they look at their exports or start one, so nobody waits for the timer. */
export const failDeadRunsOf = (userId: string) => failDead({ startedBy: userId }, Date.now());

/** Ends dead runs of all businesses. Safe to run at any time and on several servers. */
export async function failDeadRuns(now = Date.now()) {
  const found = await withoutTenant('job runs: exports whose server stopped', () =>
    db().jobRun.findMany({ where: dead(now), select: { id: true, organizationId: true }, orderBy: { updatedAt: 'asc' }, take: 500 }));
  let ended = 0;
  for (const r of found) ended += await runWithTenant({ organizationId: r.organizationId }, () => failDead({ id: r.id }, now));
  if (ended) jobsLogger.warn({ ended }, 'exports ended because their server stopped');
  return ended;
}

interface RunData { organizationId: string; runId: string }

const safeError = (err: unknown) => (err instanceof AppError ? err.message : 'The job failed on our side. Try again; if it keeps failing, contact support.');

/** Another server took the run over, or it was ended. Whoever notices stops working on it. */
class RunLost extends Error {}

defineJob<RunData>('job.run', async (data, ctx) => {
  const { organizationId, runId } = data;
  if (!isUuid(organizationId) || !isUuid(runId)) return;
  await runWithTenant({ organizationId }, async () => {
    // Claim the run atomically. A run that somebody else works on, or that is finished, cannot be claimed.
    const [run] = await db().jobRun.updateManyAndReturn({
      where: { id: runId, OR: [{ status: 'queued' }, { status: 'running', updatedAt: { lt: new Date(Date.now() - DEAD_MS) } }] },
      data: { status: 'running', startedAt: new Date(), attempts: { increment: 1 } },
    });
    if (!run) return; // being worked on, already finished (duplicate delivery) or removed
    /**
     * Writes only while the run is still this worker's: each claim has its own number. Outside any transaction of the export,
     * whose lock on the row would otherwise hold back the signature and the page that asks for the progress.
     */
    const write = (change: Prisma.JobRunUpdateManyMutationInput, more: Prisma.JobRunWhereInput = {}) =>
      runWithTenant({ organizationId }, () => db().jobRun.updateMany({ where: { id: runId, status: 'running', attempts: run.attempts, ...more }, data: change })).then((r) => r.count > 0);
    let lost = false;
    const sign = setInterval(() => {
      write({ updatedAt: new Date() }).then((mine) => { lost ||= !mine; }, (err: unknown) => jobsLogger.warn({ err, runId }, 'job run could not be signed'));
    }, SIGN_MS);
    sign.unref();
    let stored: string | undefined;
    const discard = async () => {
      if (stored) await storage().remove(stored).catch((err: unknown) => jobsLogger.warn({ err, runId }, 'file of an unfinished export could not be removed'));
    };
    const fail = (message: string) => write({ status: 'failed', error: message, finishedAt: new Date() });
    try {
      const def = tracked.get(run.type);
      if (!def) return void (await fail('This kind of job is no longer available'));
      let auth: TenantAuth;
      try {
        auth = await loadTenantAuth(run.startedBy, organizationId);
      } catch (err) {
        return void (await fail(safeError(err)));
      }
      let input: never;
      try {
        input = def.parse(run.input ?? {}) as never;
      } catch {
        return void (await fail('The saved job settings are no longer valid. Start it again.'));
      }
      const missing = missingPermission(auth, def, input);
      if (missing) return void (await fail(`You no longer have permission to run this (${missing})`));
      const out = await def.run(input, {
        auth, runId,
        progress: async (pct) => {
          if (lost) throw new RunLost();
          const p = Math.max(0, Math.min(99, Math.round(pct)));
          await write({ progress: p }, { progress: { lt: p } });
          await ctx.progress(p);
        },
      });
      let file: { fileStorageKey: string; fileName: string; fileContentType: string; fileSizeBytes: number } | undefined;
      if (out.file) {
        const storageKey = newStorageKey(organizationId);
        await storage().put(storageKey, out.file.data);
        stored = storageKey;
        file = { fileStorageKey: storageKey, fileName: out.file.filename, fileContentType: out.file.contentType, fileSizeBytes: out.file.data.length };
      }
      const done = await write({
        status: 'succeeded', progress: 100, resultSummary: out.summary, resultRows: out.rows ?? null, ...file,
        finishedAt: new Date(), expiresAt: file ? new Date(Date.now() + RESULT_TTL_MS) : null, error: null,
      });
      if (!done) throw new RunLost();
    } catch (err) {
      if (err instanceof RunLost) {
        jobsLogger.warn({ runId, type: run.type }, 'job run was ended or taken over; this result is dropped');
        return discard();
      }
      jobsLogger.warn({ err, runId, type: run.type, attempt: ctx.attempt }, 'job run failed');
      // A refusal stays one; a store that did not answer may do so next time.
      const final = ctx.isFinal || (err instanceof AppError && err.status < 500);
      // Nothing written means the run is no longer open. It may even have been saved before the error, and then its file is needed.
      if (await (final ? fail(safeError(err)) : write({ status: 'queued', error: safeError(err) }))) await discard();
      if (!final) throw err; // retried with backoff
    } finally {
      clearInterval(sign);
    }
  });
}, { attempts: 2, backoffMs: 5_000 });

/** Deletes the files of exports that nobody can download any more. The record of the export stays. Safe to run at any time. */
export async function clearExpiredFiles(now = new Date()) {
  const old = await withoutTenant('job files: expired exports of all businesses', () =>
    db().jobRun.findMany({ where: { fileStorageKey: { not: null }, expiresAt: { lt: new Date(now.getTime() - 3_600_000) } }, select: { id: true, organizationId: true, fileStorageKey: true }, orderBy: { expiresAt: 'asc' }, take: 500 }));
  let removed = 0;
  for (const r of old) {
    try {
      await storage().remove(r.fileStorageKey!);
      await runWithTenant({ organizationId: r.organizationId }, () => db().jobRun.update({ where: { id: r.id }, data: { fileStorageKey: null } }));
      removed++;
    } catch (err) {
      jobsLogger.warn({ err, runId: r.id }, 'expired export could not be removed');
    }
  }
  return removed;
}

/** Public shape of a run (never the storage key). */
export function publicRun(r: { id: string; type: string; label: string; status: string; progress: number; input: unknown; resultSummary: string | null; resultRows: number | null; fileName: string | null; fileSizeBytes: number | null; error: string | null; createdAt: Date; startedAt: Date | null; finishedAt: Date | null; expiresAt: Date | null }) {
  const expired = Boolean(r.expiresAt && r.expiresAt.getTime() < Date.now());
  return {
    id: r.id, type: r.type, label: r.label, status: r.status, progress: r.progress, input: r.input,
    summary: r.resultSummary, rows: r.resultRows,
    file: r.fileName ? { filename: r.fileName, sizeBytes: r.fileSizeBytes ?? 0, expired } : null,
    error: r.error, createdAt: r.createdAt, startedAt: r.startedAt, finishedAt: r.finishedAt, expiresAt: r.expiresAt,
  };
}
