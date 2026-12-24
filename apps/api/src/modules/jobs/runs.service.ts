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
import { db, type Prisma } from '../../db/client';
import { AppError } from '../../lib/errors';
import { isUuid } from '../../lib/list';
import { defineJob, enqueue, jobsLogger } from '../../lib/jobs/queue';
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
  const running = await db().jobRun.count({ where: { startedBy: req.auth!.userId, status: { in: ['queued', 'running'] } } });
  if (running >= 5) throw new AppError('CONFLICT', 'You already have 5 exports in progress. Wait for one to finish.');
  const run = await db().jobRun.create({ data: { type, label: def.label(input), input: JSON.parse(JSON.stringify(input ?? {})) as Prisma.InputJsonValue, startedBy: req.auth!.userId, startedByName: req.auth!.userName } });
  await enqueue('job.run', { organizationId: req.auth!.organizationId, runId: run.id });
  return (await db().jobRun.findUnique({ where: { id: run.id } }))!;
}

interface RunData { organizationId: string; runId: string }

const safeError = (err: unknown) => (err instanceof AppError ? err.message : 'The job failed on our side. Try again; if it keeps failing, contact support.');

defineJob<RunData>('job.run', async (data, ctx) => {
  const { organizationId, runId } = data;
  if (!isUuid(organizationId) || !isUuid(runId)) return;
  await runWithTenant({ organizationId }, async () => {
    // Claim the run atomically: a duplicate delivery of a finished run finds nothing to claim.
    const [run] = await db().jobRun.updateManyAndReturn({
      where: { id: runId, status: { in: ['queued', 'running'] } },
      data: { status: 'running', startedAt: new Date(), attempts: { increment: 1 } },
    });
    if (!run) return; // already finished (duplicate delivery) or removed
    const def = tracked.get(run.type);
    const fail = async (message: string) => {
      await db().jobRun.update({ where: { id: runId }, data: { status: 'failed', error: message, finishedAt: new Date() } });
    };
    if (!def) return fail('This kind of job is no longer available');
    let auth: TenantAuth;
    try {
      auth = await loadTenantAuth(run.startedBy, organizationId);
    } catch (err) {
      return fail(safeError(err));
    }
    let input: never;
    try {
      input = def.parse(run.input ?? {}) as never;
    } catch {
      return fail('The saved job settings are no longer valid. Start it again.');
    }
    const missing = missingPermission(auth, def, input);
    if (missing) return fail(`You no longer have permission to run this (${missing})`);
    try {
      const out = await def.run(input, {
        auth, runId,
        progress: async (pct) => {
          const p = Math.max(0, Math.min(99, Math.round(pct)));
          await db().jobRun.updateMany({ where: { id: runId, status: 'running', progress: { lt: p } }, data: { progress: p } });
          await ctx.progress(p);
        },
      });
      let file: { fileStorageKey: string; fileName: string; fileContentType: string; fileSizeBytes: number } | undefined;
      if (out.file) {
        const storageKey = newStorageKey(organizationId);
        await storage().put(storageKey, out.file.data);
        file = { fileStorageKey: storageKey, fileName: out.file.filename, fileContentType: out.file.contentType, fileSizeBytes: out.file.data.length };
      }
      await db().jobRun.update({
        where: { id: runId },
        data: {
          status: 'succeeded', progress: 100, resultSummary: out.summary, resultRows: out.rows ?? null, ...file,
          finishedAt: new Date(), expiresAt: file ? new Date(Date.now() + RESULT_TTL_MS) : null, error: null,
        },
      });
    } catch (err) {
      jobsLogger.warn({ err, runId, type: run.type, attempt: ctx.attempt }, 'job run failed');
      // A refusal stays one; a store that did not answer may do so next time.
      if (ctx.isFinal || (err instanceof AppError && err.status < 500)) return fail(safeError(err));
      await db().jobRun.update({ where: { id: runId }, data: { status: 'queued', error: safeError(err) } });
      throw err; // retried with backoff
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
