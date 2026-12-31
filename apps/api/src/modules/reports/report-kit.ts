import type { Request, Response } from 'express';
import { evaluate } from '@godevsflow/shared/permissions';
import { Prisma } from '../../db/client';
import type { TenantAuth } from '../../middleware/auth';
import { branchScope, type ScopeSource } from '../../lib/list';
import { businessDay, csvRows, milliQty, rupees, toCsv } from '../../lib/csv';

/** What a report needs: the user's permissions/branch access and the query. Requests and background jobs both provide it. */
export interface ReportInput {
  auth: TenantAuth;
  query: Record<string, unknown>;
}
export interface ReportColumn { key: string; label: string; money?: boolean; qty?: boolean }
export interface ReportResult {
  name: string;
  columns: ReportColumn[];
  rows: Record<string, unknown>[];
  extra?: Record<string, unknown>;
}

export function range(input: { query: Record<string, unknown> }) {
  const now = new Date();
  const q = input.query;
  const from = typeof q.from === 'string' && q.from ? new Date(`${q.from}T00:00:00`) : new Date(now.getFullYear(), now.getMonth(), 1);
  const to = typeof q.to === 'string' && q.to ? new Date(`${q.to}T23:59:59.999`) : now;
  return { from, to };
}

/** The export permission for row-level reports (either the POS or the accounting one). */
export const canExportReports = (auth: TenantAuth) => evaluate(auth, 'pos.report.export').allowed || evaluate(auth, 'accounting.report.export').allowed;

const fmt = (c: ReportColumn, v: unknown) => (c.money && typeof v === 'number' ? rupees(v) : c.qty && typeof v === 'number' ? milliQty(v) : (v as string | number | Date | null | undefined));
const table = (columns: ReportColumn[], rows: Record<string, unknown>[], head: boolean) => [...(head ? [columns.map((c) => c.label)] : []), ...rows.map((row) => columns.map((c) => fmt(c, row[c.key])))];
/** CSV text for a report result: amounts as exact rupees, quantities from milli-units. */
export const reportCsv = (r: ReportResult) => toCsv(table(r.columns, r.rows, true));
/** The same lines without the mark at the start of a file, for a file that is made in blocks. */
export const csvLines = (columns: ReportColumn[], rows: Record<string, unknown>[], head = false) => csvRows(table(columns, rows, head));

/** Sends JSON, or CSV when ?format=csv (export permission required). */
export function send(req: Request, res: Response, r: ReportResult) {
  if (req.query.format === 'csv') {
    if (!canExportReports(req.auth!)) {
      res.status(403).json({ error: { code: 'FORBIDDEN', message: 'You cannot export reports', details: { permission: 'pos.report.export' } } });
      return;
    }
    res.setHeader('content-type', 'text/csv; charset=utf-8');
    res.setHeader('content-disposition', `attachment; filename="${r.name}-${businessDay()}.csv"`);
    res.send(reportCsv(r));
    return;
  }
  res.json({ columns: r.columns, rows: r.rows, ...r.extra });
}

/** branchScope as a SQL condition on `alias."branchId"` (for raw reports). */
export function branchSql(input: ScopeSource, alias: string) {
  const s = branchScope(input) as { branchId?: string | { in: string[] } };
  const col = Prisma.raw(`${alias}."branchId"`);
  if (s.branchId === undefined) return Prisma.empty;
  if (typeof s.branchId === 'string') return Prisma.sql`AND ${col} = ${s.branchId}::uuid`;
  return s.branchId.in.length ? Prisma.sql`AND ${col} = ANY(${s.branchId.in}::uuid[])` : Prisma.sql`AND false`;
}
export const orgOf = (input: { auth?: TenantAuth }) => input.auth!.organizationId;
export const n = (v: bigint | number | null | undefined) => Number(v ?? 0);
export const DAY_SQL = Prisma.sql`to_char(i.date AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD')`;
export const SIGNED_TOTAL = Prisma.sql`CASE WHEN i.kind = 'credit_note' THEN -i."totalMinor" ELSE i."totalMinor" END`;

export function result(name: string, columns: ReportColumn[], rows: Record<string, unknown>[], extra?: Record<string, unknown>): ReportResult {
  return { name, columns, rows, extra };
}
