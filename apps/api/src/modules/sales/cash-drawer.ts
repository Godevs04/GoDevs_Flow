/**
 * The cash drawer: a person's open shift at a branch. Every route that takes or gives cash goes through here, so the
 * website and the mobile app see the same expected cash. Cash a bill itself collects or refunds is read from the bill
 * (`shiftId`); everything else is a cash movement that says what it was for.
 */
import { z } from 'zod';
import { db, inTransaction, Prisma, rawQuery } from '../../db/client';
import type { Ctx } from '../../lib/context';
import { AppError } from '../../lib/errors';
import { requireTenant } from '../../lib/tenant-context';
import { uuid } from '../../lib/z';

export const DRAWER_SOURCES = {
  opening: 'Opening float',
  cash_sales: 'Cash sales',
  cash_refunds: 'Cash refunds on returns',
  receipt: 'Dues collected',
  job_advance: 'Job advances',
  hotel_deposit: 'Hotel deposits',
  bill_void: 'Voided bills',
  receipt_cancelled: 'Cancelled receipts',
  advance_refund: 'Job advances refunded',
  deposit_refund: 'Hotel deposits refunded',
  expense: 'Expenses paid',
  supplier_payment: 'Suppliers paid',
  cash_in: 'Other cash in',
  cash_out: 'Other cash out',
} as const;
export type DrawerSource = Exclude<keyof typeof DRAWER_SOURCES, 'opening' | 'cash_sales' | 'cash_refunds' | 'cash_in' | 'cash_out'>;

export interface OpenShift { id: string; branchId: string }

/**
 * The user's open shift (at one branch, or wherever it is): the cash drawer their money goes into and comes out of.
 * Held until the transaction ends, so closing the shift waits and counts this money, or came first and it is not in it.
 */
export async function openShiftOf(ctx: Ctx, branchId?: string | null) {
  if (!ctx.userId) return null;
  return lockOpenShift(Prisma.sql`"openedBy" = ${ctx.userId}::uuid ${branchId ? Prisma.sql`AND "branchId" = ${branchId}::uuid` : Prisma.empty}`);
}
export async function lockOpenShift(where: Prisma.Sql) {
  const [s] = await rawQuery<OpenShift>(Prisma.sql`
    SELECT id, "branchId" FROM register_shifts WHERE "organizationId" = ${requireTenant().organizationId}::uuid AND status = 'open' AND ${where} FOR SHARE`);
  return s ?? null;
}
export const needsOpenShift = (what: string) => new AppError('INVALID_STATE', `Open your cash shift at this branch before ${what}. Without one the cash belongs to no drawer.`, { needsShift: true });

export interface DrawerEntry {
  amountMinor: number;
  source: DrawerSource;
  /** Shown in the list, e.g. "Advance RCT/26-27/00012 for job JOB/…". */
  reason: string;
  ref?: { id: string; number: string };
  customerId?: string | null;
  receiptId?: string;
}
/** Adds one movement to a shift held with `openShiftOf` or `lockOpenShift` in the same transaction. */
export async function drawerMove(ctx: Ctx, shift: OpenShift, kind: 'in' | 'out', e: DrawerEntry) {
  await db().registerCashMovement.create({
    data: {
      shiftId: shift.id, kind, amountMinor: e.amountMinor, source: e.source, reason: e.reason.slice(0, 120), refId: e.ref?.id, refNumber: e.ref?.number,
      customerId: e.customerId, receiptId: e.receiptId, at: new Date(), by: ctx.userName,
    },
  });
}

/** Cash received goes into the drawer of the person taking it. Without an open shift the receipt stands, but belongs to no drawer. */
export async function cashReceived(ctx: Ctx, branchId: string, method: string, e: DrawerEntry) {
  const shift = method === 'cash' ? await openShiftOf(ctx, branchId) : null;
  if (shift) await drawerMove(ctx, shift, 'in', e);
}
/** Cash given back must come out of an open drawer. */
export async function cashGivenBack(ctx: Ctx, branchId: string, method: string, e: DrawerEntry) {
  if (method !== 'cash') return;
  const shift = await openShiftOf(ctx, branchId);
  if (!shift) throw needsOpenShift('giving cash back, or choose another way');
  await drawerMove(ctx, shift, 'out', e);
}

/** How the person answered: did the cash leave their drawer, and was it already written down as cash out? */
export interface DrawerChoice {
  /** Left out: yes when a shift is open. */
  fromDrawer?: boolean;
  /** The cash out already written in this shift for the same money. It is labelled; nothing more leaves the drawer. */
  cashMovementId?: string;
  /** The cash out of the same amount was for something else. */
  separateCash?: boolean;
}
export const drawerChoice = { fromDrawer: z.boolean().optional(), cashMovementId: uuid.optional(), separateCash: z.boolean().optional() };
/** Cash out typed in by hand and not matched to anything yet. */
const UNMATCHED = { kind: 'out', source: null, refId: null, receiptId: null, NOT: { reason: { startsWith: 'Void ' } } } as const satisfies Prisma.RegisterCashMovementWhereInput;

/**
 * Cash paid for something that is in the books (an expense, a supplier). It leaves the drawer of the person paying, once: when the
 * same amount was already written down by hand in this shift, they say whether it is the same money. Returns the shift, or null
 * when the money came from elsewhere and only the books change.
 */
export async function cashPaidOut(ctx: Ctx, branchId: string | null | undefined, method: string, e: DrawerEntry & { ref: { id: string; number: string } }, o: DrawerChoice = {}): Promise<OpenShift | null> {
  if (method !== 'cash' || o.fromDrawer === false) return null;
  const shift = await openShiftOf(ctx, branchId);
  if (!shift) {
    if (o.fromDrawer || o.cashMovementId) throw needsOpenShift('paying from the drawer');
    return null;
  }
  if (o.cashMovementId) {
    const r = await db().registerCashMovement.updateMany({ where: { ...UNMATCHED, id: o.cashMovementId, shiftId: shift.id, amountMinor: e.amountMinor }, data: { source: e.source, refId: e.ref.id, refNumber: e.ref.number, reason: e.reason.slice(0, 120) } });
    if (r.count !== 1) throw new AppError('CONFLICT', 'That cash out was matched to something else meanwhile. Check the shift and try again.');
    return shift;
  }
  if (!o.separateCash) {
    const same = await db().registerCashMovement.findFirst({ where: { ...UNMATCHED, shiftId: shift.id, amountMinor: e.amountMinor }, orderBy: { at: 'desc' }, select: { id: true, amountMinor: true, reason: true, at: true } });
    if (same) throw new AppError('CONFLICT', `₹${(e.amountMinor / 100).toFixed(2)} was already written as cash out in this shift: ${same.reason}. Is it the same money?`, { cashMatch: same });
  }
  await drawerMove(ctx, shift, 'out', e);
  return shift;
}

/** Whether a payment left a drawer. */
export const leftDrawer = async (refId: string) => Boolean(await db().registerCashMovement.findFirst({ where: { refId, kind: 'out', source: { in: ['expense', 'supplier_payment'] } }, select: { id: true } }));

/** A cancelled payment's cash goes back to the drawer it left or, once that was closed and counted, to the one this person has open there. */
export async function cashPutBack(ctx: Ctx, source: 'expense' | 'supplier_payment', ref: { id: string; number: string }, reason: string) {
  const paid = await db().registerCashMovement.findFirst({ where: { refId: ref.id, source, kind: 'out' }, select: { shiftId: true, amountMinor: true, shift: { select: { branchId: true } } } });
  const drawer = paid && ((await lockOpenShift(Prisma.sql`id = ${paid.shiftId}::uuid`)) ?? (await openShiftOf(ctx, paid.shift.branchId)));
  if (drawer) await drawerMove(ctx, drawer, 'in', { source, amountMinor: paid.amountMinor, reason, ref });
}

/** Cash out typed by hand for money that an expense or a supplier payment already took from this drawer. */
export async function assertNotPaidTwice(shiftId: string, amountMinor: number) {
  const same = await db().registerCashMovement.findFirst({ where: { shiftId, kind: 'out', amountMinor, source: { in: ['expense', 'supplier_payment'] } }, orderBy: { at: 'desc' }, select: { reason: true, refNumber: true, at: true } });
  if (same) throw new AppError('CONFLICT', `₹${(amountMinor / 100).toFixed(2)} already left this drawer: ${same.reason}. Enter it again only if it is other money.`, { paidMatch: same });
}

// ------------------------------------------------------------------ reading a shift

export const SHIFT_INCLUDE = { cashMovements: { orderBy: { at: 'asc' as const } }, corrections: { orderBy: { at: 'asc' as const } } } satisfies Prisma.RegisterShiftInclude;
const findShift = (id: string) => db().registerShift.findUniqueOrThrow({ where: { id }, include: SHIFT_INCLUDE });
type ShiftRow = Awaited<ReturnType<typeof findShift>>;
export interface BreakdownLine { key: string; label: string; amountMinor: number }

/** Movements saved before `source` existed are recognised by what they carry. */
function sourceOf(m: ShiftRow['cashMovements'][number]): keyof typeof DRAWER_SOURCES {
  if (m.source && m.source in DRAWER_SOURCES) return m.source as DrawerSource;
  if (m.receiptId) return m.kind === 'in' ? 'receipt' : 'receipt_cancelled';
  if (m.kind === 'out' && /^Void \S*\d$/.test(m.reason)) return 'bill_void';
  return m.kind === 'in' ? 'cash_in' : 'cash_out';
}

/** The one calculation of expected cash: used while the shift is open, when it is closed, and by both apps. */
export async function shiftSummary(s: ShiftRow) {
  const rows = await rawQuery<{ method: string; refund: boolean; amount: bigint }>(Prisma.sql`
    SELECT p.method::text AS method, i.kind = 'credit_note' AS refund, SUM(p."amountMinor") AS amount
    FROM sales_invoice_payments p JOIN sales_invoices i ON i.id = p."invoiceId" AND i."organizationId" = p."organizationId"
    WHERE p."organizationId" = ${s.organizationId}::uuid AND i."shiftId" = ${s.id}::uuid AND i.status <> 'void'
    GROUP BY 1, 2`);
  const byMethod: Record<string, number> = {};
  for (const r of rows) byMethod[r.method] = (byMethod[r.method] ?? 0) + (r.refund ? -1 : 1) * Number(r.amount);
  const bills = await db().salesInvoice.count({ where: { shiftId: s.id, kind: 'invoice', status: { not: 'void' } } });

  const sums = new Map<string, number>([['opening', s.openingFloatMinor]]);
  const add = (key: string, amount: number) => sums.set(key, (sums.get(key) ?? 0) + amount);
  for (const r of rows) if (r.method === 'cash') add(r.refund ? 'cash_refunds' : 'cash_sales', (r.refund ? -1 : 1) * Number(r.amount));
  for (const m of s.cashMovements) add(sourceOf(m), (m.kind === 'in' ? 1 : -1) * m.amountMinor);
  const breakdown: BreakdownLine[] = Object.entries(DRAWER_SOURCES).filter(([key]) => sums.has(key)).map(([key, label]) => ({ key, label, amountMinor: sums.get(key)! }));
  return { byMethod, bills, breakdown, expectedCashMinor: breakdown.reduce((a, x) => a + x.amountMinor, 0) };
}

/** A shift as the API returns it. The count made at closing stays; `final…` is the latest authorised recount. */
export function shiftOut(s: ShiftRow) {
  const { cashMovements, corrections, breakdown: _b, organizationId: _o, ...rest } = s;
  const counted = corrections.at(-1)?.countedCashMinor ?? s.countedCashMinor;
  return {
    ...rest,
    finalCountedCashMinor: counted,
    finalDifferenceMinor: counted === null || s.expectedCashMinor === null ? s.differenceMinor : counted - s.expectedCashMinor,
    corrections: corrections.map(({ organizationId: _oo, shiftId: _s, ...c }) => c),
    cashMovements: cashMovements.map((m) => ({
      id: m.id, kind: m.kind, amountMinor: m.amountMinor, source: sourceOf(m), label: DRAWER_SOURCES[sourceOf(m)], reason: m.reason, at: m.at, by: m.by ?? undefined,
      refId: m.refId ?? undefined, refNumber: m.refNumber ?? undefined, customerId: m.customerId ?? undefined, receiptId: m.receiptId ?? undefined,
    })),
  };
}

/** One shift with how its cash is made up. A closed shift shows what was frozen when it was closed. */
export async function shiftDetail(s: ShiftRow) {
  const live = await shiftSummary(s);
  const frozen = s.status === 'closed' ? (s.breakdown as unknown as BreakdownLine[] | null) : null;
  return {
    shift: shiftOut(s),
    totals: s.status === 'closed' && s.totals ? { byMethod: s.totals as Record<string, number>, bills: s.billCount ?? live.bills } : { byMethod: live.byMethod, bills: live.bills },
    breakdown: frozen ?? live.breakdown,
    expectedCashMinor: s.status === 'closed' && s.expectedCashMinor !== null ? s.expectedCashMinor : live.expectedCashMinor,
  };
}

export async function closeShift(ctx: Ctx, id: string, input: { countedCashMinor: number; note?: string }) {
  return inTransaction(async (tx) => {
    // Lock the open shift first, so cash movements and the totals read below cannot change under us.
    const locked = await tx.registerShift.updateMany({ where: { id, status: 'open' }, data: { updatedAt: new Date() } });
    if (locked.count !== 1) throw new AppError('INVALID_STATE', 'The shift is already closed');
    const s = await findShift(id);
    const t = await shiftSummary(s);
    const difference = input.countedCashMinor - t.expectedCashMinor;
    if (difference !== 0 && (input.note?.length ?? 0) < 3) {
      throw new AppError('VALIDATION_FAILED', `The count is ₹${(Math.abs(difference) / 100).toFixed(2)} ${difference > 0 ? 'over' : 'short'}. Count again, or give the reason.`, { fields: { note: 'Give the reason for the difference' }, expectedCashMinor: t.expectedCashMinor, differenceMinor: difference });
    }
    await tx.registerShift.update({
      where: { id },
      data: {
        status: 'closed', closedAt: new Date(), closedBy: ctx.userId, closedByName: ctx.userName, countedCashMinor: input.countedCashMinor, expectedCashMinor: t.expectedCashMinor,
        differenceMinor: difference, totals: t.byMethod, billCount: t.bills, breakdown: t.breakdown as unknown as Prisma.InputJsonValue, note: input.note,
      },
    });
    return findShift(id);
  });
}

/** A manager's recount of a closed shift. It is added to the record; the cashier's own count is not changed. */
export async function correctShift(ctx: Ctx, id: string, input: { countedCashMinor: number; reason: string }) {
  return inTransaction(async (tx) => {
    const locked = await tx.registerShift.updateMany({ where: { id, status: 'closed' }, data: { updatedAt: new Date() } });
    if (locked.count !== 1) throw new AppError('INVALID_STATE', 'Close the shift before correcting its count');
    const s = await findShift(id);
    const previous = s.corrections.at(-1)?.countedCashMinor ?? s.countedCashMinor ?? 0;
    if (previous === input.countedCashMinor) throw new AppError('VALIDATION_FAILED', 'This is the count already on record', { fields: { countedCashMinor: 'No change' } });
    await tx.registerShiftCorrection.create({ data: { shiftId: id, previousCountedCashMinor: previous, countedCashMinor: input.countedCashMinor, reason: input.reason, by: ctx.userId, byName: ctx.userName, at: new Date() } });
    return { previous, shift: await findShift(id) };
  });
}
