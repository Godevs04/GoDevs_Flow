/**
 * Lets the timed jobs rest while nobody uses the server, so that a database that sleeps when it is not asked anything
 * (Neon) can do so, also when an outside check keeps the server itself awake. Only for schedules that run in-process.
 */
import { config } from '../../config';

/** During a long rest everything still runs this often: trial reminders, renewals and clearing up must not wait for a visitor. */
export const REST_ROUND_MS = 6 * 60 * 60_000;

let lastUse = Date.now();
let lastRun = Date.now();

/** Somebody asked for something. A check whether the server is up does not count, nor does an address that is not ours. */
export function noteRequest(path: string) {
  if (path.startsWith('/api/') && path !== '/api/healthz') lastUse = Date.now();
}

/** Starts the count anew, as after a start of the server. */
export function noteStart() {
  lastUse = lastRun = Date.now();
}

/** Whether a timed job may run now. The first yes after a rest is the moment to make up for what was left out. */
export function mayRunNow(): boolean {
  const now = Date.now();
  const restAfter = config.JOBS_REST_AFTER_MINUTES * 60_000;
  if (restAfter && now - lastUse >= restAfter && now - lastRun < REST_ROUND_MS) return false;
  lastRun = now;
  return true;
}
