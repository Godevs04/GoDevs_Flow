/**
 * Background jobs and schedules.
 *
 * With REDIS_URL set, jobs go through a BullMQ queue on Redis: any API instance can enqueue, every
 * instance started with JOBS_WORKER=1 processes them, and schedules are BullMQ job schedulers, so a
 * repeatable job fires once per interval across the whole fleet. Without Redis, the same jobs run
 * in-process (single-instance deployments, development and tests) with the same retry/backoff rules.
 *
 * Job data must be plain JSON (ids as strings). Handlers never inherit the tenant of the request that
 * queued them: tenant-owned work re-enters its organisation explicitly with `runWithTenant`.
 */
import { Queue, Worker, type Job, type KeepJobs } from 'bullmq';
import { pino } from 'pino';
import { config } from '../../config';
import { afterCommitRunning } from '../after-commit';
import { outsideContext } from '../tenant-context';
import { mayRunNow, noteStart } from './idle';

export const jobsLogger = pino({ name: 'jobs', level: config.isTest ? 'silent' : config.LOG_LEVEL });

export interface JobContext {
  /** 1-based attempt number. */
  attempt: number;
  maxAttempts: number;
  /** True when a failure now is final (no more retries). */
  isFinal: boolean;
  progress(pct: number): Promise<void>;
}

export type JobHandler<T> = (data: T, ctx: JobContext) => Promise<unknown>;

/** What Redis keeps of a finished job, its data included: how many, for how long, or `true` to remove it at once. */
export type JobRemoval = boolean | number | KeepJobs;

export interface JobOptions {
  attempts?: number;
  backoffMs?: number;
  /** After success. Default: the last 500 stay. Use `true` when the data is confidential. */
  removeOnComplete?: JobRemoval;
  /** After the last failed attempt. Default: the last 1,000 stay. */
  removeOnFail?: JobRemoval;
}

interface JobDef extends Required<JobOptions> {
  handler: JobHandler<never>;
}

interface ScheduleDef {
  everyMs: number;
  fn: () => Promise<unknown>;
  running: boolean;
  /** Left out while the server rested (see idle.ts). */
  missed?: boolean;
  timer?: NodeJS.Timeout;
}

const QUEUE = 'gdf-jobs';
const SCHEDULE_PREFIX = 'schedule:';
/** In-process, the first run comes at the latest this long after the start: a server that sleeps or restarts often would never reach an hourly one. */
const FIRST_RUN_MS = 60_000;
const defs = new Map<string, JobDef>();
const schedules = new Map<string, ScheduleDef>();

let mode: 'in-process' | 'redis' = 'in-process';
let queue: Queue | null = null;
let worker: Worker | null = null;
let schedulesOn = false;
/** Tests shrink retry delays with this (1 = real delays). */
let backoffScale = 1;
const inflight = new Set<Promise<unknown>>();

/** Registers a job type. Re-registering replaces the handler (handy in tests). */
export function defineJob<T>(name: string, handler: JobHandler<T>, opts: JobOptions = {}) {
  if (name.startsWith(SCHEDULE_PREFIX)) throw new Error(`Job names cannot start with "${SCHEDULE_PREFIX}"`);
  defs.set(name, { handler: handler as JobHandler<never>, attempts: Math.max(1, opts.attempts ?? 1), backoffMs: opts.backoffMs ?? 30_000, removeOnComplete: opts.removeOnComplete ?? 500, removeOnFail: opts.removeOnFail ?? 1_000 });
}

/**
 * Hook point for repeatable work (escalations, night audits, renewals…). `fn` runs every `everyMs`
 * on one worker at a time; it must be idempotent and must enter each tenant itself. Registering
 * after `startJobs` takes effect immediately.
 */
export function registerSchedule(name: string, everyMs: number, fn: () => Promise<unknown>) {
  if (!/^[a-z0-9][a-z0-9._-]{0,60}$/.test(name)) throw new Error(`Invalid schedule name "${name}"`);
  if (!Number.isInteger(everyMs) || everyMs < 1_000) throw new Error('Schedules run at most once a second');
  const prev = schedules.get(name);
  if (prev?.timer) clearInterval(prev.timer);
  const def: ScheduleDef = { everyMs, fn, running: false };
  schedules.set(name, def);
  if (schedulesOn) void armSchedule(name, def);
}

/** Removes a schedule (and its Redis job scheduler when running on Redis). */
export async function unregisterSchedule(name: string) {
  const s = schedules.get(name);
  if (s?.timer) clearInterval(s.timer);
  schedules.delete(name);
  if (queue) await queue.removeJobScheduler(`${SCHEDULE_PREFIX}${name}`);
}

export function listSchedules() {
  return [...schedules.entries()].map(([name, s]) => ({ name, everyMs: s.everyMs }));
}

export function jobsMode() {
  return mode;
}

/** Runs one schedule tick now (also what the timer/BullMQ scheduler calls). Overlapping ticks on one instance are skipped. */
export async function runScheduleNow(name: string) {
  const s = schedules.get(name);
  if (!s) throw new Error(`Unknown schedule "${name}"`);
  if (s.running) return { skipped: true };
  s.running = true;
  try {
    return { skipped: false, result: await s.fn() };
  } finally {
    s.running = false;
  }
}

async function armSchedule(name: string, s: ScheduleDef) {
  if (mode === 'redis' && queue) {
    await queue.upsertJobScheduler(`${SCHEDULE_PREFIX}${name}`, { every: s.everyMs }, { name: `${SCHEDULE_PREFIX}${name}`, data: {}, opts: { removeOnComplete: 50, removeOnFail: 200 } });
    return;
  }
  const run = (n: string) => {
    void outsideContext(() => runScheduleNow(n)).catch((err: unknown) => jobsLogger.error({ err, schedule: n }, 'scheduled job failed'));
  };
  const tick = () => {
    s.missed = true;
    if (!mayRunNow()) return;
    // After a rest, whichever job comes first brings the others along: an hourly one does not wait for its next hour.
    for (const [n, other] of schedules) if (other.missed) {
      other.missed = false;
      run(n);
    }
  };
  s.timer = setTimeout(() => {
    s.timer = setInterval(tick, s.everyMs);
    s.timer.unref();
    tick();
  }, Math.min(s.everyMs, FIRST_RUN_MS));
  s.timer.unref();
}

/** Queues a job. Resolves once it is accepted (Redis) or scheduled (in-process), not when it finishes. */
export async function enqueue<T>(name: string, data: T, opts: { jobId?: string; delayMs?: number } = {}) {
  const def = defs.get(name);
  if (!def) throw new Error(`Unknown job "${name}"`);
  if (mode === 'redis' && queue) {
    await queue.add(name, data, {
      attempts: def.attempts,
      backoff: { type: 'exponential', delay: Math.max(1, Math.round(def.backoffMs * backoffScale)) },
      jobId: opts.jobId,
      delay: opts.delayMs,
      removeOnComplete: def.removeOnComplete,
      removeOnFail: def.removeOnFail,
    });
    return;
  }
  const start = () => {
    const p: Promise<void> = outsideContext(() => runInProcess(name, def, data, 1))
      .catch((err: unknown) => jobsLogger.error({ err, job: name }, 'job runner error'))
      .finally(() => inflight.delete(p));
    inflight.add(p);
  };
  if (opts.delayMs) setTimeout(start, opts.delayMs).unref();
  else setImmediate(start);
}

async function runInProcess(name: string, def: JobDef, data: unknown, attempt: number): Promise<void> {
  const ctx: JobContext = { attempt, maxAttempts: def.attempts, isFinal: attempt >= def.attempts, progress: async () => undefined };
  try {
    await def.handler(data as never, ctx);
  } catch (err) {
    if (ctx.isFinal) {
      jobsLogger.error({ err, job: name, attempt }, 'job failed');
      return;
    }
    jobsLogger.warn({ err, job: name, attempt }, 'job failed; retrying');
    const delay = Math.round(def.backoffMs * 2 ** (attempt - 1) * backoffScale);
    await new Promise((r) => setTimeout(r, delay));
    await runInProcess(name, def, data, attempt + 1);
  }
}

async function processRedisJob(job: Job) {
  if (job.name.startsWith(SCHEDULE_PREFIX)) return runScheduleNow(job.name.slice(SCHEDULE_PREFIX.length));
  const def = defs.get(job.name);
  if (!def) throw new Error(`Unknown job "${job.name}"`);
  const attempt = job.attemptsMade + 1;
  const maxAttempts = job.opts.attempts ?? def.attempts;
  return def.handler(job.data as never, { attempt, maxAttempts, isFinal: attempt >= maxAttempts, progress: (p) => job.updateProgress(p) });
}

/**
 * Starts the job system. `redisUrl` (default REDIS_URL) selects BullMQ; `worker` processes jobs in
 * this process; `schedules` arms the registered schedules (server only, never in tests by default).
 */
export async function startJobs(opts: { redisUrl?: string; worker?: boolean; schedules?: boolean; concurrency?: number } = {}) {
  const redisUrl = opts.redisUrl ?? config.REDIS_URL;
  const runWorker = opts.worker ?? config.JOBS_WORKER === '1';
  if (redisUrl) {
    const connection = { url: redisUrl, maxRetriesPerRequest: null };
    queue = new Queue(QUEUE, { connection });
    queue.on('error', (err) => jobsLogger.error({ err }, 'queue connection error'));
    await queue.waitUntilReady();
    mode = 'redis';
    if (runWorker) {
      worker = new Worker(QUEUE, (job) => outsideContext(() => processRedisJob(job)), { connection, concurrency: opts.concurrency ?? 4 });
      worker.on('failed', (job, err) => jobsLogger.warn({ err, job: job?.name, attempt: job?.attemptsMade }, 'job attempt failed'));
      worker.on('error', (err) => jobsLogger.error({ err }, 'worker error'));
      await worker.waitUntilReady();
    }
  } else {
    mode = 'in-process';
  }
  if (opts.schedules ?? runWorker) {
    schedulesOn = true;
    noteStart();
    for (const [name, s] of schedules) await armSchedule(name, s);
  }
  jobsLogger.info({ mode, worker: runWorker, schedules: schedulesOn ? listSchedules() : [] }, 'jobs started');
}

/** Graceful shutdown: stops timers, lets running jobs finish, closes worker and queue connections. */
export async function stopJobs() {
  schedulesOn = false;
  for (const s of schedules.values()) if (s.timer) clearInterval(s.timer);
  for (const s of schedules.values()) s.timer = undefined;
  const w = worker;
  const q = queue;
  worker = null;
  queue = null;
  // Let active jobs finish; after 10 s close anyway (they are retried by another worker after their lock expires).
  if (w) await Promise.race([w.close(), new Promise((r) => setTimeout(r, 10_000).unref())]).then(() => w.close(true));
  if (q) await q.close();
  // In-process jobs get a bounded grace period; anything still retrying is abandoned (it was never durable).
  await Promise.race([drainJobs(), new Promise((r) => setTimeout(r, 10_000).unref())]);
  mode = 'in-process';
}

/** Removes every schedule from Redis (tests and decommissioning). */
export async function clearRedisSchedules() {
  if (!queue) return;
  for (const name of schedules.keys()) await queue.removeJobScheduler(`${SCHEDULE_PREFIX}${name}`);
}

/** Waits for in-process jobs (including retries and jobs they queue), and for work that is still about to queue one. For tests and shutdown. */
export async function drainJobs() {
  // setImmediate-started jobs register on the next tick
  await new Promise((r) => setImmediate(r));
  for (let left; (left = [...inflight, ...afterCommitRunning()]).length;) {
    await Promise.allSettled(left);
    await new Promise((r) => setImmediate(r));
  }
}

export function setRetryBackoffScale(scale: number) {
  backoffScale = scale;
}

/** Number of jobs waiting/active in Redis (health/diagnostics); null in-process. */
export async function queueCounts() {
  if (!queue) return null;
  return queue.getJobCounts('waiting', 'active', 'delayed', 'failed');
}
