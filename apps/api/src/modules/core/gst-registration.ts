/**
 * The history of a GSTIN, and of the scheme (one for the whole business). The one that counts today stands on the organisation or the branch, as before; here is which one counted
 * when. It begins with the first change, so a business that never changed its GSTIN has no lines.
 */
import { indiaDay, panOfGstin, type GstScheme } from '@godevsflow/shared/billing';
import type { Request } from 'express';
import { z } from 'zod';
import { db, Prisma } from '../../db/client';
import { AppError } from '../../lib/errors';
import { parse } from '../../lib/http';
import { addressOf } from '../printing/seller';

/** Sent beside a new GSTIN: from which day it counts, or that the old one was a mistake. */
const changeSchema = z.object({ gstinFrom: z.iso.date().optional(), gstinCorrection: z.boolean().optional(), compositionConfirmed: z.boolean().optional() });
export const gstinChangeOf = (req: Request) => parse(changeSchema, { gstinFrom: (req.body as Record<string, unknown>)?.gstinFrom || undefined, gstinCorrection: (req.body as Record<string, unknown>)?.gstinCorrection, compositionConfirmed: (req.body as Record<string, unknown>)?.compositionConfirmed });
export type GstinChange = z.infer<typeof changeSchema>;

interface State { gstin?: string | null; gstScheme?: GstScheme }

const dayBefore = (day: string) => new Date(Date.parse(day) - 86_400_000);
const text = (d: Date) => d.toISOString().slice(0, 10);
const shown = (day: string) => day.split('-').reverse().join('/');

/** Writes the change into the history. Call it inside the transaction that changes the GSTIN itself, once that row is locked. */
export async function recordGstin(req: Request, place: { branchId: string | null; before: State; after: State }, change: GstinChange) {
  const line = (x: State) => ({ gstin: x.gstin?.trim() || null, scheme: place.branchId ? null : x.gstScheme ?? 'regular' });
  const before = line(place.before), after = line(place.after);
  if (before.gstin === after.gstin && before.scheme === after.scheme) return;
  const today = indiaDay();
  const from = change.gstinFrom ?? today;
  if (from > today) throw new AppError('VALIDATION_FAILED', 'Enter the change on the day it begins. A later day is not possible yet.', { fields: { gstinFrom: 'Today at the latest' } });
  const { branchId } = place;
  const by = { createdBy: req.auth!.userId, createdByName: req.auth!.userName };
  const open = await db().gstRegistration.findFirst({ where: { branchId, until: null, correctedAt: null } });
  const since = open?.from ? text(open.from) : null;
  // Two changes on one day: the first was a mistake.
  if (change.gstinCorrection || (since === from && from === today)) {
    if (open) await db().gstRegistration.update({ where: { id: open.id }, data: { correctedAt: new Date() } });
    else await db().gstRegistration.create({ data: { branchId, ...before, correctedAt: new Date(), ...by } });
    await db().gstRegistration.create({ data: { branchId, ...after, from: open?.from ?? null, ...by } });
    return;
  }
  if (since && from <= since) throw new AppError('VALIDATION_FAILED', `The present entry counts from ${shown(since)}. Choose a later day, or say that the old entry was a mistake.`, { fields: { gstinFrom: `After ${shown(since)}` } });
  if (open) await db().gstRegistration.update({ where: { id: open.id }, data: { until: dayBefore(from) } });
  else await db().gstRegistration.create({ data: { branchId, ...before, until: dayBefore(from), ...by } });
  await db().gstRegistration.create({ data: { branchId, ...after, from: new Date(from), ...by } });
}

/** The program cannot see these by itself: the owner confirms them before the composition scheme is saved. */
export function assertConfirmed(change: GstinChange) {
  if (!change.compositionConfirmed) throw new AppError('VALIDATION_FAILED', 'Confirm the conditions of the composition scheme first', { fields: { compositionConfirmed: 'Confirm the conditions first' } });
}

/**
 * What the composition scheme needs of the business and its branches. Call it after a change, inside its transaction: it looks at what
 * would be saved. The organisation's row is locked, so that a branch cannot slip past a new scheme.
 *   One PAN: the scheme holds for all registrations of a PAN, in every state (section 10(2), proviso).
 *   An address: a bill of supply shows that of the seller (rule 49(a)).
 */
export async function assertComposition(organizationId: string) {
  const [org] = await db().$queryRaw<{ gstin: string | null; gstScheme: GstScheme; address: object | null }[]>(Prisma.sql`SELECT gstin, "gstScheme", address FROM organizations WHERE id = ${organizationId}::uuid FOR SHARE`);
  if (org?.gstScheme !== 'composition') return;
  const branches = await db().branch.findMany({ where: { archivedAt: null }, select: { name: true, gstin: true, address: true }, orderBy: [{ isDefault: 'desc' }, { name: 'asc' }] });
  const all = [{ name: 'the business', gstin: org.gstin }, ...branches].filter((x) => x.gstin);
  const other = all.find((x) => panOfGstin(x.gstin!) !== panOfGstin(all[0]!.gstin!));
  if (other) throw new AppError('VALIDATION_FAILED', `The composition scheme holds for one PAN. The GSTIN of ${other.name} has another PAN than that of ${all[0]!.name}, so it belongs to another business. Correct it, or keep that business in a workspace of its own.`, { fields: { gstin: `${other.name}: another PAN than ${all[0]!.name}` } });
  const bare = branches.find((x) => { const a = addressOf(x, org) as { line1?: string; city?: string } | null | undefined; return !a?.line1?.trim() || !a.city?.trim(); });
  if (bare) throw new AppError('VALIDATION_FAILED', `Enter the street and city of ${bare.name} first. Under the composition scheme every bill has to show them.`, { fields: { 'address.line1': `Needed on the bills of ${bare.name}` } });
}

/** All lines, the newest first, for the page of the business. */
export async function gstinHistory() {
  const [rows, branches] = await Promise.all([
    db().gstRegistration.findMany({ orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 200 }),
    db().branch.findMany({ select: { id: true, name: true } }),
  ]);
  const name = new Map(branches.map((b) => [b.id, b.name]));
  return rows.map((r) => ({
    id: r.id, branchId: r.branchId, branchName: r.branchId ? name.get(r.branchId) ?? null : null, gstin: r.gstin, scheme: r.scheme,
    from: r.from && text(r.from), until: r.until && text(r.until), corrected: Boolean(r.correctedAt), enteredBy: r.createdByName, enteredAt: r.createdAt,
  }));
}
