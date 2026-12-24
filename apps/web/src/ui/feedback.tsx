import { cn as clsx } from '../lib/cn';
import { AlertTriangle, Check, Lock, RefreshCw, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { create } from 'zustand';
import { ApiError } from '../lib/api';
import type { FeatureId } from '@godevsflow/shared/entitlements';
import { Button } from './controls';
import { UpgradeNotice } from './plan';

// ---- toasts -------------------------------------------------------------------

interface Toast {
  id: number;
  tone: 'success' | 'error';
  message: string;
}
const useToasts = create<{ items: Toast[]; push: (t: Omit<Toast, 'id'>) => void; dismiss: (id: number) => void }>((set) => ({
  items: [],
  push: (t) => {
    const id = Date.now() + Math.random();
    set((s) => ({ items: [...s.items.slice(-3), { ...t, id }] }));
    setTimeout(() => set((s) => ({ items: s.items.filter((x) => x.id !== id) })), t.tone === 'error' ? 7000 : 3500);
  },
  dismiss: (id) => set((s) => ({ items: s.items.filter((x) => x.id !== id) })),
}));

export const toast = {
  success: (message: string) => useToasts.getState().push({ tone: 'success', message }),
  error: (e: unknown) => useToasts.getState().push({ tone: 'error', message: e instanceof Error ? e.message : String(e) }),
};

export function Toaster() {
  const { items, dismiss } = useToasts();
  return (
    <div aria-live="polite" className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-[360px] max-w-[calc(100vw-2rem)] flex-col gap-2">
      {items.map((t) => (
        <div key={t.id} role="status" className="anim-toast pointer-events-auto flex items-start gap-2.5 rounded-control bg-ink px-3.5 py-3 text-[13px] text-white shadow-[var(--shadow-lift)]">
          {t.tone === 'success' ? <Check className="mt-0.5 size-4 shrink-0 text-emerald-300" /> : <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-300" />}
          <span className="flex-1">{t.message}</span>
          <button aria-label="Dismiss" onClick={() => dismiss(t.id)} className="-m-1 rounded p-1 text-white/70 hover:text-white">
            <X className="size-4" />
          </button>
        </div>
      ))}
    </div>
  );
}

// ---- state blocks -----------------------------------------------------------

export function Skeleton({ className }: { className?: string }) {
  return <div className={clsx('skeleton rounded', className)} aria-hidden />;
}

export function TableSkeleton({ rows = 6, cols = 4 }: { rows?: number; cols?: number }) {
  return (
    <div role="status" aria-label="Loading" className="divide-y divide-line">
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="flex h-9 items-center gap-6 px-4">
          {Array.from({ length: cols }).map((__, c) => (
            <Skeleton key={c} className={clsx('h-3', c === 0 ? 'w-40' : 'w-20')} />
          ))}
        </div>
      ))}
    </div>
  );
}

export function EmptyState({ title, body, action, icon }: { title: string; body?: string; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-14 text-center">
      {icon && <div className="mb-1 flex size-12 items-center justify-center rounded-panel bg-sunken text-ink-3">{icon}</div>}
      <p className="font-medium text-ink">{title}</p>
      {body && <p className="max-w-sm text-[13px] text-ink-3">{body}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const e = error instanceof ApiError ? error : null;
  if (e?.code === 'PLAN_REQUIRED') return <UpgradeNotice feature={e.details!.feature as FeatureId} />;
  if (e && (e.code === 'FORBIDDEN' || e.code === 'MODULE_INACTIVE' || e.code === 'SUBSCRIPTION_INACTIVE')) return <Denied error={e} />;
  return (
    <div role="alert" className="flex flex-col items-center gap-2 px-6 py-12 text-center">
      <AlertTriangle className="size-5 text-danger" />
      <p className="font-medium">{e?.message ?? 'Something went wrong while loading this.'}</p>
      {e?.requestId && <p className="font-mono text-2xs text-ink-3">Request {e.requestId}</p>}
      {onRetry && (
        <Button size="sm" icon={<RefreshCw className="size-3.5" />} onClick={onRetry} className="mt-1">
          Try again
        </Button>
      )}
    </div>
  );
}

export function Denied({ error, permission }: { error?: ApiError; permission?: string }) {
  const p = permission ?? error?.details?.permission;
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
      <Lock className="size-5 text-ink-3" />
      <p className="font-medium">{error?.code === 'SUBSCRIPTION_INACTIVE' ? 'Subscription needs renewal' : 'Not available to your role'}</p>
      <p className="max-w-sm text-[13px] text-ink-3">
        {error?.message ?? 'Ask your organisation admin to grant access.'}
        {p && (
          <>
            {' '}
            Required permission: <code className="font-mono text-2xs text-ink-2">{p}</code>
          </>
        )}
      </p>
    </div>
  );
}

// ---- badges -----------------------------------------------------------------

const tones = {
  neutral: 'bg-sunken text-ink-2 border-line-strong',
  accent: 'bg-accent-soft text-accent border-accent/25',
  violet: 'bg-[#f3eeff] text-violet border-violet/25',
  positive: 'bg-positive-soft text-positive border-positive/25',
  warning: 'bg-warning-soft text-warning border-warning/25',
  danger: 'bg-danger-soft text-danger border-danger/25',
  info: 'bg-info-soft text-info border-info/25',
  brand: 'bg-brand-soft text-brand border-brand/25',
};
export type Tone = keyof typeof tones;

export function Badge({ tone = 'neutral', children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={clsx('inline-flex h-[22px] items-center gap-1 rounded-[5px] border px-2 text-[12px] font-medium whitespace-nowrap', tones[tone], className)}>{children}</span>;
}

export function StatusDot({ tone }: { tone: Tone }) {
  const c = { neutral: 'bg-ink-3', positive: 'bg-positive', warning: 'bg-warning', danger: 'bg-danger', info: 'bg-info', brand: 'bg-brand', accent: 'bg-accent', violet: 'bg-violet' }[tone];
  return <span className={clsx('inline-block size-1.5 rounded-full', c)} aria-hidden />;
}
