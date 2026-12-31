/**
 * Configurable invoice / credit-note numbering.
 *
 * Settings → Billing holds number rules: a series (INV = invoices, CN = credit notes), optionally a
 * branch, a pattern built from {BRANCH} {FY} {SEQ} and literal text, and the zero padding of {SEQ}.
 * The most specific rule wins (branch rule, then the all-branch rule); without a rule the series keeps
 * its original format, INV/{BRANCH}/{FY}/{SEQ} with five digits, on the original counter. New businesses start with FIRST_RULES.
 *
 * Numbers already issued are never touched: a rule only changes how new numbers are made.
 * Uniqueness:
 *  - the counter is incremented inside the document's transaction (a concurrent issue of the same
 *    counter conflicts and is retried by `inTransaction`), so two invoices never share a sequence;
 *  - each pattern has its own counter, scoped by branch only when the pattern prints {BRANCH} and by
 *    financial year only when it prints {FY}, so a pattern without the branch shares one counter
 *    across branches instead of repeating numbers;
 *  - if a rendered number already exists (e.g. two different patterns that print the same text), the
 *    next sequence is taken; the unique index on the invoice number is the final guard.
 */
import { financialYear } from '@godevsflow/shared/billing';
import { db } from '../../db/client';
import { AppError } from '../../lib/errors';
import { bumpCounter } from '../../lib/json';
import { nextNumber } from '../../lib/sequence';
import { currentTenant } from '../../lib/tenant-context';

export const NUMBER_SERIES = ['INV', 'CN'] as const;
export type NumberSeries = (typeof NUMBER_SERIES)[number];
export const DEFAULT_PATTERN = (series: NumberSeries) => `${series}/{BRANCH}/{FY}/{SEQ}`;
export const DEFAULT_PAD = 5;
/** Rule 46 of the CGST Rules: at most sixteen characters. */
export const MAX_NUMBER = 16;
/**
 * What a new business starts with: INV/26-27/00001, fifteen characters, one series for all its branches. The original format has twenty.
 * Businesses from before keep theirs until they choose another one; Settings → Billing tells them.
 */
export const FIRST_RULES: NumberRule[] = NUMBER_SERIES.map((series) => ({ series, branchId: null, pattern: `${series}/{FY}/{SEQ}`, pad: DEFAULT_PAD }));
const TOKENS = ['{BRANCH}', '{FY}', '{SEQ}'];

export interface NumberRule { series: NumberSeries; branchId?: string | null; pattern: string; pad: number }

/** Returns an error message, or null when the pattern is usable. */
export function patternProblem(pattern: string): string | null {
  if (!pattern.trim()) return 'Enter a pattern';
  if (pattern.length > 40) return 'Keep the pattern under 40 characters';
  const literal = pattern.replace(/\{(BRANCH|FY|SEQ)\}/g, '');
  if (/[{}]/.test(literal)) return 'Use only the tokens {BRANCH}, {FY} and {SEQ}';
  if (!/^[A-Za-z0-9/\-_.]*$/.test(literal)) return 'Use letters, digits and / - _ . only';
  const seqCount = pattern.split('{SEQ}').length - 1;
  if (seqCount !== 1) return 'Put {SEQ} exactly once';
  for (const t of TOKENS) if (t !== '{SEQ}' && pattern.split(t).length > 2) return `Use ${t} at most once`;
  return null;
}

export function renderNumber(pattern: string, o: { branchCode?: string; fyShort: string; seq: number; pad: number }) {
  return pattern.replace('{BRANCH}', o.branchCode ?? '').replace('{FY}', o.fyShort).replace('{SEQ}', String(o.seq).padStart(o.pad, '0'));
}

function pickRule(rules: NumberRule[] | null | undefined, series: NumberSeries, branchId: string) {
  const mine = (rules ?? []).filter((r) => r.series === series);
  return mine.find((r) => r.branchId && String(r.branchId) === String(branchId)) ?? mine.find((r) => !r.branchId) ?? null;
}

/** Next invoice or credit-note number for a branch, inside the caller's transaction. */
export async function documentNumber(ctx: { settings: { fyStartMonth: number } }, series: NumberSeries, branch: { id: string; code?: string | null }, date = new Date()) {
  const settings = await db().businessSettings.findFirst({ select: { numberRules: true } });
  const rule = pickRule(settings?.numberRules as NumberRule[] | undefined, series, branch.id);
  const legacy = !rule || (rule.pattern === DEFAULT_PATTERN(series) && (rule.pad ?? DEFAULT_PAD) === DEFAULT_PAD);
  const fy = financialYear(date, ctx.settings.fyStartMonth);
  const fyShort = `${fy.slice(2, 4)}-${fy.slice(5)}`;
  for (let attempt = 0; attempt < 50; attempt++) {
    let number: string;
    if (legacy) {
      number = await nextNumber(series, { scope: branch.code ?? undefined, date, fyStartMonth: ctx.settings.fyStartMonth });
    } else {
      if (patternProblem(rule.pattern)) throw new AppError('INVALID_STATE', `The ${series === 'INV' ? 'invoice' : 'credit note'} number pattern "${rule.pattern}" is not valid. Fix it under Settings → Billing.`);
      const key = ['NUM', series, rule.pattern, rule.pattern.includes('{BRANCH}') ? branch.code ?? '' : '', rule.pattern.includes('{FY}') ? fy : ''].join('|');
      const seq = await bumpCounter(currentTenant()!.organizationId, key);
      number = renderNumber(rule.pattern, { branchCode: branch.code ?? '', fyShort, seq, pad: rule.pad ?? DEFAULT_PAD });
    }
    if (!(await db().salesInvoice.findFirst({ where: { number }, select: { id: true } }))) return number;
  }
  throw new AppError('CONFLICT', 'Could not find a free document number. Change the number pattern under Settings → Billing.');
}
