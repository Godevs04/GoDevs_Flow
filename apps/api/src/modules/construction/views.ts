/**
 * API shapes of construction records: child tables under their old array names, people nested as
 * `{ kind: 'user', id, name }`, reversals and closures as `{ at, by, reason }`.
 */
import { db, type Prisma } from '../../db/client';
import { byUser, child, reversalOut } from '../projects/views';

// Row types come from the client's own queries, so money columns are numbers (withMoney), not bigint.

export const MR_INCLUDE = {
  lines: { orderBy: { lineNo: 'asc' } },
  fulfilments: { orderBy: { seq: 'asc' }, include: { lines: { orderBy: { lineNo: 'asc' } } } },
} as const satisfies Prisma.MaterialRequestInclude;
export const findMr = (id: string) => db().materialRequest.findUnique({ where: { id }, include: MR_INCLUDE });
export type MrRow = NonNullable<Awaited<ReturnType<typeof findMr>>>;

export function mrOut(m: MrRow) {
  const { requestedById, requestedByName, approvedById, approvedByName, lines, fulfilments, ...rest } = m;
  return {
    ...rest,
    requestedBy: byUser(requestedById, requestedByName),
    approvedBy: byUser(approvedById, approvedByName),
    lines: lines.map((l) => child(l, 'requestId')),
    fulfilments: fulfilments.map((f) => ({ kind: f.kind, id: f.purchaseOrderId ?? f.transferId, number: f.number, at: f.at, lines: f.lines.map((l) => ({ productId: l.productId, qtyMilli: l.qtyMilli })) })),
  };
}

type Reversible = { reversedAt: Date | null; reversedById: string | null; reversedByName: string | null; reversalReason: string | null };
/** Header of a reversible document with `reversal: { at, by, reason }`. */
export function reversible<T extends Reversible>(x: T) {
  const { reversedAt, reversedById, reversedByName, reversalReason, ...rest } = x;
  return { ...rest, reversal: reversalOut({ reversedAt, reversedById, reversedByName, reversalReason }) };
}

export const LINES = { lines: { orderBy: { lineNo: 'asc' } } } as const;

export const findSiteIssue = (where: Prisma.SiteIssueWhereInput) => db().siteIssue.findFirst({ where, include: LINES });
export const findLabourSheet = (where: Prisma.LabourSheetWhereInput) => db().labourSheet.findFirst({ where, include: LINES });

export function siteIssueOut(x: NonNullable<Awaited<ReturnType<typeof findSiteIssue>>>) {
  const { lines, ...head } = x;
  return { ...reversible(head), lines: lines.map((l) => child(l, 'issueId')) };
}

export function labourSheetOut(x: NonNullable<Awaited<ReturnType<typeof findLabourSheet>>>) {
  const { lines, ...head } = x;
  return { ...reversible(head), lines: lines.map((l) => child(l, 'sheetId')) };
}

export const CONTRACT_INCLUDE = {
  revisions: { orderBy: { at: 'asc' } },
  payments: { orderBy: [{ date: 'asc' }, { createdAt: 'asc' }] },
} as const satisfies Prisma.ContractInclude;
export const findContract = (id: string) => db().contract.findUnique({ where: { id }, include: CONTRACT_INCLUDE });
export type ContractRow = NonNullable<Awaited<ReturnType<typeof findContract>>>;

export function contractOut(c: ContractRow) {
  const { supplierName, supplierGstin, supplierStateCode, closedAt, closedById, closedByName, closedReason, revisions, payments, ...rest } = c;
  return {
    ...rest,
    supplier: { name: supplierName ?? undefined, gstin: supplierGstin ?? undefined, stateCode: supplierStateCode ?? undefined },
    closed: closedAt ? { at: closedAt, by: byUser(closedById, closedByName), reason: closedReason ?? undefined } : null,
    revisions: revisions.map((r) => ({ at: r.at, by: byUser(r.byId, r.byName), fromValueMinor: r.fromValueMinor, toValueMinor: r.toValueMinor, fromScope: r.fromScope, toScope: r.toScope, reason: r.reason })),
    payments: payments.map((p) => ({
      kind: p.kind, paymentId: p.paymentId ?? undefined, number: p.number ?? undefined, date: p.date, amountMinor: p.amountMinor, method: p.method ?? undefined,
      reference: p.reference ?? undefined, idempotencyKey: p.idempotencyKey ?? undefined, tdsToDateMinor: p.tdsToDateMinor ?? undefined,
    })),
  };
}

export function raBillOut<T extends Reversible & { approvedById: string | null; approvedByName: string | null; tdsCoveredById: string | null }>(b: T) {
  const { approvedById, approvedByName, tdsCoveredById, ...rest } = b;
  return { ...reversible(rest), approvedBy: byUser(approvedById, approvedByName), tdsCoveredBy: tdsCoveredById };
}

export const DPR_INCLUDE = { activities: { orderBy: { lineNo: 'asc' } } } as const satisfies Prisma.DailyProgressInclude;

export const findDpr = (id: string) => db().dailyProgress.findUnique({ where: { id }, include: DPR_INCLUDE });

export function dprOut(d: NonNullable<Awaited<ReturnType<typeof findDpr>>>) {
  const { byId, byName, activities, ...rest } = d;
  return { ...rest, by: byUser(byId, byName), activities: activities.map((a) => child(a, 'reportId')) };
}
