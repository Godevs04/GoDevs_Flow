/**
 * Books control: period locks and year-end closing, bank statement reconciliation and the fixed
 * asset register. Money is integer minor units (paise); every model is tenant-scoped.
 */
import { ObjectId, tenantModel } from './tenant-model';

const userRef = { type: ObjectId, ref: 'User' };

/** One per tenant: nothing may be posted on or before `lockedThrough`. */
export const BooksLock = tenantModel('BooksLock', 'booksLocks', {
  lockedThrough: Date,
  note: String,
  updatedBy: userRef,
}, [[{}, { unique: true }]]);

/** A financial year that has been closed: its P&L moved to retained earnings and its dates locked. */
export const YearClose = tenantModel('YearClose', 'yearCloses', {
  label: { type: String, required: true },
  start: { type: Date, required: true },
  end: { type: Date, required: true },
  status: { type: String, enum: ['closed', 'reopened'], default: 'closed' },
  netProfitMinor: { type: Number, default: 0 },
  journalId: ObjectId,
  journalNumber: String,
  reversalJournalId: ObjectId,
  closedBy: userRef,
  closedAt: Date,
  reopenedBy: userRef,
  reopenedAt: Date,
  reopenReason: String,
}, [[{ start: 1 }, { unique: true, partialFilterExpression: { status: 'closed' } }], [{ end: -1 }]]);

/** A line imported from a bank statement. Positive = money in (deposit), negative = money out. */
export const BankStatementLine = tenantModel('BankStatementLine', 'bankStatementLines', {
  accountId: { type: ObjectId, ref: 'Account', required: true },
  date: { type: Date, required: true },
  description: { type: String, required: true },
  reference: String,
  amountMinor: { type: Number, required: true },
  importBatch: String,
  /** Hash of account+date+amount+description+reference+occurrence, so a re-import is not duplicated. */
  fingerprint: { type: String, required: true },
  status: { type: String, enum: ['unmatched', 'matched', 'ignored'], default: 'unmatched' },
  journalId: ObjectId,
  journalNumber: String,
  matchedBy: userRef,
  matchedAt: Date,
  importedBy: userRef,
}, [
  [{ accountId: 1, fingerprint: 1 }, { unique: true }],
  [{ accountId: 1, date: 1 }],
  [{ accountId: 1, journalId: 1 }, { unique: true, partialFilterExpression: { journalId: { $type: 'objectId' } } }],
]);

export const DEPRECIATION_METHODS = ['slm', 'wdv'] as const;

export const FixedAsset = tenantModel('FixedAsset', 'fixedAssets', {
  code: { type: String, required: true },
  name: { type: String, required: true, trim: true },
  category: { type: String, default: 'Furniture & equipment' },
  /** Fixed asset account the cost sits in (default 1500). */
  accountCode: { type: String, default: '1500' },
  branchId: ObjectId,
  location: String,
  serialNo: String,
  supplierId: { type: ObjectId, ref: 'Supplier' },
  purchaseDate: { type: Date, required: true },
  /** Put to use on; depreciation runs from this month (full-month convention). */
  inUseFrom: { type: Date, required: true },
  costMinor: { type: Number, required: true },
  salvageMinor: { type: Number, default: 0 },
  method: { type: String, enum: DEPRECIATION_METHODS, default: 'slm' },
  /** SLM: useful life in months. */
  usefulLifeMonths: Number,
  /** WDV: annual rate in basis points (1500 = 15%). */
  wdvRateBps: Number,
  accumulatedMinor: { type: Number, default: 0 },
  /** Last month depreciated, YYYY-MM. */
  depreciatedThrough: String,
  status: { type: String, enum: ['active', 'disposed'], default: 'active' },
  acquisitionJournalId: ObjectId,
  disposal: {
    date: Date, proceedsMinor: Number, method: String, gainLossMinor: Number, journalId: ObjectId, note: String,
  },
  createdBy: userRef,
}, [[{ code: 1 }, { unique: true }], [{ status: 1 }]]);

/** One posted depreciation run per month; its schedule records each asset's charge. */
export const DepreciationRun = tenantModel('DepreciationRun', 'depreciationRuns', {
  month: { type: String, required: true },
  totalMinor: { type: Number, default: 0 },
  lines: [{ _id: false, assetId: ObjectId, code: String, name: String, amountMinor: Number, bookValueAfterMinor: Number }],
  journalId: ObjectId,
  journalNumber: String,
  postedBy: userRef,
}, [[{ month: 1 }, { unique: true }]]);
