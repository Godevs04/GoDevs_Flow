/**
 * No-code customisation engine. Configuration is plain, Zod-validated data (see
 * `@godevsflow/shared/customization`); every save creates an immutable version so admins can view
 * history and roll back. Nothing stored here is ever executed.
 */
import { Schema } from 'mongoose';
import { ObjectId, tenantModel } from './tenant-model';

const Mixed = Schema.Types.Mixed;

/** Current configuration per (kind, key): e.g. fields/customer, workflows/po-approval, dashboard/role-…. */
export const CustomConfig = tenantModel('CustomConfig', 'customConfigs', {
  kind: { type: String, required: true, enum: ['fields', 'forms', 'workflows', 'dashboard', 'navigation', 'notifications'] },
  key: { type: String, required: true },
  version: { type: Number, required: true },
  data: { type: Mixed, required: true },
  status: { type: String, enum: ['active', 'archived'], default: 'active' },
  updatedBy: ObjectId,
  updatedByName: String,
}, [[{ kind: 1, key: 1 }, { unique: true }], [{ kind: 1, status: 1 }]]);

/** Append-only history of every configuration version. */
export const CustomConfigVersion = tenantModel('CustomConfigVersion', 'customConfigVersions', {
  kind: { type: String, required: true },
  key: { type: String, required: true },
  version: { type: Number, required: true },
  data: { type: Mixed },
  action: { type: String, enum: ['save', 'rollback', 'archive', 'restore'], default: 'save' },
  fromVersion: Number,
  note: String,
  createdBy: ObjectId,
  createdByName: String,
}, [[{ kind: 1, key: 1, version: -1 }, { unique: true }]]);

/** Personal home layout (one per user); role defaults live in CustomConfig kind=dashboard. */
export const UserDashboard = tenantModel('UserDashboard', 'userDashboards', {
  userId: { type: ObjectId, required: true },
  data: { type: Mixed, required: true },
  version: { type: Number, default: 1 },
}, [[{ userId: 1 }, { unique: true }]]);

export const FormSubmission = tenantModel('FormSubmission', 'formSubmissions', {
  formKey: { type: String, required: true },
  formVersion: { type: Number, required: true },
  number: { type: String, required: true },
  values: { type: Mixed, required: true },
  branchId: ObjectId,
  submittedBy: ObjectId,
  submittedByName: String,
}, [[{ formKey: 1, createdAt: -1 }], [{ number: 1 }, { unique: true }]]);

/**
 * A workflow work item: an approval that holds a record, or a task assigned to a person.
 * Approvals block the record's own approval step until decided.
 */
export const WorkflowTask = tenantModel('WorkflowTask', 'workflowTasks', {
  kind: { type: String, enum: ['approval', 'task'], required: true },
  status: { type: String, enum: ['pending', 'approved', 'rejected', 'done', 'superseded'], default: 'pending' },
  workflowKey: { type: String, required: true },
  workflowName: String,
  workflowVersion: Number,
  trigger: String,
  entity: { type: String, required: true },
  entityId: { type: ObjectId, required: true },
  entityLabel: String,
  link: String,
  summary: String,
  note: String,
  payload: Mixed,
  branchId: ObjectId,
  assignee: { kind: { type: String, enum: ['role', 'user'] }, id: ObjectId, name: String },
  escalation: { afterHours: Number, to: { kind: { type: String, enum: ['role', 'user'] }, id: ObjectId, name: String } },
  escalateAt: Date,
  escalatedAt: Date,
  requestedBy: ObjectId,
  requestedByName: String,
  decidedBy: ObjectId,
  decidedByName: String,
  decidedAt: Date,
  comment: String,
}, [[{ status: 1, kind: 1, createdAt: -1 }], [{ entity: 1, entityId: 1, status: 1 }], [{ 'assignee.id': 1, status: 1 }], [{ status: 1, escalateAt: 1 }]]);

/** In-app notification for one user (fan-out of roles happens at delivery time). */
export const Notification = tenantModel('Notification', 'notifications', {
  userId: { type: ObjectId, required: true },
  event: String,
  title: { type: String, required: true },
  body: String,
  link: String,
  readAt: Date,
  /**
   * One entry per channel. status: delivered (in-app) | queued | retrying | sent | failed | skipped.
   * `log` keeps every attempt (time, outcome, provider id or error) for the delivery log.
   */
  deliveries: [{
    _id: false, channel: String, status: String, to: String, detail: String, attempts: Number, providerId: String, updatedAt: Date,
    log: [{ _id: false, at: Date, status: String, detail: String }],
  }],
}, [[{ userId: 1, createdAt: -1 }], [{ userId: 1, readAt: 1 }]]);

/** Log of workflow evaluations, for the builder's "recent runs" view. */
export const WorkflowRun = tenantModel('WorkflowRun', 'workflowRuns', {
  workflowKey: { type: String, required: true },
  workflowVersion: Number,
  trigger: String,
  entity: String,
  entityId: ObjectId,
  entityLabel: String,
  matched: Boolean,
  actions: [String],
  error: String,
}, [[{ workflowKey: 1, createdAt: -1 }]]);
