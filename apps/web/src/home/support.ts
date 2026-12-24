import { useQuery } from '@tanstack/react-query';
import { API_ORIGIN } from '../lib/api';

/** The ways to reach support that are switched on in the platform console (`GET /api/v1/public/support`). */
export interface SupportInfo {
  channels: { email: boolean; tickets: boolean; chat: boolean; phone: boolean };
  /** `day` 0 is Sunday. Times are 'HH:MM' in `timezone`. */
  hours: { day: number; from: string; to: string }[];
  timezone: string;
  email: string;
}

export const useSupport = () => useQuery({
  queryKey: ['public-support'],
  queryFn: async () => {
    const r = await fetch(`${API_ORIGIN}/api/v1/public/support`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(5_000) });
    if (!r.ok) throw new Error(`support ${r.status}`);
    return (await r.json()) as SupportInfo;
  },
  staleTime: 60_000,
  retry: 1,
});

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WEEK = [1, 2, 3, 4, 5, 6, 0];

/** '18:30' becomes '6:30 pm'. */
function clock(time: string) {
  const [h = 0, m = 0] = time.split(':').map(Number);
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h % 24 < 12 ? 'am' : 'pm'}`;
}

/** Days in a row with the same times become one line: 'Monday to Friday', '10 am to 6 pm'. */
export function openingHours(hours: SupportInfo['hours']): { days: string; times: string }[] {
  const lines: { from: number; to: number; times: string }[] = [];
  WEEK.forEach((day, i) => {
    const times = hours.filter((h) => h.day === day).sort((a, b) => a.from.localeCompare(b.from)).map((h) => `${clock(h.from)} to ${clock(h.to)}`).join(', ');
    if (!times) return;
    const last = lines.at(-1);
    if (last && last.times === times && last.to === i - 1) last.to = i;
    else lines.push({ from: i, to: i, times });
  });
  const name = (i: number) => DAYS[WEEK[i]!]!;
  return lines.map((l) => ({ days: l.from === l.to ? name(l.from) : `${name(l.from)} ${l.to === l.from + 1 ? 'and' : 'to'} ${name(l.to)}`, times: l.times }));
}

export const zoneName = (timezone: string) => (['Asia/Kolkata', 'Asia/Calcutta'].includes(timezone) ? 'Indian time' : timezone);
