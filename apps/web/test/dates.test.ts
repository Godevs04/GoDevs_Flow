/** Days are counted in India, as the server does, on whatever computer the page is open. */
import { afterEach, expect, it, vi } from 'vitest';
import { indiaDay } from '../src/lib/format';
import { daysAgo, monthStart, today } from '../src/app/modules/sell/shared';

afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

it.each(['UTC', 'Asia/Kolkata', 'America/New_York'])('shortly after midnight in India it is the new day, also on a computer set to %s', (zone) => {
  vi.stubEnv('TZ', zone);
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-31T19:20:00Z')); // 00:50 on 1 January in India
  expect([indiaDay(), today(), monthStart(), daysAgo(6)]).toEqual(['2027-01-01', '2027-01-01', '2027-01-01', '2026-12-26']);
});
