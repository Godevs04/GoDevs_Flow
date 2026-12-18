import mongoose, { Schema, type SchemaDefinition } from 'mongoose';
import { tenantRef, tenantScopedPlugin } from '../lib/tenant-plugin';

export const ObjectId = Schema.Types.ObjectId;
export const opts = { timestamps: true, versionKey: false as const };
export const addressDef = { line1: String, line2: String, city: String, state: String, postalCode: String, country: { type: String, default: 'IN' } };

/**
 * Defines a tenant-owned model: adds `organizationId`, the isolation plugin, and indexes that
 * always lead with `organizationId` so per-tenant queries stay index-backed.
 */
export function tenantModel<const T extends SchemaDefinition>(
  name: string,
  collection: string,
  definition: T,
  indexes: [Record<string, 1 | -1>, mongoose.IndexOptions?][] = [],
) {
  const schema = new Schema({ ...tenantRef, ...definition } as typeof tenantRef & T, opts);
  schema.plugin(tenantScopedPlugin);
  for (const [fields, o] of indexes) schema.index({ organizationId: 1, ...fields }, Object.keys(fields).length ? o : { ...o, name: 'organizationId_singleton' });
  return mongoose.model(name, schema, collection);
}

/** Embedded money/tax totals shared by sales and purchase documents (integer minor units). */
export const totalsDef = {
  subtotalMinor: { type: Number, default: 0 },
  discountMinor: { type: Number, default: 0 },
  taxableMinor: { type: Number, default: 0 },
  cgstMinor: { type: Number, default: 0 },
  sgstMinor: { type: Number, default: 0 },
  igstMinor: { type: Number, default: 0 },
  cessMinor: { type: Number, default: 0 },
  taxMinor: { type: Number, default: 0 },
  roundOffMinor: { type: Number, default: 0 },
  totalMinor: { type: Number, default: 0 },
} as const;

export const taxSummaryDef = [{ _id: false, taxRate: Number, taxableMinor: Number, cgstMinor: Number, sgstMinor: Number, igstMinor: Number, cessMinor: Number }];

export const lineTaxDef = {
  grossMinor: Number,
  discountMinor: { type: Number, default: 0 },
  taxableMinor: Number,
  cgstMinor: Number,
  sgstMinor: Number,
  igstMinor: Number,
  cessMinor: Number,
  totalMinor: Number,
} as const;
