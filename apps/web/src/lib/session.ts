import { create } from 'zustand';
import { can as canEval, isOwner } from '@godevsflow/shared/permissions';
import { setGstRules, whyNoCredit, type GstRule, type GstScheme } from '@godevsflow/shared/billing';
import type { Entitlements } from '@godevsflow/shared/entitlements';
import { configureRealm, setToken } from './api';

export interface NavEntry {
  path: string;
  label: string;
  icon: string;
  permission: string;
  moduleId: string;
}

export interface TenantSession {
  user: { id: string; name: string; email: string };
  organization: { id: string; name: string; slug: string; industry: string; currency: string; status: string; gstScheme?: GstScheme};
  subscription: { planCode: string; status: string; trialEndsAt?: string; currentPeriodEnd: string; standing: 'good' | 'grace' | 'lapsed' } | null;
  grants: string[];
  activeModules: string[];
  branchAccess: { all: boolean; branchIds: string[] };
  heldBack?: string[];
  /** This person runs the business and has not yet confirmed their email address. */
  confirmEmail?: boolean;
  entitlements?: Entitlements;
  requirePurchaseOrder?: boolean;
  gstRules?: GstRule[];
  /** `chargesGst`: its bills carry GST. `gstCredit`: the GST it pays is kept apart, not part of the cost. */
  branches: { id: string; name: string; code: string; isDefault: boolean; chargesGst?: boolean; gstCredit?: boolean }[];
  navigation: NavEntry[];
}

/** `unreachable`: the server gave no answer, so the person may still be signed in. */
export type SignInStatus = 'unknown' | 'signed-in' | 'signed-out' | 'unreachable';

interface TenantStore {
  status: SignInStatus;
  session: TenantSession | null;
  branchId: string | null;
  setSession: (token: string | null, session: TenantSession | null) => void;
  setBranch: (id: string) => void;
}

const BRANCH_KEY = 'gdf.branch';

export const useTenant = create<TenantStore>((set, get) => ({
  status: 'unknown',
  session: null,
  branchId: null,
  setSession: (token, session) => {
    if (token !== null || session === null) setToken('tenant', token);
    setGstRules(session?.gstRules);
    const stored = localStorage.getItem(BRANCH_KEY);
    const branchId = session
      ? (session.branches.find((b) => b.id === (get().branchId ?? stored))?.id ?? session.branches.find((b) => b.isDefault)?.id ?? session.branches[0]?.id ?? null)
      : null;
    set({ session, status: session ? 'signed-in' : 'signed-out', branchId });
  },
  setBranch: (id) => {
    localStorage.setItem(BRANCH_KEY, id);
    set({ branchId: id });
  },
}));

/** The signed-in person, as organisation and user. */
export function tenantIdentity() {
  const s = useTenant.getState().session;
  return s ? `${s.organization.id}:${s.user.id}` : null;
}

/** Runs when a different person is signed in than before: what the last person loaded must not be shown to them. */
export function onPersonChange(run: () => void) {
  let last = tenantIdentity();
  return useTenant.subscribe(() => {
    const now = tenantIdentity();
    if (!now || now === last) return;
    if (last) run();
    last = now;
  });
}

configureRealm('tenant', {
  onSession: (s) => useTenant.getState().setSession(null, s as TenantSession),
  onSignedOut: () => useTenant.getState().setSession(null, null),
  identity: tenantIdentity,
});

/** Client-side permission check — for rendering only; the API enforces. */
export function useCan() {
  const session = useTenant((s) => s.session);
  return (permission: string) => (session ? canEval(session, permission) : false);
}

/** Whether the branch in use, or the one named, charges GST. Rendering only; the API decides what is billed and booked. An older session does not say, and is taken as yes. */
export const useChargesGst = (branchId?: string | null) => useTenant((s) => s.session?.branches.find((b) => b.id === (branchId ?? s.branchId))?.chargesGst !== false);

/** The owner alone cancels receipts and payments. Rendering only; the API enforces. */
export const useIsOwner = () => useTenant((s) => !!s.session && isOwner(s.session));

export interface PlatformUser {
  userId: string;
  name: string;
  email: string;
  role: 'super_admin' | 'operator' | 'support';
}

interface PlatformStore {
  status: SignInStatus;
  user: PlatformUser | null;
  setUser: (token: string | null, user: PlatformUser | null) => void;
}

export const usePlatform = create<PlatformStore>((set) => ({
  status: 'unknown',
  user: null,
  setUser: (token, user) => {
    if (token !== null || user === null) setToken('platform', token);
    set({ user, status: user ? 'signed-in' : 'signed-out' });
  },
}));

configureRealm('platform', {
  onSession: (u) => usePlatform.getState().setUser(null, u as PlatformUser),
  onSignedOut: () => usePlatform.getState().setUser(null, null),
});
/** Whether GST paid is kept apart as a possible credit. If not, it is part of the cost. */
export const useGstCredit = (branchId?: string | null) => useTenant((s) => { const b = s.session?.branches.find((x) => x.id === (branchId ?? s.branchId)); return (b?.gstCredit ?? b?.chargesGst) !== false; });
export const useGstScheme = () => useTenant((s) => s.session?.organization.gstScheme ?? 'regular');
/** Why GST paid is no credit, as the beginning of a sentence. */
export const useWhyNoCredit = (branchId?: string | null) => useTenant((s) => { const b = s.session?.branches.find((x) => x.id === (branchId ?? s.branchId)); return whyNoCredit(b?.chargesGst !== false, s.session?.organization.gstScheme); });
