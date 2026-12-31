/**
 * Open bills and advances from before the start ("old bills"). They are kept apart from our own bills, so that no sales, GST or
 * profit report can count them. Everything that takes a payment or shows what is owed asks here for them.
 */
import { db, Prisma } from '../../db/client';
import { AppError } from '../../lib/errors';

export type Party = { customerId: string } | { supplierId: string };
/** What a payment or a new bill did with an old bill. */
export interface Settled { openingBillId: string; number: string; amountMinor: number }
type By = { receiptId: string } | { paymentId: string } | { invoiceId: string };

const LIVE = { undoneAt: null, balanceMinor: { gt: 0 } } as const;

/** Unpaid old bills, the oldest first. */
export const openOldBills = (party: Party) =>
  db().openingBill.findMany({ where: { ...party, ...LIVE, kind: 'bill' }, select: { id: true, number: true, date: true, balanceMinor: true }, orderBy: [{ date: 'asc' }, { id: 'asc' }] });

/** Advances from before the start that no bill has used yet, the oldest first. */
export const openOldAdvances = (party: Party) =>
  db().openingBill.findMany({ where: { ...party, ...LIVE, kind: 'advance' }, select: { id: true, number: true, date: true, balanceMinor: true }, orderBy: [{ date: 'asc' }, { id: 'asc' }] });

/** Takes an amount off an old bill. Conditional on it still being open: two payments, or a payment and an undo, cannot both win. */
export async function takeFromOld(bill: { id: string; number: string }, amountMinor: number): Promise<Settled> {
  const r = await db().openingBill.updateMany({ where: { id: bill.id, undoneAt: null, balanceMinor: { gte: amountMinor } }, data: { balanceMinor: { decrement: amountMinor }, paidMinor: { increment: amountMinor } } });
  if (r.count !== 1) throw new AppError('CONFLICT', `Old bill ${bill.number} changed while saving; try again`);
  return { openingBillId: bill.id, number: bill.number, amountMinor };
}

/** Notes which payment or bill it was. Call it once that record exists. */
export async function noteSettled(by: By, settled: readonly Settled[]) {
  if (settled.length) await db().openingBillSettlement.createMany({ data: settled.map((s) => ({ ...by, openingBillId: s.openingBillId, amountMinor: s.amountMinor })) });
}

/** The payment or bill was cancelled: the old bills it settled are open again. */
export async function reopenOld(by: By): Promise<Settled[]> {
  const rows = await db().openingBillSettlement.findMany({ where: by, include: { openingBill: { select: { number: true } } } });
  for (const s of rows) {
    const r = await db().openingBill.updateMany({ where: { id: s.openingBillId, undoneAt: null, paidMinor: { gte: s.amountMinor } }, data: { balanceMinor: { increment: s.amountMinor }, paidMinor: { decrement: s.amountMinor } } });
    if (r.count !== 1) throw new AppError('CONFLICT', `Old bill ${s.openingBill.number} changed while saving; try again`);
  }
  if (rows.length) await db().openingBillSettlement.deleteMany({ where: by });
  return rows.map((s) => ({ openingBillId: s.openingBillId, number: s.openingBill.number, amountMinor: s.amountMinor }));
}

/** To load with a payment what it settled of old bills. */
export const OLD_BILLS = { oldBills: { include: { openingBill: { select: { number: true } } }, orderBy: { id: 'asc' } } } as const satisfies Prisma.CustomerReceiptInclude;
type Loaded = { openingBillId: string; amountMinor: number; openingBill: { number: string } };
/** In the API shape; what has it already stays as it is. */
export const oldBillsOut = (rows?: readonly (Loaded | Settled)[]): Settled[] => (rows ?? []).map((s) => ({ openingBillId: s.openingBillId, number: 'openingBill' in s ? s.openingBill.number : s.number, amountMinor: s.amountMinor }));

/** Old bills of a customer or supplier for their page: everything that is not undone, open ones first. */
export async function oldBillsOf(party: Party, branch: { branchId?: string | { in: string[] } } = {}) {
  const rows = await db().openingBill.findMany({ where: { ...party, ...branch, undoneAt: null }, orderBy: [{ balanceMinor: 'desc' }, { date: 'asc' }, { id: 'asc' }], take: 200 });
  return rows.map((b) => ({ id: b.id, kind: b.kind, number: b.number, date: b.date, dueDate: b.dueDate, amountMinor: b.amountMinor, paidMinor: b.paidMinor, balanceMinor: b.balanceMinor, taxMinor: b.taxMinor, taxRate: b.taxRate, creditTaken: b.creditTaken, branchId: b.branchId }));
}

/** For reports: unpaid old bills as rows, in SQL. `who` is a column of ours, never input. */
export const oldDuesSql = (org: string, who: 'customerId' | 'supplierId', only?: string[]) => Prisma.sql`
  SELECT b."${Prisma.raw(who)}" AS party, b.date, b."dueDate", b."balanceMinor" AS balance FROM opening_bills b
  WHERE b."organizationId" = ${org}::uuid AND b."${Prisma.raw(who)}" IS NOT NULL AND b.kind = 'bill' AND b."undoneAt" IS NULL AND b."balanceMinor" > 0
  ${only ? Prisma.sql`AND b."branchId" = ANY(${only}::uuid[])` : Prisma.empty}`;
