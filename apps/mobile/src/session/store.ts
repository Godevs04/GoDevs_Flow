import * as LocalAuthentication from 'expo-local-authentication';
import { create } from 'zustand';
import { setGstRules, whyNoCredit } from '@godevsflow/shared/billing';
import { can as allowed, isOwner } from '@godevsflow/shared/permissions';
import { ApiError, configureClient, newEpoch, refresh, revoke, signIn as apiSignIn } from '@/api/client';
import type { Session } from '@/api/types';
import { clearAfterReinstall, prefs, vault } from './vault';

export type Status = 'restoring' | 'signed-out' | 'signed-in' | 'locked' | 'restore-failed';

interface State {
  status: Status;
  session: Session | null;
  /** Active branch, or null for all branches the person can see. */
  branchId: string | null;
  biometric: boolean;
  /** Why the last session ended, shown once on the sign-in screen. */
  notice: string | null;
  email: string;
}

export const useSession = create<State>(() => ({ status: 'restoring', session: null, branchId: null, biometric: false, notice: null, email: '' }));

/** Everything that holds tenant data registers here, so signing out leaves nothing behind. */
const cleaners = new Set<() => void>();
export const onTenantChange = (fn: () => void) => {
  cleaners.add(fn);
  return () => cleaners.delete(fn);
};

function wipe() {
  newEpoch();
  cleaners.forEach((fn) => fn());
}

const same = (a: Session | null, b: Session) => a?.organization.id === b.organization.id && a.user.id === b.user.id;

async function branchFor(s: Session) {
  const saved = (await prefs.read()).branch?.[s.organization.id];
  if (saved && s.branches.some((b) => b.id === saved)) return saved;
  // People limited to certain branches start in one of them; the server still checks every request.
  return s.branches.length === 1 ? s.branches[0]?.id ?? null : null;
}

configureClient({
  vault,
  onSession: (session) => {
    setGstRules(session.gstRules);
    const prev = useSession.getState();
    if (prev.session && !same(prev.session, session)) cleaners.forEach((fn) => fn());
    const branchId = prev.branchId && session.branches.some((b) => b.id === prev.branchId) ? prev.branchId : null;
    useSession.setState({ session, branchId });
  },
  // Changed while the app was open. A half-finished sale stays stored on the phone.
  onAppClosed: () => {
    const { session } = useSession.getState();
    if (!session) return;
    const e = session.entitlements ?? { switches: [], limits: {} };
    useSession.setState({ session: { ...session, entitlements: { ...e, switches: e.switches.filter((f) => f !== 'mobile.access') } } });
  },
  onRejected: (e) => {
    wipe();
    const suspended = e.code === 'TENANT_SUSPENDED' || e.code === 'FORBIDDEN';
    useSession.setState({ status: 'signed-out', session: null, branchId: null, notice: suspended ? e.message : 'Your session has ended. Sign in again.' });
  },
});

/** True when the plan does not include the phone app. Without word from the server, the server decides on each request. */
export const appClosed = (s: Session | null) => !!s?.entitlements && !s.entitlements.switches.includes('mobile.access');
export const useAppClosed = () => useSession((x) => appClosed(x.session));

async function enter() {
  const s = useSession.getState().session;
  if (!s) return;
  useSession.setState({ branchId: await branchFor(s), status: 'signed-in', notice: null });
}

export async function restore() {
  useSession.setState({ status: 'restoring' });
  try {
    await clearAfterReinstall();
    const p = await prefs.read();
    useSession.setState({ biometric: !!p.biometric, email: p.email ?? '' });
    if (!(await vault.read())) return useSession.setState({ status: 'signed-out' });
    if (p.biometric) return useSession.setState({ status: 'locked' });
    await resume();
  } catch {
    // Secure storage can fail. Without this the app would stay behind its splash screen for good.
    useSession.setState({ status: 'signed-out', session: null, notice: 'This phone could not open your saved sign-in. Sign in again.' });
  }
}

async function resume() {
  const r = await refresh();
  if (r === 'ok') await enter();
  else if (r === 'unreachable') useSession.setState({ status: 'restore-failed' });
  else useSession.setState({ status: 'signed-out', session: null });
}

/** Face ID, fingerprint or the phone's passcode. This only opens the local session; the server still decides everything. */
export async function unlock(): Promise<boolean> {
  const r = await LocalAuthentication.authenticateAsync({ promptMessage: 'Unlock GoDevsFlow', cancelLabel: 'Cancel' });
  if (!r.success) return false;
  if (useSession.getState().session) useSession.setState({ status: 'signed-in' });
  else {
    useSession.setState({ status: 'restoring' });
    await resume();
  }
  return true;
}

export const lock = () => {
  const s = useSession.getState();
  if (s.biometric && s.status === 'signed-in') useSession.setState({ status: 'locked' });
};

export async function setBiometric(on: boolean): Promise<string | null> {
  if (on) {
    if ((await LocalAuthentication.getEnrolledLevelAsync()) === LocalAuthentication.SecurityLevel.NONE) return 'Set up a passcode, fingerprint or Face ID on this phone first.';
    const r = await LocalAuthentication.authenticateAsync({ promptMessage: 'Turn on app lock' });
    if (!r.success) return 'App lock was not turned on.';
  }
  await prefs.patch({ biometric: on });
  useSession.setState({ biometric: on });
  return null;
}

export async function signIn(input: { email: string; password: string; organizationSlug?: string }) {
  wipe();
  useSession.setState({ session: null, branchId: null });
  await apiSignIn(input);
  await prefs.patch({ email: input.email });
  useSession.setState({ email: input.email });
  await enter();
}

export async function signOut(notice: string | null = null) {
  const token = await vault.read();
  await vault.clear();
  await prefs.patch({ biometric: false });
  wipe();
  useSession.setState({ status: 'signed-out', session: null, branchId: null, biometric: false, notice });
  if (token) await revoke(token);
}

/** After an account is deleted: signs out and leaves nothing about the person on this phone, the remembered email included. */
export async function signOutDeleted(notice: string) {
  useSession.setState({ email: '' });
  await signOut(notice);
  await prefs.clear();
}

export async function chooseBranch(branchId: string | null) {
  const s = useSession.getState().session;
  if (!s) return;
  useSession.setState({ branchId });
  const p = await prefs.read();
  await prefs.patch({ branch: { ...p.branch, [s.organization.id]: branchId ?? '' } });
}

/** Display only: hides what the server would refuse anyway. */
export function useCan() {
  const s = useSession((x) => x.session);
  return (permission: string | string[], branchId?: string) => !!s && [permission].flat().some((p) => allowed(s, p, branchId ? { branchId } : undefined));
}

/** The owner alone cancels receipts and payments. For display only; the server enforces it. */
/** Whether a branch charges GST. For what is shown only: the server decides. An older session does not say, and is taken as yes. */
export const useChargesGst = (branchId?: string | null) => useSession((x) => x.session?.branches.find((b) => b.id === (branchId ?? x.branchId))?.chargesGst !== false);
/** Whether GST paid is kept apart as a possible credit. If not, it is part of the cost. */
export const useGstCredit = (branchId?: string | null) => useSession((x) => { const b = x.session?.branches.find((y) => y.id === (branchId ?? x.branchId)); return (b?.gstCredit ?? b?.chargesGst) !== false; });
/** Why GST paid is no credit, as the beginning of a sentence. */
export const useWhyNoCredit = (branchId?: string | null) => useSession((x) => whyNoCredit(x.session?.branches.find((y) => y.id === (branchId ?? x.branchId))?.chargesGst !== false, x.session?.organization.gstScheme));
export const useGstScheme = () => useSession((x) => x.session?.organization.gstScheme ?? 'regular');
export const useIsOwner = () => useSession((x) => !!x.session && isOwner(x.session));

export const errorText = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : 'Something went wrong');
