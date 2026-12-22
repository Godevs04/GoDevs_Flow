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

export function afterCommit(job: () => unknown) {
  const tx = currentTx();
  if (tx) {
    tx.afterCommit.push(job);
    return;
  }
  setImmediate(() => {
    void (async () => {
      try {
        await job();
      } catch (err) {
        logger.error({ err }, 'post-commit callback failed');
      }
    })();
  });
}
