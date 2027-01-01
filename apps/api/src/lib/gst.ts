/**
 * Who may charge GST, and who may claim it. A business is registered here when a GSTIN is entered: for the branch, or for the whole
 * organisation. Then its scheme counts (`Organization.gstScheme`, one for the whole business, as the law wants it for one PAN):
 *
 *   regular       charges GST, and keeps the GST it paid apart as a possible credit
 *   no_credit     charges GST at a rate that allows no credit (restaurant, salon, hotel rooms at 5%): the GST it paid is cost
 *   composition   may neither charge GST nor claim any; it pays a share of its turnover itself, and its bill is a "bill of supply"
 *
 * Items keep their rate and HSN in every case, so that nothing has to be typed again when this changes.
 */
import { doneOnTheSpot, indiaDay, lineTax, stateCodeOf, type LineTax, type TaxedItem } from '@godevsflow/shared/billing';
import { db } from '../db/client';
import type { GstScheme } from '../generated/prisma/client';
import { AppError } from './errors';

type Holder = { gstin?: string | null } | null | undefined;
type Org = (NonNullable<Holder> & { gstScheme?: GstScheme }) | null | undefined;
export interface Registration { gstin?: string; scheme: GstScheme }

/** The GSTIN a branch sells under: its own, else the organisation's. */
export const sellerGstin = (branch: Holder, org: Holder) => branch?.gstin?.trim() || org?.gstin?.trim() || undefined;
export const registration = (branch: Holder, org: Org): Registration => ({ gstin: sellerGstin(branch, org), scheme: org?.gstScheme ?? 'regular' });
export const mayCharge = (r: Registration) => Boolean(r.gstin) && r.scheme !== 'composition';
export const mayClaim = (r: Registration) => Boolean(r.gstin) && r.scheme === 'regular';
/** Why a business has no GST credit, for a refusal. */
export const noCreditReason = (r: Registration) => (!r.gstin ? 'A business without a GSTIN has no GST credit.' : r.scheme === 'composition' ? 'Under the composition scheme there is no GST credit.' : 'At a rate without credit there is no GST credit.');
export const underComposition = (r: Registration) => Boolean(r.gstin) && r.scheme === 'composition';

/** The state a branch sells from: that of its GSTIN, else of its address, else the organisation's. */
export const sellerStateOf = (branch: (NonNullable<Holder> & { address?: unknown }) | null | undefined, org: (NonNullable<Holder> & { address?: unknown }) | null | undefined) => {
  const at = (x: typeof branch) => stateCodeOf(x?.gstin ?? undefined) ?? stateCodeOf((x?.address as { state?: string } | null | undefined)?.state);
  return at(branch) ?? at(org);
};

/**
 * Where a sale is taxed. Goods, and services in general, count at the customer's address; services done on the spot count here. A bill
 * with both follows the customer, because one bill has one place of supply.
 * Section 10(2)(c) and (2A) of the CGST Act: nobody under composition may supply to another state, neither goods nor services.
 */
export function placeOfSale(r: Registration, sellerState: string | undefined, buyer: { stateCode?: string | null; gstin?: string | null } | null | undefined, items: ({ kind?: string | null; hsn?: string | null } | null | undefined)[], here = false) {
  const buyerState = buyer?.stateCode ?? stateCodeOf(buyer?.gstin ?? undefined);
  const spots = items.filter(doneOnTheSpot).length;
  const local = here || (spots > 0 && spots === items.length);
  const interState = !local && Boolean(buyerState && sellerState && buyerState !== sellerState);
  if (interState && underComposition(r)) {
    throw new AppError('INVALID_STATE', `Under the composition scheme you may not sell to another state, and the address of this customer is in another state. ${spots ? 'What is done here, such as a meal or a haircut, may be billed: make a bill of its own for it.' : 'Ask your accountant about the regular scheme.'}`);
  }
  return { interState, placeOfSupply: (local ? sellerState : buyerState ?? sellerState) ?? null };
}

/**
 * How a branch was registered on a day (YYYY-MM-DD, in India); today if left out. Without a line in the history nothing ever changed, and
 * today's counts. `branchId` null asks for the whole business.
 */
export async function registrationOn(branchId: string | null, day?: string): Promise<Registration> {
  const [branch, org] = await Promise.all([
    branchId ? db().branch.findUnique({ where: { id: branchId }, select: { gstin: true } }) : null,
    db().organization.findFirst({ select: { gstin: true, gstScheme: true } }),
  ]);
  if (!day || day >= indiaDay()) return registration(branch, org);
  const at = new Date(day);
  const lines = await db().gstRegistration.findMany({
    where: { correctedAt: null, AND: [{ OR: [{ branchId: null }, ...(branchId ? [{ branchId }] : [])] }, { OR: [{ from: null }, { from: { lte: at } }] }, { OR: [{ until: null }, { until: { gte: at } }] }] },
    select: { branchId: true, gstin: true, scheme: true },
  });
  const whole = lines.find((l) => l.branchId === null);
  return registration(branchId ? lines.find((l) => l.branchId === branchId) ?? branch : null, whole ? { gstin: whole.gstin, gstScheme: whole.scheme ?? 'regular' } : org);
}

/** What a bill keeps of it: '' when the business was not registered. An empty column (null) means that the bill is older than this rule. */
export const sellerOnBill = (r: Registration) => ({ sellerGstin: r.gstin ?? '', sellerScheme: r.scheme });
/** What a bill prints of its seller: as it was made. Bills from before this was kept show today's GSTIN, and are never bills of supply. */
export const billSeller = (bill: { sellerGstin?: string | null; sellerScheme?: GstScheme | null }, branch: Holder, org: Org) =>
  (bill.sellerGstin == null ? { gstin: sellerGstin(branch, org), composition: false } : { gstin: bill.sellerGstin || undefined, composition: Boolean(bill.sellerGstin) && bill.sellerScheme === 'composition' });

export const chargesGst = async (branchId: string) => mayCharge(await registrationOn(branchId));

/** The rates a sale is billed at. Who may not charge GST bills no tax, whatever the item, the caller or an older quotation says. */
export const saleRates = (registered: boolean, taxRate: number, cessRate: number) => (registered ? { taxRate, cessRate } : { taxRate: 0, cessRate: 0 });
/** The same for an item, whose rate may follow its price. `agreed` is a rate fixed before, on a quotation or an order. */
export const saleTax = (registered: boolean, p: TaxedItem | null | undefined, agreed?: number): LineTax & { cessRate: number } =>
  (registered ? { ...(agreed != null ? { taxRate: agreed } : lineTax(p)), cessRate: p?.cessRate ?? 0 } : { taxRate: 0, cessRate: 0 });

/**
 * Whether GST on what the business buys is kept apart from the cost. Only who may claim it does. For any other the tax is part of what
 * the goods or the service cost. Bills of the whole business have no branch. What counts is the day of the bill.
 * `forResale`: goods sold on as they are. Their GST is credit also for a business whose own service allows none (notification
 * 11/2017-Central Tax (Rate), paragraph 4, explanation (iv)). Never under composition.
 */
export async function separatesInputGst(branchId?: string | null, date?: Date | null, forResale?: boolean) {
  const day = date ? indiaDay(date) : undefined;
  if (!branchId && (!day || day >= indiaDay())) return anyGstCredit();
  const r = await registrationOn(branchId ?? null, day);
  return mayClaim(r) || Boolean(forResale && r.gstin && r.scheme === 'no_credit');
}
/** Debits of an expense: the cost, and beside it the GST in it where the business may claim any. */
export async function expenseDebits(account: string, e: { amountMinor: number; taxMinor?: number; branchId?: string | null }, date?: Date | null) {
  const gst = e.taxMinor && (await separatesInputGst(e.branchId, date)) ? e.taxMinor : 0;
  return [{ account, debit: e.amountMinor - gst }, { account: '1300', debit: gst }];
}

/** For figures over the whole business: its own registration, or that of the first branch that has one. */
export async function anyRegistration() {
  const [org, branch] = await Promise.all([db().organization.findFirst({ select: { gstin: true, gstScheme: true } }), db().branch.findFirst({ where: { archivedAt: null, gstin: { not: null } }, select: { gstin: true } })]);
  return registration(branch, org);
}
export const anyChargesGst = async () => mayCharge(await anyRegistration());
export const anyGstCredit = async () => mayClaim(await anyRegistration());
