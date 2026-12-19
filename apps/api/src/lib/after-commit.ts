/**
 * Post-commit callbacks. A domain service running inside `inTransaction` registers work that must
 * only happen once its writes are durable (workflow events, notifications). The callbacks run after
 * the transaction commits, in registration order, and are discarded when an attempt aborts or is
 * retried, so an event never fires for a rolled-back record or twice for one record.
 *
 * Without a session (trusted scripts) the callback runs on the next tick.
 */
import type { ClientSession } from 'mongoose';
import pino from 'pino';
import { config } from '../config';

const logger = pino({ name: 'after-commit', level: config.isTest ? 'silent' : config.LOG_LEVEL });

type Job = () => unknown;
const queues = new WeakMap<ClientSession, Job[]>();

export function afterCommit(session: ClientSession | null | undefined, job: Job) {
  if (!session) {
    setImmediate(() => void runJob(job));
    return;
  }
  let q = queues.get(session);
  if (!q) queues.set(session, (q = []));
  q.push(job);
}

/** Called by `inTransaction` at the start of each attempt: a retried attempt starts with no callbacks. */
export function resetAfterCommit(session: ClientSession) {
  queues.set(session, []);
}

/** Called by `inTransaction` once the transaction has committed. Never throws. */
export async function flushAfterCommit(session: ClientSession) {
  const q = queues.get(session) ?? [];
  queues.delete(session);
  for (const job of q) await runJob(job);
}

async function runJob(job: Job) {
  try {
    await job();
  } catch (err) {
    logger.error({ err }, 'post-commit callback failed');
  }
}
