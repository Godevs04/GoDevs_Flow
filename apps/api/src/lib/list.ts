import type { Request } from 'express';
import type { TenantAuth } from '../middleware/auth';
import { Prisma } from '../generated/prisma/client';
import { UUID_RE } from './z';

/** What branch scoping needs from a request; background jobs pass the same shape without one. */
export interface ScopeSource {
  auth?: TenantAuth;
  query: Record<string, unknown>;
}

export function page(req: Request, max = 200) {
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), max);
  const p = Math.max(Number(req.query.page) || 1, 1);
  return { limit, page: p, skip: (p - 1) * limit, take: limit };
}

export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID_RE.test(v);

/** A UUID from untrusted input, or undefined. */
export const uid = (v: unknown) => (isUuid(v) ? v.toLowerCase() : undefined);

/** The search text from ?q=, trimmed and capped; '' when absent. */
export function searchText(req: Request) {
  return typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : '';
}

/**
 * Case-insensitive "contains" search across string columns, as a Prisma where fragment: every word is found
 * somewhere, in any order and any column ("prestige led" finds "LED Bulb 9 W" of Prestige). Combine with other
 * conditions through AND: `{ AND: [searchWords(req, ['name', 'sku']), branchScope(req)] }`.
 *
 * There is no text index behind it on purpose. PostgreSQL does not use one for ILIKE under row-level security, and
 * the way around that would let a query look at other organisations' rows. The organisation's own items are read
 * instead: about 80 ms for 50,000 (test/items-speed.test.ts).
 */
export function searchWords(req: Request, fields: string[]) {
  const words = searchText(req).split(/\s+/).filter(Boolean).slice(0, 8);
  return words.length ? { AND: words.map((w) => ({ OR: fields.map((f) => ({ [f]: { contains: w, mode: 'insensitive' as const } })) })) } : {};
}

/** `searchWords` for a hand-written query: `AND (…)` for each word, or nothing. */
export function wordsSql(req: Request, columns: Prisma.Sql[]) {
  const words = searchText(req).split(/\s+/).filter(Boolean).slice(0, 8);
  return words.length ? Prisma.join(words.map((w) => Prisma.sql`AND (${Prisma.join(columns.map((c) => Prisma.sql`${c} ILIKE ${`%${w.replace(/[\\%_]/g, '\\$&')}%`}`), ' OR ')})`), ' ') : Prisma.empty;
}

/** Like `searchWords`, for one phrase: the text is found as typed, in one column. */
export function search(req: Request, fields: string[]) {
  const q = searchText(req);
  if (!q) return {};
  return { OR: fields.map((f) => ({ [f]: { contains: q, mode: 'insensitive' as const } })) };
}

/** Restricts branch-owned records to the branches the user may access (Prisma where fragment). */
export function branchScope(req: ScopeSource, field = 'branchId') {
  const a = req.auth!.branchAccess;
  const requested = uid(req.query.branchId);
  if (requested) {
    if (!a.all && !a.branchIds.includes(requested)) return { [field]: { in: [] as string[] } };
    return { [field]: requested };
  }
  return a.all ? {} : { [field]: { in: [...a.branchIds] } };
}

/**
 * Like branchScope, for records that may also be org-wide (no branch): fleet vehicles, drivers, staff,
 * the workshop vehicle register. Records of the user's branches plus records without a branch.
 */
export function branchOrOrgWide(req: Request, field = 'branchId') {
  const s = branchScope(req, field) as Record<string, unknown>;
  return s[field] === undefined ? {} : { OR: [{ [field]: s[field] }, { [field]: null }] };
}

/** The branches to total over: the one asked for, or all of the person's; undefined for the whole business. */
export function branchIdsFor(req: ScopeSource): string[] | undefined {
  const mine = req.auth!.branchAccess;
  const asked = uid(req.query.branchId);
  if (asked) return mine.all || mine.branchIds.includes(asked) ? [asked] : [];
  return mine.all ? undefined : [...mine.branchIds];
}

/** ?from=&to= (YYYY-MM-DD, business time zone) as a Prisma range on `field`. */
export function dateRange(req: Request, field = 'date') {
  const from = typeof req.query.from === 'string' && req.query.from ? new Date(`${req.query.from}T00:00:00`) : undefined;
  const to = typeof req.query.to === 'string' && req.query.to ? new Date(`${req.query.to}T23:59:59.999`) : undefined;
  if (!from && !to) return {};
  return { [field]: { ...(from && !isNaN(+from) ? { gte: from } : {}), ...(to && !isNaN(+to) ? { lte: to } : {}) } };
}

/** Zod-friendly integer guards for money and quantities. */
export { MAX_MINOR } from './z';
