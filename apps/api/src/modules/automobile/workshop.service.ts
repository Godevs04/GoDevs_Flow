/**
 * Automobile workshop rules that apply to every job card opened from the vehicle register, whichever
 * screen moves it: estimate approval before work, parts issued before "ready", per-line warranty
 * (claims billed at zero, warranty given recorded on the invoice) and the vehicle's service record on delivery.
 */
import { db } from '../../db/client';
import { AppError } from '../../lib/errors';

type Line = { qtyMilli?: number | null; hoursMilli?: number | null; unitPriceMinor?: number | null; warrantyCovered?: boolean | null };
type PartLine = { productId?: unknown; name?: string | null; qtyMilli?: number | null; unitPriceMinor?: number | null; warrantyCovered?: boolean | null; warrantyMonths?: number | null; warrantyKm?: number | null; issuedAt?: Date | null };
type LabourLine = { productId?: unknown; name?: string | null; hoursMilli?: number | null; unitPriceMinor?: number | null; warrantyCovered?: boolean | null; warrantyMonths?: number | null; warrantyKm?: number | null };
export interface WorkshopJobLike {
  id: string;
  number: string;
  status: string;
  vehicleId?: string | null;
  odometerKm?: number | null;
  warranty?: boolean | null;
  parts: PartLine[];
  labour: LabourLine[];
  estimateMinor?: number | null;
  estimate?: { status?: string | null; approvedMinor?: number | null } | null;
  nextService?: { dueDate?: Date | null; dueKm?: number | null } | null;
  insurance?: { insurer?: string | null; claimNo?: string | null } | null;
}

/** What the customer pays before GST: warranty-claim lines (and parts on a warranty job) are free. */
export function chargeableEstimate(parts: Line[], labour: Line[], warrantyJob = false) {
  return parts.reduce((a, p) => a + (p.warrantyCovered || warrantyJob ? 0 : Math.round(((p.unitPriceMinor ?? 0) * (p.qtyMilli ?? 0)) / 1000)), 0)
    + labour.reduce((a, l) => a + (l.warrantyCovered ? 0 : Math.round(((l.unitPriceMinor ?? 0) * (l.hoursMilli ?? 0)) / 1000)), 0);
}

const GATED = ['awaiting_parts', 'in_progress', 'ready'];

/** Throws when a workshop job may not move to `status`. Non-vehicle jobs are unaffected. */
export function workshopStatusGuard(j: WorkshopJobLike, status: string) {
  if (!j.vehicleId) return;
  if (GATED.includes(status) && j.estimate?.status !== 'approved') {
    throw new AppError('INVALID_STATE', j.estimate?.status === 'rejected' ? 'The customer rejected the estimate. Revise it or cancel the job.' : 'The customer has not approved the estimate yet', { estimateStatus: j.estimate?.status });
  }
  if (status === 'ready') {
    const pending = j.parts.filter((p) => !p.issuedAt);
    if (pending.length) throw new AppError('INVALID_STATE', `Issue or remove ${pending.length} part line(s) before marking the vehicle ready`, { parts: pending.map((p) => p.name) });
  }
}

const fmtWarranty = (m?: number | null, km?: number | null) => [m ? `${m} mo` : '', km ? `${km.toLocaleString('en-IN')} km` : ''].filter(Boolean).join(' / ');

/** Invoice lines for a job: warranty-claim lines at zero and named so the invoice shows it. */
export function workshopInvoiceLines(j: WorkshopJobLike, labourFallbackId: string) {
  return [
    ...j.parts.map((p) => ({ productId: String(p.productId), qtyMilli: p.qtyMilli!, unitPriceMinor: j.warranty || p.warrantyCovered ? 0 : p.unitPriceMinor ?? 0, name: p.warrantyCovered ? `${p.name} (warranty replacement)`.slice(0, 120) : undefined })),
    ...j.labour.map((l) => ({ productId: String(l.productId ?? labourFallbackId), qtyMilli: l.hoursMilli!, unitPriceMinor: l.warrantyCovered ? 0 : l.unitPriceMinor ?? 0, name: `${l.name ?? 'Labour'}${l.warrantyCovered ? ' (under warranty)' : ''}`.slice(0, 120) })),
  ];
}

/** "Warranty: Brake pads 6 mo / 10,000 km; Labour 1 mo / 1,000 km" — what the workshop promised on this job. */
export function warrantyNote(j: WorkshopJobLike) {
  const given = [
    ...j.parts.filter((p) => !p.warrantyCovered && (p.warrantyMonths || p.warrantyKm)).map((p) => `${p.name} ${fmtWarranty(p.warrantyMonths, p.warrantyKm)}`),
    ...j.labour.filter((l) => !l.warrantyCovered && (l.warrantyMonths || l.warrantyKm)).map((l) => `${l.name} ${fmtWarranty(l.warrantyMonths, l.warrantyKm)}`),
  ];
  return given.length ? `Warranty: ${given.join('; ')}` : '';
}

export async function workshopSettings() {
  const s = await db().workshopSettings.findFirst();
  return {
    serviceIntervalMonths: s?.serviceIntervalMonths ?? 6,
    serviceIntervalKm: s?.serviceIntervalKm ?? 10_000,
    labourWarrantyMonths: s?.labourWarrantyMonths ?? 1,
    labourWarrantyKm: s?.labourWarrantyKm ?? 1_000,
    labourRateMinor: s?.labourRateMinor ?? 60_000,
    inspectionItems: s?.inspectionItems?.length ? s.inspectionItems : DEFAULT_INSPECTION,
  };
}

export const DEFAULT_INSPECTION = [
  'Engine oil level & condition', 'Coolant level', 'Brake fluid', 'Battery & terminals', 'Front brake pads', 'Rear brakes', 'Tyres & tread depth', 'Spare wheel',
  'Wipers & washer', 'Head & tail lamps', 'Horn', 'AC cooling', 'Suspension & steering play', 'Underbody leaks', 'Body dents & scratches',
];

/**
 * Records the service on the vehicle: odometer, last service, and when the next one is due. Call it in
 * the delivery transaction (db() joins it).
 */
export async function afterWorkshopDelivery(j: WorkshopJobLike, at = new Date()) {
  if (!j.vehicleId) return;
  const v = await db().vehicle.findFirst({ where: { id: j.vehicleId }, select: { id: true, odometerKm: true } });
  if (!v) return;
  const s = await workshopSettings();
  const odo = Math.max(v.odometerKm ?? 0, j.odometerKm ?? 0);
  const due = j.nextService?.dueDate ?? new Date(at.getFullYear(), at.getMonth() + s.serviceIntervalMonths, at.getDate(), 10);
  const dueKm = j.nextService?.dueKm ?? (odo ? odo + s.serviceIntervalKm : null);
  await db().vehicle.update({
    where: { id: v.id },
    data: {
      odometerKm: odo, odometerAt: at, lastServiceAt: at, lastJobId: j.id, nextServiceDate: due, nextServiceKm: dueKm,
      lastReminderAt: null, lastReminderBy: null, lastReminderOutcome: null, lastReminderNote: null,
    },
  });
}
