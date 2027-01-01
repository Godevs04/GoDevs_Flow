/**
 * API shapes of sales documents. Snapshots and small value objects are columns in PostgreSQL
 * (customerName…, sourceKind…, rxNo…); the web app reads them nested, and reads child tables under the
 * old array names. These mappers are the single place that translates.
 */
import type { Prisma } from '../../generated/prisma/client';
import { oldBillsOut } from '../opening/old-bills';

/** Children every full invoice read includes, in document order. */
export const INVOICE_INCLUDE = {
  lines: { orderBy: { lineNo: 'asc' }, include: { batches: { orderBy: { seq: 'asc' } } } },
  taxSummary: { orderBy: { seq: 'asc' } },
  payments: { orderBy: { lineNo: 'asc' } },
  promotions: { orderBy: { id: 'asc' } },
} as const satisfies Prisma.SalesInvoiceInclude;

export const QUOTATION_INCLUDE = {
  lines: { orderBy: { lineNo: 'asc' } },
  taxSummary: { orderBy: { seq: 'asc' } },
} as const satisfies Prisma.QuotationInclude;

export const CHALLAN_INCLUDE = { lines: { orderBy: { lineIndex: 'asc' } } } as const satisfies Prisma.DeliveryChallanInclude;

type Snap = { customerName?: string | null; customerPhone?: string | null; customerGstin?: string | null; customerAddress?: string | null; customerStateCode?: string | null };

/** The customer snapshot as `{ name, phone, gstin, address, stateCode }` (null for a walk-in). */
export function customerSnapshot(s: Snap) {
  if (s.customerName == null && s.customerPhone == null && s.customerGstin == null) return null;
  return { name: s.customerName ?? undefined, phone: s.customerPhone ?? undefined, gstin: s.customerGstin ?? undefined, address: s.customerAddress ?? undefined, stateCode: s.customerStateCode ?? undefined };
}

/** Columns for a customer snapshot given in the API shape. */
export function customerColumns(c: { name?: string | null; phone?: string | null; gstin?: string | null; address?: string | null; stateCode?: string | null } | null | undefined) {
  return { customerName: c?.name ?? null, customerPhone: c?.phone ?? null, customerGstin: c?.gstin ?? null, customerAddress: c?.address ?? null, customerStateCode: c?.stateCode ?? null };
}

type InvoiceFlat = Snap & {
  sourceKind?: string | null; sourceId?: string | null; sourceNumber?: string | null;
  rxDoctorName?: string | null; rxNo?: string | null; rxPatientName?: string | null;
  templateId?: string | null; templateVersion?: number | null;
  dispatchState?: string | null; dispatchSeq?: number | null;
};
type InvoiceFlatKey = keyof Required<InvoiceFlat>;

/** Header fields of an invoice in the API shape (works on any column selection). */
export function invoiceHead<T extends InvoiceFlat>(inv: T) {
  const {
    customerName, customerPhone, customerGstin, customerAddress, customerStateCode,
    sourceKind, sourceId, sourceNumber, rxDoctorName, rxNo, rxPatientName, templateId, templateVersion, dispatchState, dispatchSeq,
    ...rest
  } = inv;
  return {
    ...(rest as Omit<T, InvoiceFlatKey>),
    customer: customerSnapshot({ customerName, customerPhone, customerGstin, customerAddress, customerStateCode }),
    source: sourceKind ? { kind: sourceKind, id: sourceId ?? undefined, number: sourceNumber ?? undefined } : null,
    prescription: rxDoctorName || rxNo || rxPatientName ? { doctorName: rxDoctorName ?? undefined, rxNo: rxNo ?? undefined, patientName: rxPatientName ?? undefined } : null,
    template: templateId ? { id: templateId, version: templateVersion ?? 1 } : null,
    dispatch: dispatchState || dispatchSeq ? { state: dispatchState ?? undefined, seq: dispatchSeq ?? 0 } : null,
  };
}

type LineRow = { id: string; organizationId: string; invoiceId: string; lineNo: number; batches?: { batchId: string; batchNo: string; expiryDate: Date | null; qtyMilli: number }[] };

/** A full invoice (INVOICE_INCLUDE) in the API shape: lines, taxSummary and payments as arrays. */
export function invoiceOut<T extends InvoiceFlat & { lines: LineRow[]; taxSummary: { taxRate: number }[]; payments: { method: string; amountMinor: number; reference: string | null; creditNoteId: string | null }[]; promotions?: { promotionId: string; name: string; times: number; savingMinor: number }[] }>(inv: T) {
  const { lines, taxSummary, payments, promotions, ...head } = inv;
  return {
    ...invoiceHead(head),
    lines: lines.map(({ id: _id, organizationId: _o, invoiceId: _i, batches, ...l }) => ({
      ...l,
      batches: (batches ?? []).map((b) => ({ batchId: b.batchId, batchNo: b.batchNo, expiryDate: b.expiryDate, qtyMilli: b.qtyMilli })),
    })) as (Omit<T['lines'][number], 'id' | 'organizationId' | 'invoiceId' | 'batches'> & { batches: { batchId: string; batchNo: string; expiryDate: Date | null; qtyMilli: number }[] })[],
    taxSummary: taxSummary.map(strip) as Omit<T['taxSummary'][number], 'id' | 'organizationId' | 'invoiceId' | 'seq'>[],
    payments: payments.map((p) => ({ method: p.method, amountMinor: p.amountMinor, reference: p.reference ?? undefined, creditNoteId: p.creditNoteId ?? undefined })),
    /** Offers given on the bill, as they were that day. */
    offers: (promotions ?? []).map((o) => ({ promotionId: o.promotionId, name: o.name, times: o.times, savingMinor: o.savingMinor })),
  };
}
export type InvoiceView = ReturnType<typeof invoiceOut<Parameters<typeof invoiceOut>[0]>>;

/** Drops the child-table bookkeeping columns (id, organizationId, parent id, ordering). */
export function strip<T extends object>(row: T) {
  const out = { ...row } as Record<string, unknown>;
  for (const k of ['id', 'organizationId', 'invoiceId', 'quotationId', 'receiptId', 'orderId', 'challanId', 'shiftId', 'adjustmentId', 'transferId', 'countId', 'paymentId', 'entryId', 'runId', 'recipeId', 'seq']) delete out[k];
  return out as T;
}

/** Quotation header (any selection) in the API shape. */
export function quotationHead<T extends Snap & { copiedFromId?: string | null; copiedFromNumber?: string | null }>(q: T) {
  const { customerName, customerPhone, customerGstin, customerAddress, customerStateCode, copiedFromId, copiedFromNumber, ...rest } = q;
  return {
    ...(rest as Omit<T, keyof Snap | 'copiedFromId' | 'copiedFromNumber'>),
    customer: customerSnapshot({ customerName, customerPhone, customerGstin, customerAddress, customerStateCode }),
    copiedFrom: copiedFromId ? { id: copiedFromId, number: copiedFromNumber ?? undefined } : null,
  };
}

export function quotationOut<T extends Snap & { copiedFromId?: string | null; copiedFromNumber?: string | null; lines: { id: string; quotationId: string; organizationId: string }[]; taxSummary: object[] }>(q: T) {
  const { lines, taxSummary, ...head } = q;
  return {
    ...quotationHead(head),
    lines: lines.map(({ id: _id, organizationId: _o, quotationId: _q, ...l }) => l) as Omit<T['lines'][number], 'id' | 'organizationId' | 'quotationId'>[],
    taxSummary: taxSummary.map(strip) as Omit<T['taxSummary'][number], 'id' | 'organizationId' | 'quotationId' | 'seq'>[],
  };
}

/** Delivery challan in the API shape (customer snapshot nested; lines when included). */
export function challanOut<T extends Snap & { lines?: { id: string; organizationId: string; challanId: string }[] }>(c: T) {
  const { customerName, customerPhone, customerGstin, customerAddress: _a, customerStateCode: _s, lines, ...rest } = c;
  return {
    ...(rest as Omit<T, keyof Snap | 'lines'>),
    customer: { name: customerName ?? undefined, phone: customerPhone ?? undefined, gstin: customerGstin ?? undefined },
    ...(lines ? { lines: lines.map(({ id: _id, organizationId: _o, challanId: _c, ...l }) => l) as Omit<NonNullable<T['lines']>[number], 'id' | 'organizationId' | 'challanId'>[] } : {}),
  };
}

/** Customer receipt with what it settled: our bills, and bills from before the start (`oldBills`). */
export function receiptOut<T extends { allocations: { invoiceId: string; number: string; amountMinor: number }[]; oldBills?: Parameters<typeof oldBillsOut>[0] }>(r: T) {
  return { ...r, allocations: r.allocations.map((a) => ({ invoiceId: a.invoiceId, number: a.number, amountMinor: a.amountMinor })), oldBills: oldBillsOut(r.oldBills) };
}
