/**
 * API shapes of job cards, appointments and the advances shared with alterations. Snapshots and value
 * objects are columns (customerName, assetSerialNo, estimateStatus, insuranceClaimNo…); the web app reads
 * them nested, and reads child tables under the old array names. The automobile workshop reads job cards
 * through these too.
 */
import { db } from '../../db/client';
import type { Prisma } from '../../generated/prisma/client';
import type { AdvanceHolder } from '../sales/advances.service';

export const JOB_INCLUDE = {
  parts: { orderBy: { lineNo: 'asc' } },
  labour: { orderBy: { lineNo: 'asc' } },
  technicians: { orderBy: { lineNo: 'asc' } },
  estimateLog: { orderBy: { at: 'asc' } },
  history: { orderBy: { at: 'asc' } },
  advances: { orderBy: { at: 'asc' } },
  advanceRefunds: { orderBy: { at: 'asc' } },
} as const satisfies Prisma.JobCardInclude;

const _fullJob = (id: string) => db().jobCard.findFirst({ where: { id }, include: JOB_INCLUDE });
export type JobRow = NonNullable<Awaited<ReturnType<typeof _fullJob>>>;

const drop = <T extends object, K extends string>(row: T, keys: readonly K[]) => {
  const out = { ...row } as Record<string, unknown>;
  for (const k of keys) delete out[k];
  return out as Omit<T, K>;
};
const CHILD = ['id', 'organizationId', 'jobCardId', 'alterationId', 'appointmentId', 'lineNo'] as const;

/** Status history entry, advance and refund in the API shape (shared with alterations). */
export const historyOut = (h: { status: string; at: Date; by: string | null; note: string | null }) => ({ status: h.status, at: h.at, by: h.by, note: h.note });
export const advanceOut = (a: { key: string; receiptId: string; number: string; amountMinor: number; method: string | null; reference: string | null; at: Date; by: string | null }) =>
  ({ key: a.key, receiptId: a.receiptId, number: a.number, amountMinor: a.amountMinor, method: a.method, reference: a.reference, at: a.at, by: a.by });
export const refundOut = (r: { key: string; journalId: string | null; amountMinor: number; method: string | null; at: Date; by: string | null; note: string | null }) =>
  ({ key: r.key, journalId: r.journalId, amountMinor: r.amountMinor, method: r.method, at: r.at, by: r.by, note: r.note });

const FLAT = [
  'customerName', 'customerPhone', 'assetKind', 'assetBrand', 'assetModel', 'assetSerialNo', 'assetRegistrationNo', 'assetNotes',
  'estimateStatus', 'estimateRevision', 'estimateSentAt', 'estimateSentMinor', 'estimateDecidedAt', 'estimateDecidedBy', 'estimateVia', 'estimateNote', 'estimateApprovedMinor', 'estimateRecordedBy',
  'insuranceInsurer', 'insurancePolicyNo', 'insuranceClaimNo', 'insuranceSurveyor', 'insuranceApprovedMinor', 'insuranceStatus', 'nextServiceDueDate', 'nextServiceDueKm',
  'parts', 'labour', 'technicians', 'estimateLog', 'history', 'advances', 'advanceRefunds',
] as const;

const u = <T>(v: T | null | undefined) => v ?? undefined;

/** A full job card (JOB_INCLUDE) in the API shape. */
export function jobOut(j: JobRow) {
  const has = (...v: unknown[]) => v.some((x) => x !== null && x !== undefined);
  return {
    ...drop(j, FLAT),
    customer: { name: u(j.customerName), phone: u(j.customerPhone) },
    asset: { kind: u(j.assetKind), brand: u(j.assetBrand), model: u(j.assetModel), serialNo: u(j.assetSerialNo), registrationNo: u(j.assetRegistrationNo), notes: u(j.assetNotes) },
    complaints: (j.complaints as { text: string; resolved: boolean }[] | null) ?? [],
    inspection: (j.inspection as { item: string; result: string; note?: string }[] | null) ?? [],
    parts: j.parts.map((p) => drop(p, CHILD)),
    labour: j.labour.map((l) => drop(l, CHILD)),
    technicians: j.technicians.map((t) => ({ employeeId: t.employeeId, name: t.name })),
    estimate: has(j.estimateStatus, j.estimateRevision) || j.estimateLog.length
      ? {
        status: u(j.estimateStatus), revision: u(j.estimateRevision), sentAt: u(j.estimateSentAt), sentMinor: u(j.estimateSentMinor), decidedAt: u(j.estimateDecidedAt), decidedBy: u(j.estimateDecidedBy),
        via: u(j.estimateVia), note: u(j.estimateNote), approvedMinor: u(j.estimateApprovedMinor), recordedBy: u(j.estimateRecordedBy),
        log: j.estimateLog.map((l) => ({ action: l.action, at: l.at, by: l.by, amountMinor: l.amountMinor, note: l.note })),
      }
      : null,
    insurance: has(j.insuranceInsurer, j.insurancePolicyNo, j.insuranceClaimNo, j.insuranceSurveyor, j.insuranceApprovedMinor, j.insuranceStatus)
      ? { insurer: u(j.insuranceInsurer), policyNo: u(j.insurancePolicyNo), claimNo: u(j.insuranceClaimNo), surveyor: u(j.insuranceSurveyor), approvedMinor: u(j.insuranceApprovedMinor), status: u(j.insuranceStatus) }
      : null,
    nextService: has(j.nextServiceDueDate, j.nextServiceDueKm) ? { dueDate: u(j.nextServiceDueDate), dueKm: u(j.nextServiceDueKm) } : null,
    history: j.history.map(historyOut),
    advances: j.advances.map(advanceOut),
    advanceRefunds: j.advanceRefunds.map(refundOut),
  };
}
export type JobView = ReturnType<typeof jobOut>;

/** What sales/advances.service needs to post receipts, refunds and apply advances for a job or an alteration. */
export function advanceHolder(h: {
  id: string; number: string; branchId: string; customerId: string | null; customerName: string | null;
  advanceMinor: number; advanceAppliedMinor: number; advanceRefundedMinor: number; advanceKeptMinor: number;
  advances: { key: string; receiptId: string; amountMinor: number }[];
}): AdvanceHolder {
  return {
    id: h.id, number: h.number, branchId: h.branchId, customerId: h.customerId, customer: { name: h.customerName },
    advanceMinor: h.advanceMinor, advanceAppliedMinor: h.advanceAppliedMinor, advanceRefundedMinor: h.advanceRefundedMinor, advanceKeptMinor: h.advanceKeptMinor,
    advances: h.advances.map((a) => ({ key: a.key, receiptId: a.receiptId, amountMinor: a.amountMinor })),
  };
}

export const APPOINTMENT_INCLUDE = { services: { orderBy: { lineNo: 'asc' } } } as const satisfies Prisma.AppointmentInclude;
const _fullAppointment = (id: string) => db().appointment.findFirst({ where: { id }, include: APPOINTMENT_INCLUDE });
export type AppointmentRow = NonNullable<Awaited<ReturnType<typeof _fullAppointment>>>;

/** An appointment in the API shape: `customer`, `services`, and `serviceIds` derived from the services. */
export function appointmentOut(a: AppointmentRow) {
  const { customerName, customerPhone, services, ...rest } = a;
  return {
    ...rest,
    customer: { name: u(customerName), phone: u(customerPhone) },
    serviceIds: services.map((s) => s.productId),
    services: services.map((s) => ({ productId: s.productId, name: s.name, minutes: s.minutes, priceMinor: s.priceMinor })),
  };
}
