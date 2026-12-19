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
import { Types } from 'mongoose';
import { evaluate } from '@godevsflow/shared/permissions';
import { AppError } from '../../lib/errors';
import { defineJob, enqueue, jobsLogger } from '../../lib/jobs/queue';
import { runWithTenant } from '../../lib/tenant-context';
import { loadTenantAuth, type TenantAuth } from '../../middleware/auth';
import { JobRun } from '../../models/jobs';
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
  runId: Types.ObjectId;
  progress(pct: number): Promise<void>;
}

export interface TrackedJobDef<I> {
  /** Validates and normalises the stored input (empty objects do not survive a round trip through MongoDB). */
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
  const running = await JobRun.countDocuments({ startedBy: req.auth!.userId, status: { $in: ['queued', 'running'] } });
  if (running >= 5) throw new AppError('CONFLICT', 'You already have 5 exports in progress. Wait for one to finish.');
  const [run] = await JobRun.create([{ type, label: def.label(input), input, startedBy: req.auth!.userId, startedByName: req.auth!.userName }]);
  await enqueue('job.run', { organizationId: String(req.auth!.organizationId), runId: String(run!._id) });
  return (await JobRun.findById(run!._id).lean())!;
}

interface RunData { organizationId: string; runId: string }

const safeError = (err: unknown) => (err instanceof AppError ? err.message : 'The job failed on our side. Try again; if it keeps failing, contact support.');

defineJob<RunData>('job.run', async (data, ctx) => {
  const organizationId = new Types.ObjectId(data.organizationId);
  await runWithTenant({ organizationId }, async () => {
    const runId = new Types.ObjectId(data.runId);
    const run = await JobRun.findOneAndUpdate(
      { _id: runId, status: { $in: ['queued', 'running'] } },
      { $set: { status: 'running', startedAt: new Date() }, $inc: { attempts: 1 } },
      { returnDocument: 'after' },
    ).lean();
    if (!run) return; // already finished (duplicate delivery) or removed
    const def = tracked.get(run.type);
    const fail = async (message: string) => {
      await JobRun.updateOne({ _id: runId }, { $set: { status: 'failed', error: message, finishedAt: new Date() } });
    };
    if (!def) return fail('This kind of job is no longer available');
    let auth: TenantAuth;
    try {
      auth = await loadTenantAuth(run.startedBy as Types.ObjectId, organizationId);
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
          await JobRun.updateOne({ _id: runId, status: 'running' }, { $max: { progress: p } });
          await ctx.progress(p);
        },
      });
      let file: { storageKey: string; filename: string; contentType: string; sizeBytes: number } | undefined;
      if (out.file) {
        const storageKey = newStorageKey(String(organizationId));
        await storage().put(storageKey, out.file.data);
        file = { storageKey, filename: out.file.filename, contentType: out.file.contentType, sizeBytes: out.file.data.length };
      }
      await JobRun.updateOne({ _id: runId }, {
        $set: { status: 'succeeded', progress: 100, result: { summary: out.summary, rows: out.rows, file }, finishedAt: new Date(), expiresAt: file ? new Date(Date.now() + RESULT_TTL_MS) : undefined },
        $unset: { error: 1 },
      });
    } catch (err) {
      jobsLogger.warn({ err, runId: data.runId, type: run.type, attempt: ctx.attempt }, 'job run failed');
      if (ctx.isFinal || err instanceof AppError) return fail(safeError(err));
      await JobRun.updateOne({ _id: runId }, { $set: { status: 'queued', error: safeError(err) } });
      throw err; // retried with backoff
    }
  });
}, { attempts: 2, backoffMs: 5_000 });

/** Public shape of a run (never the storage key). */
export function publicRun(r: { _id: unknown; type: string; label: string; status: string; progress?: number | null; result?: { summary?: string | null; rows?: number | null; file?: { filename?: string | null; sizeBytes?: number | null } | null } | null; error?: string | null; createdAt?: Date; startedAt?: Date | null; finishedAt?: Date | null; expiresAt?: Date | null; input?: unknown }) {
  const expired = Boolean(r.expiresAt && r.expiresAt.getTime() < Date.now());
  return {
    _id: r._id, type: r.type, label: r.label, status: r.status, progress: r.progress ?? 0, input: r.input,
    summary: r.result?.summary ?? null, rows: r.result?.rows ?? null,
    file: r.result?.file?.filename ? { filename: r.result.file.filename, sizeBytes: r.result.file.sizeBytes ?? 0, expired } : null,
    error: r.error ?? null, createdAt: r.createdAt, startedAt: r.startedAt ?? null, finishedAt: r.finishedAt ?? null, expiresAt: r.expiresAt ?? null,
  };
}
