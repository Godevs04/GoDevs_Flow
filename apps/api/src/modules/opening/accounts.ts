/**
 * The other balances from before the start: cash, bank, loans, equipment, GST. One list for the whole business; saving it again
 * replaces the one before. What customers and suppliers owe and the stock never come from here, only from their lists.
 */
import { createHash } from 'node:crypto';
import { db, inTransaction, Prisma, rawQuery } from '../../db/client';
import type { Ctx } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { anyGstCredit, anyRegistration, noCreditReason } from '../../lib/gst';
import { newId } from '../../lib/ids';
import { requireTenant } from '../../lib/tenant-context';
import { ensureChartOfAccounts, postJournal, type PostingLine, reverseJournal } from '../accounting/ledger.service';
import { branchFor, lockStart, OPENING_EQUITY, undoBatch } from './opening.service';

/** Credit that only the old program knows. It is not in the credit accounts, and nothing claims it. */
const GST_BEFORE = { name: 'GST credit from before (not checked)', type: 'asset' as const, subtype: 'gst_before' };
export const HEADS = ['cgst', 'sgst', 'igst', 'cess'] as const;
export type Heads = Record<(typeof HEADS)[number], number>;
const CREDIT_ACCOUNT: Record<(typeof HEADS)[number], string> = { cgst: '1301', sgst: '1302', igst: '1303', cess: '1304' };
const total = (h: Heads) => HEADS.reduce((a, k) => a + h[k], 0);

interface Kind { code: string; type: string; subtype: string | null }
/** Why this account has no opening balance here, in words for the user. */
export function whyNot(a: Kind): string | null {
  if (a.subtype === 'receivable') return 'What customers owe comes from the customer list';
  if (a.subtype === 'payable') return 'What you owe suppliers comes from the supplier list';
  if (['inventory', 'wip'].includes(a.subtype ?? '')) return 'Stock comes from the item list or an opening stock entry';
  if (a.code === '2200') return 'Enter store credit as an advance of the customer';
  if (a.type === 'equity') return 'What the business is worth is worked out from the other balances';
  if (a.type !== 'asset' && a.type !== 'liability') return 'Income and expenses from before the start stay in the old program';
  if (a.subtype === 'gst_before' || (a.type === 'asset' && a.subtype === 'tax')) return 'Enter old GST credit in its own field';
  return null;
}
/** The side the account usually stands on. */
export const usualSide = (a: Kind): 'debit' | 'credit' => (a.type === 'asset' && a.subtype !== 'accumulated_depreciation' ? 'debit' : 'credit');

interface Kept { code: string; amountMinor: number; heads?: Heads }
export const accountsBatch = () => db().migrationBatch.findFirst({ where: { kind: 'accounts', state: 'saved' } });
const kept = (b: { accounts: Prisma.JsonValue } | null) => (b?.accounts ?? []) as unknown as Kept[];
export const creditOf = (b: { accounts: Prisma.JsonValue } | null) => kept(b).find((k) => k.heads)?.heads ?? null;

/** Every account that can have a balance here, with what was entered. */
export async function openingAccounts() {
  await ensureChartOfAccounts();
  const [accounts, batch, registered, setup] = await Promise.all([db().account.findMany({ where: { archivedAt: null }, orderBy: { code: 'asc' } }), accountsBatch(), anyGstCredit(), db().openingSetup.findFirst()]);
  const amount = new Map(kept(batch).map((k) => [k.code, k.amountMinor]));
  return {
    batchId: batch?.id ?? null,
    items: accounts.filter((a) => !whyNot(a)).map((a) => ({ code: a.code, name: a.name, side: usualSide(a), amountMinor: amount.get(a.code) ?? null })),
    gstCredit: { allowed: registered, entered: creditOf(batch), confirmedAt: setup?.gstCreditConfirmedAt ?? null, checkedOn: setup?.gstCreditCheckedOn?.toISOString().slice(0, 10) ?? null },
  };
}

export interface AccountsInput {
  /** Positive on the usual side of the account, minus on the other one (an overdrawn bank). A new account by its name. */
  accounts: { code?: string; name?: string; side?: 'own' | 'owe'; amountMinor: number }[];
  gstCredit?: Heads; branchId?: string; idempotencyKey?: string;
}

/** A free code in the range where such accounts usually are. */
async function addAccount(name: string, side: 'own' | 'owe') {
  const type = side === 'own' ? 'asset' : 'liability';
  const same = await db().account.findFirst({ where: { name: { equals: name, mode: 'insensitive' }, archivedAt: null } });
  if (same) {
    if (same.type !== type) throw new AppError('VALIDATION_FAILED', `There is an account "${same.name}" already, of another kind. Use another name`);
    return same;
  }
  return db().account.create({ data: { code: await freeCode(side === 'own' ? 1600 : 2500), name, type } });
}
async function freeCode(from: number) {
  const used = new Set((await db().account.findMany({ where: { code: { gte: String(from), lt: String(from + 400) } }, select: { code: true } })).map((a) => a.code));
  for (let n = from; n < from + 400; n++) if (!used.has(String(n))) return String(n);
  throw new AppError('INVALID_STATE', 'There is no free account number left in this range');
}

const same = (a: readonly Kept[], b: readonly Kept[]) => { const key = (k: readonly Kept[]) => JSON.stringify(k.map((x) => [x.code, x.amountMinor, x.heads ? HEADS.map((h) => x.heads![h]) : 0]).sort()); return key(a) === key(b); };

/** Books the list, after taking back the one before. An empty list only takes back. */
export async function saveAccounts(ctx: Ctx, input: AccountsInput) {
  return inTransaction(async (tx) => {
    const start = await lockStart();
    await ensureChartOfAccounts();
    const branchId = await branchFor(input.branchId);
    const rows: (Kept & { side: 'debit' | 'credit'; name: string })[] = [];
    for (const [i, l] of input.accounts.entries()) {
      if (!l.amountMinor) continue;
      const a = l.code ? await tx.account.findFirst({ where: { code: l.code, archivedAt: null } }) : await addAccount(l.name!, l.side!);
      if (!a) throw notFound(`Account ${l.code}`);
      const no = whyNot(a);
      if (no) throw new AppError('VALIDATION_FAILED', `${a.name}: ${no}`, { fields: { [`accounts.${i}`]: no } });
      if (rows.some((r) => r.code === a.code)) throw new AppError('VALIDATION_FAILED', `${a.name} is in the list twice`, { fields: { [`accounts.${i}`]: 'Twice' } });
      if (a.subtype === 'cash' && l.amountMinor < 0) throw new AppError('VALIDATION_FAILED', 'Cash in hand cannot be less than nothing. Count it again', { fields: { [`accounts.${i}`]: 'Less than nothing' } });
      rows.push({ code: a.code, amountMinor: l.amountMinor, side: usualSide(a), name: a.name });
    }
    const credit = input.gstCredit && total(input.gstCredit) ? input.gstCredit : undefined;
    if (credit) {
      if (!(await anyGstCredit())) throw new AppError('VALIDATION_FAILED', `${noCreditReason(await anyRegistration())} The GST it paid is part of what the goods cost.`, { fields: { gstCredit: 'No GST credit' } });
      const a = (await tx.account.findFirst({ where: { subtype: GST_BEFORE.subtype, archivedAt: null } })) ?? (await tx.account.create({ data: { ...GST_BEFORE, code: await freeCode(1305), system: true } }));
      rows.push({ code: a.code, amountMinor: total(credit), side: 'debit', name: a.name, heads: credit });
    }
    const before = await accountsBatch();
    if (before && same(kept(before), rows)) return { batch: before, changed: false };
    if (before) await undoBatch(ctx, before.id, 'Replaced by a new list');
    if (!rows.length) return { batch: null, changed: Boolean(before) };
    const id = newId();
    const batch = await tx.migrationBatch.create({
      data: {
        // One saved list at a time: the database refuses a second one.
        id, kind: 'accounts', fingerprint: createHash('sha256').update('opening accounts').digest('hex'), branchId, rowCount: rows.length, usedCount: rows.length,
        accounts: rows.map(({ code, amountMinor, heads }) => ({ code, amountMinor, ...(heads ? { heads } : {}) })), idempotencyKey: input.idempotencyKey, createdBy: ctx.userId, createdByName: ctx.userName,
      },
    });
    const lines: PostingLine[] = rows.map((r) => ({ account: r.code, [r.side]: r.amountMinor, note: 'Balance from before the start' }));
    const net = rows.reduce((a, r) => a + (r.side === 'debit' ? r.amountMinor : -r.amountMinor), 0);
    await postJournal(ctx, { date: start.bookedAt, memo: 'Opening balances of accounts', source: { kind: 'opening', id }, postingKey: `opening:${id}:0`, branchId, lines: [...lines, { account: OPENING_EQUITY, credit: net }] });
    return { batch, changed: true };
  });
}

const creditEntry = (setupId: string) => db().journalEntry.findFirst({ where: { sourceKind: 'opening_gst', sourceId: setupId, reversedBy: null, kind: { not: 'reversal' } }, select: { id: true } });

/**
 * Somebody compared the old credit with the portal's credit ledger. Only then it moves to the credit accounts. The amounts must be
 * those of the portal, so a different one is corrected in the list first. The GST summary shows only purchases booked here.
 */
export async function confirmCredit(ctx: Ctx, checkedOn: string) {
  return inTransaction(async (tx) => {
    const start = await lockStart({ finished: true });
    const setup = await tx.openingSetup.findUniqueOrThrow({ where: { id: start.id } });
    const batch = await accountsBatch();
    const heads = creditOf(batch);
    if (!heads) throw new AppError('INVALID_STATE', 'No GST credit from before the start is entered');
    if (setup.gstCreditConfirmedAt) throw new AppError('INVALID_STATE', 'This GST credit is confirmed already');
    if (!(await anyGstCredit())) throw new AppError('INVALID_STATE', 'The business may not claim GST any more, so it cannot use this credit');
    const from = kept(batch).find((k) => k.heads)!.code;
    await postJournal(ctx, {
      memo: `GST credit from before the start, compared with the portal on ${checkedOn}`, source: { kind: 'opening_gst', id: start.id }, branchId: batch!.branchId,
      lines: [...HEADS.map((h) => ({ account: CREDIT_ACCOUNT[h], debit: heads[h] })), { account: from, credit: total(heads) }],
    });
    await tx.openingSetup.update({ where: { id: start.id }, data: { gstCreditCheckedOn: new Date(`${checkedOn}T00:00:00Z`), gstCreditConfirmedAt: new Date(), gstCreditConfirmedBy: ctx.userId } });
    return { totalMinor: total(heads) };
  });
}

export async function unconfirmCredit(ctx: Ctx, reason: string) {
  return inTransaction(async (tx) => {
    const start = await lockStart({ finished: true });
    const entry = await creditEntry(start.id);
    if (!entry) throw new AppError('INVALID_STATE', 'This GST credit is not confirmed');
    await reverseJournal(ctx, entry.id, `GST credit from before is not confirmed any more: ${reason}`);
    await tx.openingSetup.update({ where: { id: start.id }, data: { gstCreditCheckedOn: null, gstCreditConfirmedAt: null, gstCreditConfirmedBy: null } });
  });
}

/** Balance of each account on the evening before the start, debit positive. */
export async function balancesAt(at: Date) {
  const rows = await rawQuery<{ code: string; net: bigint }>(Prisma.sql`
    SELECT l."accountCode" AS code, SUM(l."debitMinor" - l."creditMinor") AS net
    FROM journal_lines l JOIN journal_entries e ON e.id = l."entryId" AND e."organizationId" = l."organizationId"
    WHERE l."organizationId" = ${requireTenant().organizationId}::uuid AND e.date <= ${at} GROUP BY 1`);
  return new Map(rows.map((r) => [r.code, Number(r.net)]));
}
