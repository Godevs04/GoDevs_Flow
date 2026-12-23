import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, LayoutDashboard, Plus, RotateCcw, Save, Settings2, X } from 'lucide-react';
import { motion } from 'motion/react';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { PERIODS, WIDGET_CATALOG, type DashboardConfig, type Period, type Widget, type WidgetType } from '@godevsflow/shared/customization';
import { isPermissionActive } from '@godevsflow/shared/permissions';
import { tenantApi } from '../../../lib/api';
import { cn as clsx } from '../../../lib/cn';
import { money, relative } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import { BarChart, Button, ErrorState, Select, ShareBar, Skeleton, StatusDot, toast } from '../../../ui';
import { MoveButtons, useReorder } from './kit';

type Layout = { source: 'user' | 'role' | 'org' | 'default'; version: number; layout: DashboardConfig; hiddenCount: number };

const SPAN: Record<string, string> = { sm: 'lg:col-span-1', md: 'lg:col-span-2', lg: 'lg:col-span-3' };
const SOURCE_LABEL = { user: 'Your layout', role: 'Your role’s default', org: 'Organisation default', default: 'Standard layout' };

/** Which widgets this user may add: permission and active module both required (the server enforces the same). */
export function useAvailableWidgets() {
  const can = useCan();
  const modules = useTenant((s) => s.session?.activeModules ?? []);
  return (Object.keys(WIDGET_CATALOG) as WidgetType[]).filter((t) => {
    const w = WIDGET_CATALOG[t];
    return can(w.permission) && isPermissionActive(modules, w.permission) && (w.module === 'core' || w.module === 'accounting' || modules.includes(w.module));
  });
}

let seq = 0;
const newId = (t: string) => `${t.replace(/_/g, '-').slice(0, 24)}-${Date.now().toString(36).slice(-4)}${seq++}`;

/** The configurable home dashboard. `pulse` renders the built-in Business pulse (the default layout). */
export function HomeDashboard({ pulse }: { pulse: ReactNode }) {
  const can = useCan();
  const qc = useQueryClient();
  const enabled = can('core.dashboard.configure');
  const q = useQuery({ queryKey: ['dashboard-layout'], queryFn: () => tenantApi.get<Layout>('/dashboard-layout'), enabled });
  const [editing, setEditing] = useState<Widget[] | null>(null);
  const save = useMutation({
    mutationFn: (widgets: Widget[]) => tenantApi.put<Layout>('/dashboard-layout', { layout: { widgets } }),
    onSuccess: () => (toast.success('Dashboard saved'), setEditing(null), qc.invalidateQueries({ queryKey: ['dashboard-layout'] })),
    onError: (e) => toast.error(e),
  });
  const reset = useMutation({
    mutationFn: () => tenantApi.del('/dashboard-layout'),
    onSuccess: () => (toast.success('Back to the default layout'), setEditing(null), qc.invalidateQueries({ queryKey: ['dashboard-layout'] })),
    onError: (e) => toast.error(e),
  });
  if (!enabled) return can('pos.sale.view') ? <>{pulse}</> : null;
  if (q.isLoading) return <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-40 rounded-panel" />)}</div>;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const data = q.data!;
  const widgets = editing ?? data.layout.widgets;
  return (
    <section aria-label="Dashboard" className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <LayoutDashboard className="size-4 text-ink-3" />
        <span className="text-[12.5px] text-ink-3">{editing ? 'Editing your dashboard — drag widgets, or focus a handle and use ↑/↓' : SOURCE_LABEL[data.source]}</span>
        <span className="ml-auto flex gap-1.5">
          {editing ? (
            <>
              {data.source === 'user' && <Button size="sm" variant="ghost" icon={<RotateCcw className="size-3.5" />} loading={reset.isPending} onClick={() => reset.mutate()}>Use default</Button>}
              <Button size="sm" variant="ghost" icon={<X className="size-3.5" />} onClick={() => setEditing(null)}>Cancel</Button>
              <Button size="sm" variant="primary" icon={<Save className="size-3.5" />} loading={save.isPending} onClick={() => save.mutate(editing)}>Save layout</Button>
            </>
          ) : <Button size="sm" variant="ghost" icon={<Settings2 className="size-3.5" />} onClick={() => setEditing(data.layout.widgets)}>Customise</Button>}
        </span>
      </div>
      {editing ? <LayoutEditor widgets={editing} onChange={setEditing} renderPulse={() => pulse} live /> : (
        widgets.length ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {widgets.map((w) => <div key={w.id} className={clsx('min-w-0', SPAN[w.size ?? WIDGET_CATALOG[w.type].size])}>{w.type === 'business_pulse' ? pulse : <WidgetCard widget={w} />}</div>)}
          </div>
        ) : <p className="rounded-panel border border-dashed border-line-strong px-5 py-6 text-center text-[13px] text-ink-3">Your dashboard is empty. Use Customise to add widgets.</p>
      )}
    </section>
  );
}

/**
 * Editable widget list: drag-and-drop, keyboard reordering, per-widget filters, remove and add.
 * `live` renders real widget data while editing (home page); otherwise compact rows (role defaults).
 */
export function LayoutEditor({ widgets, onChange, renderPulse, live, available }: { widgets: Widget[]; onChange: (w: Widget[]) => void; renderPulse?: () => ReactNode; live?: boolean; available?: WidgetType[] }) {
  const mine = useAvailableWidgets();
  const options = available ?? mine;
  const session = useTenant((s) => s.session)!;
  const reorder = useReorder(widgets, onChange);
  const set = (i: number, p: Partial<Widget>) => onChange(widgets.map((w, j) => (j === i ? { ...w, ...p } : w)));
  return (
    <div className="space-y-3">
      <ul data-reorder-list className={clsx(live ? 'grid grid-cols-1 gap-4 lg:grid-cols-3' : 'space-y-1.5')} aria-label="Widgets, in order">
        {widgets.map((w, i) => {
          const meta = WIDGET_CATALOG[w.type];
          return (
            <li key={w.id} {...reorder.rowProps(i)} className={clsx('min-w-0 rounded-panel border-2 border-dashed border-brand/30 bg-solid/40 data-[dragging]:opacity-40 data-[over]:border-brand', live && SPAN[w.size ?? meta.size])}>
              <div className="flex flex-wrap items-center gap-2 px-2 py-1.5">
                {reorder.grip(i, meta.label)}
                <span className="text-[13px] font-semibold">{meta.label}</span>
                <MoveButtons index={i} count={widgets.length} label={meta.label} onMove={(to) => { const n = [...widgets]; const [x] = n.splice(i, 1); n.splice(to, 0, x!); onChange(n); }} />
                <span className="ml-auto flex flex-wrap items-center gap-1.5">
                  {meta.filters.includes('branch' as never) && session.branches.length > 1 && (
                    <Select aria-label={`${meta.label} branch`} className="h-7 w-auto py-0 text-[12.5px]" value={w.filters?.branch ?? 'current'} onChange={(e) => set(i, { filters: { period: w.filters?.period ?? 'today', branch: e.target.value } })}>
                      <option value="current">Current branch</option>
                      {session.branchAccess.all && <option value="all">All branches</option>}
                      {session.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                    </Select>
                  )}
                  {meta.filters.includes('period' as never) && (
                    <Select aria-label={`${meta.label} period`} className="h-7 w-auto py-0 text-[12.5px]" value={w.filters?.period ?? 'today'} onChange={(e) => set(i, { filters: { branch: w.filters?.branch ?? 'current', period: e.target.value as Period } })}>
                      {Object.entries(PERIODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </Select>
                  )}
                  <Select aria-label={`${meta.label} width`} className="h-7 w-auto py-0 text-[12.5px]" value={w.size ?? meta.size} onChange={(e) => set(i, { size: e.target.value as Widget['size'] })}>
                    <option value="sm">Narrow</option><option value="md">Wide</option><option value="lg">Full width</option>
                  </Select>
                  <button type="button" aria-label={`Remove ${meta.label}`} onClick={() => onChange(widgets.filter((_, j) => j !== i))} className="rounded p-1 text-ink-3 hover:bg-danger-soft hover:text-danger"><X className="size-4" /></button>
                </span>
              </div>
              {live && <div className="pointer-events-none p-2 pt-0 opacity-90">{w.type === 'business_pulse' ? renderPulse?.() : <WidgetCard widget={w} />}</div>}
              {!live && <p className="px-3 pb-2 text-[12px] text-ink-3">{meta.description}</p>}
            </li>
          );
        })}
      </ul>
      <div className="rounded-panel border border-line bg-sunken/50 p-3">
        <p className="mb-2 text-2xs font-semibold tracking-[0.06em] text-ink-3 uppercase">Add a widget</p>
        <div className="flex flex-wrap gap-1.5">
          {options.map((t) => {
            const used = widgets.some((w) => w.type === t);
            return (
              <button key={t} type="button" disabled={widgets.length >= 16} title={WIDGET_CATALOG[t].description} onClick={() => onChange([...widgets, { id: newId(t), type: t, filters: { branch: 'current', period: 'today' } }])}
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line-strong bg-solid/80 px-3 text-[12.5px] hover:border-brand/40 hover:text-brand disabled:opacity-40">
                {used ? <Check className="size-3.5 text-positive" /> : <Plus className="size-3.5" />}{WIDGET_CATALOG[t].label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function useWidget<T>(w: Widget) {
  const branchId = useTenant((s) => s.branchId);
  const b = w.filters?.branch ?? 'current';
  const branch = b === 'all' ? undefined : b === 'current' ? branchId ?? undefined : b;
  const period = w.filters?.period ?? 'today';
  return useQuery({ queryKey: ['widget', w.type, branch ?? 'all', period], queryFn: () => tenantApi.get<{ data: T }>(`/widgets/${w.type}`, { branchId: branch, period }).then((r) => r.data), refetchInterval: 120_000 });
}

function Frame({ widget, children, action }: { widget: Widget; children: ReactNode; action?: ReactNode }) {
  const meta = WIDGET_CATALOG[widget.type];
  const p = meta.filters.includes('period' as never) ? PERIODS[widget.filters?.period ?? 'today'] : null;
  return (
    <motion.section initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="glass flex h-full flex-col rounded-panel">
      <header className="flex min-h-11 items-center gap-2 border-b border-line px-4 py-2">
        <h2 className="text-[13px] font-semibold">{widget.title ?? meta.label}</h2>
        {p && <span className="text-[12px] text-ink-3">· {p}</span>}
        <span className="ml-auto">{action}</span>
      </header>
      <div className="flex-1">{children}</div>
    </motion.section>
  );
}

const Empty = ({ children }: { children: ReactNode }) => <p className="px-4 py-8 text-center text-[13px] text-ink-3">{children}</p>;
const qty = (m: number) => (m / 1000).toLocaleString('en-IN', { maximumFractionDigits: 3 });

export function WidgetCard({ widget }: { widget: Widget }) {
  const q = useWidget<Record<string, never>>(widget);
  const body = q.isLoading ? <div className="space-y-2 p-4"><Skeleton className="h-6 w-32" /><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-2/3" /></div>
    : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} />
    : <WidgetBody type={widget.type} data={q.data as never} />;
  const link: Partial<Record<WidgetType, [string, string]>> = { low_stock: ['/app/stock', 'All stock'], receivables: ['/app/customers', 'Customers'], payables: ['/app/suppliers', 'Suppliers'], pending_approvals: ['/app/approvals', 'Open inbox'], recent_activity: ['/app/audit', 'Audit log'], top_products: ['/app/sales', 'Sales'] };
  const l = link[widget.type];
  return <Frame widget={widget} action={l && <Link to={l[0]} className="text-[12px] font-medium text-brand hover:underline">{l[1]}</Link>}>{body}</Frame>;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function WidgetBody({ type, data }: { type: WidgetType; data: any }) {
  switch (type) {
    case 'sales_summary':
      return (
        <dl className="grid grid-cols-2 gap-px bg-line">
          {[['Sales', money(data.salesMinor)], ['Bills', data.bills.toLocaleString('en-IN')], ['Average bill', money(data.avgMinor)], ['Given on credit', money(data.onCreditMinor)]].map(([k, v]) => (
            <div key={k} className="bg-solid/70 px-4 py-3"><dt className="text-[12px] text-ink-3">{k}</dt><dd className="text-[18px] font-semibold tabular">{v}</dd></div>
          ))}
        </dl>
      );
    case 'sales_trend': {
      const pts = data.points as { key: string; salesMinor: number; bills: number }[];
      const total = pts.reduce((a, p) => a + p.salesMinor, 0);
      return (
        <div className="p-4">
          <p className="mb-2 text-[12px] text-ink-3 tabular">{money(total)} total</p>
          <BarChart label="Sales trend" height={150} data={pts.map((p) => ({ key: p.key, label: data.unit === 'hour' ? `${p.key}:00` : new Date(p.key).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }), value: p.salesMinor, sub: `${p.bills} bills` }))} />
        </div>
      );
    }
    case 'top_products':
      return !data.items.length ? <Empty>No sales in this period.</Empty> : (
        <ol className="divide-y divide-line">
          {data.items.map((t: any, i: number) => (
            <li key={String(t.id)} className="flex items-center gap-2 px-4 py-2 text-[13px]"><span className="w-4 text-ink-3 tabular">{i + 1}</span><span className="min-w-0 flex-1 truncate">{t.name}</span><span className="text-ink-3 tabular">{qty(t.qty)}</span><span className="w-20 text-right font-semibold tabular">{money(t.amount)}</span></li>
          ))}
        </ol>
      );
    case 'payment_mix':
      return !data.items.length ? <Empty>No payments in this period.</Empty> : <div className="p-4"><ShareBar parts={data.items.map((m: any) => ({ label: m.id, value: m.amount }))} /></div>;
    case 'low_stock':
      return !data.items.length ? <p className="flex items-center justify-center gap-2 px-4 py-8 text-[13px] text-positive"><Check className="size-4" /> Everything is above its reorder level.</p> : (
        <ul className="divide-y divide-line">
          <li className="px-4 py-1.5 text-[12px] text-ink-3">{data.count} item(s) at or below reorder level</li>
          {data.items.map((p: any) => (
            <li key={String(p.id)} className="flex items-center gap-2 px-4 py-2 text-[13px]"><StatusDot tone={p.qtyMilli <= 0 ? 'danger' : 'warning'} /><span className="min-w-0 flex-1 truncate">{p.name}</span><span className={clsx('font-semibold tabular', p.qtyMilli <= 0 ? 'text-danger' : 'text-warning')}>{qty(p.qtyMilli)} {p.unit}</span><span className="w-16 text-right text-2xs text-ink-3">min {qty(p.reorderLevelMilli)}</span></li>
          ))}
        </ul>
      );
    case 'receivables':
    case 'payables':
      return (
        <div>
          <div className="flex items-baseline gap-2 px-4 py-3"><span className="text-[20px] font-semibold tabular">{money(data.totalMinor)}</span>
            <span className="text-[12px] text-ink-3">{type === 'receivables' ? `${data.count} customer(s) owe you` : data.overdueMinor ? <span className="text-danger">{money(data.overdueMinor)} overdue</span> : 'nothing overdue'}</span></div>
          {data.items.length > 0 && (
            <ul className="divide-y divide-line border-t border-line">
              {data.items.map((c: any) => <li key={String(c.id)} className="flex items-center gap-2 px-4 py-2 text-[13px]"><span className="min-w-0 flex-1 truncate">{c.name}</span><span className="font-semibold tabular">{money(c.balanceMinor)}</span></li>)}
            </ul>
          )}
        </div>
      );
    case 'pending_approvals':
      return !data.count ? <p className="flex items-center justify-center gap-2 px-4 py-8 text-[13px] text-positive"><Check className="size-4" /> Nothing waiting for you.</p> : (
        <ul className="divide-y divide-line">
          <li className="px-4 py-1.5 text-[12px] text-ink-3">{data.count} waiting for your decision</li>
          {data.items.map((t: any) => (
            <li key={String(t.id)}><Link to="/app/approvals" className="flex items-center gap-2 px-4 py-2 text-[13px] hover:bg-brand-soft/40"><StatusDot tone={t.escalatedAt ? 'danger' : 'warning'} /><span className="min-w-0 flex-1"><span className="block truncate font-medium">{t.entityLabel}</span><span className="block truncate text-2xs text-ink-3">{t.workflowName} · {t.requestedByName} · {relative(t.createdAt)}</span></span></Link></li>
          ))}
        </ul>
      );
    case 'expenses':
      return !data.items.length ? <Empty>No expenses in this period.</Empty> : (
        <div>
          <p className="px-4 py-3 text-[20px] font-semibold tabular">{money(data.totalMinor)}</p>
          <ul className="divide-y divide-line border-t border-line">{data.items.map((e: any) => <li key={e.name} className="flex items-center gap-2 px-4 py-2 text-[13px]"><span className="min-w-0 flex-1 truncate">{e.name}</span><span className="text-2xs text-ink-3">{e.n}×</span><span className="w-24 text-right font-semibold tabular">{money(e.amount)}</span></li>)}</ul>
        </div>
      );
    case 'recent_activity':
      return !data.items.length ? <Empty>No activity yet.</Empty> : (
        <ul className="divide-y divide-line">{data.items.map((a: any) => <li key={String(a.id)} className="px-4 py-2 text-[13px]"><span className="block truncate">{a.summary ?? a.action}</span><span className="block text-2xs text-ink-3">{a.actorName ?? 'System'} · {relative(a.at)}</span></li>)}</ul>
      );
    default:
      return null;
  }
}
