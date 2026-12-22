/**
 * Workshop jobs are service job cards (JobCard, owned by the services pack: prisma/schema/services.prisma).
 * Every read and write the automobile module makes on a job card goes through this store, in the API
 * shape the web app reads (`id`, nested `customer`, `asset`, `estimate` with its `log`, `parts`,
 * `labour`, `history`…), so the routes do not depend on how the job card tables are laid out.
 *
 * PENDING: the JobCard schema is not in this tree yet. Until it lands every function here refuses with
 * a clear error; implementing them against db().jobCard (and its child tables) is the only change the
 * workshop needs. Each function documents the rule it must keep.
 */
import { AppError } from '../../lib/errors';

export type JobStatus = 'open' | 'diagnosed' | 'awaiting_parts' | 'in_progress' | 'ready' | 'delivered' | 'cancelled';
export type EstimateStatus = 'draft' | 'sent' | 'approved' | 'rejected';

export interface WorkshopPart {
  productId: string | null; name: string | null; qtyMilli: number; unitPriceMinor: number;
  warrantyCovered: boolean; warrantyMonths: number | null; warrantyKm: number | null; issuedAt: Date | null; issuedBy: string | null;
}
export interface WorkshopLabour {
  productId: string | null; name: string | null; hoursMilli: number; unitPriceMinor: number;
  warrantyCovered: boolean; warrantyMonths: number | null; warrantyKm: number | null; technicianId: string | null; technician: string | null;
}
export interface EstimateEvent { action: string; at: Date; by: string; amountMinor: number; note?: string | null }
export interface JobEvent { status: string; at: Date; by: string; note?: string | null }
export interface Estimate {
  status: EstimateStatus | null; revision: number | null; sentAt: Date | null; sentMinor: number | null; decidedAt: Date | null; decidedBy: string | null;
  via: string | null; note: string | null; approvedMinor: number | null; recordedBy: string | null; log: EstimateEvent[];
}
export interface Insurance { insurer?: string | null; policyNo?: string | null; claimNo?: string | null; surveyor?: string | null; approvedMinor?: number | null; status?: string | null }
export interface AdvanceEntry { key: string; receiptId: string; number: string; amountMinor: number; method: string; reference?: string; at: Date; by?: string }

export interface WorkshopJob {
  id: string; number: string; branchId: string; status: JobStatus;
  customerId: string | null; customer: { name: string | null; phone: string | null };
  asset: { kind: string | null; brand: string | null; model: string | null; registrationNo: string | null; serialNo: string | null; notes: string | null };
  vehicleId: string | null; odometerKm: number | null; fuelLevel: string | null;
  complaint: string | null; complaints: { text: string; resolved: boolean }[]; inspection: { item: string; result: string; note?: string | null }[];
  diagnosis: string | null; technicians: { employeeId: string; name: string }[]; technician: string | null;
  priority: string; promisedAt: Date | null;
  parts: WorkshopPart[]; labour: WorkshopLabour[];
  estimateMinor: number; advanceMinor: number; warranty: boolean;
  estimate: Estimate; insurance: Insurance | null; nextService: { dueDate: Date | null; dueKm: number | null } | null;
  advances: AdvanceEntry[];
  invoiceId: string | null; invoiceNumber: string | null; history: JobEvent[];
  createdAt: Date; updatedAt: Date;
}

export interface NewWorkshopJob {
  number: string; branchId: string; vehicleId: string; customerId: string; customer: { name: string | null; phone: string | null };
  asset: Partial<WorkshopJob['asset']>; complaint: string; complaints: { text: string; resolved: boolean }[]; inspection: WorkshopJob['inspection'];
  odometerKm: number; fuelLevel?: string; technicians: { employeeId: string; name: string }[]; technician?: string; priority: string; promisedAt?: Date;
  insurance?: Insurance; estimate: { status: 'draft'; revision: 1; log: EstimateEvent[] }; history: JobEvent[]; createdBy?: string;
}

/** Guards an update: it applies only while the job still matches (otherwise `update` returns null). */
export interface JobGuard {
  status?: JobStatus;
  /** Current estimate status (null: none yet). */
  estimateStatus?: EstimateStatus | null;
  /** The part line at `index` still has this product and issue time (null: not issued). */
  part?: { index: number; productId: string | null; issuedAt: Date | null };
  /** The part lines are still exactly these (count and order). */
  partsCount?: number;
}

export interface JobPatch {
  set?: Partial<Pick<WorkshopJob, 'status' | 'complaint' | 'complaints' | 'inspection' | 'diagnosis' | 'priority' | 'promisedAt' | 'insurance' | 'nextService' | 'technicians' | 'technician' | 'estimateMinor'>>;
  estimate?: Partial<Omit<Estimate, 'log'>>;
  /** Replaces the part lines (in order). */
  parts?: WorkshopPart[];
  addPart?: WorkshopPart;
  /** Replaces the labour lines (in order). */
  labour?: WorkshopLabour[];
  /** Sets (or with nulls clears) the issue of one part line. */
  partIssue?: { index: number; issuedAt: Date | null; issuedBy: string | null };
  estimateLog?: EstimateEvent;
  history?: JobEvent;
  /** Records an advance taken against the job and adds it to advanceMinor. */
  advance?: AdvanceEntry;
}

const pending = (): never => {
  throw new AppError('INVALID_STATE', 'Workshop jobs are not available yet: the job card schema (services pack) has not landed in this build');
};

export const workshopJobs = {
  /** Jobs of these vehicles that are still open (status open … ready). */
  async openFor(vehicleIds: string[]): Promise<{ id: string; vehicleId: string; number: string; status: JobStatus }[]> {
    return vehicleIds.length ? pending() : [];
  },
  /** Delivered job count per vehicle. */
  async deliveredCounts(vehicleIds: string[]): Promise<Map<string, number>> {
    return vehicleIds.length ? pending() : new Map();
  },
  /** First and latest odometer reading (> 0) per vehicle, by job creation time. */
  async odometerReadings(vehicleIds: string[]): Promise<{ vehicleId: string; first: number; firstAt: Date; last: number; lastAt: Date }[]> {
    return vehicleIds.length ? pending() : [];
  },
  /** A vehicle's jobs, newest first; optionally only `status`, excluding one job. */
  async ofVehicle(_vehicleId: string, _o: { status?: JobStatus; excludeId?: string; limit: number }): Promise<WorkshopJob[]> {
    return pending();
  },
  /** Open workshop jobs (vehicleId set) in the branch scope, matching ?q on number, registration, customer, model; by promise time then age. */
  async board(_o: { branchWhere: Record<string, unknown>; q: string; limit: number }): Promise<WorkshopJob[]> {
    return pending();
  },
  /** Workshop jobs delivered in the branch scope since `since` (by last update). */
  async countDelivered(_o: { branchWhere: Record<string, unknown>; since: Date }): Promise<number> {
    return pending();
  },
  /** One workshop job (vehicleId set) within the branch scope. */
  async find(_id: string, _branchWhere: Record<string, unknown>): Promise<WorkshopJob | null> {
    return pending();
  },
  async create(_job: NewWorkshopJob): Promise<WorkshopJob> {
    return pending();
  },
  /** Applies `patch` atomically when `guard` still holds; null when it does not (someone else changed the job). */
  async update(_id: string, _guard: JobGuard, _patch: JobPatch): Promise<WorkshopJob | null> {
    return pending();
  },
};

/**
 * HR employees (hr.prisma, HR pack). Until that schema is in this tree the delegate is typed here by the
 * fields the workshop reads; replace with db().employee once Employee lands.
 */
export type EmployeeRef = { id: string; name: string; designation: string | null; department: string | null; branchId: string | null };
export type EmployeeDelegate = { findMany(args: { where: Record<string, unknown>; select: Record<string, true>; orderBy?: Record<string, 'asc' | 'desc'> }): Promise<EmployeeRef[]> };
