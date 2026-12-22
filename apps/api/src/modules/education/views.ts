/**
 * API shapes of education records. Value objects are columns in PostgreSQL (gstMode…, guardianName…,
 * transfer…); the web app reads them nested, and reads child tables under the old array names.
 */
import { db, type Prisma } from '../../db/client';

export const COURSE_INCLUDE = { plan: { orderBy: { lineNo: 'asc' } } } as const satisfies Prisma.EduCourseInclude;

export const ENROLMENT_INCLUDE = {
  instalments: { orderBy: { lineNo: 'asc' } },
  concessions: { orderBy: [{ at: 'asc' }, { id: 'asc' }] },
  receipts: { orderBy: [{ date: 'asc' }, { id: 'asc' }], include: { allocations: { orderBy: { id: 'asc' } } } },
  refunds: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
} as const satisfies Prisma.EduEnrolmentInclude;

/** A full enrolment by id (money as numbers), or null. */
export const findEnrolment = (where: Prisma.EduEnrolmentWhereInput) => db().eduEnrolment.findFirst({ where, include: ENROLMENT_INCLUDE });
export type EnrolmentRow = NonNullable<Awaited<ReturnType<typeof findEnrolment>>>;

export function courseOut<T extends { gstMode: string; gstRate: number; gstSac: string | null; plan?: { label: string; dueAfterDays: number; amountMinor: number }[] }>(c: T) {
  const { gstMode, gstRate, gstSac, plan, ...rest } = c;
  return {
    ...rest,
    gst: { mode: gstMode, rate: gstRate, sac: gstSac ?? undefined },
    plan: (plan ?? []).map((p) => ({ label: p.label, dueAfterDays: p.dueAfterDays, amountMinor: p.amountMinor })),
  };
}

export function studentOut<T extends { guardianName: string | null; guardianRelation: string | null; guardianPhone: string | null }>(s: T) {
  const { guardianName, guardianRelation, guardianPhone, ...rest } = s;
  return { ...rest, guardian: { name: guardianName ?? undefined, relation: guardianRelation ?? undefined, phone: guardianPhone ?? undefined } };
}

type TransferCols = {
  transferToEnrolmentId: string | null; transferToBatchName: string | null; transferFromEnrolmentId: string | null; transferFromBatchName: string | null;
  transferCarriedPaidMinor: number | null; transferCarriedConcessionMinor: number | null; transferAt: Date | null; transferBy: string | null; transferReason: string | null;
};

/** Enrolment header (any selection with the transfer columns) in the API shape. */
export function enrolmentHead<T extends TransferCols>(e: T) {
  const {
    transferToEnrolmentId, transferToBatchName, transferFromEnrolmentId, transferFromBatchName, transferCarriedPaidMinor, transferCarriedConcessionMinor,
    transferAt, transferBy, transferReason, ...rest
  } = e;
  const any = transferToEnrolmentId || transferFromEnrolmentId;
  return {
    ...rest,
    transfer: any
      ? {
          toEnrolmentId: transferToEnrolmentId ?? undefined, toBatchName: transferToBatchName ?? undefined,
          fromEnrolmentId: transferFromEnrolmentId ?? undefined, fromBatchName: transferFromBatchName ?? undefined,
          carriedPaidMinor: transferCarriedPaidMinor ?? undefined, carriedConcessionMinor: transferCarriedConcessionMinor ?? undefined,
          at: transferAt ?? undefined, by: transferBy ?? undefined, reason: transferReason ?? undefined,
        }
      : null,
  };
}

/** A full enrolment (ENROLMENT_INCLUDE): instalments, concessions, receipts and refunds as arrays. */
export function enrolmentOut(e: EnrolmentRow) {
  const { instalments, concessions, receipts, refunds, ...head } = e;
  return {
    ...enrolmentHead(head),
    instalments: instalments.map((i) => ({ id: i.id, label: i.label, dueDate: i.dueDate, amountMinor: i.amountMinor, paidMinor: i.paidMinor })),
    concessions: concessions.map((c) => ({ kind: c.kind, reason: c.reason, amountMinor: c.amountMinor, at: c.at, by: c.by ?? undefined })),
    receipts: receipts.map((r) => ({
      invoiceId: r.invoiceId, number: r.number, date: r.date, amountMinor: r.amountMinor,
      allocations: r.allocations.map((a) => ({ instalmentId: a.instalmentId, label: a.label, amountMinor: a.amountMinor })),
    })),
    refunds: refunds.map((r) => ({
      creditNoteId: r.creditNoteId, number: r.number, invoiceNumber: r.invoiceNumber, date: r.date, amountMinor: r.amountMinor, method: r.method, reason: r.reason, by: r.by ?? undefined,
    })),
  };
}

/** A calendar day column (@db.Date) as YYYY-MM-DD, and back. */
export const dayStr = (d: Date) => d.toISOString().slice(0, 10);
export const dayDate = (day: string) => new Date(`${day}T00:00:00.000Z`);
