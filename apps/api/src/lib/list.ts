import type { Request } from 'express';
import { Types } from 'mongoose';
import type { TenantAuth } from '../middleware/auth';

/** What branch scoping needs from a request; background jobs pass the same shape without one. */
export interface ScopeSource {
  auth?: TenantAuth;
  query: Record<string, unknown>;
}
import { escapeRegex } from './http';

export function page(req: Request, max = 200) {
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), max);
  const p = Math.max(Number(req.query.page) || 1, 1);
  return { limit, page: p, skip: (p - 1) * limit };
}

/** Case-insensitive search across fields; never builds a regex from unescaped input. */
export function search(req: Request, fields: string[]) {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 80) : '';
  if (!q) return {};
  const re = new RegExp(escapeRegex(q), 'i');
  return { $or: fields.map((f) => ({ [f]: re })) };
}

/** Restricts branch-owned records to the branches the user may access. */
export function branchScope(req: ScopeSource, field = 'branchId') {
  const a = req.auth!.branchAccess;
  const requested = typeof req.query.branchId === 'string' && Types.ObjectId.isValid(req.query.branchId) ? req.query.branchId : undefined;
  if (requested) {
    if (!a.all && !a.branchIds.includes(requested)) return { [field]: { $in: [] } };
    return { [field]: new Types.ObjectId(requested) };
  }
  return a.all ? {} : { [field]: { $in: a.branchIds.map((id) => new Types.ObjectId(id)) } };
}

/**
 * Like branchScope, for records that may also be org-wide (no branch): fleet vehicles, drivers, staff,
 * the workshop vehicle register. Records of the user's branches plus records without a branch.
 * Uses `$and` so it combines with a `search()` `$or`.
 */
export function branchOrOrgWide(req: Request, field = 'branchId') {
  const s = branchScope(req, field) as Record<string, unknown>;
  return s[field] === undefined ? {} : { $and: [{ $or: [{ [field]: s[field] }, { [field]: null }] }] };
}

export function dateRange(req: Request, field = 'date') {
  const from = typeof req.query.from === 'string' && req.query.from ? new Date(`${req.query.from}T00:00:00`) : undefined;
  const to = typeof req.query.to === 'string' && req.query.to ? new Date(`${req.query.to}T23:59:59.999`) : undefined;
  if (!from && !to) return {};
  return { [field]: { ...(from && !isNaN(+from) ? { $gte: from } : {}), ...(to && !isNaN(+to) ? { $lte: to } : {}) } };
}

export const oid = (v: unknown) => (typeof v === 'string' && Types.ObjectId.isValid(v) ? new Types.ObjectId(v) : undefined);

/** Zod-friendly integer guards for money and quantities. */
export const MAX_MINOR = 1_000_000_000_000; // ₹10,000 crore
