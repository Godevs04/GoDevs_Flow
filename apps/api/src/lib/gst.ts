/**
 * Who may charge GST. Only a business registered for GST may collect it, and a business is registered here when a GSTIN is
 * entered: for the branch, or for the whole organisation. Items keep their rate and HSN either way, so that nothing has to be
 * typed again on the day a shop registers.
 */
import { indiaDay, lineTax, type LineTax, type TaxedItem } from '@godevsflow/shared/billing';
import { db } from '../db/client';

type Holder = { gstin?: string | null } | null | undefined;

/** The GSTIN a branch sells under: its own, else the organisation's. */
export const sellerGstin = (branch: Holder, org: Holder) => branch?.gstin?.trim() || org?.gstin?.trim() || undefined;

/**
 * The GSTIN a branch had on a day (YYYY-MM-DD, in India); today if left out. Without a line in the history nothing ever changed, and
 * today's counts. `branchId` null asks for the whole business.
 */
export async function gstinOn(branchId: string | null, day?: string): Promise<string | undefined> {
  const [branch, org] = await Promise.all([
    branchId ? db().branch.findUnique({ where: { id: branchId }, select: { gstin: true } }) : null,
    db().organization.findFirst({ select: { gstin: true } }),
  ]);
  if (!day || day >= indiaDay()) return sellerGstin(branch, org);
  const at = new Date(day);
  const lines = await db().gstRegistration.findMany({
    where: { correctedAt: null, AND: [{ OR: [{ branchId: null }, ...(branchId ? [{ branchId }] : [])] }, { OR: [{ from: null }, { from: { lte: at } }] }, { OR: [{ until: null }, { until: { gte: at } }] }] },
    select: { branchId: true, gstin: true },
  });
  const then = (id: string | null, now: Holder): Holder => lines.find((l) => l.branchId === id) ?? now;
  return sellerGstin(branchId ? then(branchId, branch) : null, then(null, org));
}

/** What a bill keeps of it: '' when the business was not registered. An empty column (null) means that the bill is older than this rule. */
export const gstinForBill = (branch: Holder, org: Holder) => sellerGstin(branch, org) ?? '';
/** The GSTIN to print on a bill: the one it was made under. Bills from before this was kept show today's. */
export const billGstin = (bill: { sellerGstin?: string | null }, branch: Holder, org: Holder) => (bill.sellerGstin == null ? sellerGstin(branch, org) : bill.sellerGstin || undefined);

export const chargesGst = async (branchId: string, day?: string) => Boolean(await gstinOn(branchId, day));

/** The rates a sale is billed at. Without a GSTIN there is no tax, whatever the item, the caller or an older quotation says. */
export const saleRates = (registered: boolean, taxRate: number, cessRate: number) => (registered ? { taxRate, cessRate } : { taxRate: 0, cessRate: 0 });
/** The same for an item, whose rate may follow its price. `agreed` is a rate fixed before, on a quotation or an order. */
export const saleTax = (registered: boolean, p: TaxedItem | null | undefined, agreed?: number): LineTax & { cessRate: number } =>
  (registered ? { ...(agreed != null ? { taxRate: agreed } : lineTax(p)), cessRate: p?.cessRate ?? 0 } : { taxRate: 0, cessRate: 0 });

/**
 * Whether GST on what the business buys is kept apart from the cost. Only a registered business can ever claim it. For any other the tax
 * is part of what the goods or the service cost. Bills of the whole business have no branch. What counts is the day of the bill.
 */
export async function separatesInputGst(branchId?: string | null, date?: Date | null) {
  const day = date ? indiaDay(date) : undefined;
  if (branchId) return chargesGst(branchId, day);
  return day && day < indiaDay() && (await db().gstRegistration.count()) ? Boolean(await gstinOn(null, day)) : anyGstin();
}
/** Debits of an expense: the cost, and the GST in it beside the cost where the business is registered. */
export async function expenseDebits(account: string, e: { amountMinor: number; taxMinor?: number; branchId?: string | null }, date?: Date | null) {
  const gst = e.taxMinor && (await separatesInputGst(e.branchId, date)) ? e.taxMinor : 0;
  return [{ account, debit: e.amountMinor - gst }, { account: '1300', debit: gst }];
}

/** For figures over the whole business: whether any of it is registered. */
export async function anyGstin() {
  const [org, branch] = await Promise.all([db().organization.findFirst({ select: { gstin: true } }), db().branch.findFirst({ where: { archivedAt: null, gstin: { not: null } }, select: { gstin: true } })]);
  return Boolean(sellerGstin(branch, org));
}
