import type { ClientSession } from 'mongoose';
import { financialYear } from '@godevsflow/shared/billing';
import { Sequence } from '../models';

/**
 * Gap-free, per-tenant document numbering. The increment runs inside the caller's transaction,
 * so an aborted document never consumes a number and concurrent requests never share one.
 *   nextNumber(s, 'INV', { scope: 'TNR', date }) → "INV/TNR/26-27/00042"
 */
export async function nextNumber(session: ClientSession | undefined, series: string, o: { scope?: string; date?: Date; fyStartMonth?: number; pad?: number; plain?: boolean } = {}) {
  const fy = financialYear(o.date ?? new Date(), o.fyStartMonth ?? 4);
  const fyShort = `${fy.slice(2, 4)}-${fy.slice(5)}`;
  const key = [series, o.scope ?? '', fy].join(':');
  const seq = await Sequence.findOneAndUpdate({ key }, { $inc: { value: 1 } }, { upsert: true, returnDocument: 'after', session });
  if (o.plain) return String(seq!.value);
  const n = String(seq!.value).padStart(o.pad ?? 5, '0');
  return [series, o.scope, fyShort, n].filter(Boolean).join('/');
}
