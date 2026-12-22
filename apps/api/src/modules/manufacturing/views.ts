/**
 * API shapes of BOMs and work orders: child tables are returned under the old array names
 * (`components`, `operations`, `materials`, `qc`) without their bookkeeping columns.
 */
import type { Prisma } from '../../generated/prisma/client';

export const BOM_INCLUDE = {
  components: { orderBy: { lineNo: 'asc' } },
  operations: { orderBy: { lineNo: 'asc' } },
} as const satisfies Prisma.BomInclude;

export const WORK_ORDER_INCLUDE = {
  materials: { orderBy: { lineNo: 'asc' } },
  operations: { orderBy: { lineNo: 'asc' } },
  qc: { orderBy: { at: 'asc' } },
} as const satisfies Prisma.WorkOrderInclude;

const strip = <T extends object>(row: T) => {
  const out = { ...row } as Record<string, unknown>;
  for (const k of ['id', 'organizationId', 'bomId', 'workOrderId', 'lineNo']) delete out[k];
  return out as Omit<T, 'id' | 'organizationId' | 'bomId' | 'workOrderId' | 'lineNo'>;
};

export function bomOut<T extends { components: object[]; operations: object[] }>(b: T) {
  return { ...b, components: b.components.map(strip), operations: b.operations.map(strip) };
}

export function workOrderOut<T extends { materials?: object[]; operations: object[]; qc: object[] }>(w: T) {
  return { ...w, ...(w.materials ? { materials: w.materials.map(strip) } : {}), operations: w.operations.map(strip), qc: w.qc.map(strip) };
}
