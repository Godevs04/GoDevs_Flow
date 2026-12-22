/**
 * API shapes of real-estate records. Value objects are columns in PostgreSQL (gstMode…, hold…,
 * customerName…, cancel…); the web app reads them nested, and reads child tables under the old array names.
 */
import { db, type Prisma } from '../../db/client';

export const PROJECT_INCLUDE = { milestones: { orderBy: { lineNo: 'asc' } } } as const satisfies Prisma.ReProjectInclude;
export const LEAD_INCLUDE = {
  visits: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
  history: { orderBy: [{ at: 'asc' }, { id: 'asc' }] },
} as const satisfies Prisma.ReLeadInclude;
export const BOOKING_INCLUDE = {
  schedule: { orderBy: { lineNo: 'asc' }, include: { interestFor: { orderBy: { seq: 'asc' } } } },
  documents: { orderBy: { lineNo: 'asc' } },
  commissions: { orderBy: { lineNo: 'asc' }, include: { payouts: { orderBy: [{ at: 'asc' }, { id: 'asc' }] } } },
} as const satisfies Prisma.ReBookingInclude;

/** A full booking (money as numbers), or null. */
export const findBooking = (where: Prisma.ReBookingWhereInput) => db().reBooking.findFirst({ where, include: BOOKING_INCLUDE });
export type BookingRow = NonNullable<Awaited<ReturnType<typeof findBooking>>>;
export const findLead = (where: Prisma.ReLeadWhereInput) => db().reLead.findFirst({ where, include: LEAD_INCLUDE });

export function projectOut<T extends { gstMode: string; gstRate: number; gstSac: string | null; milestones?: { key: string; label: string; shareRate: number }[] }>(p: T) {
  const { gstMode, gstRate, gstSac, milestones, ...rest } = p;
  return {
    ...rest,
    gst: { mode: gstMode, rate: gstRate, sac: gstSac ?? undefined },
    ...(milestones ? { milestones: milestones.map((m) => ({ key: m.key, label: m.label, shareRate: m.shareRate })) } : {}),
  };
}

export const NO_HOLD = { holdUntil: null, holdLeadId: null, holdName: null, holdBy: null, holdAt: null } as const;

export function unitOut<T extends { status: string; holdUntil: Date | null; holdLeadId: string | null; holdName: string | null; holdBy: string | null; holdAt: Date | null }>(u: T) {
  const { holdUntil, holdLeadId, holdName, holdBy, holdAt, ...rest } = u;
  return { ...rest, hold: holdUntil ? { until: holdUntil, leadId: holdLeadId ?? undefined, name: holdName ?? undefined, by: holdBy ?? undefined, at: holdAt ?? undefined } : null };
}

type LeadChildren = {
  visits: { id: string; scheduledAt: Date; status: string; doneAt: Date | null; withName: string | null; feedback: string | null }[];
  history: { at: Date; by: string | null; stage: string; note: string | null }[];
};

export function leadOut<T extends LeadChildren>(l: T) {
  const { visits, history, ...rest } = l;
  return {
    ...rest,
    visits: visits.map((v) => ({ id: v.id, scheduledAt: v.scheduledAt, status: v.status, doneAt: v.doneAt, withName: v.withName ?? undefined, feedback: v.feedback ?? undefined })),
    history: history.map((h) => ({ at: h.at, by: h.by ?? undefined, stage: h.stage, note: h.note ?? undefined })),
  };
}

type BookingCols = { customerName: string | null; customerPhone: string | null; cancelAt: Date | null; cancelReason: string | null; cancelBy: string | null; cancelRefundMethod: string | null };

/** Booking header (any selection with the snapshot columns) in the API shape. */
export function bookingHead<T extends BookingCols>(b: T) {
  const { customerName, customerPhone, cancelAt, cancelReason, cancelBy, cancelRefundMethod, ...rest } = b;
  return {
    ...rest,
    customer: { name: customerName ?? undefined, phone: customerPhone ?? undefined },
    cancel: cancelAt ? { at: cancelAt, reason: cancelReason ?? undefined, by: cancelBy ?? undefined, refundMethod: cancelRefundMethod ?? undefined } : null,
  };
}

export const scheduleOut = (s: BookingRow['schedule'][number]) => {
  const { organizationId: _o, bookingId: _b, interestFor, ...rest } = s;
  return { ...rest, interestFor: interestFor.map((x) => ({ demandNumber: x.demandNumber, from: x.from, to: x.to, days: x.days, interestMinor: x.interestMinor })) };
};

export const payoutOut = (p: BookingRow['commissions'][number]['payouts'][number]) => ({
  id: p.id, at: p.at, grossMinor: p.grossMinor, tdsMinor: p.tdsMinor, netMinor: p.netMinor, method: p.method, reference: p.reference ?? undefined, journalId: p.journalId ?? undefined, by: p.by ?? undefined, idempotencyKey: p.idempotencyKey ?? undefined,
});

export const commissionOut = (c: BookingRow['commissions'][number]) => {
  const { organizationId: _o, bookingId: _b, payouts, ...rest } = c;
  return { ...rest, payouts: payouts.map(payoutOut) };
};

/** A full booking (BOOKING_INCLUDE): schedule, documents and commissions as arrays. */
export function bookingOut(b: BookingRow) {
  const { schedule, documents, commissions, ...head } = b;
  return {
    ...bookingHead(head),
    schedule: schedule.map(scheduleOut),
    documents: documents.map((d) => ({ key: d.key, label: d.label, status: d.status, note: d.note ?? undefined, at: d.at ?? undefined, by: d.by ?? undefined })),
    commissions: commissions.map(commissionOut),
  };
}
