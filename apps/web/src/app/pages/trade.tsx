import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { ArrowRight, Check, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { wordsFor } from '@godevsflow/shared/industry';
import { ApiError, tenantApi } from '../../lib/api';
import { money } from '../../lib/format';
import { useCan, useTenant } from '../../lib/session';
import { Button, ErrorState, Panel, qty, Skeleton, StatTile } from '../../ui';
import { SetupDialog } from './IndustryPage';

/** What this business calls its items and groups: designs in a boutique, departments in a supermarket. */
export const useWords = () => wordsFor(useTenant((s) => s.session?.organization.industry));

// ---------------------------------------------------------------- guided setup

interface Guide {
  industry: { key: string; name: string; roles: string[] } | null;
  canApply: boolean;
  steps: { key: string; title: string; detail: string; path: string; optional: boolean; done: boolean }[];
  complete: boolean;
}
export const useSetupGuide = () => useQuery({ queryKey: ['setup-guide'], queryFn: () => tenantApi.get<Guide>('/setup/guide'), refetchOnMount: 'always' });

/** Ticked by the business's own records, so nobody has to mark anything as done. */
export function SetupGuide() {
  const q = useSetupGuide();
  const can = useCan();
  const [reviewing, setReviewing] = useState(false);
  if (!q.data) return null;
  const { steps, industry, canApply, complete } = q.data;
  if ((complete || !steps.length) && !canApply) return null;
  const done = steps.filter((s) => s.done).length;
  const next = steps.find((s) => !s.done && !s.optional) ?? steps.find((s) => !s.done);
  return (
    <Panel
      flush
      title={industry ? `Get started: ${industry.name}` : 'Set up your organisation'}
      actions={
        <span className="flex items-center gap-2 text-[12px] text-ink-3">
          <span className="tabular">{done} of {steps.length} done</span>
          <span className="h-1.5 w-24 overflow-hidden rounded-full bg-sunken">
            <span className="brand-gradient block h-full rounded-full transition-[width] duration-300" style={{ width: `${(done / Math.max(1, steps.length)) * 100}%` }} />
          </span>
        </span>
      }
    >
      {canApply && industry && (
        <div className="flex flex-wrap items-center gap-3 border-b border-line bg-brand-soft/40 px-4 py-3">
          <Sparkles className="size-4 text-brand" />
          <p className="min-w-0 flex-1 text-[13.5px]">There is a newer setup for {industry.name.toLowerCase()}. See what it adds before you apply it. Nothing you already changed is touched.</p>
          <Button size="sm" variant="primary" onClick={() => setReviewing(true)}>See and apply</Button>
          {reviewing && <SetupDialog onClose={() => setReviewing(false)} />}
        </div>
      )}
      <ol className="divide-y divide-line">
        {steps.map((s, i) => (
          <li key={s.key}>
            <Link to={s.path} aria-current={s.key === next?.key ? 'step' : undefined} className={clsx('group flex items-center gap-4 px-4 py-3 hover:bg-brand-soft/30', s.key === next?.key && 'bg-brand-soft/20')}>
              <span className={clsx('flex size-6 shrink-0 items-center justify-center rounded-full border text-[12px] font-medium tabular', s.done ? 'border-positive bg-positive text-white' : s.key === next?.key ? 'border-brand text-brand' : 'border-line-strong text-ink-3')}>
                {s.done ? <Check className="size-3.5" strokeWidth={2.5} aria-label="Done" /> : i + 1}
              </span>
              <span className="min-w-0 flex-1">
                <span className={clsx('block font-medium', s.done && 'text-ink-3')}>{s.title}{s.optional && !s.done && <span className="ml-2 text-[12px] font-normal text-ink-3">optional</span>}</span>
                {!s.done && <span className="block text-[13.5px] text-ink-3">{s.detail}</span>}
              </span>
              <ArrowRight className="size-4 shrink-0 text-ink-3 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
            </Link>
          </li>
        ))}
      </ol>
      {can('accounting.opening.manage') && <p className="border-t border-line px-4 py-3 text-[13.5px] text-ink-2">Coming from another program? <Link to="/app/settings/moving-in" className="font-medium text-brand hover:underline">Bring your customers, unpaid bills and balances</Link></p>}
    </Panel>
  );
}

// ---------------------------------------------------------------- figures for the trade

type Kind = 'money' | 'qty' | 'count' | 'days';
interface Insight { key: string; title: string; value?: number; kind?: Kind; note?: string; rows?: { name: string; note?: string; value: number; kind: Kind; unit?: string }[]; empty?: string; report?: string }
const show = (v: number, kind?: Kind, unit?: string) => (kind === 'money' ? money(v) : kind === 'qty' ? qty(v, unit) : kind === 'days' ? `${v} ${v === 1 ? 'day' : 'days'}` : v.toLocaleString('en-IN'));
const FIGURE_LINK: Record<string, { to: string; permission: string }> = { open_repairs: { to: '/app/jobs', permission: 'services.job.view' }, open_claims: { to: '/app/claims', permission: 'electronics.claim.view' } };

export function TradeInsights() {
  const can = useCan();
  const session = useTenant((s) => s.session)!;
  const branchId = useTenant((s) => s.branchId);
  const [all, setAll] = useState(false);
  const multi = session.branchAccess.all && session.branches.length > 1;
  const scope = multi && all ? undefined : branchId ?? undefined;
  const q = useQuery({ queryKey: ['insights', scope ?? 'all'], queryFn: () => tenantApi.get<{ industry: string | null; items: Insight[] }>('/insights', { branchId: scope }), staleTime: 60_000, retry: false });
  if (q.isLoading) return <Skeleton className="h-32 w-full" />;
  // An employee without any report right has no figures to see. That is not a fault.
  if (q.error instanceof ApiError && q.error.status === 403) return null;
  if (q.isError) return <Panel><ErrorState error={q.error} onRetry={() => q.refetch()} /></Panel>;
  const items = q.data!.items;
  if (!items.length) return null;
  const figures = items.filter((i) => !i.rows);
  const lists = items.filter((i) => i.rows);
  return (
    <section aria-label="Figures for your trade" className="space-y-4">
      {multi && <label className="flex w-fit items-center gap-2 text-[13px] text-ink-2"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Show all {session.branches.length} branches together</label>}
      {!!figures.length && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {figures.map((f) => { const l = FIGURE_LINK[f.key]; return <StatTile key={f.key} to={l && can(l.permission) ? l.to : undefined} label={f.title} tone="accent" value={show(f.value ?? 0, f.kind)} sub={f.note} />; })}
        </div>
      )}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
        {lists.map((l) => (
          <Panel key={l.key} flush title={l.title} actions={l.key === 'reorder' ? <Link to="/app/reorder" className="text-[12px] font-medium text-brand hover:underline">Buy these</Link> : l.report && can('pos.report.view') && <Link to={`/app/reports?r=${l.report}`} className="text-[12px] font-medium text-brand hover:underline">Full report</Link>}>
            {!l.rows!.length ? <p className="px-4 py-8 text-center text-[13.5px] text-ink-3">{l.empty}</p> : (
              <ul className="divide-y divide-line">
                {l.rows!.map((r, i) => (
                  <li key={i} className="flex items-center gap-3 px-4 py-2.5 text-[13.5px]">
                    <span className="min-w-0 flex-1"><span className="block truncate font-medium">{r.name}</span>{r.note && <span className="block truncate text-2xs text-ink-3">{r.note}</span>}</span>
                    <span className="font-semibold tabular">{show(r.value, r.kind, r.unit)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        ))}
      </div>
    </section>
  );
}
