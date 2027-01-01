/**
 * The GST rules with their dates, from the table `gst_rules` (what they mean: packages/shared/src/billing/gst-rules.ts).
 * Loaded when the server starts and every minute after that, so that every server follows an approval made on another one.
 */
import { FIRST_GST_RULES, indiaDay, setGstRules, type GstRule } from '@godevsflow/shared/billing';
import { db } from '../db/client';

const day = (d: Date) => d.toISOString().slice(0, 10);

/** The approved rules, oldest first. */
export async function approvedGstRules(): Promise<GstRule[]> {
  const rows = await db().gstRule.findMany({ where: { approvedAt: { not: null }, withdrawnAt: null }, orderBy: [{ from: 'asc' }, { key: 'asc' }], select: { key: true, from: true, value: true } });
  return rows.map((r) => ({ key: r.key, from: day(r.from), value: r.value }) as unknown as GstRule);
}

let current: GstRule[] = [...FIRST_GST_RULES];
/** What website and phone app get with the session: the rule of today, and those that are already approved for later. */
export function gstRulesForClients(): GstRule[] {
  const today = indiaDay();
  return current.filter((r) => r.from > today || !current.some((x) => x.key === r.key && x.from > r.from && x.from <= today));
}

export async function loadGstRules() {
  current = await approvedGstRules();
  setGstRules(current);
}

/** Puts in the rules the program started with, for each kind that has none at all. */
export async function startGstRules(onError: (e: unknown) => void) {
  const there = new Set((await db().gstRule.findMany({ where: { approvedAt: { not: null } }, distinct: ['key'], select: { key: true } })).map((r) => r.key));
  const missing = FIRST_GST_RULES.filter((r) => !there.has(r.key));
  if (missing.length)
    await db().gstRule.createMany({
      data: missing.map((r) => ({ key: r.key, from: new Date(r.from), value: r.value, instrument: 'Taken over from the program, as it was on 1 January 2027', proposedBy: 'Program', approvedAt: new Date(), approvedBy: 'Taken over from the program' })),
      skipDuplicates: true, // another server started at the same moment
    });
  // The rate for beauty services waits as a proposal: a person of the team reads the notification and approves it with its number.
  if (!(await db().gstRule.findFirst({ where: { key: 'beauty' }, select: { id: true } })))
    await db().gstRule.create({ data: { key: 'beauty', from: new Date('2025-09-22'), value: { rate: 500 }, note: 'Notification 15/2025-Central Tax (Rate) of 17 September 2025: services of SAC group 99972, without input tax credit', proposedBy: 'Program' } });
  await loadGstRules();
  setInterval(() => void loadGstRules().catch(onError), 60_000).unref();
}
