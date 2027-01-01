import { db, inTransaction, Prisma, rawExecute } from '../../db/client';
import { requireTenant } from '../../lib/tenant-context';
import { AppError } from '../../lib/errors';
import { nextNumber } from '../../lib/sequence';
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
  { code: '1300', name: 'GST on expenses (not claimed)', type: 'asset', subtype: 'tax' },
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

/** Creates any missing default accounts (idempotent; concurrent callers are fine). */
export async function ensureChartOfAccounts(_session?: unknown) {
  const existing = await db().account.count({ where: { code: { in: DEFAULT_ACCOUNTS.map((a) => a.code) } } });
  if (existing >= DEFAULT_ACCOUNTS.length) return;
  await db().account.createMany({ data: DEFAULT_ACCOUNTS.map((a) => ({ ...a, system: true })), skipDuplicates: true });
}

/** The first account number that is free, from `from` on. */
export async function freeCode(from: number) {
  const used = new Set((await db().account.findMany({ where: { code: { gte: String(from), lt: String(from + 400) } }, select: { code: true } })).map((a) => a.code));
  for (let n = from; n < from + 400; n++) if (!used.has(String(n))) return String(n);
  throw new AppError('INVALID_STATE', 'There is no free account number left in this range');
}

export interface PostingLine {
  account: string; // account code
  debit?: number;
  credit?: number;
  party?: { type: 'customer' | 'supplier' | 'employee'; id: string };
  note?: string;
}

/** Lines of a journal entry, in posting order. */
export const JOURNAL_INCLUDE = { lines: { orderBy: { lineNo: 'asc' as const } } };

type JournalRow = { sourceKind: string | null; sourceId: string | null; sourceNumber: string | null; lines?: { id: string; organizationId: string; entryId: string; lineNo: number; partyType: string | null; partyId: string | null; note: string | null }[] };

/** A journal entry in the API shape: `source: { kind, id, number }` and `lines` without bookkeeping columns. */
export function journalOut<T extends JournalRow>(je: T) {
  const { sourceKind, sourceId, sourceNumber, lines, ...rest } = je;
  return {
    ...rest,
    source: sourceKind ? { kind: sourceKind, id: sourceId ?? undefined, number: sourceNumber ?? undefined } : null,
    ...(lines
      ? {
          lines: lines.map(({ id: _i, organizationId: _o, entryId: _e, lineNo: _n, partyType, partyId, note, ...l }) => ({
            ...l, partyType: partyType ?? undefined, partyId: partyId ?? undefined, note: note ?? undefined,
          })) as (Omit<NonNullable<T['lines']>[number], 'id' | 'organizationId' | 'entryId' | 'lineNo' | 'partyType' | 'partyId' | 'note'> & { partyType?: string; partyId?: string; note?: string })[],
        }
      : {}),
  };
}

/**
 * Posts a balanced journal entry. Zero lines are dropped, same-account lines are kept separate for
 * readability. Party lines on receivable/payable accounts also move the party's running balance.
 * `postingKey` makes a posting idempotent: posting the same source event twice is refused.
 * The database checks the balance again at commit (deferred constraint trigger on journal_lines).
 */
export async function postJournal(ctx: Ctx, entry: {
  date?: Date; memo: string; source?: { kind: string; id?: string; number?: string }; postingKey?: string;
  branchId?: string | null; lines: PostingLine[]; kind?: 'auto' | 'manual' | 'reversal'; reversalOf?: string;
  /** Only the year-end close may post into a locked period. */
  allowLocked?: boolean;
}) {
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
  return inTransaction(async (tx) => {
    if (!entry.allowLocked) await assertPeriodOpen(date);

    await ensureChartOfAccounts();
    const codes = [...new Set(lines.map((l) => l.account))];
    const accounts = await tx.account.findMany({ where: { code: { in: codes } } });
    const byCode = new Map(accounts.map((a) => [a.code, a]));
    for (const c of codes) if (!byCode.has(c)) throw new AppError('INVALID_STATE', `Account ${c} does not exist`);

    const number = await nextNumber('JV', { date, fyStartMonth: ctx.settings.fyStartMonth, pad: 6 });
    const je = await tx.journalEntry.create({
      data: {
        number, date, kind: entry.kind ?? 'auto', sourceKind: entry.source?.kind, sourceId: entry.source?.id, sourceNumber: entry.source?.number,
        postingKey: entry.postingKey, memo: entry.memo, branchId: entry.branchId ?? undefined, reversalOf: entry.reversalOf, createdBy: ctx.userId, totalMinor: dr,
        lines: {
          create: lines.map((l, i) => {
            const a = byCode.get(l.account)!;
            return { lineNo: i + 1, accountId: a.id, accountCode: a.code, accountName: a.name, debitMinor: l.debit, creditMinor: l.credit, partyType: l.party?.type, partyId: l.party?.id, note: l.note };
          }),
        },
      },
      include: JOURNAL_INCLUDE,
    });

    const moves = { customers: new Map<string, number>(), suppliers: new Map<string, number>() };
    for (const l of lines) {
      if (!l.party) continue;
      const sub = byCode.get(l.account)!.subtype;
      const [to, by] = l.party.type === 'customer' && sub === 'receivable' ? [moves.customers, l.debit - l.credit] : l.party.type === 'supplier' && sub === 'payable' ? [moves.suppliers, l.credit - l.debit] : [null, 0];
      to?.set(l.party.id, (to.get(l.party.id) ?? 0) + by);
    }
    for (const [table, by] of Object.entries(moves)) await moveBalances(table as keyof typeof moves, by);
    return journalOut(je);
  });
}

/** What each customer or supplier owes, moved by an entry: one statement however many there are, always in the same order. */
async function moveBalances(table: 'customers' | 'suppliers', by: Map<string, number>) {
  const rows = [...by].filter(([, n]) => n !== 0).sort(([a], [b]) => (a < b ? -1 : 1));
  if (!rows.length) return;
  await rawExecute(Prisma.sql`
    UPDATE ${Prisma.raw(table)} p SET "balanceMinor" = p."balanceMinor" + m.n, "updatedAt" = now()
    FROM unnest(${rows.map(([id]) => id)}::uuid[], ${rows.map(([, n]) => String(n))}::bigint[]) AS m(id, n)
    WHERE p."organizationId" = ${requireTenant().organizationId}::uuid AND p.id = m.id`);
}

/** Refuses a posting dated on or before the books lock date. */
export async function assertPeriodOpen(date: Date, _session?: unknown) {
  const lock = await db().booksLock.findFirst({ select: { lockedThrough: true } });
  if (lock?.lockedThrough && date <= lock.lockedThrough) {
    const through = lock.lockedThrough.toISOString().slice(0, 10);
    throw new AppError('INVALID_STATE', `The books are locked up to ${through}. Date this entry after the lock, or ask an accountant to reopen the period.`, { lockedThrough: through });
  }
}

/** Reverses a posted entry with a mirror entry; the original is never edited except to link the reversal. */
export async function reverseJournal(ctx: Ctx, journalId: string, memo: string, o: { /** Only for opening balances: on the day of the first entry, not today. */ sameDate?: boolean } = {}) {
  return inTransaction(async (tx) => {
    const je = await tx.journalEntry.findUnique({ where: { id: journalId }, include: JOURNAL_INCLUDE });
    if (!je) throw new AppError('NOT_FOUND', 'Journal entry not found');
    if (je.reversedBy) throw new AppError('INVALID_STATE', 'This entry has already been reversed');
    const rev = await postJournal(ctx, {
      memo, kind: 'reversal', reversalOf: je.id, ...(o.sameDate ? { date: je.date } : {}), source: je.sourceKind ? { kind: je.sourceKind, id: je.sourceId ?? undefined, number: je.sourceNumber ?? undefined } : undefined,
      branchId: je.branchId,
      lines: je.lines.map((l) => ({ account: l.accountCode, debit: l.creditMinor, credit: l.debitMinor, party: l.partyType && l.partyId ? { type: l.partyType, id: l.partyId } : undefined })),
    });
    // Conditional link: two concurrent reversals cannot both succeed (unique reversedBy backs this up).
    const linked = await tx.journalEntry.updateMany({ where: { id: je.id, reversedBy: null }, data: { reversedBy: rev!.id } });
    if (linked.count !== 1) throw new AppError('INVALID_STATE', 'This entry has already been reversed');
    return rev;
  });
}

/** Reverses every live automatic posting of a source document (used by void flows). */
export async function reverseSource(ctx: Ctx, sourceId: string, memo: string) {
  const entries = await db().journalEntry.findMany({ where: { sourceId, reversedBy: null, kind: { not: 'reversal' } }, select: { id: true }, orderBy: { date: 'asc' } });
  for (const e of entries) await reverseJournal(ctx, e.id, memo);
}
