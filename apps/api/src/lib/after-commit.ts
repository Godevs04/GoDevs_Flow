/**
 * Post-commit callbacks. A domain service running inside `inTransaction` registers work that must only
 * happen once its writes are durable (workflow events, notifications). The callbacks run after the
 * transaction commits, in registration order, and are dropped when an attempt rolls back or is retried,
 * so an event never fires for a rolled-back record or twice for one record.
 *
 * Outside a transaction (trusted scripts) the callback runs on the next tick.
 */
import pino from 'pino';
import { config } from '../config';
import { currentTx } from './tenant-context';

const logger = pino({ name: 'after-commit', level: config.isTest ? 'silent' : config.LOG_LEVEL });

/** Callbacks outside a transaction that have not ended yet. */
const running = new Set<Promise<void>>();
export const afterCommitRunning = () => [...running];

export function afterCommit(job: () => unknown) {
  const tx = currentTx();
  if (tx) {
    tx.afterCommit.push(job);
    return;
  }
  const p: Promise<void> = (async () => {
    await new Promise((r) => setImmediate(r));
    try {
      await job();
    } catch (err) {
      logger.error({ err }, 'post-commit callback failed');
    }
  })().finally(() => running.delete(p));
  running.add(p);
}
