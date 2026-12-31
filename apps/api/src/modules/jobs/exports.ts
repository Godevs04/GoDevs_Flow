/**
 * Background CSV exports: every row-level report and every financial statement. Each export runs
 * the same builder the screen uses, under the permissions of the user who started it.
 */
import { z } from 'zod';
import { uuid } from '../../lib/z';
import { buildStatement, POINT_IN_TIME, STATEMENT_KINDS, STATEMENT_LABEL, statementCsv, type StatementKind } from '../accounting/statements';
import { businessDay } from '../../lib/csv';
import { branchIdsFor } from '../../lib/list';
import { REPORT_EXPORTS } from '../reports/reports.routes';
import { reportCsv } from '../reports/report-kit';
import { defineTrackedJob } from './runs.service';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date (YYYY-MM-DD)').refine((s) => !isNaN(Date.parse(`${s}T00:00:00Z`)), 'Use a real date');

/** Input of POST /exports. `kind` is `report:<key>` or `statement:<kind>`. */
export const exportInputSchema = z.object({
  kind: z.string().regex(/^(report|statement):[a-z-]{2,40}$/, 'Unknown export'),
  params: z.object({ from: day.optional(), to: day.optional(), branchId: uuid.optional() }).strict().default({}),
}).strict().superRefine((v, ctx) => {
  const [group, key] = v.kind.split(':') as [string, string];
  if (group === 'report' && !(key in REPORT_EXPORTS)) ctx.addIssue({ code: 'custom', message: 'Unknown report', path: ['kind'] });
  if (group === 'statement' && !(STATEMENT_KINDS as readonly string[]).includes(key)) ctx.addIssue({ code: 'custom', message: 'Unknown statement', path: ['kind'] });
  if (v.params.from && v.params.to && v.params.from > v.params.to) ctx.addIssue({ code: 'custom', message: 'From must be on or before To', path: ['params', 'from'] });
});
export type ExportInput = z.infer<typeof exportInputSchema>;

const stamp = (p: ExportInput['params']) => (p.from && p.to ? `${p.from}_to_${p.to}` : p.to ?? businessDay());
const period = (p: ExportInput['params'], pointInTime: boolean) => (pointInTime ? (p.to ? ` as at ${p.to}` : '') : p.from || p.to ? ` ${p.from ?? '…'} – ${p.to ?? 'today'}` : '');

defineTrackedJob<ExportInput>('export.csv', {
  parse: (raw) => exportInputSchema.parse(raw),
  permissions: (i) => {
    const [group, key] = i.kind.split(':') as [string, string];
    return group === 'report' ? [REPORT_EXPORTS[key]!.permission] : ['accounting.report.view', 'accounting.report.export'];
  },
  anyOf: (i) => (i.kind.startsWith('report:') ? ['pos.report.export', 'accounting.report.export'] : []),
  label: (i) => {
    const [group, key] = i.kind.split(':') as [string, string];
    if (group === 'report') return `${REPORT_EXPORTS[key]!.label}${period(i.params, key === 'stock-valuation' || key === 'receivables')} (CSV)`;
    return `${STATEMENT_LABEL[key as StatementKind]}${period(i.params, POINT_IN_TIME.includes(key as StatementKind))} (CSV)`;
  },
  run: async (i, ctx) => {
    const [group, key] = i.kind.split(':') as [string, string];
    await ctx.progress(10);
    if (group === 'report') {
      const report = REPORT_EXPORTS[key]!;
      const input = { auth: ctx.auth, query: { ...i.params } };
      const whole = report.file ? await report.file(input, ctx.progress) : null;
      const r = whole ? null : await report.build(input);
      await ctx.progress(90);
      const data = whole?.data ?? Buffer.from(reportCsv(r!), 'utf8');
      const rows = whole?.rows ?? r!.rows.length;
      return { summary: `${rows.toLocaleString('en-IN')} row${rows === 1 ? '' : 's'}`, rows, file: { filename: `${r?.name ?? key}-${stamp(i.params)}.csv`, contentType: 'text/csv; charset=utf-8', data } };
    }
    const kind = key as StatementKind;
    const d = await buildStatement(kind, { from: i.params.from, to: i.params.to, branchIds: branchIdsFor({ auth: ctx.auth, query: { ...i.params } }) });
    await ctx.progress(70);
    const csv = statementCsv(kind, d);
    const lines = csv.split('\r\n').length - 1;
    return { summary: `${STATEMENT_LABEL[kind]}: ${lines} line${lines === 1 ? '' : 's'}`, rows: lines, file: { filename: `${kind}-${stamp(i.params)}.csv`, contentType: 'text/csv; charset=utf-8', data: Buffer.from(csv, 'utf8') } };
  },
});
