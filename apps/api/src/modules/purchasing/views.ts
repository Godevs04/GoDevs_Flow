/**
 * API shapes of purchasing documents. The supplier snapshot is stored as columns (supplierName…) and
 * returned nested as `supplier: { name, phone, gstin, stateCode }`; child tables come back under the
 * old array names (lines, taxSummary, allocations).
 */
import type { Prisma } from '../../generated/prisma/client';
import { OLD_BILLS, oldBillsOut } from '../opening/old-bills';

export const PO_INCLUDE = { lines: { orderBy: { lineNo: 'asc' } } } as const satisfies Prisma.PurchaseOrderInclude;

export const RECEIPT_INCLUDE = {
  lines: { orderBy: { lineNo: 'asc' } },
  taxSummary: { orderBy: { seq: 'asc' } },
} as const satisfies Prisma.PurchaseReceiptInclude;

export const PAYMENT_INCLUDE = { allocations: true, ...OLD_BILLS } as const satisfies Prisma.SupplierPaymentInclude;

type SupplierSnap = { supplierName?: string | null; supplierPhone?: string | null; supplierGstin?: string | null; supplierStateCode?: string | null };
type Child = { id: string; organizationId: string };

/** Snapshot columns for a supplier row. */
export function supplierColumns(s: { name: string; phone?: string | null; gstin?: string | null; stateCode?: string | null }) {
  return { supplierName: s.name, supplierPhone: s.phone ?? null, supplierGstin: s.gstin ?? null, supplierStateCode: s.stateCode ?? null };
}

/** Header of a purchase order or receipt (any selection) with the supplier nested. */
export function purchaseHead<T extends SupplierSnap>(d: T) {
  const { supplierName, supplierPhone, supplierGstin, supplierStateCode, ...rest } = d;
  return {
    ...(rest as Omit<T, keyof SupplierSnap>),
    supplier: { name: supplierName ?? undefined, phone: supplierPhone ?? undefined, gstin: supplierGstin ?? undefined, stateCode: supplierStateCode ?? undefined },
  };
}

const dropChild = <T extends Child>(parentKey: string) => (row: T) => {
  const out = { ...row } as Record<string, unknown>;
  for (const k of ['id', 'organizationId', parentKey, 'seq']) delete out[k];
  return out as Omit<T, 'id' | 'organizationId'>;
};

export function purchaseOrderOut<T extends SupplierSnap & { lines: (Child & { orderId: string })[] }>(po: T) {
  const { lines, ...head } = po;
  return { ...purchaseHead(head), lines: lines.map(dropChild('orderId')) as Omit<T['lines'][number], 'id' | 'organizationId' | 'orderId'>[] };
}

export function purchaseReceiptOut<T extends SupplierSnap & { lines: (Child & { receiptId: string })[]; taxSummary: (Child & { receiptId: string })[] }>(rc: T) {
  const { lines, taxSummary, ...head } = rc;
  return {
    ...purchaseHead(head),
    lines: lines.map(dropChild('receiptId')) as Omit<T['lines'][number], 'id' | 'organizationId' | 'receiptId'>[],
    taxSummary: taxSummary.map(dropChild('receiptId')) as Omit<T['taxSummary'][number], 'id' | 'organizationId' | 'receiptId' | 'seq'>[],
  };
}

export function supplierPaymentOut<T extends { allocations: { receiptId: string; number: string; amountMinor: number }[]; oldBills?: Parameters<typeof oldBillsOut>[0] }>(p: T) {
  return { ...p, allocations: p.allocations.map((a) => ({ receiptId: a.receiptId, number: a.number, amountMinor: a.amountMinor })), oldBills: oldBillsOut(p.oldBills) };
}
