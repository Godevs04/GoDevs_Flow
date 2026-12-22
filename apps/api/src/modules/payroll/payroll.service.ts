/** Payroll rules and paid-day arithmetic shared by monthly runs and exit settlements. */
import { DEFAULT_COMPONENTS, DEFAULT_STATUTORY, inclusiveDays, type SalaryComponent, type StatutoryConfig } from '@godevsflow/shared/payroll';
import { db } from '../../db/client';

export async function payrollSettings() {
  const s = await db().payrollSettings.findFirst();
  return {
    ...(s ? { id: s.id } : {}),
    components: (s?.components as SalaryComponent[] | null | undefined) ?? DEFAULT_COMPONENTS,
    statutory: (s?.statutory as StatutoryConfig | null | undefined) ?? DEFAULT_STATUTORY,
    daysBasis: (s?.daysBasis as 'calendar' | '30' | '26' | undefined) ?? 'calendar',
    version: s?.version ?? 0,
    saved: Boolean(s),
  };
}

const iso = (d: Date | string | null | undefined) => (d == null ? null : typeof d === 'string' ? d.slice(0, 10) : d.toISOString().slice(0, 10));

/**
 * Paid days for one employee in a month from attendance: absent days and unpaid leave reduce pay;
 * unmarked days count as present. Days before joining and after the last working day are unpaid
 * (the joining day and the last working day themselves are paid). Fixed 30/26-day bases scale the
 * unpaid days to that basis.
 */
export function paidDays(month: string, dim: number, basis: string, marks: { date: string; status: string; note?: string | null }[], join?: Date | string | null, exit?: Date | string | null) {
  const first = `${month}-01`;
  const last = `${month}-${String(dim).padStart(2, '0')}`;
  const from = iso(join) && iso(join)! > first ? iso(join)! : first;
  const to = iso(exit) && iso(exit)! < last ? iso(exit)! : last;
  let lop = (dim - inclusiveDays(from, to)) * 1000;
  for (const m of marks) {
    if (m.date < from || m.date > to) continue;
    if (m.status === 'absent') lop += 1000;
    else if (m.status === 'half_day' && !(m.note ?? '').includes('leave')) lop += 500;
    else if ((m.status === 'leave' || m.status === 'half_day') && (m.note ?? '').includes('unpaid')) lop += m.status === 'half_day' ? 500 : 1000;
  }
  lop = Math.min(lop, dim * 1000);
  const days = basis === 'calendar' ? dim : Number(basis);
  return { days, paid: Math.max(0, days * 1000 - Math.round((lop * days) / dim)), from, to };
}
