/**
 * API shapes of clinic records. Snapshots and vitals are columns, child tables replace the old embedded
 * arrays; the web app reads them nested and under the old names (`patient`, `vitals`, `schedule`,
 * `orders`, `history`, `prescription`, `addenda`), with clinic days as YYYY-MM-DD.
 */
import type { Prisma } from '../../generated/prisma/client';

/** A clinic day (YYYY-MM-DD) as a DATE column value, and back. */
export const dayDate = (day: string) => new Date(`${day}T00:00:00Z`);
export const dayStr = (d: Date) => d.toISOString().slice(0, 10);

export const DOCTOR_INCLUDE = { schedule: { orderBy: { lineNo: 'asc' } } } as const satisfies Prisma.DoctorInclude;
export const VISIT_INCLUDE = {
  orders: { orderBy: { lineNo: 'asc' } },
  history: { orderBy: [{ at: 'asc' }, { id: 'asc' }] },
} as const satisfies Prisma.ClinicVisitInclude;
export const RECORD_INCLUDE = {
  prescription: { orderBy: { lineNo: 'asc' } },
  addenda: { orderBy: [{ at: 'asc' }, { id: 'asc' }] },
} as const satisfies Prisma.ConsultationRecordInclude;

type Session = { weekday: number; start: string; end: string };

export function doctorOut<T extends { schedule: Session[] }>(d: T) {
  return { ...d, schedule: d.schedule.map((s) => ({ weekday: s.weekday, start: s.start, end: s.end })) };
}

type VisitFlat = {
  day: Date; patientName?: string; patientMrn?: string; patientPhone?: string | null; patientAllergies?: string[];
  orders?: { productId: string; name: string; qtyMilli: number }[];
  history?: { status: string; at: Date; by: string | null }[];
};

/** A visit (any selection that includes `day`) in the API shape. */
export function visitOut<T extends VisitFlat>(v: T) {
  const { patientName, patientMrn, patientPhone, patientAllergies, orders, history, day, ...rest } = v;
  return {
    ...(rest as Omit<T, keyof VisitFlat>),
    day: dayStr(day),
    ...(patientName !== undefined ? { patient: { name: patientName, mrn: patientMrn, phone: patientPhone ?? undefined, allergies: patientAllergies ?? [] } } : {}),
    ...(orders ? { orders: orders.map((o) => ({ productId: o.productId, name: o.name, qtyMilli: o.qtyMilli })) } : {}),
    ...(history ? { history: history.map((h) => ({ status: h.status, at: h.at, by: h.by ?? undefined })) } : {}),
  };
}

type RecordFlat = {
  bpSystolic: number | null; bpDiastolic: number | null; pulse: number | null; respRate: number | null; spo2: number | null;
  tempDeciC: number | null; weightGrams: number | null; heightCm: number | null; followUpOn: Date | null;
  prescription: { productId: string | null; drug: string; dose: string | null; frequency: string | null; duration: string | null; instructions: string | null }[];
  addenda: { at: Date; by: string | null; text: string }[];
};

/** A consultation record (RECORD_INCLUDE) in the API shape. */
export function recordOut<T extends RecordFlat>(r: T) {
  const { bpSystolic, bpDiastolic, pulse, respRate, spo2, tempDeciC, weightGrams, heightCm, followUpOn, prescription, addenda, ...rest } = r;
  const vitals = Object.fromEntries(Object.entries({ bpSystolic, bpDiastolic, pulse, respRate, spo2, tempDeciC, weightGrams, heightCm }).filter(([, x]) => x != null)) as Partial<Record<'bpSystolic' | 'bpDiastolic' | 'pulse' | 'respRate' | 'spo2' | 'tempDeciC' | 'weightGrams' | 'heightCm', number>>;
  return {
    ...(rest as Omit<T, keyof RecordFlat>),
    vitals,
    followUpOn: followUpOn ? dayStr(followUpOn) : null,
    prescription: prescription.map((p) => ({ productId: p.productId ?? undefined, drug: p.drug, dose: p.dose ?? undefined, frequency: p.frequency ?? undefined, duration: p.duration ?? undefined, instructions: p.instructions ?? undefined })),
    addenda: addenda.map((a) => ({ at: a.at, by: a.by ?? undefined, text: a.text })),
  };
}
