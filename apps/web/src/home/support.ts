import { WEEKDAYS, type SupportChannelId } from '@godevsflow/shared/support';
import { useQuery } from '@tanstack/react-query';
import { API_ORIGIN } from '../lib/origin';
import { onceAwake } from '../lib/wake';

/** The ways to reach support that are switched on in the platform console (`GET /api/v1/public/support`). */
export interface SupportInfo {
  channels: SupportChannelId[];
  /** `day` 1 is Monday, 7 is Sunday. Times are 'HH:MM' in `timezone`. */
  hours: { day: number; from: string; to: string }[];
  timezone: string;
  /** Only while the email channel is on. */
  email: string | null;
  /** Days on which support is closed, from today on. */
  holidays: { date: string; name?: string }[];
}

export const useSupport = () => useQuery({
  queryKey: ['public-support'],
  queryFn: async ({ client }) => {
    const r = await fetch(`${API_ORIGIN}/api/v1/public/support`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(5_000) }).catch((e: unknown) => {
      onceAwake(() => void client.refetchQueries({ queryKey: ['public-support'] }));
      throw e;
    });
    if (!r.ok) throw new Error(`support ${r.status}`);
    return (await r.json()) as SupportInfo;
  },
  staleTime: 60_000,
  retry: 1,
});

/** '18:30' becomes '6:30 pm'. */
function clock(time: string) {
  const [h = 0, m = 0] = time.split(':').map(Number);
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h % 24 < 12 ? 'am' : 'pm'}`;
}

/** Days in a row with the same times become one line: 'Monday to Friday', '10 am to 6 pm'. */
export function openingHours(hours: SupportInfo['hours']): { days: string; times: string }[] {
  const lines: { from: number; to: number; times: string }[] = [];
  WEEKDAYS.forEach((_name, i) => {
    const times = hours.filter((h) => h.day === i + 1).sort((a, b) => a.from.localeCompare(b.from)).map((h) => `${clock(h.from)} to ${clock(h.to)}`).join(', ');
    if (!times) return;
    const last = lines.at(-1);
    if (last && last.times === times && last.to === i - 1) last.to = i;
    else lines.push({ from: i, to: i, times });
  });
  return lines.map((l) => ({ days: l.from === l.to ? WEEKDAYS[l.from]! : `${WEEKDAYS[l.from]} ${l.to === l.from + 1 ? 'and' : 'to'} ${WEEKDAYS[l.to]}`, times: l.times }));
}

export const closedOn = (h: { date: string; name?: string }) => `${new Date(`${h.date}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', timeZone: 'UTC' })}${h.name ? ` (${h.name})` : ''}`;

export const zoneName = (timezone: string) => (['Asia/Kolkata', 'Asia/Calcutta'].includes(timezone) ? 'Indian time' : timezone);
