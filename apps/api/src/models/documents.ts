/**
 * Documents pack: folders and stored documents with version history. File bytes live in the
 * storage adapter (local disk today, S3 later) under random keys; only metadata is in MongoDB.
 */
import { ObjectId, tenantModel } from './tenant-model';

const userRef = { type: ObjectId, ref: 'User' };

export const DOC_ENTITY_TYPES = ['general', 'invoice', 'supplier', 'employee', 'product', 'customer', 'project', 'online_order', 'reimbursement'] as const;

export const DocFolder = tenantModel('DocFolder', 'docFolders', {
  name: { type: String, required: true, trim: true },
  color: { type: String, default: 'violet' },
  archivedAt: Date,
}, [[{ name: 1 }, { unique: true }]]);

export const StoredDocument = tenantModel('StoredDocument', 'storedDocuments', {
  title: { type: String, required: true, trim: true },
  folderId: { type: ObjectId, ref: 'DocFolder' },
  entityType: { type: String, enum: DOC_ENTITY_TYPES, default: 'general' },
  entityId: ObjectId,
  /** Display label of the parent record at upload time (e.g. "INV/TNR/26-27/00012"). */
  entityLabel: String,
  branchId: ObjectId,
  note: String,
  currentVersion: { type: Number, default: 1 },
  versions: [{
    _id: false,
    version: { type: Number, required: true },
    storageKey: { type: String, required: true },
    originalName: String,
    mime: String,
    sizeBytes: Number,
    sha256: String,
    uploadedBy: userRef,
    uploadedByName: String,
    at: Date,
  }],
  deletedAt: Date,
  deletedBy: userRef,
  createdBy: userRef,
}, [[{ entityType: 1, entityId: 1, deletedAt: 1 }], [{ folderId: 1, deletedAt: 1 }], [{ title: 1 }]]);
