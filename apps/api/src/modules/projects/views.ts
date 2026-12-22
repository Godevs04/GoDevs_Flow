/**
 * API shapes of project records. Small value objects are columns in PostgreSQL (customerName, managerKind…,
 * budgetLabourMinor…, siteWarehouseId…, sourceKind…); the web app reads them nested. These mappers are the
 * single place that translates. Works on full rows; a column left out of a select stays out of the output.
 */

/** A person (a user or an HR employee) as `{ kind, id, name }`, or null. */
export function person(kind: string | null | undefined, id: string | null | undefined, name: string | null | undefined) {
  return kind && id ? { kind, id, name: name ?? undefined } : null;
}

/** A user who acted (approved, reversed, reported), as `{ kind: 'user', id, name }`, or null. */
export function byUser(id: string | null | undefined, name: string | null | undefined) {
  return id || name ? { kind: 'user' as const, id: id ?? undefined, name: name ?? undefined } : null;
}

/** A reversal as `{ at, by, reason }`, or null for a live record. */
export function reversalOut(r: { reversedAt?: Date | null; reversedById?: string | null; reversedByName?: string | null; reversalReason?: string | null }) {
  return r.reversedAt ? { at: r.reversedAt, by: byUser(r.reversedById, r.reversedByName), reason: r.reversalReason ?? undefined } : null;
}

/** Columns for a reversal by `who` now. */
export const reversalColumns = (who: { id?: string; name?: string }, reason: string) => ({ reversedAt: new Date(), reversedById: who.id ?? null, reversedByName: who.name ?? null, reversalReason: reason });

type ProjectFlat = {
  customerName?: string | null; customerPhone?: string | null; managerKind?: string | null; managerId?: string | null; managerName?: string | null;
  budgetLabourMinor?: number; budgetMaterialMinor?: number; budgetSubcontractMinor?: number; budgetExpenseMinor?: number;
  siteWarehouseId?: string | null; siteName?: string | null; siteAddress?: string | null; siteCity?: string | null;
};
type ProjectFlatKey = keyof Required<ProjectFlat>;

/** A project in the API shape: customer, manager, budget and site nested. */
export function projectOut<T extends ProjectFlat>(p: T) {
  const {
    customerName, customerPhone, managerKind, managerId, managerName, budgetLabourMinor, budgetMaterialMinor, budgetSubcontractMinor, budgetExpenseMinor,
    siteWarehouseId, siteName, siteAddress, siteCity, ...rest
  } = p;
  return {
    ...(rest as Omit<T, ProjectFlatKey>),
    customer: customerName != null || customerPhone != null ? { name: customerName ?? undefined, phone: customerPhone ?? undefined } : null,
    manager: person(managerKind, managerId, managerName),
    budget: { labourMinor: budgetLabourMinor ?? 0, materialMinor: budgetMaterialMinor ?? 0, subcontractMinor: budgetSubcontractMinor ?? 0, expenseMinor: budgetExpenseMinor ?? 0 },
    site: siteWarehouseId ? { warehouseId: siteWarehouseId, name: siteName ?? undefined, address: siteAddress ?? undefined, city: siteCity ?? undefined } : null,
  };
}
export type ProjectView = ReturnType<typeof projectOut<ProjectFlat & { id: string; code: string; name: string; status: string; branchId: string }>>;

/** A task with `assignee: { kind, id, name }`. */
export function taskOut<T extends { assigneeKind?: string | null; assigneeId?: string | null; assigneeName?: string | null }>(t: T) {
  const { assigneeKind, assigneeId, assigneeName, ...rest } = t;
  return { ...rest, assignee: person(assigneeKind, assigneeId, assigneeName) };
}

/** A time entry with `person: { kind, id, name }`. */
export function timesheetOut<T extends { personKind: string; personId: string; personName: string }>(t: T) {
  const { personKind, personId, personName, ...rest } = t;
  return { ...rest, person: { kind: personKind, id: personId, name: personName } };
}

/** A project cost row with `source: { kind, id, number }`. */
export function costOut<T extends { sourceKind?: string | null; sourceId?: string | null; sourceNumber?: string | null }>(c: T) {
  const { sourceKind, sourceId, sourceNumber, ...rest } = c;
  return { ...rest, source: sourceKind ? { kind: sourceKind, id: sourceId ?? undefined, number: sourceNumber ?? undefined } : null };
}

/** Columns for a cost row's source document. */
export const sourceColumns = (ref: { kind: string; id: string; number?: string }) => ({ sourceKind: ref.kind, sourceId: ref.id, sourceNumber: ref.number ?? null });

/** Drops the child-table bookkeeping columns (row id, tenant, parent id, ordering). */
export function child<T extends object>(row: T, parentKey: string) {
  const out = { ...row } as Record<string, unknown>;
  for (const k of ['id', 'organizationId', parentKey, 'lineNo', 'seq']) delete out[k];
  return out as Omit<T, 'id' | 'organizationId' | 'lineNo' | 'seq'>;
}
