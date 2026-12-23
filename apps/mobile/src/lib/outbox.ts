/**
 * Sending something exactly once.
 *
 * The request and its Idempotency-Key are written to the phone before anything is sent. If no clear answer comes back
 * (timeout, lost connection, app closed), it stays "unconfirmed" and the only thing the app will do is send the very
 * same request with the same key: the server then returns the saved record, or saves it for the first time. It can
 * never create a second one.
 */
import * as Crypto from 'expo-crypto';
import { create } from 'zustand';
import { api, ApiError } from '@/api/client';
import { onTenantChange } from '@/session/store';
import { slot } from './kept';

export interface Outgoing<B> { key: string; body: B; totalMinor: number; at: string }
/** `sending` is the first attempt in progress; `unconfirmed` means its outcome is unknown. */
type Phase = 'idle' | 'sending' | 'unconfirmed';
export interface OutboxState<B> { pending: Outgoing<B> | null; phase: Phase; busy: boolean }

interface Options { name: string; path: string; noun: string; /** Does this refusal of a repeat prove that the first attempt was not saved? */ refused: (e: ApiError) => boolean; onSaved: () => void }

export function createOutbox<B extends object, R>({ name, path, noun, refused, onSaved }: Options) {
  const idle: OutboxState<B> = { pending: null, phase: 'idle', busy: false };
  const use = create<OutboxState<B>>(() => idle);
  onTenantChange(() => use.setState(idle));

  function load() {
    if (use.getState().busy) return;
    const f = slot(name);
    let pending: Outgoing<B> | null = null;
    try {
      if (f?.exists) pending = JSON.parse(f.textSync()) as Outgoing<B>;
    } catch {
      /* unreadable file: nothing usable to resend */
    }
    use.setState({ pending, phase: pending ? 'unconfirmed' : 'idle' });
  }

  function forget() {
    const f = slot(name);
    if (f?.exists) f.delete();
    use.setState({ pending: null, phase: 'idle' });
  }

  /** Can this failure be trusted to mean that nothing was saved? */
  function definitelyNotSaved(e: unknown, resend: boolean) {
    if (!(e instanceof ApiError) || e.uncertain || e.code === 'CANCELLED') return false;
    // On the first attempt any clear refusal is final. On a resend, "offline" or "signed out" says nothing about the first attempt.
    return resend ? refused(e) : true;
  }

  async function send(p: Outgoing<B>, resend: boolean): Promise<R> {
    if (use.getState().busy) throw new ApiError(0, 'BUSY', `This ${noun} is already being sent.`);
    use.setState({ busy: true });
    try {
      const out = await api.post<R>(path, p.body, { 'idempotency-key': p.key });
      forget();
      onSaved();
      return out;
    } catch (e) {
      if (definitelyNotSaved(e, resend)) forget();
      // After a sign-out the store belongs to nobody; the file stays for the same user's next sign-in.
      else if (use.getState().pending) use.setState({ phase: 'unconfirmed' });
      throw e;
    } finally {
      use.setState({ busy: false });
    }
  }

  async function submit(body: B, totalMinor: number): Promise<R> {
    const { pending, busy } = use.getState();
    if (pending || busy) throw new ApiError(0, 'BUSY', `Confirm the previous ${noun} first.`);
    const p: Outgoing<B> = { key: Crypto.randomUUID(), body, totalMinor, at: new Date().toISOString() };
    const f = slot(name);
    if (!f) throw new ApiError(401, 'UNAUTHENTICATED', 'Sign in again');
    f.create({ overwrite: true });
    // Synchronous on purpose: the copy must be on the phone before the request leaves.
    f.writeSync(JSON.stringify(p));
    use.setState({ pending: p, phase: 'sending' });
    return send(p, false);
  }

  async function confirm(): Promise<R> {
    const { pending } = use.getState();
    if (!pending) throw new ApiError(0, 'BUSY', `There is no ${noun} to confirm.`);
    return send(pending, true);
  }

  return { use, load, forget, submit, confirm, definitelyNotSaved };
}
