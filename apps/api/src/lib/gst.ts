/**
 * Who may charge GST. Only a business registered for GST may collect it, and a business is registered here when a GSTIN is
 * entered: for the branch, or for the whole organisation. Items keep their rate and HSN either way, so that nothing has to be
 * typed again on the day a shop registers.
 */
import { db } from '../db/client';

type Holder = { gstin?: string | null } | null | undefined;

/** The GSTIN a branch sells under: its own, else the organisation's. */
export const sellerGstin = (branch: Holder, org: Holder) => branch?.gstin?.trim() || org?.gstin?.trim() || undefined;

export async function chargesGst(branchId: string) {
  const branch = await db().branch.findUnique({ where: { id: branchId }, select: { gstin: true, organization: { select: { gstin: true } } } });
  return Boolean(sellerGstin(branch, branch?.organization));
}

/** The rates a sale is billed at. Without a GSTIN there is no tax, whatever the item, the caller or an older quotation says. */
export const saleRates = (registered: boolean, taxRate: number, cessRate: number) => (registered ? { taxRate, cessRate } : { taxRate: 0, cessRate: 0 });

/** For figures over the whole business: whether any of it is registered. */
export async function anyGstin() {
  const [org, branch] = await Promise.all([db().organization.findFirst({ select: { gstin: true } }), db().branch.findFirst({ where: { archivedAt: null, gstin: { not: null } }, select: { gstin: true } })]);
  return Boolean(sellerGstin(branch, org));
}
