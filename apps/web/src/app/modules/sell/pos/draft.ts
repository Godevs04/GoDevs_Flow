/**
 * What the billing counter keeps in the browser: the bill being made, bills on hold, and a sale whose
 * outcome is not known. Everything is stored per organisation, person and branch, so a shared computer
 * never shows one cashier's bill to another, and a reload or a crash does not lose it.
 *
 * Saving a sale once: the request and its Idempotency-Key are stored before anything is sent. If no clear
 * answer comes back, the bill is frozen and only the very same request can be sent again. The server then
 * returns the saved invoice, or saves it for the first time. It can never create a second one.
 */
import { SALE_NOT_SAVED_CODES } from '@godevsflow/shared/billing';
import { ApiError, isUncertain, newKey, request } from '../../../../lib/api';
import type { Pack, PartyLite, ProductLite } from '../../../../ui';

export interface Line {
  key: string;
  product: ProductLite;
  /** Sold in this pack: quantity and price are in packs. */
  pack?: Pack | null;
  qtyMilli: number;
  unitPriceMinor: number;
  discountRate: number;
  serialNos: string[];
}

export interface PendingSale { key: string; body: object; totalMinor: number; changeMinor: number; at: string }

export interface Bill {
  id: string;
  lines: Line[];
  customer: PartyLite | null;
  billDiscountMinor: number;
  note: string;
  /** Set while the outcome of saving this bill is unknown. The bill must not be edited until it is known. */
  pending?: PendingSale;
}

export interface Held { id: string; at: string; label: string; bill: Bill }

export interface SaleResult {
  id: string;
  number: string;
  totalMinor: number;
  paidMinor: number;
  balanceMinor: number;
  changeMinor?: number;
  loyaltyEarned?: number;
}

export const emptyBill = (): Bill => ({ id: newKey(), lines: [], customer: null, billDiscountMinor: 0, note: '' });

const PREFIX = 'gdf.pos';
const draftKey = (scope: string) => `${PREFIX}.draft:${scope}`;
const heldKey = (scope: string) => `${PREFIX}.held:${scope}`;

function read<T>(store: Storage, key: string): T | null {
  try {
    return JSON.parse(store.getItem(key) ?? 'null') as T | null;
  } catch {
    return null;
  }
}
/** Returns false when the browser refuses to store it (storage full or switched off). */
function write(store: Storage, key: string, value: unknown) {
  try {
    if (value === null) store.removeItem(key);
    else store.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/** This tab's own bill first (two tabs can bill side by side), else the last one left open in this browser. */
export function loadDraft(scope: string): Bill {
  // Held bills used to be stored for the whole browser, without saying whose they were.
  localStorage.removeItem('gdf.pos.held');
  const b = read<Bill>(sessionStorage, draftKey(scope)) ?? read<Bill>(localStorage, draftKey(scope));
  return b?.id && Array.isArray(b.lines) ? b : emptyBill();
}

export function saveDraft(scope: string, bill: Bill) {
  const key = draftKey(scope);
  const empty = !bill.lines.length && !bill.customer && !bill.pending;
  const kept = write(sessionStorage, key, bill);
  if (!empty) return write(localStorage, key, bill) && kept;
  // An emptied bill clears the shared copy, unless that copy is another tab's bill.
  const shared = read<Bill>(localStorage, key);
  if (!shared || shared.id === bill.id) write(localStorage, key, null);
  return kept;
}

/** Forgets a finished bill everywhere it was stored. */
export function dropDraft(scope: string, billId: string) {
  for (const store of [sessionStorage, localStorage]) if (read<Bill>(store, draftKey(scope))?.id === billId) write(store, draftKey(scope), null);
}

export const loadHeld = (scope: string): Held[] => {
  const h = read<Held[]>(localStorage, heldKey(scope));
  return Array.isArray(h) ? h : [];
};
/** Reads the list again before changing it, so two tabs do not undo each other's changes. */
export function changeHeld(scope: string, fn: (held: Held[]) => Held[]) {
  const next = fn(loadHeld(scope));
  return { held: next, stored: write(localStorage, heldKey(scope), next.length ? next : null) };
}
export const onHeldChange = (scope: string, run: () => void) => {
  const on = (e: StorageEvent) => e.key === heldKey(scope) && run();
  window.addEventListener('storage', on);
  return () => window.removeEventListener('storage', on);
};

/** Short fingerprint of a request (FNV-1a). Copies of one bill in two tabs get the same key only while they are the same sale. */
function fingerprint(text: string) {
  let h = 0xcbf29ce484222325n;
  for (let i = 0; i < text.length; i++) h = BigInt.asUintN(64, (h ^ BigInt(text.charCodeAt(i))) * 0x100000001b3n);
  return h.toString(36);
}
export const pendingSale = (billId: string, body: object, totalMinor: number, changeMinor: number): PendingSale => ({
  key: `${billId}-${fingerprint(JSON.stringify(body))}`, body, totalMinor, changeMinor, at: new Date().toISOString(),
});

/** Can this failure be trusted to mean that no invoice exists? */
export function definitelyNotSaved(e: unknown, resend: boolean) {
  if (!(e instanceof ApiError) || isUncertain(e)) return false;
  // On the first attempt any clear refusal is final. On a resend, "signed out" says nothing about the first attempt.
  return resend ? SALE_NOT_SAVED_CODES.has(e.code) : true;
}

export const sendSale = (p: PendingSale) =>
  request<SaleResult>('tenant', '/sales', { method: 'POST', body: p.body, headers: { 'idempotency-key': p.key }, timeoutMs: 45_000 });
