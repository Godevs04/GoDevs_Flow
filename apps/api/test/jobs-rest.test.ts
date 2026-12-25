import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { config } from '../src/config';
import { registerSchedule, startJobs, stopJobs, unregisterSchedule } from '../src/lib/jobs/queue';
import { api, useDatabase } from './helpers';

useDatabase();

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const runs = { minute: 0, hourly: 0 };
const restAfter = config.JOBS_REST_AFTER_MINUTES;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  runs.minute = runs.hourly = 0;
  registerSchedule('test.minute', MINUTE, () => Promise.resolve(runs.minute++));
  registerSchedule('test.hourly', HOUR, () => Promise.resolve(runs.hourly++));
  await startJobs({ redisUrl: '', schedules: true });
});
afterEach(async () => {
  vi.useRealTimers();
  config.JOBS_REST_AFTER_MINUTES = restAfter;
  await stopJobs();
  await unregisterSchedule('test.minute');
  await unregisterSchedule('test.hourly');
});

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const ask = async (path: string) => (await api().get(path)).status;

it('timed jobs rest after ten minutes without a request', async () => {
  await pass(9 * MINUTE + 1000);
  expect(runs).toEqual({ minute: 9, hourly: 1 });
  await pass(5 * HOUR);
  expect(runs).toEqual({ minute: 9, hourly: 1 });
});

it('a request wakes them within a minute, and brings along the hourly job that was left out', async () => {
  await pass(3 * HOUR + 10 * MINUTE);
  expect(runs).toEqual({ minute: 9, hourly: 1 });
  expect(await ask('/api/v1/auth/me')).toBe(401);
  await pass(MINUTE);
  expect(runs).toEqual({ minute: 10, hourly: 2 });
});

it('a check whether the server is up, or an address that is not ours, does not wake them', async () => {
  await pass(HOUR);
  for (const [path, status] of [['/healthz', 200], ['/api/healthz', 200], ['/readyz', 200], ['/health', 200], ['/wp-login.php', 404]] as const) expect(await ask(path)).toBe(status);
  await pass(30 * MINUTE);
  expect(runs).toEqual({ minute: 9, hourly: 1 });
});

it('during a long rest everything still runs once in six hours, the hourly jobs too', async () => {
  await pass(9 * MINUTE + 1000);
  await pass(6 * HOUR + MINUTE);
  expect(runs).toEqual({ minute: 10, hourly: 2 });
  await pass(5 * HOUR);
  expect(runs).toEqual({ minute: 10, hourly: 2 });
  await pass(HOUR + MINUTE);
  expect(runs).toEqual({ minute: 11, hourly: 3 });
});

it('0 minutes: the jobs never rest', async () => {
  config.JOBS_REST_AFTER_MINUTES = 0;
  await pass(3 * HOUR + MINUTE);
  expect(runs.minute).toBe(181);
  expect(runs.hourly).toBe(4);
});
