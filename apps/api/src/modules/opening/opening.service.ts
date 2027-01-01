/**
 * Moving in from another program. Everything is booked against 3200 "Opening balance equity", on the evening before the first day
 * with us. Each file or entry is a batch that can be undone as a whole, by opposite entries on the same date.
 */
import { financialYear } from '@godevsflow/shared/billing';
import { db, inTransaction, Prisma, rawQuery } from '../../db/client';
import type { Ctx } from '../../lib/context';
import { businessDay } from '../../lib/csv';
import { AppError, notFound } from '../../lib/errors';
import { isDuplicateKey } from '../../lib/http';
import { newId } from '../../lib/ids';
import { requireTenant } from '../../lib/tenant-context';
import { postJournal, type PostingLine, reverseJournal } from '../accounting/ledger.service';

export const OPENING_EQUITY = '3200';
export type Who = 'customer' | 'supplier';
/** Lines in one entry. The database adds up the whole entry once per line, so a long list is booked as several entries. */
const PER_ENTRY = 200;

const isoDay = (d: Date) => d.toISOString().slice(0, 10);
/** Midnight of a calendar day in India (the zone of the process, see config.ts). */
export const dayStart = (day: string) => new Date(`${day}T00:00:00`);
export const numberKey = (number: string) => number.toLowerCase().replace(/\s+/g, '');

export interface Start { id: string; day: string; startsAt: Date; /** The evening before: the date of every opening entry. */ bookedAt: Date }
export const startOf = (s: { id: string; startDate: Date }): Start => {
  const day = isoDay(s.startDate);
  const startsAt = dayStart(day);
  return { id: s.id, day, startsAt, bookedAt: new Date(startsAt.getTime() - 1000) };
};

/** The start, locked until the transaction ends: saving, undoing and finishing wait for each other. */
export async function lockStart(o: { finished?: boolean } = {}): Promise<Start> {
  const [row] = await rawQuery<{ id: string }>(Prisma.sql`SELECT id FROM opening_setups WHERE "organizationId" = ${requireTenant().organizationId}::uuid FOR UPDATE`);
  const s = row && (await db().openingSetup.findUnique({ where: { id: row.id } }));
  if (!s) throw new AppError('INVALID_STATE', 'Choose your start date first');
  if (!o.finished && s.status === 'finished') throw new AppError('INVALID_STATE', 'Moving in is finished. The owner can open it again, with a reason.', { finished: true });
  return startOf(s);
}

/** The day opening stock is booked on, or nothing for a business that never chose a start date: then it is today, as always. */
export async function openingDay(): Promise<Date | null> {
  if (!(await db().openingSetup.count())) return null;
  return (await lockStart()).bookedAt;
}

/** Today, and tomorrow for somebody who prepares in the evening. Later dates would leave the balances in the future. */
export async function setStartDate(ctx: Ctx, day: string) {
  if (day > businessDay(new Date(Date.now() + 86_400_000))) throw new AppError('VALIDATION_FAILED', 'The start date can be tomorrow at the latest', { fields: { startDate: 'Too far ahead' } });
  if (day < '2017-07-01') throw new AppError('VALIDATION_FAILED', 'Choose a later start date', { fields: { startDate: 'Too long ago' } });
  return inTransaction(async (tx) => {
    const before = await tx.openingSetup.findFirst({ select: { id: true } });
    const startDate = new Date(`${day}T00:00:00Z`);
    if (!before) return tx.openingSetup.create({ data: { startDate, createdBy: ctx.userId } }).catch((e: unknown) => { throw isDuplicateKey(e) ? new AppError('CONFLICT', 'Somebody else chose the start date just now. Reload the page.') : e; });
    const now = await lockStart();
    if (now.day !== day && (await tx.migrationBatch.count({ where: { state: 'saved' } }))) throw new AppError('INVALID_STATE', 'Balances are already booked for this start date. Undo them first, then change the date.');
    return tx.openingSetup.update({ where: { id: before.id }, data: { startDate } });
  });
}

/** The branch the balances belong to: the one chosen, or the main one. */
export async function branchFor(branchId?: string) {
  const b = await db().branch.findFirst({ where: { archivedAt: null, ...(branchId ? { id: branchId } : {}) }, orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }], select: { id: true } });
  if (!b) throw notFound('Branch');
  return b.id;
}

export interface NewBill {
  partyId: string; kind: 'bill' | 'advance'; number: string; date: Date; dueDate?: Date | null; amountMinor: number;
  taxMinor?: number | null; taxRate?: number | null; creditTaken?: boolean | null;
}

/** Keeps the old bills of a batch and books them. Call inside the transaction that holds the start. */
export async function bookBills(ctx: Ctx, who: Who, start: Start, batch: { id: string; branchId: string; memo: string }, bills: readonly NewBill[]) {
  const party = (id: string) => (who === 'customer' ? { customerId: id } : { supplierId: id });
  await db().openingBill.createMany({
    data: bills.map((b) => ({
      batchId: batch.id, branchId: batch.branchId, ...party(b.partyId), kind: b.kind, number: b.number, numberKey: numberKey(b.number), financialYear: financialYear(b.date, ctx.settings.fyStartMonth),
      date: b.date, dueDate: b.dueDate ?? undefined, amountMinor: b.amountMinor, balanceMinor: b.amountMinor, taxMinor: b.taxMinor ?? undefined, taxRate: b.taxRate ?? undefined, creditTaken: b.creditTaken ?? undefined,
    })),
  }).catch((e: unknown) => { throw isDuplicateKey(e) ? new AppError('CONFLICT', 'One of these old bills is booked already. Check again.') : e; });
  // A customer owes us (debit) for a bill; we owe a supplier (credit). An advance is the opposite of a bill.
  const debit = (b: NewBill) => (who === 'customer') === (b.kind === 'bill');
  for (let n = 0; n < bills.length; n += PER_ENTRY) {
    const part = bills.slice(n, n + PER_ENTRY);
    const sum = (d: boolean) => part.filter((b) => debit(b) === d).reduce((a, b) => a + b.amountMinor, 0);
    const lines: PostingLine[] = part.map((b) => ({
      account: who === 'customer' ? '1100' : '2000', [debit(b) ? 'debit' : 'credit']: b.amountMinor, party: { type: who, id: b.partyId }, note: `${b.kind === 'bill' ? 'Old bill' : 'Old advance'} ${b.number}`,
    }));
    await postJournal(ctx, {
      date: start.bookedAt, memo: batch.memo, source: { kind: 'opening', id: batch.id }, postingKey: `opening:${batch.id}:${n / PER_ENTRY}`, branchId: batch.branchId,
      lines: [...lines, { account: OPENING_EQUITY, credit: sum(true) }, { account: OPENING_EQUITY, debit: sum(false) }],
    });
  }
}

export const findBatchByKey = (idempotencyKey: string) => db().migrationBatch.findFirst({ where: { idempotencyKey } });

export interface BillByHand {
  party: Who; partyId: string; kind: 'bill' | 'advance'; number?: string; date?: string; dueDate?: string; amountMinor: number;
  taxMinor?: number; taxRate?: number; creditTaken?: boolean; branchId?: string; idempotencyKey?: string;
}
/** One old bill or advance, or one total named "Opening balance". */
export async function addBill(ctx: Ctx, input: BillByHand) {
  return inTransaction(async (tx) => {
    const start = await lockStart();
    const branchId = await branchFor(input.branchId);
    const party = input.party === 'customer'
      ? await tx.customer.findFirst({ where: { id: input.partyId, archivedAt: null }, select: { id: true, name: true } })
      : await tx.supplier.findFirst({ where: { id: input.partyId, archivedAt: null }, select: { id: true, name: true } });
    if (!party) throw notFound(input.party === 'customer' ? 'Customer' : 'Supplier');
    const date = input.date ? dayStart(input.date) : dayStart(businessDay(start.bookedAt));
    if (date >= start.startsAt) throw new AppError('VALIDATION_FAILED', `This date is not before your start date ${start.day}. Enter a bill from then on as a normal bill.`, { fields: { date: 'Must be before the start date' } });
    const dueDate = input.dueDate ? dayStart(input.dueDate) : null;
    if (dueDate && dueDate < date) throw new AppError('VALIDATION_FAILED', 'The bill cannot be due before its own date', { fields: { dueDate: 'Before the bill date' } });
    const number = input.number || (input.kind === 'bill' ? 'Opening balance' : 'Advance');
    const id = newId();
    const batch = await tx.migrationBatch.create({
      data: {
        id, kind: 'bill', fingerprint: `bill:${id}`, branchId, rowCount: 1, usedCount: 1, [input.kind === 'bill' ? 'billsMinor' : 'advancesMinor']: input.amountMinor, idempotencyKey: input.idempotencyKey, createdBy: ctx.userId, createdByName: ctx.userName,
        rows: { create: [{ lineNo: 1, result: 'used', ...(input.party === 'customer' ? { customerId: party.id } : { supplierId: party.id }) }] },
      },
    });
    await bookBills(ctx, input.party, start, { id, branchId, memo: `Opening balance of ${party.name}: ${number}` }, [{ ...input, partyId: party.id, number, date, dueDate }]);
    return { batch, name: party.name, number };
  });
}

/** Takes a file or entry back: opposite entries on the same date, its bills closed, its new customers and suppliers archived. */
export async function undoBatch(ctx: Ctx, id: string, reason: string) {
  return inTransaction(async (tx) => {
    await lockStart();
    const batch = await tx.migrationBatch.findUnique({ where: { id } });
    if (!batch) throw notFound('File');
    if (batch.state === 'undone') throw new AppError('INVALID_STATE', 'This is undone already');
    if (batch.kind === 'accounts' && (await tx.openingSetup.count({ where: { gstCreditConfirmedAt: { not: null } } }))) throw new AppError('INVALID_STATE', 'The GST credit in this list is confirmed. Take the confirmation back first.');
    // Locked first, so that no payment can settle one of them in between.
    await rawQuery(Prisma.sql`SELECT id FROM opening_bills WHERE "organizationId" = ${requireTenant().organizationId}::uuid AND "batchId" = ${id}::uuid ORDER BY id FOR UPDATE`);
    const used = await tx.openingBillSettlement.findMany({ where: { openingBill: { batchId: id } }, select: { receipt: { select: { number: true } }, payment: { select: { number: true } }, invoice: { select: { number: true } } }, orderBy: { id: 'asc' } });
    if (used.length) {
      const numbers = [...new Set(used.map((u) => (u.receipt ?? u.payment ?? u.invoice)!.number))];
      throw new AppError('INVALID_STATE', `Payments or bills already build on this: ${numbers.slice(0, 5).join(', ')}${numbers.length > 5 ? ` and ${numbers.length - 5} more` : ''}. Cancel them first.`, { numbers: numbers.slice(0, 50) });
    }
    const entries = await tx.journalEntry.findMany({ where: { sourceKind: 'opening', sourceId: id, reversedBy: null, kind: { not: 'reversal' } }, select: { id: true }, orderBy: { id: 'asc' } });
    for (const e of entries) await reverseJournal(ctx, e.id, `Opening balances taken back: ${reason}`, { sameDate: true });
    const undoneAt = new Date();
    await archiveNew(id);
    await tx.openingBill.updateMany({ where: { batchId: id }, data: { undoneAt } });
    const done = await tx.migrationBatch.updateMany({ where: { id, state: 'saved' }, data: { state: 'undone', undoneAt, undoneBy: ctx.userId, undoReason: reason } });
    if (done.count !== 1) throw new AppError('CONFLICT', 'This is undone already');
    return { batch: (await tx.migrationBatch.findUniqueOrThrow({ where: { id } })), entries: entries.length };
  });
}

/** People this file brought in, whom nobody has used since: archived, not deleted. Somebody with a bill, order or job of their own stays. */
async function archiveNew(batchId: string) {
  const made = await db().migrationRow.findMany({ where: { batchId, result: 'created' }, select: { customerId: true, supplierId: true } });
  const ids = (k: 'customerId' | 'supplierId') => [...new Set(made.flatMap((r) => (r[k] ? [r[k]] : [])))];
  const none = { none: {} };
  const elsewhere = { openingBills: { none: { undoneAt: null, batchId: { not: batchId } } } };
  const archivedAt = new Date();
  await db().customer.updateMany({
    where: {
      id: { in: ids('customerId') }, balanceMinor: 0, archivedAt: null, ...elsewhere, invoices: none, receipts: none, quotations: none, challans: none, salesOrders: none, hotelReservations: none, vehicles: none, shipmentsSent: none, shipmentsReceived: none, shipmentsBilled: none,
      patients: none, salonPackages: none, salonMemberships: none, restaurantOrders: none, alterations: none, jobCards: none, appointments: none, onlineOrders: none, eduStudents: none, eduEnrolments: none, reLeads: none, reBookings: none, projects: none,
      dealerBranches: none, listAssignments: none, salonClientProfile: { is: null },
    }, data: { archivedAt },
  });
  await db().supplier.updateMany({
    where: { id: { in: ids('supplierId') }, balanceMinor: 0, archivedAt: null, ...elsewhere, purchaseOrders: none, purchaseReceipts: none, payments: none, fixedAssets: none, contracts: none, raBills: none, labourSheets: none, claims: none, batches: none },
    data: { archivedAt },
  });
}

type Batch = Prisma.MigrationBatchGetPayload<object>;
export const batchOut = ({ organizationId: _o, idempotencyKey: _k, createdBy: _c, undoneBy: _u, fingerprint: _f, ...b }: Omit<Batch, 'billsMinor' | 'advancesMinor'> & { billsMinor: number | bigint; advancesMinor: number | bigint }) => ({ ...b, billsMinor: Number(b.billsMinor), advancesMinor: Number(b.advancesMinor) });

/** Where the business stands: the page "Moving in" and the phone app start from this. */
export async function openingState(ctx: Ctx) {
  const s = await db().openingSetup.findFirst();
  const [org, saved, bills] = await Promise.all([
    db().organization.findFirst({ select: { name: true, gstin: true } }),
    db().migrationBatch.groupBy({ by: ['kind'], where: { state: 'saved' }, _count: { _all: true }, _sum: { createdCount: true, billsMinor: true, advancesMinor: true } }),
    rawQuery<{ who: Who; kind: string; count: bigint; amount: bigint; open: bigint }>(Prisma.sql`
      SELECT CASE WHEN "customerId" IS NULL THEN 'supplier' ELSE 'customer' END AS who, kind::text AS kind, COUNT(*) AS count, SUM("amountMinor") AS amount, SUM("balanceMinor") AS open
      FROM opening_bills WHERE "organizationId" = ${requireTenant().organizationId}::uuid AND "undoneAt" IS NULL GROUP BY 1, 2`),
  ]);
  const sum = (who: Who, kind: string) => { const r = bills.find((b) => b.who === who && b.kind === kind); return { count: Number(r?.count ?? 0), amountMinor: Number(r?.amount ?? 0), openMinor: Number(r?.open ?? 0) }; };
  const start = s && startOf(s);
  // Our own bills from before the start may be in the old program as well.
  const own = start ? await db().salesInvoice.count({ where: { date: { lt: start.startsAt }, status: { not: 'void' } } }) : 0;
  const stock = start && (await db().stockAdjustment.aggregate({ where: { reason: 'opening', date: { lte: start.bookedAt } }, _sum: { valueMinor: true } }));
  return {
    business: { name: org?.name ?? '', gstin: org?.gstin ?? null },
    status: s?.status ?? 'not_started', startDate: start?.day ?? null, bookedOn: start ? businessDay(start.bookedAt) : null,
    finishedAt: s?.finishedAt ?? null, differenceReason: s?.differenceReason ?? null, reopenedAt: s?.reopenedAt ?? null, reopenReason: s?.reopenReason ?? null,
    saved: saved.map((b) => ({ kind: b.kind, count: b._count._all })),
    customers: { bills: sum('customer', 'bill'), advances: sum('customer', 'advance') },
    suppliers: { bills: sum('supplier', 'bill'), advances: sum('supplier', 'advance') },
    /** What the page explains in words. */
    hints: { insideMonth: Boolean(start && !start.day.endsWith('-01')), insideYear: Boolean(start && !(start.startsAt.getDate() === 1 && start.startsAt.getMonth() + 1 === ctx.settings.fyStartMonth)), ownBillsBefore: own },
    stockMinor: Number(stock?._sum.valueMinor ?? 0),
  };
}
