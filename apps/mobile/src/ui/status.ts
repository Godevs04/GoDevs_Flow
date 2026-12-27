import { humanize } from '@/lib/format';
import type { Tone } from './theme';

const TONES: Record<string, Tone> = {
  paid: 'positive', approved: 'positive', received: 'positive', posted: 'positive', active: 'positive', fulfilled: 'positive', present: 'positive', done: 'positive',
  partial: 'warning', partially_received: 'warning', pending: 'warning', pending_approval: 'warning', submitted: 'warning', in_transit: 'info', requested: 'warning', confirmed: 'info', part_fulfilled: 'warning', half_day: 'warning', leave: 'info',
  unpaid: 'danger', due: 'danger', void: 'danger', rejected: 'danger', absent: 'danger',
};
export const statusBadge = (s: string) => ({ label: humanize(s), tone: TONES[s] ?? ('neutral' as Tone) });
