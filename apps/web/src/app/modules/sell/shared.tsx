import { API_ORIGIN, ApiError, getAccessToken, refresh } from '../../../lib/api';
import type { Tone } from '../../../ui';

export interface InvoiceLine {
  productId?: string; name: string; sku?: string; hsn?: string; unit?: string;
  qtyMilli: number; unitPriceMinor: number; mrpMinor?: number; discountRate?: number; taxRate: number; cessRate?: number; priceIncludesTax?: boolean;
  grossMinor?: number; discountMinor?: number; taxableMinor: number; cgstMinor?: number; sgstMinor?: number; igstMinor?: number; cessMinor?: number; totalMinor: number;
  offerDiscountMinor?: number; packName?: string | null; packSizeMilli?: number | null; packQtyMilli?: number | null; packPriceMinor?: number | null;
  batches?: { batchNo?: string; expiryDate?: string; qtyMilli?: number }[]; serialNos?: string[]; returnedQtyMilli?: number; note?: string; nonReturnable?: boolean;
}
export interface TaxRow { taxRate: number; taxableMinor: number; cgstMinor: number; sgstMinor: number; igstMinor: number; cessMinor: number }
export interface Payment { method: string; amountMinor: number; reference?: string }
export interface Invoice {
  id: string; number: string; kind: 'invoice' | 'credit_note' | 'quotation'; date: string; validUntil?: string; branchId: string; warehouseId?: string; customerId?: string;
  customer?: { name?: string; phone?: string; gstin?: string; address?: string; stateCode?: string };
  placeOfSupply?: string; interState?: boolean; lines: InvoiceLine[]; billDiscountMinor?: number;
  subtotalMinor: number; discountMinor: number; taxableMinor: number; cgstMinor: number; sgstMinor: number; igstMinor: number; cessMinor: number; taxMinor: number; roundOffMinor: number; totalMinor: number;
  taxSummary?: TaxRow[]; payments: Payment[]; paidMinor: number; balanceMinor: number; tenderedMinor?: number; changeMinor?: number;
  status: 'paid' | 'partial' | 'unpaid' | 'void' | 'refunded' | 'store_credit'; originalInvoiceId?: string; originalNumber?: string;
  prescription?: { doctorName?: string; rxNo?: string; patientName?: string }; loyaltyEarned?: number; loyaltyRedeemed?: number; notes?: string;
  template?: { id?: string; version?: number }; createdByName?: string; voidedAt?: string; voidReason?: string; source?: { kind?: string; number?: string };
  offers?: { promotionId?: string | null; name: string; times: number; savingMinor: number }[];
  custom?: Record<string, unknown>; customWarnings?: string[];
}

export const STATUS_TONE: Record<string, Tone> = { paid: 'positive', partial: 'warning', unpaid: 'danger', void: 'neutral', refunded: 'info', store_credit: 'violet' };
export const STATUS_LABEL: Record<string, string> = { paid: 'Paid', partial: 'Part paid', unpaid: 'Unpaid', void: 'Void', refunded: 'Refunded', store_credit: 'Store credit' };
export const METHOD_LABEL: Record<string, string> = { cash: 'Cash', upi: 'UPI', card: 'Card', bank: 'Bank transfer', credit_note: 'Credit note', loyalty: 'Loyalty points', other: 'Other', store_credit: 'Store credit', adjust_balance: 'Adjust against dues' };

export const today = () => new Date().toLocaleDateString('en-CA');
export const monthStart = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1).toLocaleDateString('en-CA'); };
export const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toLocaleDateString('en-CA');

/** Authenticated download of a non-JSON API response (CSV, binary). Retries once after a token refresh. */
export async function downloadFile(path: string, query: Record<string, string | undefined>, fallbackName: string) {
  const qs = new URLSearchParams(Object.entries(query).filter((e): e is [string, string] => !!e[1]));
  const go = () => fetch(`${API_ORIGIN}/api/v1${path}?${qs}`, { credentials: 'include', headers: { 'x-gdf-client': 'web', ...(getAccessToken('tenant') ? { authorization: `Bearer ${getAccessToken('tenant')}` } : {}) } });
  let res = await go();
  if (res.status === 401 && (await refresh('tenant'))) res = await go();
  if (!res.ok) {
    let body: { error?: { code?: string; message?: string; details?: ApiError['details'] } } = {};
    try { body = await res.json(); } catch { /* not json */ }
    throw new ApiError(res.status, body.error?.code ?? 'NETWORK', body.error?.message ?? `Download failed (${res.status})`, body.error?.details);
  }
  const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? fallbackName;
  saveBlob(await res.blob(), name);
}

export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export { newKey as newIdempotencyKey } from '../../../lib/api';
