/**
 * GST on purchases as credit in states (docs/product/GST_CREDIT_STATES_SCOPE.md). A new purchase puts its GST aside as waiting. It lowers
 * the tax to pay only once a person claims it. Each step moves the amounts of one `gst_credits` row, adds a `gst_credit_entries` row and
 * books a journal, all in one transaction; the database refuses sums that do not add up.
 *
 * A purchase without a row is older than this rule, or its GST is part of the cost. Old ones stay as they were booked.
 */
import { addTax, claimUntil, indiaDay, lessTax, smallerTax, TAX_HEADS, taxTotal, unpaidShare, unpaidTooLongFrom, type TaxAmounts } from '@godevsflow/shared/billing';
import { db, inTransaction, Prisma, rawQuery } from '../../db/client';
import type { GstCreditStep } from '../../generated/prisma/client';
import type { Ctx } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { registrationOn } from '../../lib/gst';
import { requireTenant } from '../../lib/tenant-context';
import { matchCredits, matchForClaim, taxOf, type Match } from './gst-statement.service';
import { freeCode, postJournal, type PostingLine } from './ledger.service';

/** Found by their kind, not by a number: a shop may have used 1305 for something of its own. */
const ACCOUNTS = {
  waiting: { subtype: 'gst_waiting', name: 'GST on purchases, waiting', type: 'asset', from: 1305 },
  givenBack: { subtype: 'gst_given_back', name: 'GST given back, can return', type: 'asset', from: 1305 },
  lost: { subtype: 'gst_lost', name: 'GST that cannot be claimed', type: 'expense', from: 6970 },
} as const;
async function accountOf(kind: keyof typeof ACCOUNTS): Promise<string> {
  const { from, ...a } = ACCOUNTS[kind];
  const find = () => db().account.findFirst({ where: { subtype: a.subtype }, select: { code: true } });
  const there = await find();
  if (there) return there.code;
  // Two first purchases at the same moment: the second waits here and then finds the account.
  await rawQuery(Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`gst-accounts:${requireTenant().organizationId}`}, 0))::text AS locked`);
  return ((await find()) ?? (await db().account.create({ data: { ...a, code: await freeCode(from), system: true } }))).code;
}
const CLAIMED = { cgst: '1301', sgst: '1302', igst: '1303', cess: '1304' } as const;
const claimedLines = (side: 'debit' | 'credit', t: TaxAmounts): PostingLine[] => TAX_HEADS.map((h) => ({ account: CLAIMED[h], [side]: t[h] }));

// ---------------------------------------------------------------- rows

type Part = 'bill' | 'waiting' | 'claimed' | 'givenBack' | 'lost';
type Row = NonNullable<Awaited<ReturnType<typeof readRow>>>;
const readRow = (id: string) => db().gstCredit.findUnique({ where: { id }, include: { receipt: { select: { id: true, number: true, status: true, supplierGstin: true, supplierInvoiceNo: true, totalMinor: true, balanceMinor: true, returns: { where: { status: 'posted' }, select: { totalMinor: true } } } }, raBill: { select: { number: true } } } });
const COLUMN = { cgst: 'CgstMinor', sgst: 'SgstMinor', igst: 'IgstMinor', cess: 'CessMinor' } as const;
/** The four taxes of one part of the row. */
type Parts = Record<`${Part}${(typeof COLUMN)[keyof typeof COLUMN]}`, number>;
export const partOf = (r: Parts, part: Part): TaxAmounts => ({ cgst: r[`${part}CgstMinor`], sgst: r[`${part}SgstMinor`], igst: r[`${part}IgstMinor`], cess: r[`${part}CessMinor`] });
const columns = (part: Part, t: TaxAmounts) => Object.fromEntries(TAX_HEADS.map((h) => [`${part}${COLUMN[h]}`, t[h]]));
const minorOf = (t: TaxAmounts) => ({ cgstMinor: t.cgst, sgstMinor: t.sgst, igstMinor: t.igst, cessMinor: t.cess });

/** Locks the row: two people at the same moment take turns. */
async function lockCredit(id: string): Promise<Row> {
  await rawQuery(Prisma.sql`SELECT id FROM gst_credits WHERE "organizationId" = ${requireTenant().organizationId}::uuid AND id = ${id}::uuid FOR UPDATE`);
  const r = await readRow(id);
  if (!r) throw notFound('GST credit');
  return r;
}
const numberOf = (r: { receipt: { number: string } | null; raBill: { number: string } | null }) => r.receipt?.number ?? r.raBill?.number ?? '';

interface Step { step: GstCreditStep; tax: TaxAmounts; from: Part; to?: Part; returnMonth?: string; documentId?: string; followsId?: string; reason?: string; idempotencyKey?: string; journalId?: string }
/** Moves amounts from one part to another and writes the step down. Without `to` they leave the bill. */
async function move(ctx: Ctx, r: Row, s: Step) {
  const data = { ...columns(s.from, lessTax(partOf(r, s.from), s.tax)), ...(s.to ? columns(s.to, addTax(partOf(r, s.to), s.tax)) : columns('bill', lessTax(partOf(r, 'bill'), s.tax))) };
  Object.assign(r, data);
  await db().gstCredit.update({ where: { id: r.id }, data });
  return db().gstCreditEntry.create({
    data: { creditId: r.id, step: s.step, returnMonth: s.returnMonth ?? null, ...minorOf(s.tax), documentId: s.documentId ?? null, followsId: s.followsId ?? null, reason: s.reason ?? null, journalId: s.journalId ?? null, idempotencyKey: s.idempotencyKey ?? null, createdBy: ctx.userId, createdByName: ctx.userName },
  });
}
const book = (ctx: Ctx, r: Row, memo: string, lines: PostingLine[]) => postJournal(ctx, { memo: `${memo}: ${numberOf(r)}`, source: { kind: 'gst_credit', id: r.id, number: numberOf(r) }, branchId: r.branchId, lines });

// ---------------------------------------------------------------- with the purchase

/** Puts the GST of a new bill aside. Returns what to debit. Nothing for a bill without GST. */
export async function startCredit(o: { receiptId: string } | { raBillId: string }, at: { branchId: string; billDate: Date }, tax: TaxAmounts): Promise<PostingLine[]> {
  if (!taxTotal(tax)) return [];
  const day = indiaDay(at.billDate);
  const { gstin } = await registrationOn(at.branchId, day);
  if (!gstin) throw new AppError('INVALID_STATE', 'A business without a GSTIN has no GST credit.');
  await db().gstCredit.create({ data: { ...o, branchId: at.branchId, gstin, billDate: new Date(day), ...columns('bill', tax), ...columns('waiting', tax) } });
  return [{ account: await accountOf('waiting'), debit: taxTotal(tax) }];
}

/**
 * Goods went back to the supplier. Their GST leaves what waits first, then what was claimed, which raises the tax to pay of this month.
 * Returns what to credit, or null for an old purchase: that one goes back to where it was booked.
 */
export async function returnCredit(ctx: Ctx, receiptId: string, tax: TaxAmounts, reason: string): Promise<PostingLine[] | null> {
  const found = await db().gstCredit.findUnique({ where: { organizationId_receiptId: { organizationId: requireTenant().organizationId, receiptId } }, select: { id: true } });
  if (!found) return null;
  const r = await lockCredit(found.id);
  const lines: PostingLine[] = [];
  let left = tax;
  for (const from of ['waiting', 'claimed', 'givenBack', 'lost'] as const) {
    const take = smallerTax(left, partOf(r, from));
    if (!taxTotal(take)) continue;
    await move(ctx, r, { step: 'supplier_return', tax: take, from, returnMonth: from === 'claimed' ? indiaDay().slice(0, 7) : undefined, reason });
    lines.push(...(from === 'claimed' ? claimedLines('credit', take) : [{ account: await accountOf(from), credit: taxTotal(take) }]));
    left = lessTax(left, take);
  }
  // Each line of a return is rounded on its own, so the last one can be a paisa more than what the bill had.
  if (taxTotal(left)) lines.push({ account: '6400', credit: taxTotal(left) });
  return lines;
}

/** The purchase is cancelled. Its own entry is reversed by the caller. Refused once anything but waiting happened. */
export async function cancelCredit(ctx: Ctx, o: { receiptId: string } | { raBillId: string }, reason: string) {
  const found = await db().gstCredit.findFirst({ where: o, select: { id: true } });
  if (!found) return;
  const r = await lockCredit(found.id);
  if (taxTotal(partOf(r, 'claimed')) || taxTotal(partOf(r, 'givenBack'))) throw new AppError('INVALID_STATE', `The GST of ${numberOf(r)} was claimed. Take the claim back first.`);
  if (taxTotal(partOf(r, 'lost'))) throw new AppError('INVALID_STATE', `The GST of ${numberOf(r)} was booked as a cost. Make a purchase return instead of cancelling.`);
  await move(ctx, r, { step: 'cancel', tax: partOf(r, 'waiting'), from: 'waiting', reason });
}

// ---------------------------------------------------------------- what a person does

export interface ClaimInput {
  /** With each the amount the person saw and agreed to. */
  items: { creditId: string; amountMinor: number }[];
  /** Month of the return, YYYY-MM. */
  returnMonth: string;
  /** The person confirms these; the program cannot know them. The last one only counts for bills that no imported GSTR-2B has. */
  received: boolean; forBusiness: boolean; seenOnPortal: boolean;
  idempotencyKey?: string;
}

const thisMonth = () => indiaDay().slice(0, 7);
function assertMonth(month: string, billDay: string) {
  if (month > thisMonth()) throw new AppError('VALIDATION_FAILED', 'This month has not come yet.', { fields: { returnMonth: 'In the future' } });
  if (month < billDay.slice(0, 7)) throw new AppError('VALIDATION_FAILED', 'The bill is newer than this return.', { fields: { returnMonth: 'Before the bill' } });
}

/** Claims what waits, at most what the supplier reported. All of the purchases, or none. */
export async function claimCredits(ctx: Ctx, i: ClaimInput) {
  if (!i.received || !i.forBusiness) throw new AppError('VALIDATION_FAILED', 'GST can be claimed only for goods or services that you have received and use for the business.', { fields: { [i.received ? 'forBusiness' : 'received']: 'Confirm this' } });
  // Always in the same order, so that two people never wait for each other.
  const items = [...new Map(i.items.map((x) => [x.creditId, x])).values()].sort((a, b) => (a.creditId < b.creditId ? -1 : 1));
  return inTransaction(async () => {
    let [totalMinor, replayed] = [0, 0];
    for (const x of items) {
      const r = await claimOne(ctx, x, i);
      totalMinor += r.taken;
      if (r.replayed) replayed++;
    }
    return { count: items.length, totalMinor, replayed: replayed === items.length };
  }, { timeoutMs: 60_000 });
}

async function claimOne(ctx: Ctx, x: ClaimInput['items'][number], i: ClaimInput) {
  const r = await lockCredit(x.creditId);
  if (i.idempotencyKey) {
    const done = await db().gstCreditEntry.findFirst({ where: { creditId: r.id, idempotencyKey: i.idempotencyKey } });
    if (done) return { taken: taxTotal(taxOf(done)), replayed: true };
  }
  const no = numberOf(r);
  const billDay = r.billDate.toISOString().slice(0, 10);
  assertMonth(i.returnMonth, billDay);
  const last = claimUntil(billDay);
  if (indiaDay() > last) throw new AppError('INVALID_STATE', `${no}: the last day to claim this GST was ${last}.`);
  const now = await registrationOn(r.branchId);
  if (now.scheme === 'composition') throw new AppError('INVALID_STATE', 'Under the composition scheme there is no GST credit.');
  if (now.gstin !== r.gstin) throw new AppError('INVALID_STATE', `${no}: this bill was made out to your GSTIN ${r.gstin}. Its credit cannot be claimed under another one. Ask your accountant.`);
  const waiting = partOf(r, 'waiting');
  if (!taxTotal(waiting)) throw new AppError('INVALID_STATE', `${no}: nothing of this GST is waiting any more.`);

  const m = await matchForClaim(r);
  if (m.result === 'unavailable') throw new AppError('INVALID_STATE', `${no}: ${whyUnavailable(m)}`);
  if (m.result === 'missing' && !i.seenOnPortal) throw new AppError('VALIDATION_FAILED', `${no} is in no GSTR-2B read here. Look for it on the GST portal first. Without it there is no credit.`, { fields: { seenOnPortal: 'Confirm this' } });
  if (m.document && i.returnMonth < m.document.month) throw new AppError('VALIDATION_FAILED', `${no}: the supplier reported this bill in the GSTR-2B of ${m.document.month}. Claim it in the return of that month or later.`, { fields: { returnMonth: 'Too early' } });
  const tax = m.document ? smallerTax(waiting, m.left) : waiting;
  if (!taxTotal(tax)) throw new AppError('INVALID_STATE', `${no}: GSTR-2B shows no GST for this bill that is not claimed already.`);
  if (taxTotal(tax) !== x.amountMinor) throw new AppError('CONFLICT', `${no}: the amount that can be claimed has changed. Reload the page and look at it again.`);

  const j = await book(ctx, r, `GST claimed for ${i.returnMonth}`, [...claimedLines('debit', tax), { account: await accountOf('waiting'), credit: taxTotal(tax) }]);
  await move(ctx, r, { step: 'claim', tax, from: 'waiting', to: 'claimed', returnMonth: i.returnMonth, documentId: m.document?.id, reason: m.document ? undefined : 'Seen in GSTR-2B on the portal', idempotencyKey: i.idempotencyKey, journalId: j?.id });
  return { taken: taxTotal(tax), replayed: false };
}
const whyUnavailable = (m: Match) => (m.document?.available === 'rejected' ? 'this bill was rejected on the GST portal.'
  : m.document?.available === 'reversed' ? 'the GST portal asks to give this credit back, because the supplier did not pay the tax (rule 37A).'
  : m.document?.reverseCharge ? 'you owe this GST yourself (reverse charge). The program cannot claim it yet.' : 'the GST portal says that there is no credit for this bill.');

/** Takes back a claim made by mistake, in the month it was made for. */
export async function unclaimCredit(ctx: Ctx, i: { creditId: string; entryId: string; reason: string }) {
  return inTransaction(async (tx) => {
    const r = await lockCredit(i.creditId);
    const claim = await tx.gstCreditEntry.findFirst({ where: { id: i.entryId, creditId: r.id }, include: { followed: { where: { step: 'unclaim' }, select: { id: true } } } });
    if (!claim) throw notFound('Claim');
    if (claim.step !== 'claim') throw new AppError('INVALID_STATE', 'Only a claim can be taken back.');
    if (claim.followed.length) throw new AppError('INVALID_STATE', 'This claim was taken back already.');
    const tax = taxOf(claim);
    if (taxTotal(smallerTax(tax, partOf(r, 'claimed'))) !== taxTotal(tax)) throw new AppError('INVALID_STATE', 'Part of this claim was given back or left with returned goods, so it cannot be taken back as a whole.');
    const j = await book(ctx, r, `Claim for ${claim.returnMonth} taken back`, [{ account: await accountOf('waiting'), debit: taxTotal(tax) }, ...claimedLines('credit', tax)]);
    await move(ctx, r, { step: 'unclaim', tax, from: 'claimed', to: 'waiting', returnMonth: claim.returnMonth!, followsId: claim.id, reason: i.reason, journalId: j?.id });
    return { totalMinor: taxTotal(tax), returnMonth: claim.returnMonth! };
  });
}

/** What must be given back for the part of the bill that is still unpaid. */
function owedBack(r: Parts & { receipt: { totalMinor: number; balanceMinor: number; returns: { totalMinor: number }[] } | null }): TaxAmounts {
  if (!r.receipt) throw new AppError('INVALID_STATE', 'For bills of contractors the program cannot tell yet which of them are paid.');
  const bill = r.receipt.totalMinor - r.receipt.returns.reduce((a, x) => a + x.totalMinor, 0);
  return unpaidShare(addTax(partOf(r, 'claimed'), partOf(r, 'givenBack')), r.receipt.balanceMinor, bill);
}

/** 180 days after the bill, the credit of what is not paid goes back. Interest is not worked out. */
export async function giveBackCredit(ctx: Ctx, i: { creditId: string; returnMonth: string }) {
  return inTransaction(async () => {
    const r = await lockCredit(i.creditId);
    const billDay = r.billDate.toISOString().slice(0, 10);
    assertMonth(i.returnMonth, billDay);
    if (indiaDay() < unpaidTooLongFrom(billDay)) throw new AppError('INVALID_STATE', `The supplier can still be paid in time. This bill is 180 days old on ${indiaDay(new Date(Date.parse(unpaidTooLongFrom(billDay)) - 86_400_000))}.`);
    const tax = lessTax(owedBack(r), partOf(r, 'givenBack'));
    if (taxTotal(tax) <= 0) throw new AppError('INVALID_STATE', 'There is nothing to give back: the bill is paid, or its GST was given back already.');
    const j = await book(ctx, r, 'GST given back, not paid for 180 days', [{ account: await accountOf('givenBack'), debit: taxTotal(tax) }, ...claimedLines('credit', tax)]);
    await move(ctx, r, { step: 'give_back', tax, from: 'claimed', to: 'givenBack', returnMonth: i.returnMonth, reason: 'Not paid for 180 days', journalId: j?.id });
    return { totalMinor: taxTotal(tax) };
  });
}

/** Paid meanwhile: claimed again, up to what was given back for the part that is paid now. */
export async function claimAgain(ctx: Ctx, i: { creditId: string; returnMonth: string }) {
  return inTransaction(async (tx) => {
    const r = await lockCredit(i.creditId);
    assertMonth(i.returnMonth, r.billDate.toISOString().slice(0, 10));
    const last = await tx.gstCreditEntry.findFirst({ where: { creditId: r.id, step: 'give_back' }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
    const tax = lessTax(partOf(r, 'givenBack'), smallerTax(owedBack(r), partOf(r, 'givenBack')));
    if (!last || !taxTotal(tax)) throw new AppError('INVALID_STATE', taxTotal(partOf(r, 'givenBack')) ? 'Pay the supplier first. Then the GST of what you paid can be claimed again.' : 'Nothing was given back for this bill.');
    const j = await book(ctx, r, 'GST claimed again after payment', [...claimedLines('debit', tax), { account: await accountOf('givenBack'), credit: taxTotal(tax) }]);
    await move(ctx, r, { step: 'claim_again', tax, from: 'givenBack', to: 'claimed', returnMonth: i.returnMonth, followsId: last.id, journalId: j?.id });
    return { totalMinor: taxTotal(tax) };
  });
}

/** What can never be claimed becomes a cost: the last day has passed, or the goods are gone. */
export async function loseCredit(ctx: Ctx, i: { creditId: string; why: 'late' | 'goods'; reason?: string }) {
  return inTransaction(async () => {
    const r = await lockCredit(i.creditId);
    const last = claimUntil(r.billDate.toISOString().slice(0, 10));
    if (i.why === 'late' && indiaDay() <= last) throw new AppError('INVALID_STATE', `This GST can still be claimed until ${last}.`);
    if (i.why === 'goods' && !i.reason?.trim()) throw new AppError('VALIDATION_FAILED', 'Write down what happened to the goods.', { fields: { reason: 'Required' } });
    const tax = partOf(r, 'waiting');
    if (!taxTotal(tax)) throw new AppError('INVALID_STATE', 'Nothing of this GST is waiting any more.');
    const j = await book(ctx, r, 'GST that cannot be claimed', [{ account: await accountOf('lost'), debit: taxTotal(tax) }, { account: await accountOf('waiting'), credit: taxTotal(tax) }]);
    await move(ctx, r, { step: 'lose', tax, from: 'waiting', to: 'lost', reason: i.why === 'late' ? `The last day was ${last}` : i.reason!.trim(), journalId: j?.id });
    return { totalMinor: taxTotal(tax) };
  });
}

// ---------------------------------------------------------------- lists

export const CREDIT_LISTS = ['waiting', 'claimed', 'unpaid', 'given_back', 'late', 'lost', 'all'] as const;
export type CreditList = (typeof CREDIT_LISTS)[number];
const DAY = 86_400_000;
/** Bills before this day can no longer be claimed today: the turn of the financial year before last, or of the last one from December on. */
export function lapsedBefore(today = indiaDay()) {
  const y = Number(today.slice(0, 4));
  return `${today.slice(5) > '11-30' ? y : y - 1}-04-01`;
}
const some = (part: Part): Prisma.GstCreditWhereInput => ({ OR: TAX_HEADS.map((h) => ({ [`${part}${COLUMN[h]}`]: { gt: 0 } })) });
const LIST_INCLUDE = { receipt: { select: { id: true, number: true, status: true, supplierName: true, supplierGstin: true, supplierInvoiceNo: true, totalMinor: true, balanceMinor: true, returns: { where: { status: 'posted' }, select: { totalMinor: true } } } }, raBill: { select: { number: true, supplier: { select: { name: true, gstin: true } } } } } as const satisfies Prisma.GstCreditInclude;
const listRows = (q: Pick<Prisma.GstCreditFindManyArgs, 'where' | 'orderBy' | 'skip' | 'take'>) => db().gstCredit.findMany({ ...q, include: LIST_INCLUDE });
type Listed = Awaited<ReturnType<typeof listRows>>[number];

function creditOut(c: Listed, match: Match) {
  const billDay = c.billDate.toISOString().slice(0, 10);
  const today = indiaDay();
  const waiting = partOf(c, 'waiting'), claimed = partOf(c, 'claimed'), givenBack = partOf(c, 'givenBack');
  const owed = c.receipt ? owedBack(c) : null;
  const canClaim = match.result === 'unavailable' || today > claimUntil(billDay) ? 0 : taxTotal(match.document ? smallerTax(waiting, match.left) : waiting);
  return {
    id: c.id, receiptId: c.receiptId, raBillId: c.raBillId, number: numberOf(c), branchId: c.branchId, gstin: c.gstin, billDate: billDay,
    supplierName: c.receipt?.supplierName ?? c.raBill?.supplier.name ?? '', supplierGstin: c.receipt?.supplierGstin ?? c.raBill?.supplier.gstin ?? null, supplierInvoiceNo: c.receipt?.supplierInvoiceNo ?? null,
    bill: partOf(c, 'bill'), waiting, claimed, givenBack, lost: partOf(c, 'lost'), waitingMinor: taxTotal(waiting), claimedMinor: taxTotal(claimed), givenBackMinor: taxTotal(givenBack), lostMinor: taxTotal(partOf(c, 'lost')),
    match: { result: match.result, document: match.document }, /** Without a bill in GSTR-2B only after the person looked on the portal. */ claimableMinor: canClaim,
    claimUntil: claimUntil(billDay), late: today > claimUntil(billDay), unpaidMinor: c.receipt?.balanceMinor ?? null, unpaidTooLongFrom: unpaidTooLongFrom(billDay),
    toGiveBackMinor: owed && today >= unpaidTooLongFrom(billDay) ? Math.max(0, taxTotal(lessTax(owed, givenBack))) : 0,
    claimAgainMinor: owed ? taxTotal(lessTax(givenBack, smallerTax(owed, givenBack))) : 0,
  };
}
const MANY = 2_000;
export async function creditList(q: { list: CreditList; scope: Prisma.GstCreditWhereInput; receiptId?: string; search: string; onlyFound: boolean }, p: { skip: number; take: number }) {
  const today = indiaDay();
  const lapsed = new Date(lapsedBefore(today));
  const where: Prisma.GstCreditWhereInput = { AND: [
    q.scope, q.receiptId ? { receiptId: q.receiptId } : {},
    q.search ? { OR: [{ receipt: { OR: ['number', 'supplierName', 'supplierInvoiceNo'].map((f) => ({ [f]: { contains: q.search, mode: 'insensitive' as const } })) } }, { raBill: { number: { contains: q.search, mode: 'insensitive' } } }] } : {},
    q.list === 'waiting' ? some('waiting') : q.list === 'claimed' ? some('claimed') : q.list === 'given_back' ? some('givenBack') : q.list === 'lost' ? some('lost')
      : q.list === 'late' ? { ...some('waiting'), billDate: { lt: lapsed } }
      : q.list === 'unpaid' ? { ...some('claimed'), billDate: { lte: new Date(Date.parse(today) - 181 * DAY) }, receipt: { balanceMinor: { gt: 0 } } }
      // Cancelled purchases have nothing left.
      : some('bill'),
  ] };
  const order = { orderBy: [{ billDate: 'asc' as const }, { id: 'asc' as const }] };
  const show = async (rows: Listed[]) => { const m = await matchCredits(rows); return rows.map((c) => creditOut(c, m.get(c.id)!)); };
  const summary = await creditSummary(q.scope, lapsed, today);
  // These depend on more than the database can tell, so all of them are looked at, up to a limit that is said.
  if (q.onlyFound || q.list === 'unpaid') {
    const rows = await listRows({ where, ...order, take: MANY + 1 });
    const fit = (await show(rows.slice(0, MANY))).filter((c) => (!q.onlyFound || (c.match.document && c.claimableMinor > 0)) && (q.list !== 'unpaid' || c.toGiveBackMinor > 0));
    return { summary, total: fit.length, more: rows.length > MANY, items: fit.slice(p.skip, p.skip + p.take) };
  }
  const [total, rows] = await Promise.all([db().gstCredit.count({ where }), listRows({ where, ...order, skip: p.skip, take: p.take })]);
  return { summary, total, more: false, items: await show(rows) };
}
async function creditSummary(scope: Prisma.GstCreditWhereInput, lapsed: Date, today: string) {
  const all = (part: Part) => Object.fromEntries(TAX_HEADS.map((h) => [`${part}${COLUMN[h]}`, true]));
  const sumOf = async (where: Prisma.GstCreditWhereInput) => {
    const r = await db().gstCredit.aggregate({ where: { AND: [scope, where] }, _count: true, _sum: { ...all('waiting'), ...all('claimed'), ...all('givenBack') } as Record<string, true> });
    const of = (part: Part) => TAX_HEADS.reduce((n, h) => n + Number((r._sum as Record<string, bigint | number | null>)[`${part}${COLUMN[h]}`] ?? 0), 0);
    return { count: r._count, waitingMinor: of('waiting'), claimedMinor: of('claimed'), givenBackMinor: of('givenBack') };
  };
  const next = new Date(lapsedBefore(indiaDay(new Date(Date.parse(today) + 60 * DAY))));
  const [whole, late, soon] = [await sumOf({}), await sumOf({ ...some('waiting'), billDate: { lt: lapsed } }), await sumOf({ ...some('waiting'), billDate: { gte: lapsed, lt: next } })];
  return {
    waitingMinor: whole.waitingMinor, claimedMinor: whole.claimedMinor, givenBackMinor: whole.givenBackMinor,
    late: { count: late.count, amountMinor: late.waitingMinor },
    /** Waiting, and the last day comes within 60 days. */
    soon: { count: soon.count, amountMinor: soon.waitingMinor, until: soon.count ? claimUntil(indiaDay(new Date(next.getTime() - DAY))) : null },
  };
}

export async function creditDetail(id: string) {
  const c = await db().gstCredit.findUnique({ where: { id }, include: { ...LIST_INCLUDE, entries: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], include: { followed: { where: { step: 'unclaim' }, select: { id: true } } } } } });
  if (!c) throw notFound('GST credit');
  const m = (await matchCredits([c])).get(c.id)!;
  return {
    ...creditOut(c, m),
    entries: c.entries.map((e) => ({ id: e.id, step: e.step, returnMonth: e.returnMonth, tax: taxOf(e), totalMinor: taxTotal(taxOf(e)), reason: e.reason, fromStatement: Boolean(e.documentId), takenBack: e.followed.length > 0, createdAt: e.createdAt, createdByName: e.createdByName })),
  };
}

// ---------------------------------------------------------------- for reports

/**
 * Claimed in the returns of a period, and what waits now. A return month counts when its first day lies in the period, so that
 * periods that follow each other never count a claim twice.
 */
export async function creditFigures(from: Date, to: Date, branchIds?: string[]) {
  const org = requireTenant().organizationId;
  const at = branchIds ? Prisma.sql`AND c."branchId" = ANY(${branchIds}::uuid[])` : Prisma.empty;
  const sums = (p: string) => Prisma.raw(Object.values(COLUMN).map((c) => `c."${p}${c}"`).join(' + '));
  const [claimed] = await rawQuery<{ n: bigint | null }>(Prisma.sql`
    SELECT SUM((CASE WHEN e.step IN ('claim', 'claim_again') THEN 1 ELSE -1 END) * (e."cgstMinor" + e."sgstMinor" + e."igstMinor" + e."cessMinor")) AS n
    FROM gst_credit_entries e JOIN gst_credits c ON c.id = e."creditId" AND c."organizationId" = e."organizationId"
    WHERE e."organizationId" = ${org}::uuid AND e."returnMonth" IS NOT NULL AND e."returnMonth" || '-01' BETWEEN ${indiaDay(from)} AND ${indiaDay(to)} ${at}`);
  const [now] = await rawQuery<{ waiting: bigint | null; back: bigint | null }>(Prisma.sql`
    SELECT SUM(${sums('waiting')}) AS waiting, SUM(${sums('givenBack')}) AS back FROM gst_credits c WHERE c."organizationId" = ${org}::uuid ${at}`);
  return { claimedMinor: Number(claimed?.n ?? 0), waitingMinor: Number(now?.waiting ?? 0), givenBackMinor: Number(now?.back ?? 0) };
}
