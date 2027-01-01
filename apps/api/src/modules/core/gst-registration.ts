/**
 * The history of a GSTIN. The one that counts today stands on the organisation or the branch, as before; here is which one counted
 * when. It begins with the first change, so a business that never changed its GSTIN has no lines.
 */
import { indiaDay } from '@godevsflow/shared/billing';
import type { Request } from 'express';
import { z } from 'zod';
import { db } from '../../db/client';
import { AppError } from '../../lib/errors';
import { parse } from '../../lib/http';

/** Sent beside a new GSTIN: from which day it counts, or that the old one was a typing mistake. */
const changeSchema = z.object({ gstinFrom: z.iso.date().optional(), gstinCorrection: z.boolean().optional() });
export const gstinChangeOf = (req: Request) => parse(changeSchema, { gstinFrom: (req.body as Record<string, unknown>)?.gstinFrom || undefined, gstinCorrection: (req.body as Record<string, unknown>)?.gstinCorrection });
export type GstinChange = z.infer<typeof changeSchema>;

const dayBefore = (day: string) => new Date(Date.parse(day) - 86_400_000);
const text = (d: Date) => d.toISOString().slice(0, 10);
const shown = (day: string) => day.split('-').reverse().join('/');

/** Writes the change into the history. Call it inside the transaction that changes the GSTIN itself, once that row is locked. */
export async function recordGstin(req: Request, place: { branchId: string | null; before: string | null | undefined; after: string | null | undefined }, change: GstinChange) {
  const before = place.before?.trim() || null, after = place.after?.trim() || null;
  if (before === after) return;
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
    else await db().gstRegistration.create({ data: { branchId, gstin: before, correctedAt: new Date(), ...by } });
    await db().gstRegistration.create({ data: { branchId, gstin: after, from: open?.from ?? null, ...by } });
    return;
  }
  if (since && from <= since) throw new AppError('VALIDATION_FAILED', `The present entry counts from ${shown(since)}. Choose a later day, or say that it was a typing mistake.`, { fields: { gstinFrom: `After ${shown(since)}` } });
  if (open) await db().gstRegistration.update({ where: { id: open.id }, data: { until: dayBefore(from) } });
  else await db().gstRegistration.create({ data: { branchId, gstin: before, until: dayBefore(from), ...by } });
  await db().gstRegistration.create({ data: { branchId, gstin: after, from: new Date(from), ...by } });
}

/** All lines, the newest first, for the page of the business. */
export async function gstinHistory() {
  const [rows, branches] = await Promise.all([
    db().gstRegistration.findMany({ orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 200 }),
    db().branch.findMany({ select: { id: true, name: true } }),
  ]);
  const name = new Map(branches.map((b) => [b.id, b.name]));
  return rows.map((r) => ({
    id: r.id, branchId: r.branchId, branchName: r.branchId ? name.get(r.branchId) ?? null : null, gstin: r.gstin,
    from: r.from && text(r.from), until: r.until && text(r.until), corrected: Boolean(r.correctedAt), enteredBy: r.createdByName, enteredAt: r.createdAt,
  }));
}
