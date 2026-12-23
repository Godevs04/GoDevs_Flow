/**
 * Submitting a sale exactly once.
 *
 * The request and its Idempotency-Key are written to the phone before anything is sent. If no clear answer
 * comes back (timeout, lost connection, app closed), the sale stays "unconfirmed" and the only thing the app
 * will do is send the very same request with the same key: the server then returns the saved invoice, or
 * saves it for the first time. It can never create a second one.
 */
import * as Crypto from 'expo-crypto';
import { File, Paths } from 'expo-file-system';
import { create } from 'zustand';
import { api, ApiError } from '@/api/client';
import type { Invoice } from '@/api/types';
import { onTenantChange, useSession } from '@/session/store';
import { clearCart, type SaleBody } from './cart';

export interface PendingSale { key: string; body: SaleBody; totalMinor: number; at: string }

/** One slot per organisation and user, so a shared phone never shows or overwrites someone else's sale. */
function slot() {
  const s = useSession.getState().session;
  return s ? new File(Paths.document, `pending-sale-${s.organization.id}-${s.user.id}.json`) : null;
}

/** `sending` is the first attempt in progress; `unconfirmed` means its outcome is unknown. */
type Phase = 'idle' | 'sending' | 'unconfirmed';
interface PendingState { pending: PendingSale | null; phase: Phase; busy: boolean }
const idle: PendingState = { pending: null, phase: 'idle', busy: false };
export const usePending = create<PendingState>(() => idle);
onTenantChange(() => usePending.setState(idle));

export function loadPending() {
  if (usePending.getState().busy) return;
  const f = slot();
  let pending: PendingSale | null = null;
  try {
    if (f?.exists) pending = JSON.parse(f.textSync()) as PendingSale;
  } catch {
    /* unreadable file: nothing usable to resend */
  }
  usePending.setState({ pending, phase: pending ? 'unconfirmed' : 'idle' });
}

function forget() {
  const f = slot();
  if (f?.exists) f.delete();
  usePending.setState({ pending: null, phase: 'idle' });
}

/** Refusals the sale service gives only after looking for an existing invoice with this key. */
const NOT_SAVED = new Set(['VALIDATION_FAILED', 'INSUFFICIENT_STOCK', 'CREDIT_LIMIT', 'INVALID_STATE', 'NOT_FOUND', 'LIMIT_REACHED']);

/** Can this failure be trusted to mean that no invoice exists? */
export function definitelyNotSaved(e: unknown, resend: boolean) {
  if (!(e instanceof ApiError) || e.uncertain || e.code === 'CANCELLED') return false;
  // On the first attempt any clear refusal is final. On a resend, "offline" or "signed out" says nothing about the first attempt.
  return resend ? NOT_SAVED.has(e.code) : true;
}

async function send(p: PendingSale, resend: boolean): Promise<Invoice> {
  if (usePending.getState().busy) throw new ApiError(0, 'BUSY', 'This sale is already being sent.');
  usePending.setState({ busy: true });
  try {
    const inv = await api.post<Invoice>('/sales', p.body, { 'idempotency-key': p.key });
    forget();
    clearCart();
    return inv;
  } catch (e) {
    if (definitelyNotSaved(e, resend)) forget();
    // After a sign-out the store belongs to nobody; the file stays for the same user's next sign-in.
    else if (usePending.getState().pending) usePending.setState({ phase: 'unconfirmed' });
    throw e;
  } finally {
    usePending.setState({ busy: false });
  }
}

export async function submitSale(body: SaleBody, totalMinor: number): Promise<Invoice> {
  const { pending, busy } = usePending.getState();
  if (pending || busy) throw new ApiError(0, 'BUSY', 'Confirm the previous sale first.');
  const p: PendingSale = { key: Crypto.randomUUID(), body, totalMinor, at: new Date().toISOString() };
  const f = slot();
  if (!f) throw new ApiError(401, 'UNAUTHENTICATED', 'Sign in again');
  f.create({ overwrite: true });
  // Synchronous on purpose: the copy must be on the phone before the request leaves.
  f.writeSync(JSON.stringify(p));
  usePending.setState({ pending: p, phase: 'sending' });
  return send(p, false);
}

export async function confirmPending(): Promise<Invoice> {
  const { pending } = usePending.getState();
  if (!pending) throw new ApiError(0, 'BUSY', 'There is no sale to confirm.');
  return send(pending, true);
}
