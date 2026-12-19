/**
 * Background jobs: user-started job runs (exports and other heavy work) and the hotel night-audit
 * schedule and its per-night run log. Tenant-scoped through `tenantModel`.
 */
import { Schema } from 'mongoose';
import { ObjectId, tenantModel } from './tenant-model';

export const JOB_STATUSES = ['queued', 'running', 'succeeded', 'failed'] as const;

/** One run of a user-started job. Visible only to the user who started it. */
export const JobRun = tenantModel('JobRun', 'jobRuns', {
  type: { type: String, required: true },
  label: { type: String, required: true },
  status: { type: String, enum: JOB_STATUSES, default: 'queued' },
  /** 0–100. */
  progress: { type: Number, default: 0 },
  input: { type: Schema.Types.Mixed, default: {} },
  startedBy: { type: ObjectId, required: true },
  startedByName: String,
  attempts: { type: Number, default: 0 },
  result: {
    summary: String,
    rows: Number,
    file: {
      storageKey: String,
      filename: String,
      contentType: String,
      sizeBytes: Number,
    },
  },
  error: String,
  startedAt: Date,
  finishedAt: Date,
  /** The result file is downloadable until then. */
  expiresAt: Date,
}, [[{ startedBy: 1, createdAt: -1 }], [{ status: 1, createdAt: -1 }]]);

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
