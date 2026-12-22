/**
 * Workshop jobs are service job cards (JobCard, prisma/schema/services.prisma) carrying the workshop
 * extension columns. Every read and write the automobile module makes on a job card goes through this
 * store, which returns the API shape the web app reads (modules/services/views.ts jobOut), so the routes
 * do not depend on how the job card tables are laid out.
 */
import { db, inTransaction, type Prisma } from '../../db/client';
import type { JobCardStatus, WorkshopEstimateStatus, WorkshopInsuranceStatus } from '../../generated/prisma/client';
import { JOB_INCLUDE, jobOut, type JobView } from '../services/views';

export type WorkshopJob = JobView;
export type JobStatus = JobCardStatus;
export type EstimateStatus = WorkshopEstimateStatus;

/** The jobs a vehicle can have only one of at a time. */
export const OPEN: JobStatus[] = ['open', 'diagnosed', 'awaiting_parts', 'in_progress', 'ready'];

export interface PartInput {
  productId: string; name: string | null; qtyMilli: number; unitPriceMinor: number;
  warrantyCovered: boolean | null; warrantyMonths: number | null; warrantyKm: number | null; issuedAt: Date | null; issuedBy: string | null;
}
export interface LabourInput {
  productId: string | null; name: string | null; hoursMilli: number; unitPriceMinor: number;
  warrantyCovered: boolean | null; warrantyMonths: number | null; warrantyKm: number | null; technicianId: string | null; technician: string | null;
}
export interface EstimateEvent { action: string; at: Date; by: string; amountMinor: number; note?: string | null }
export interface JobEvent { status: string; at: Date; by: string; note?: string | null }
export interface Insurance { insurer?: string | null; policyNo?: string | null; claimNo?: string | null; surveyor?: string | null; approvedMinor?: number | null; status?: string | null }
export interface AdvanceEntry { key: string; receiptId: string; number: string; amountMinor: number; method: string; reference?: string; at: Date; by?: string }
type Technician = { employeeId: string; name: string };

export interface NewWorkshopJob {
  number: string; branchId: string; vehicleId: string; customerId: string; customer: { name: string | null; phone: string | null };
  asset: { kind?: string | null; brand?: string | null; model?: string | null; registrationNo?: string | null; serialNo?: string | null; notes?: string | null };
  complaint: string; complaints: { text: string; resolved: boolean }[]; inspection: { item: string; result: string; note?: string | null }[];
  odometerKm: number; fuelLevel?: string; technicians: Technician[]; technician?: string; priority: 'low' | 'normal' | 'high' | 'urgent'; promisedAt?: Date;
  insurance?: Insurance; estimate: { status: 'draft'; revision: 1; log: EstimateEvent[] }; history: JobEvent[]; createdBy?: string;
}

/** Guards an update: it applies only while the job still matches (otherwise `update` returns null). */
export interface JobGuard {
  status?: JobStatus;
  /** Current estimate status (null: none yet). */
  estimateStatus?: EstimateStatus | null;
  /** The part line at `index` still has this product and issue time (null: not issued). */
  part?: { index: number; productId: string | null; issuedAt: Date | null };
  /** The job still has exactly this many part lines. */
  partsCount?: number;
}

export interface JobPatch {
  set?: {
    status?: JobStatus; complaint?: string; complaints?: { text: string; resolved: boolean }[]; inspection?: { item: string; result: string; note?: string | null }[];
    diagnosis?: string | null; priority?: 'low' | 'normal' | 'high' | 'urgent'; promisedAt?: Date | null; insurance?: Insurance;
    nextService?: { dueDate: Date | null; dueKm: number | null }; technicians?: Technician[]; technician?: string | null; estimateMinor?: number;
  };
  estimate?: {
    status?: EstimateStatus; revision?: number; sentAt?: Date; sentMinor?: number; decidedAt?: Date; decidedBy?: string | null; via?: string | null;
    note?: string | null; approvedMinor?: number; recordedBy?: string | null;
  };
  /** Replaces the part lines (in order). */
  parts?: PartInput[];
  addPart?: PartInput;
  /** Replaces the labour lines (in order). */
  labour?: LabourInput[];
  /** Sets (or with nulls clears) the issue of one part line. */
  partIssue?: { index: number; issuedAt: Date | null; issuedBy: string | null };
  estimateLog?: EstimateEvent;
  history?: JobEvent;
  /** Records an advance taken against the job and adds it to advanceMinor. */
  advance?: AdvanceEntry;
}

class GuardFailed extends Error {}

const insuranceColumns = (i: Insurance) => ({
  insuranceInsurer: i.insurer ?? null, insurancePolicyNo: i.policyNo ?? null, insuranceClaimNo: i.claimNo ?? null, insuranceSurveyor: i.surveyor ?? null,
  insuranceApprovedMinor: i.approvedMinor ?? null, insuranceStatus: (i.status as WorkshopInsuranceStatus | undefined) ?? null,
});
const technicianRows = (t: Technician[]) => t.map((x, lineNo) => ({ lineNo, employeeId: x.employeeId, name: x.name }));
const partRows = (parts: PartInput[], from = 0) => parts.map((p, i) => ({ ...p, lineNo: from + i }));
const labourRows = (labour: LabourInput[]) => labour.map((l, lineNo) => ({ ...l, lineNo }));

async function full(id: string) {
  const j = await db().jobCard.findFirst({ where: { id }, include: JOB_INCLUDE });
  return j ? jobOut(j) : null;
}

const workshop = { vehicleId: { not: null } } as const;

export const workshopJobs = {
  /** Jobs of these vehicles that are still open (status open … ready). */
  async openFor(vehicleIds: string[]) {
    if (!vehicleIds.length) return [];
    const rows = await db().jobCard.findMany({ where: { vehicleId: { in: vehicleIds }, status: { in: OPEN } }, select: { id: true, vehicleId: true, number: true, status: true } });
    return rows.map((r) => ({ ...r, vehicleId: r.vehicleId! }));
  },

  /** Delivered job count per vehicle. */
  async deliveredCounts(vehicleIds: string[]) {
    if (!vehicleIds.length) return new Map<string, number>();
    const rows = await db().jobCard.groupBy({ by: ['vehicleId'], where: { vehicleId: { in: vehicleIds }, status: 'delivered' }, _count: { _all: true } });
    return new Map(rows.map((r) => [r.vehicleId!, r._count._all]));
  },

  /** First and latest odometer reading (> 0) per vehicle, by job creation time. */
  async odometerReadings(vehicleIds: string[]) {
    if (!vehicleIds.length) return [];
    const rows = await db().jobCard.findMany({ where: { vehicleId: { in: vehicleIds }, odometerKm: { gt: 0 } }, select: { vehicleId: true, odometerKm: true, createdAt: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    const by = new Map<string, { vehicleId: string; first: number; firstAt: Date; last: number; lastAt: Date }>();
    for (const r of rows) {
      const e = by.get(r.vehicleId!);
      if (e) Object.assign(e, { last: r.odometerKm!, lastAt: r.createdAt });
      else by.set(r.vehicleId!, { vehicleId: r.vehicleId!, first: r.odometerKm!, firstAt: r.createdAt, last: r.odometerKm!, lastAt: r.createdAt });
    }
    return [...by.values()];
  },

  /** A vehicle's jobs, newest first; optionally only `status`, excluding one job. */
  async ofVehicle(vehicleId: string, o: { status?: JobStatus; excludeId?: string; limit: number }) {
    const rows = await db().jobCard.findMany({
      where: { vehicleId, ...(o.status ? { status: o.status } : {}), ...(o.excludeId ? { id: { not: o.excludeId } } : {}) },
      include: JOB_INCLUDE, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: o.limit,
    });
    return rows.map(jobOut);
  },

  /** Open workshop jobs in the branch scope, matching `q` on number, registration, customer, model; by promise time then age. */
  async board(o: { branchWhere: Prisma.JobCardWhereInput; q: string; limit: number }) {
    const text = o.q ? { OR: (['number', 'assetRegistrationNo', 'customerName', 'customerPhone', 'assetModel'] as const).map((f) => ({ [f]: { contains: o.q, mode: 'insensitive' as const } })) } : {};
    const rows = await db().jobCard.findMany({
      where: { AND: [o.branchWhere, workshop, { status: { in: OPEN } }, text] },
      include: JOB_INCLUDE, orderBy: [{ promisedAt: { sort: 'asc', nulls: 'first' } }, { createdAt: 'asc' }], take: o.limit,
    });
    return rows.map(jobOut);
  },

  /** Workshop jobs delivered in the branch scope since `since` (by last update). */
  async countDelivered(o: { branchWhere: Prisma.JobCardWhereInput; since: Date }) {
    return db().jobCard.count({ where: { AND: [o.branchWhere, workshop, { status: 'delivered', updatedAt: { gte: o.since } }] } });
  },

  /** One workshop job (vehicleId set) within the branch scope. */
  async find(id: string, branchWhere: Prisma.JobCardWhereInput) {
    const j = await db().jobCard.findFirst({ where: { AND: [{ id }, workshop, branchWhere] }, include: JOB_INCLUDE });
    return j ? jobOut(j) : null;
  },

  async create(n: NewWorkshopJob) {
    const j = await db().jobCard.create({
      data: {
        number: n.number, branchId: n.branchId, customerId: n.customerId, customerName: n.customer.name, customerPhone: n.customer.phone, vehicleId: n.vehicleId,
        assetKind: n.asset.kind, assetBrand: n.asset.brand, assetModel: n.asset.model, assetRegistrationNo: n.asset.registrationNo, assetSerialNo: n.asset.serialNo, assetNotes: n.asset.notes,
        complaint: n.complaint, complaints: n.complaints, inspection: n.inspection as Prisma.InputJsonValue, odometerKm: n.odometerKm, fuelLevel: n.fuelLevel,
        technician: n.technician, priority: n.priority, promisedAt: n.promisedAt, createdBy: n.createdBy,
        ...(n.insurance ? insuranceColumns(n.insurance) : {}),
        estimateStatus: n.estimate.status, estimateRevision: n.estimate.revision,
        technicians: { create: technicianRows(n.technicians) },
        estimateLog: { create: n.estimate.log },
        history: { create: n.history },
      },
      include: JOB_INCLUDE,
    });
    return jobOut(j);
  },

  /** Applies `patch` atomically when `guard` still holds; null when it does not (someone else changed the job). */
  async update(id: string, guard: JobGuard, patch: JobPatch): Promise<WorkshopJob | null> {
    try {
      return await inTransaction(async () => {
        // Lock the job row and check the job-level guard in one statement.
        const locked = await db().jobCard.updateMany({
          where: { id, ...(guard.status ? { status: guard.status } : {}), ...(guard.estimateStatus !== undefined ? { estimateStatus: guard.estimateStatus } : {}) },
          data: { updatedAt: new Date() },
        });
        if (!locked.count) throw new GuardFailed();
        if (guard.partsCount !== undefined && (await db().jobCardPart.count({ where: { jobCardId: id } })) !== guard.partsCount) throw new GuardFailed();
        if (guard.part) {
          const p = await db().jobCardPart.findFirst({ where: { jobCardId: id, lineNo: guard.part.index }, select: { productId: true, issuedAt: true } });
          if (!p || p.productId !== guard.part.productId || +(p.issuedAt ?? 0) !== +(guard.part.issuedAt ?? 0)) throw new GuardFailed();
        }

        const s = patch.set ?? {};
        const e = patch.estimate ?? {};
        const data: Prisma.JobCardUncheckedUpdateInput = {
          ...(s.status !== undefined ? { status: s.status } : {}),
          ...(s.complaint !== undefined ? { complaint: s.complaint } : {}),
          ...(s.complaints !== undefined ? { complaints: s.complaints } : {}),
          ...(s.inspection !== undefined ? { inspection: s.inspection as Prisma.InputJsonValue } : {}),
          ...(s.diagnosis !== undefined ? { diagnosis: s.diagnosis } : {}),
          ...(s.priority !== undefined ? { priority: s.priority } : {}),
          ...(s.promisedAt !== undefined ? { promisedAt: s.promisedAt } : {}),
          ...(s.insurance !== undefined ? insuranceColumns(s.insurance) : {}),
          ...(s.nextService !== undefined ? { nextServiceDueDate: s.nextService.dueDate, nextServiceDueKm: s.nextService.dueKm } : {}),
          ...(s.technician !== undefined ? { technician: s.technician } : {}),
          ...(s.estimateMinor !== undefined ? { estimateMinor: s.estimateMinor } : {}),
          ...(e.status !== undefined ? { estimateStatus: e.status } : {}),
          ...(e.revision !== undefined ? { estimateRevision: e.revision } : {}),
          ...(e.sentAt !== undefined ? { estimateSentAt: e.sentAt } : {}),
          ...(e.sentMinor !== undefined ? { estimateSentMinor: e.sentMinor } : {}),
          ...(e.decidedAt !== undefined ? { estimateDecidedAt: e.decidedAt } : {}),
          ...(e.decidedBy !== undefined ? { estimateDecidedBy: e.decidedBy } : {}),
          ...(e.via !== undefined ? { estimateVia: e.via } : {}),
          ...(e.note !== undefined ? { estimateNote: e.note } : {}),
          ...(e.approvedMinor !== undefined ? { estimateApprovedMinor: e.approvedMinor } : {}),
          ...(e.recordedBy !== undefined ? { estimateRecordedBy: e.recordedBy } : {}),
          ...(patch.advance ? { advanceMinor: { increment: patch.advance.amountMinor } } : {}),
        };
        if (Object.keys(data).length) await db().jobCard.update({ where: { id }, data });

        if (s.technicians) {
          await db().jobCardTechnician.deleteMany({ where: { jobCardId: id } });
          await db().jobCardTechnician.createMany({ data: technicianRows(s.technicians).map((t) => ({ ...t, jobCardId: id })) });
        }
        if (patch.parts) {
          await db().jobCardPart.deleteMany({ where: { jobCardId: id } });
          if (patch.parts.length) await db().jobCardPart.createMany({ data: partRows(patch.parts).map((p) => ({ ...p, jobCardId: id })) });
        }
        if (patch.addPart) {
          const n = await db().jobCardPart.count({ where: { jobCardId: id } });
          await db().jobCardPart.create({ data: { ...partRows([patch.addPart], n)[0]!, jobCardId: id } });
        }
        if (patch.labour) {
          await db().jobCardLabour.deleteMany({ where: { jobCardId: id } });
          if (patch.labour.length) await db().jobCardLabour.createMany({ data: labourRows(patch.labour).map((l) => ({ ...l, jobCardId: id })) });
        }
        if (patch.partIssue) {
          await db().jobCardPart.updateMany({ where: { jobCardId: id, lineNo: patch.partIssue.index }, data: { issuedAt: patch.partIssue.issuedAt, issuedBy: patch.partIssue.issuedBy } });
        }
        if (patch.estimateLog) await db().jobCardEstimateLog.create({ data: { ...patch.estimateLog, jobCardId: id } });
        if (patch.history) await db().jobStatusEvent.create({ data: { ...patch.history, jobCardId: id } });
        if (patch.advance) {
          const a = patch.advance;
          await db().jobAdvance.create({ data: { jobCardId: id, key: a.key, receiptId: a.receiptId, number: a.number, amountMinor: a.amountMinor, method: a.method as never, reference: a.reference, at: a.at, by: a.by } });
        }
        return (await full(id))!;
      });
    } catch (e) {
      if (e instanceof GuardFailed) return null;
      throw e;
    }
  },
};
