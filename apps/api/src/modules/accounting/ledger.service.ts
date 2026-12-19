import type { ClientSession, Types } from 'mongoose';
import { AppError } from '../../lib/errors';
import { nextNumber } from '../../lib/sequence';
import { Account, Customer, JournalEntry, Supplier } from '../../models/business';
import { BooksLock } from '../../models/finance';
import type { Ctx } from '../../lib/context';

/** Default chart of accounts. Codes are referenced by posting rules; names can be renamed by the tenant. */
export const DEFAULT_ACCOUNTS: { code: string; name: string; type: 'asset' | 'liability' | 'equity' | 'income' | 'expense'; subtype?: string }[] = [
  { code: '1000', name: 'Cash in hand', type: 'asset', subtype: 'cash' },
  { code: '1010', name: 'Bank account', type: 'asset', subtype: 'bank' },
  { code: '1020', name: 'UPI & card settlements', type: 'asset', subtype: 'bank' },
  { code: '1100', name: 'Accounts receivable', type: 'asset', subtype: 'receivable' },
  { code: '1200', name: 'Inventory', type: 'asset', subtype: 'inventory' },
  { code: '1150', name: 'Employee advances', type: 'asset' },
  { code: '1210', name: 'Work in progress', type: 'asset', subtype: 'wip' },
  { code: '1300', name: 'GST input credit (expenses)', type: 'asset', subtype: 'tax' },
  { code: '1301', name: 'Input CGST', type: 'asset', subtype: 'tax' },
  { code: '1302', name: 'Input SGST', type: 'asset', subtype: 'tax' },
  { code: '1303', name: 'Input IGST', type: 'asset', subtype: 'tax' },
  { code: '1304', name: 'Input cess', type: 'asset', subtype: 'tax' },
  { code: '1500', name: 'Furniture & equipment', type: 'asset', subtype: 'fixed' },
  { code: '1590', name: 'Accumulated depreciation', type: 'asset', subtype: 'accumulated_depreciation' },
  { code: '2000', name: 'Accounts payable', type: 'liability', subtype: 'payable' },
  { code: '2100', name: 'Output CGST', type: 'liability', subtype: 'tax' },
  { code: '2101', name: 'Output SGST', type: 'liability', subtype: 'tax' },
  { code: '2102', name: 'Output IGST', type: 'liability', subtype: 'tax' },
  { code: '2103', name: 'Output cess', type: 'liability', subtype: 'tax' },
  { code: '2200', name: 'Customer store credit', type: 'liability' },
  { code: '2300', name: 'Salaries payable', type: 'liability', subtype: 'payroll' },
  { code: '2310', name: 'Provident fund payable', type: 'liability', subtype: 'payroll' },
  { code: '2320', name: 'ESI payable', type: 'liability', subtype: 'payroll' },
  { code: '2330', name: 'Professional tax payable', type: 'liability', subtype: 'payroll' },
  { code: '2340', name: 'TDS payable', type: 'liability', subtype: 'payroll' },
  { code: '3000', name: "Owner's capital", type: 'equity' },
  { code: '3100', name: 'Retained earnings', type: 'equity' },
  { code: '3200', name: 'Opening balance equity', type: 'equity' },
  { code: '4000', name: 'Sales', type: 'income', subtype: 'sales' },
  { code: '4100', name: 'Service income', type: 'income', subtype: 'sales' },
  { code: '4900', name: 'Other income', type: 'income' },
  { code: '4910', name: 'Gain on disposal of assets', type: 'income' },
  { code: '4920', name: 'Interest received', type: 'income' },
  { code: '5000', name: 'Cost of goods sold', type: 'expense', subtype: 'cogs' },
  { code: '5200', name: 'Stock adjustments & shrinkage', type: 'expense', subtype: 'cogs' },
  { code: '5300', name: 'Production wastage', type: 'expense', subtype: 'cogs' },
  { code: '6000', name: 'Salaries & wages', type: 'expense', subtype: 'payroll' },
  { code: '6010', name: 'Employer PF contribution', type: 'expense', subtype: 'payroll' },
  { code: '6020', name: 'Employer ESI contribution', type: 'expense', subtype: 'payroll' },
  { code: '6100', name: 'Rent', type: 'expense' },
  { code: '6200', name: 'Electricity & utilities', type: 'expense' },
  { code: '6300', name: 'Transport & freight', type: 'expense' },
  { code: '6400', name: 'Rounding off', type: 'expense' },
  { code: '6500', name: 'General expenses', type: 'expense' },
  { code: '6600', name: 'Loyalty redemptions', type: 'expense' },
  { code: '6700', name: 'Repairs & maintenance', type: 'expense' },
  { code: '6800', name: 'Marketing', type: 'expense' },
  { code: '6900', name: 'Bank charges', type: 'expense' },
  { code: '6950', name: 'Depreciation', type: 'expense', subtype: 'depreciation' },
  { code: '6960', name: 'Loss on disposal of assets', type: 'expense' },
];

/** Payment method → settlement account. */
export const METHOD_ACCOUNT: Record<string, string> = { cash: '1000', bank: '1010', upi: '1020', card: '1020', other: '1020', credit_note: '2200', loyalty: '6600' };

export async function ensureChartOfAccounts(session?: ClientSession) {
  const existing = new Set((await Account.find({}, { code: 1 }, { session }).lean()).map((a) => a.code));
  const missing = DEFAULT_ACCOUNTS.filter((a) => !existing.has(a.code));
  if (missing.length) await Account.insertMany(missing.map((a) => ({ ...a, system: true })), { session, ordered: false }).catch((e) => {
    if ((e as { code?: number }).code !== 11000) throw e;
  });
}

export interface PostingLine {
  account: string; // account code
  debit?: number;
  credit?: number;
  party?: { type: 'customer' | 'supplier' | 'employee'; id: Types.ObjectId };
  note?: string;
}

/**
 * Posts a balanced journal entry. Zero lines are dropped, same-account lines are kept separate for
 * readability. Party lines on receivable/payable accounts also move the party's running balance.
 * `postingKey` makes a posting idempotent: posting the same source event twice is refused.
 */
export async function postJournal(ctx: Ctx, entry: {
  date?: Date; memo: string; source?: { kind: string; id?: Types.ObjectId; number?: string }; postingKey?: string;
  branchId?: Types.ObjectId; lines: PostingLine[]; kind?: 'auto' | 'manual' | 'reversal'; reversalOf?: Types.ObjectId;
  /** Only the year-end close may post into a locked period. */
  allowLocked?: boolean;
}) {
  const { session } = ctx;
  const lines = entry.lines
    .map((l) => ({ ...l, debit: Math.round(l.debit ?? 0), credit: Math.round(l.credit ?? 0) }))
    .map((l) => (l.debit < 0 ? { ...l, debit: 0, credit: l.credit - l.debit } : l.credit < 0 ? { ...l, credit: 0, debit: l.debit - l.credit } : l))
    .filter((l) => l.debit !== 0 || l.credit !== 0);
  if (!lines.length) return null;
  const dr = lines.reduce((a, l) => a + l.debit, 0);
  const cr = lines.reduce((a, l) => a + l.credit, 0);
  if (dr !== cr) throw new AppError('INVALID_STATE', `Journal does not balance (debit ${dr}, credit ${cr})`, { memo: entry.memo });
  for (const l of lines) if (!Number.isSafeInteger(l.debit) || !Number.isSafeInteger(l.credit)) throw new AppError('INVALID_STATE', 'Journal amounts must be whole minor units');

  const date = entry.date ?? new Date();
  if (!entry.allowLocked) await assertPeriodOpen(date, session);

  await ensureChartOfAccounts(session);
  const codes = [...new Set(lines.map((l) => l.account))];
  const accounts = await Account.find({ code: { $in: codes } }, null, { session }).lean();
  const byCode = new Map(accounts.map((a) => [a.code, a]));
  for (const c of codes) if (!byCode.has(c)) throw new AppError('INVALID_STATE', `Account ${c} does not exist`);

  const number = await nextNumber(session, 'JV', { date, fyStartMonth: ctx.settings.fyStartMonth, pad: 6 });
  const [je] = await JournalEntry.create([{
    number, date, kind: entry.kind ?? 'auto', source: entry.source, postingKey: entry.postingKey, memo: entry.memo, branchId: entry.branchId,
    reversalOf: entry.reversalOf, createdBy: ctx.userId, totalMinor: dr,
    lines: lines.map((l) => {
      const a = byCode.get(l.account)!;
      return { accountId: a._id, accountCode: a.code, accountName: a.name, debitMinor: l.debit, creditMinor: l.credit, partyType: l.party?.type, partyId: l.party?.id, note: l.note };
    }),
  }], { session });

  for (const l of lines) {
    if (!l.party) continue;
    const sub = byCode.get(l.account)!.subtype;
    if (l.party.type === 'customer' && sub === 'receivable') await Customer.updateOne({ _id: l.party.id }, { $inc: { balanceMinor: l.debit - l.credit } }, { session });
    if (l.party.type === 'supplier' && sub === 'payable') await Supplier.updateOne({ _id: l.party.id }, { $inc: { balanceMinor: l.credit - l.debit } }, { session });
  }
  return je!;
}

/** Refuses a posting dated on or before the books lock date. */
export async function assertPeriodOpen(date: Date, session?: ClientSession | null) {
  const lock = await BooksLock.findOne({}, { lockedThrough: 1 }, { session }).lean();
  if (lock?.lockedThrough && date <= lock.lockedThrough) {
    const through = lock.lockedThrough.toISOString().slice(0, 10);
    throw new AppError('INVALID_STATE', `The books are locked up to ${through}. Date this entry after the lock, or ask an accountant to reopen the period.`, { lockedThrough: through });
  }
}

/** Reverses a posted entry with a mirror entry; the original is never edited except to link the reversal. */
export async function reverseJournal(ctx: Ctx, journalId: Types.ObjectId, memo: string) {
  const je = await JournalEntry.findById(journalId, null, { session: ctx.session }).lean();
  if (!je) throw new AppError('NOT_FOUND', 'Journal entry not found');
  if (je.reversedBy) throw new AppError('INVALID_STATE', 'This entry has already been reversed');
  const rev = await postJournal(ctx, {
    memo, kind: 'reversal', reversalOf: je._id, source: je.source?.kind ? { kind: je.source.kind, id: je.source.id ?? undefined, number: je.source.number ?? undefined } : undefined,
    branchId: (je.branchId as Types.ObjectId | null) ?? undefined,
    lines: je.lines.map((l) => ({ account: l.accountCode!, debit: l.creditMinor ?? 0, credit: l.debitMinor ?? 0, party: l.partyType && l.partyId ? { type: l.partyType, id: l.partyId } : undefined })),
  });
  const linked = await JournalEntry.updateOne({ _id: je._id, reversedBy: null }, { $set: { reversedBy: rev!._id } }, { session: ctx.session });
  if (linked.modifiedCount !== 1) throw new AppError('INVALID_STATE', 'This entry has already been reversed');
  return rev;
}

/** Reverses every live automatic posting of a source document (used by void flows). */
export async function reverseSource(ctx: Ctx, sourceId: Types.ObjectId, memo: string) {
  const entries = await JournalEntry.find({ 'source.id': sourceId, reversedBy: null, kind: { $ne: 'reversal' } }, { _id: 1 }, { session: ctx.session }).lean();
  for (const e of entries) await reverseJournal(ctx, e._id, memo);
}
