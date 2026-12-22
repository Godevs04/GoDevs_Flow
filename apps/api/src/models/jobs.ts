/**
 * MongoDB-era hotel night-audit models, kept only until the hotel module moves to PostgreSQL: their
 * tables are defined in prisma/schema/jobs.prisma (night audits), where job runs also live now.
 */
import { ObjectId, tenantModel } from './tenant-model';

/** Automatic night audit for a hotel branch, run at a local (IST) time each day. */
export const NightAuditSchedule = tenantModel('NightAuditSchedule', 'hotelNightAuditSchedules', {
  branchId: { type: ObjectId, required: true },
  enabled: { type: Boolean, default: false },
  /** HH:MM in Asia/Kolkata. Before 12:00 audits the previous night; from 12:00 audits that day's night. */
  localTime: { type: String, default: '23:30' },
  updatedByName: String,
}, [[{ branchId: 1 }, { unique: true }]]);

/**
 * One record per branch per business date. `scheduledAt` is the claim that makes the automatic run
 * happen once per date even with several API instances; manual runs add to the same record.
 */
export const NightAuditRun = tenantModel('NightAuditRun', 'hotelNightAuditRuns', {
  branchId: { type: ObjectId, required: true },
  night: { type: String, required: true },
  /** Trigger of the latest run. */
  trigger: { type: String, enum: ['schedule', 'manual'] },
  status: { type: String, enum: ['running', 'done', 'failed'] },
  inHouse: Number,
  posted: Number,
  runs: Number,
  scheduledAt: Date,
  byName: String,
  error: String,
  finishedAt: Date,
}, [[{ branchId: 1, night: 1 }, { unique: true }], [{ night: -1 }]]);
