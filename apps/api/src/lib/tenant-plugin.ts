import { Schema, type Types, type Query, type Aggregate } from 'mongoose';
import { currentTenant, isBypassed } from './tenant-context';

/**
 * Structural tenant isolation for every tenant-owned model.
 *
 * - Requires an indexed `organizationId` (see `tenantRef`).
 * - Injects the current tenant into every query filter, aggregate pipeline and insert.
 * - Throws when a tenant model is touched outside a tenant context (unless explicitly bypassed),
 *   so a forgotten filter fails loudly instead of leaking data.
 */
/** Spread into every tenant-owned schema definition so `organizationId` is typed. */
export const tenantRef = {
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true, immutable: true },
} as const;

const QUERY_OPS = [
  'find',
  'findOne',
  'findOneAndUpdate',
  'findOneAndDelete',
  'findOneAndReplace',
  'countDocuments',
  'updateOne',
  'updateMany',
  'deleteOne',
  'deleteMany',
  'replaceOne',
  'distinct',
] as const;

export class TenantIsolationError extends Error {}

function requireTenant(modelName: string) {
  const tenant = currentTenant();
  if (tenant) return tenant.organizationId;
  if (isBypassed()) return undefined;
  throw new TenantIsolationError(`Tenant-scoped model "${modelName}" accessed without a tenant context`);
}

function sameId(a: unknown, b: Types.ObjectId) {
  return a != null && String(a) === String(b);
}

export function tenantScopedPlugin(schema: Schema) {
  if (!schema.path('organizationId')) throw new Error('Tenant-scoped schemas must spread `tenantRef` into their definition');

  for (const op of QUERY_OPS) {
    schema.pre(op, function (this: Query<unknown, unknown>) {
      const orgId = requireTenant(this.model.modelName);
      if (!orgId) return;
      const filter = this.getFilter() as Record<string, unknown>;
      if (filter.organizationId !== undefined && !sameId(filter.organizationId, orgId)) {
        throw new TenantIsolationError('Query filter targets a different organisation');
      }
      this.where({ organizationId: orgId });
    });
  }

  schema.pre('estimatedDocumentCount', function (this: Query<unknown, unknown>) {
    if (!isBypassed()) throw new TenantIsolationError('estimatedDocumentCount is not tenant-safe; use countDocuments');
  });

  schema.pre('aggregate', function (this: Aggregate<unknown>) {
    const orgId = requireTenant((this as unknown as { _model: { modelName: string } })._model.modelName);
    if (!orgId) return;
    const pipeline = this.pipeline();
    const first = pipeline[0] as Record<string, unknown> | undefined;
    // $geoNear/$search must be first; they are not used on tenant models yet.
    if (first && ('$geoNear' in first || '$search' in first)) {
      throw new TenantIsolationError('Pipeline stage must be tenant-filtered explicitly');
    }
    pipeline.unshift({ $match: { organizationId: orgId } });
  });

  // `validate` runs before `save`, so the tenant must be stamped here for `required` to pass.
  schema.pre('validate', function () {
    const orgId = currentTenant()?.organizationId;
    if (orgId && this.get('organizationId') == null) this.set('organizationId', orgId);
  });

  schema.pre('save', function () {
    const orgId = requireTenant((this.constructor as unknown as { modelName: string }).modelName);
    if (!orgId) {
      if (!this.get('organizationId')) throw new TenantIsolationError('organizationId is required');
      return;
    }
    const existing = this.get('organizationId');
    if (existing == null) this.set('organizationId', orgId);
    else if (!sameId(existing, orgId)) throw new TenantIsolationError('Document belongs to a different organisation');
  });

  schema.pre('insertMany', function (docs: unknown) {
    const orgId = requireTenant(this.modelName);
    if (!orgId) return;
    const list = (Array.isArray(docs) ? docs : [docs]) as Record<string, unknown>[];
    for (const d of list) {
      if (d.organizationId == null) d.organizationId = orgId;
      else if (!sameId(d.organizationId, orgId)) throw new TenantIsolationError('Inserted document belongs to a different organisation');
    }
  });

  schema.pre('bulkWrite', function () {
    if (!isBypassed()) throw new TenantIsolationError('bulkWrite is not tenant-safe on tenant models');
  });
}
