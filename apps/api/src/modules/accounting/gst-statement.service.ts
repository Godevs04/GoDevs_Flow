/**
 * GSTR-2B as read from the file of the portal, and what it says about our purchases. Reading a file claims nothing: it only shows which
 * bills the suppliers reported. Scope: docs/product/GST_CREDIT_STATES_SCOPE.md.
 */
import { createHash } from 'node:crypto';
import {
  addTax, compareStatement, indiaDay, lessTax, MAX_STATEMENT_DOCUMENTS, noTax, readPortalStatement, smallerTax, StatementError, statementKey,
  type CompareResult, type PortalStatement, type StatementDocument, type TaxAmounts,
} from '@godevsflow/shared/billing';
import { db, inTransaction, Prisma, rawQuery } from '../../db/client';
import type { Ctx } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { newId } from '../../lib/ids';
import { requireTenant } from '../../lib/tenant-context';

const day = (d: Date) => d.toISOString().slice(0, 10);
const lock = (name: string) => rawQuery(Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`${name}:${requireTenant().organizationId}`}, 0))::text AS locked`);

// ---------------------------------------------------------------- reading a file

/** Every GSTIN this business has or had. */
async function ourGstins() {
  const [org, branches, past] = await Promise.all([db().organization.findFirst({ select: { gstin: true } }), db().branch.findMany({ where: { gstin: { not: null } }, select: { gstin: true } }), db().gstRegistration.findMany({ where: { correctedAt: null, gstin: { not: null } }, select: { gstin: true } })]);
  return new Set([org, ...branches, ...past].map((x) => x?.gstin?.trim().toUpperCase()).filter(Boolean));
}
const identity = (d: { kind: string; supplierGstin: string; number: string; date: string; available: string } & TaxAmounts) => [d.kind, d.supplierGstin, d.number, d.date, d.available, d.cgst, d.sgst, d.igst, d.cess].join('|');

export interface ReadResult { id: string; outcome: 'new' | 'replaced' | 'part' | 'same'; gstin: string; month: string; /** Bills and notes taken from this file. */ added: number; repeated: number; leftOut: PortalStatement['leftOut']; /** Bills that are still missing by the summary of the file. */ missing: number }

/**
 * Keeps a file. One of a later day takes the place of the one before, and so does a complete one of the same day; otherwise files of one
 * day are parts of the same statement.
 */
export async function saveStatement(ctx: Ctx, text: string): Promise<ReadResult> {
  let s: PortalStatement;
  try {
    s = readPortalStatement(text);
  } catch (e) {
    if (e instanceof StatementError) throw new AppError('VALIDATION_FAILED', e.message, { fields: { file: e.message } });
    throw e;
  }
  if (!(await ourGstins()).has(s.gstin)) throw new AppError('VALIDATION_FAILED', `This file is for the GSTIN ${s.gstin}, which is not one of yours. Nothing was taken from it.`, { fields: { file: 'Another GSTIN' } });
  if (s.month > indiaDay().slice(0, 7)) throw new AppError('VALIDATION_FAILED', `This file is for ${s.month}, a month that has not come yet.`, { fields: { file: 'In the future' } });
  const print = createHash('sha256').update(text).digest('hex');
  return inTransaction(async (tx) => {
    await lock(`gst-statement:${s.gstin}:${s.month}`);
    const now = await tx.gstStatement.findFirst({ where: { gstin: s.gstin, month: s.month, replacedAt: null } });
    const answer = (id: string, outcome: ReadResult['outcome'], added: number, read: number, expected: number | null): ReadResult =>
      ({ id, outcome, gstin: s.gstin, month: s.month, added, repeated: s.repeated, leftOut: s.leftOut, missing: Math.max(0, (expected ?? 0) - read) });
    if (now?.files.includes(print)) return answer(now.id, 'same', 0, now.readCount, now.expectedCount);
    if (now && s.generatedOn < day(now.generatedOn)) throw new AppError('CONFLICT', `A newer GSTR-2B for ${s.month} was read already. It is of ${day(now.generatedOn)}, this file of ${s.generatedOn}.`);
    const complete = s.expected !== null && s.counted >= s.expected;
    const part = Boolean(now) && !complete && s.generatedOn === day(now!.generatedOn);

    let documents = s.documents;
    let id = now?.id ?? '';
    if (part) {
      const there = new Set((await tx.gstStatementDocument.findMany({ where: { statementId: id }, select: { kind: true, supplierGstin: true, number: true, date: true, available: true, cgstMinor: true, sgstMinor: true, igstMinor: true, cessMinor: true } })).map((d) => identity({ ...d, ...taxOf(d), date: day(d.date) })));
      documents = documents.filter((d) => !there.has(identity(d)));
      if (there.size + documents.length > MAX_STATEMENT_DOCUMENTS) throw new AppError('VALIDATION_FAILED', `More than ${MAX_STATEMENT_DOCUMENTS.toLocaleString('en-IN')} bills in one month cannot be read.`);
    } else {
      if (now) await tx.gstStatement.update({ where: { id: now.id }, data: { replacedAt: new Date() } });
      id = newId();
      await tx.gstStatement.create({ data: { id, gstin: s.gstin, month: s.month, generatedOn: new Date(s.generatedOn), files: [print], expectedCount: s.expected, readCount: 0, createdBy: ctx.userId, createdByName: ctx.userName } });
    }
    for (let i = 0; i < documents.length; i += 2_000) {
      await tx.gstStatementDocument.createMany({
        data: documents.slice(i, i + 2_000).map((d) => ({
          statementId: id, kind: d.kind, supplierGstin: d.supplierGstin, supplierName: d.supplierName, number: d.number, date: new Date(d.date), matchKey: statementKey(d.supplierGstin, d.number, d.date),
          replacesNumber: d.replaces?.number ?? null, replacesDate: d.replaces ? new Date(d.replaces.date) : null, totalMinor: d.totalMinor, taxableMinor: d.taxableMinor,
          cgstMinor: d.cgst, sgstMinor: d.sgst, igstMinor: d.igst, cessMinor: d.cess, reverseCharge: d.reverseCharge, available: d.available, reason: d.reason,
        })),
      });
    }
    const readCount = (part ? now!.readCount : 0) + documents.filter((d) => d.available === 'yes' || d.available === 'no').length;
    const expectedCount = Math.max(s.expected ?? 0, part ? now!.expectedCount ?? 0 : 0) || null;
    const leftOut = new Map(((part ? now!.leftOut : null) as PortalStatement['leftOut'] | null)?.map((x) => [x.section, x.count]));
    for (const x of s.leftOut) leftOut.set(x.section, Math.max(x.count, leftOut.get(x.section) ?? 0));
    await tx.gstStatement.update({ where: { id }, data: { readCount, expectedCount, leftOut: [...leftOut].map(([section, count]) => ({ section, count })), ...(part ? { files: { push: print } } : {}) } });
    return answer(id, part ? 'part' : now ? 'replaced' : 'new', documents.length, readCount, expectedCount);
  }, { timeoutMs: 60_000 });
}

/** The valid statements, newest month first. */
export async function statements() {
  const rows = await db().gstStatement.findMany({ where: { replacedAt: null }, orderBy: [{ month: 'desc' }, { gstin: 'asc' }], take: 120 });
  return rows.map((s) => ({ id: s.id, gstin: s.gstin, month: s.month, generatedOn: day(s.generatedOn), readCount: s.readCount, missing: Math.max(0, (s.expectedCount ?? 0) - s.readCount), leftOut: s.leftOut ?? [], createdAt: s.createdAt, createdByName: s.createdByName }));
}

/**
 * What a statement has that our purchases do not: bills nobody entered here (they may be expenses, or not ours), bills without credit, or
 * the notes of suppliers.
 */
export async function statementDocuments(id: string, show: 'unknown' | 'unavailable' | 'notes', p: { skip: number; take: number }) {
  if (!(await db().gstStatement.findUnique({ where: { id }, select: { id: true } }))) throw notFound('GSTR-2B');
  const org = requireTenant().organizationId;
  const where = show === 'notes' ? Prisma.sql`d.kind <> 'bill'` : show === 'unavailable' ? Prisma.sql`d.kind = 'bill' AND (d.available <> 'yes' OR d."reverseCharge")`
    : Prisma.sql`d.kind = 'bill' AND d.available NOT IN ('rejected', 'reversed') AND NOT EXISTS (SELECT 1 FROM purchase_receipts r WHERE r."organizationId" = ${org}::uuid AND r.kind = 'receipt' AND r.status = 'posted' AND r."billKey" IS NOT NULL
        AND upper(r."supplierGstin") || '|' || r."billKey" || '|' || r."billYear" = d."matchKey")`;
  const rows = await rawQuery<{ id: string; n: bigint }>(Prisma.sql`SELECT d.id, count(*) OVER () AS n FROM gst_statement_documents d WHERE d."organizationId" = ${org}::uuid AND d."statementId" = ${id}::uuid AND ${where} ORDER BY d.date, d.id LIMIT ${p.take} OFFSET ${p.skip}`);
  const docs = await db().gstStatementDocument.findMany({ where: { id: { in: rows.map((r) => r.id) } }, orderBy: [{ date: 'asc' }, { id: 'asc' }] });
  return { total: Number(rows[0]?.n ?? 0), items: docs.map(documentOut) };
}

// ---------------------------------------------------------------- what it says about our purchases

type Taxes = { cgstMinor: number; sgstMinor: number; igstMinor: number; cessMinor: number };
export const taxOf = (d: Taxes): TaxAmounts => ({ cgst: d.cgstMinor, sgst: d.sgstMinor, igst: d.igstMinor, cess: d.cessMinor });
interface Doc extends Taxes {
  id: string; kind: StatementDocument['kind']; supplierGstin: string; supplierName: string; number: string; date: Date;
  totalMinor: number; taxableMinor: number; reverseCharge: boolean; available: StatementDocument['available']; reason: string | null;
}
const documentOut = (d: Doc) => ({ id: d.id, kind: d.kind, supplierGstin: d.supplierGstin, supplierName: d.supplierName, number: d.number, date: day(d.date), totalMinor: d.totalMinor, taxableMinor: d.taxableMinor, ...taxOf(d), reverseCharge: d.reverseCharge, available: d.available, reason: d.reason });
type Found = StatementDocument & { id: string; month: string };

export interface Match {
  result: CompareResult;
  document: { id: string; month: string; available: StatementDocument['available']; reason: string | null; reverseCharge: boolean; tax: TaxAmounts } | null;
  /** What GSTR-2B still leaves for this bill, after what other deliveries on it took. */
  left: TaxAmounts;
}
interface Matchable { id: string; gstin: string; receiptId: string | null }
const matchKeyOf = (r: { supplierGstin: string | null; supplierInvoiceNo: string | null; supplierInvoiceDate: Date | null; date: Date }) => statementKey(r.supplierGstin, r.supplierInvoiceNo, indiaDay(r.supplierInvoiceDate ?? r.date));

/** Compares credits with the valid statements of their GSTIN. Bills of contractors have no number of the supplier and stay "missing". */
export async function matchCredits(credits: readonly Matchable[]): Promise<Map<string, Match>> {
  const out = new Map<string, Match>();
  const none = (): Match => ({ result: 'missing', document: null, left: noTax() });
  for (const gstin of new Set(credits.map((c) => c.gstin))) {
    const mine = credits.filter((c) => c.gstin === gstin);
    const first = await db().purchaseReceipt.findMany({ where: { id: { in: mine.flatMap((c) => c.receiptId ?? []) }, billKey: { not: null }, supplierGstin: { not: null } }, select: { billKey: true, supplierGstin: true } });
    const suppliers = [...new Set(first.map((r) => r.supplierGstin!))];
    // Several deliveries can stand on one bill. They share what the portal shows, so all of them are looked at.
    const receipts = first.length ? await db().purchaseReceipt.findMany({
      where: { kind: 'receipt', status: 'posted', supplierGstin: { in: suppliers }, billKey: { in: [...new Set(first.map((r) => r.billKey!))] } },
      select: { id: true, supplierGstin: true, supplierInvoiceNo: true, supplierInvoiceDate: true, date: true, cgstMinor: true, sgstMinor: true, igstMinor: true, cessMinor: true, taxUse: true, gstCredit: true },
    }) : [];
    const key = new Map(receipts.map((r) => [r.id, matchKeyOf(r)]));
    const keys = [...new Set([...key.values()].filter((k) => k !== null))];
    const docs = keys.length ? await db().gstStatementDocument.findMany({
      where: { kind: 'bill', statement: { gstin, replacedAt: null }, OR: [{ matchKey: { in: keys } }, { replacesNumber: { not: null }, supplierGstin: { in: suppliers.map((s) => s.toUpperCase()) } }] },
      include: { statement: { select: { month: true } } }, orderBy: [{ statement: { month: 'asc' } }, { id: 'asc' }],
    }) : [];
    const documents = docs.map((d): Found => ({ ...documentOut(d), month: d.statement.month, replaces: d.replacesNumber && d.replacesDate ? { number: d.replacesNumber, date: day(d.replacesDate) } : null }));
    const compared = compareStatement(receipts.map((r) => ({ id: r.id, supplierGstin: r.supplierGstin, number: r.supplierInvoiceNo, date: indiaDay(r.supplierInvoiceDate ?? r.date), tax: taxOf(r) })), documents);
    const byReceipt = new Map(compared.bills.flatMap((b) => b.ids.map((id) => [id, b] as const)));
    // Claimed so far on the same bill. An old purchase counts in full: it was booked as credit when it came.
    const taken = new Map<string, TaxAmounts>();
    for (const r of receipts) {
      const c = r.gstCredit;
      const k = key.get(r.id);
      if (!k || r.taxUse !== 'credit') continue;
      const has = c ? { cgst: c.claimedCgstMinor + c.givenBackCgstMinor, sgst: c.claimedSgstMinor + c.givenBackSgstMinor, igst: c.claimedIgstMinor + c.givenBackIgstMinor, cess: c.claimedCessMinor + c.givenBackCessMinor } : taxOf(r);
      taken.set(k, addTax(taken.get(k) ?? noTax(), has));
    }
    for (const c of mine) {
      const b = c.receiptId ? byReceipt.get(c.receiptId) : undefined;
      const d = b?.document as Found | null | undefined;
      if (!b || !d) { out.set(c.id, none()); continue; }
      const full = { cgst: d.cgst, sgst: d.sgst, igst: d.igst, cess: d.cess };
      out.set(c.id, {
        result: b.result, document: { id: d.id, month: d.month, available: d.available, reason: d.reason, reverseCharge: d.reverseCharge, tax: full },
        left: b.result === 'unavailable' ? noTax() : smallerTax(full, lessTax(full, taken.get(key.get(c.receiptId!)!) ?? noTax())),
      });
    }
  }
  return out;
}

/** The same, for one claim: others on the same bill wait until it is booked. */
export async function matchForClaim(c: Matchable): Promise<Match> {
  const r = c.receiptId ? await db().purchaseReceipt.findUnique({ where: { id: c.receiptId }, select: { supplierGstin: true, supplierInvoiceNo: true, supplierInvoiceDate: true, date: true } }) : null;
  const key = r && matchKeyOf(r);
  if (key) await lock(`gst-bill:${key}`);
  return (await matchCredits([c])).get(c.id)!;
}
