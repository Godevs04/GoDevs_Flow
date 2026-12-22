import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { motion } from 'motion/react';
import { ArrowRight, CalendarCheck, Check, ChefHat, Factory, HandCoins, IndianRupee, LayoutGrid, PackageCheck, Pill, Receipt, ScanBarcode, Truck, Wrench } from 'lucide-react';
import { Link } from 'react-router';
import { tenantApi } from '../../lib/api';
import { date, daysUntil, INDUSTRY_LABEL, money, relative } from '../../lib/format';
import { useCan, useTenant } from '../../lib/session';
import { Badge, BarChart, CountUp, ErrorState, Panel, ShareBar, Skeleton, StatTile, StatusDot, Tabs } from '../../ui';
import { HomeDashboard } from '../modules/customize/dashboard';
import { METHOD_LABEL } from '../modules/sell/shared';
import { DiscoverModules } from './discover';
import type { AuditEvent, Branch, Organization, Paged, UserRow } from '../types';

interface Step {
  key: string;
  title: string;
  detail: string;
  done: boolean;
  to: string;
  permission: string;
}

/** Setup checklist derived entirely from the organisation's real records. */
function useSetupSteps() {
  const can = useCan();
  const org = useQuery({ queryKey: ['organization'], queryFn: () => tenantApi.get<Organization>('/organization'), enabled: can('core.organization.view') });
  const branches = useQuery({ queryKey: ['branches'], queryFn: () => tenantApi.get<{ items: Branch[] }>('/branches'), enabled: can('core.branch.view') });
  const users = useQuery({ queryKey: ['users', { page: 1, q: '' }], queryFn: () => tenantApi.get<Paged<UserRow>>('/users', { page: 1 }), enabled: can('core.user.view') });
  const activeModules = useTenant((s) => s.session?.activeModules ?? []);

  const steps: Step[] = [
    {
      key: 'profile', title: 'Complete the business profile', permission: 'core.organization.configure', to: '/app/settings',
      detail: 'Legal name and GSTIN appear on every invoice.',
      done: Boolean(org.data?.legalName && org.data?.gstin),
    },
    {
      key: 'branches', title: 'Review branches and stores', permission: 'core.branch.view', to: '/app/branches',
      detail: 'Each branch keeps its own stock locations and document numbering.',
      done: (branches.data?.items.length ?? 0) > 1 || Boolean(branches.data?.items.some((b) => b.address?.line1)),
    },
    {
      key: 'team', title: 'Add your team', permission: 'core.user.create', to: '/app/users',
      detail: 'Give each person a role and the branches they work at.',
      done: (users.data?.total ?? 0) > 1,
    },
    {
      key: 'modules', title: 'Switch on the modules you need', permission: 'core.module.view', to: '/app/modules',
      detail: 'Only activated modules appear in the menu.',
      done: activeModules.length > 1,
    },
  ].filter((s) => can(s.permission));

  return { steps, loading: org.isLoading || branches.isLoading || users.isLoading, org: org.data };
}

function SetupChecklist() {
  const { steps, loading } = useSetupSteps();
  const done = steps.filter((s) => s.done).length;
  if (!steps.length || (!loading && done === steps.length)) return null;
  return (
    <Panel
      flush
      title="Set up your organisation"
      actions={
        <span className="flex items-center gap-2 text-[12px] text-ink-3">
          <span className="tabular">{done}/{steps.length}</span>
          <span className="h-1.5 w-24 overflow-hidden rounded-full bg-sunken">
            <span className="brand-gradient block h-full rounded-full transition-[width] duration-300" style={{ width: `${(done / steps.length) * 100}%` }} />
          </span>
        </span>
      }
    >
      <ol className="divide-y divide-line">
        {steps.map((s, i) => (
          <li key={s.key}>
            <Link to={s.to} className="group flex items-center gap-4 px-4 py-3 hover:bg-brand-soft/30">
              <span
                className={clsx(
                  'flex size-6 shrink-0 items-center justify-center rounded-full border text-[12px] font-medium tabular',
                  s.done ? 'border-positive bg-positive text-white' : 'border-line-strong text-ink-3',
                )}
              >
                {loading ? '' : s.done ? <Check className="size-3.5" strokeWidth={2.5} /> : i + 1}
              </span>
              <span className="min-w-0 flex-1">
                <span className={clsx('block font-medium', s.done && 'text-ink-3 line-through decoration-ink-3/40')}>{s.title}</span>
                <span className="block text-[13px] text-ink-3">{s.detail}</span>
              </span>
              <ArrowRight className="size-4 text-ink-3 opacity-0 transition-opacity group-hover:opacity-100" />
            </Link>
          </li>
        ))}
      </ol>
    </Panel>
  );
}

function RecentActivity() {
  const q = useQuery({ queryKey: ['audit', { home: true }], queryFn: () => tenantApi.get<{ items: AuditEvent[] }>('/audit-logs', { limit: 8 }) });
  return (
    <Panel flush title="Recent activity" actions={<Link to="/app/audit" className="text-[12px] font-medium text-brand hover:underline">Full log</Link>}>
      {q.isLoading ? (
        <div className="space-y-3 p-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-3 w-full" />)}</div>
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : q.data!.items.length === 0 ? (
        <p className="px-4 py-8 text-center text-[13px] text-ink-3">No activity yet.</p>
      ) : (
        <ul className="divide-y divide-line">
          {q.data!.items.map((e) => (
            <li key={e.id} className="flex gap-3 px-4 py-2.5 text-[13px]">
              <span className="w-16 shrink-0 text-ink-3 tabular">{relative(e.at)}</span>
              <span className="min-w-0">
                <span className="font-medium">{e.actorName ?? 'System'}</span> <span className="text-ink-2">{e.summary ?? e.action}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function SubscriptionPanel() {
  const sub = useTenant((s) => s.session?.subscription);
  if (!sub) return null;
  const trialDays = daysUntil(sub.trialEndsAt);
  const tone = sub.standing === 'lapsed' ? 'danger' : sub.standing === 'grace' ? 'warning' : sub.status === 'trialing' ? 'info' : 'positive';
  return (
    <Panel title="Subscription">
      <div className="flex items-baseline justify-between">
        <p className="text-[16px] font-semibold capitalize">{sub.planCode}</p>
        <Badge tone={tone}>{sub.status === 'suspended' ? 'Suspended' : sub.standing === 'lapsed' ? 'Lapsed' : sub.status === 'trialing' ? 'Trial' : sub.status === 'past_due' ? 'Past due' : 'Active'}</Badge>
      </div>
      <p className="mt-1 text-[13px] text-ink-3">
        {sub.status === 'trialing'
          ? trialDays !== null && trialDays >= 0
            ? `Trial ends ${date(sub.trialEndsAt)} (${trialDays} day${trialDays === 1 ? '' : 's'} left)`
            : `Trial ended ${date(sub.trialEndsAt)}`
          : `Current period ends ${date(sub.currentPeriodEnd)}`}
      </p>
    </Panel>
  );
}

interface Dashboard {
  days: { date: string; salesMinor: number; bills: number; marginMinor: number }[];
  today: { salesMinor: number; bills: number; marginMinor: number };
  yesterday: { salesMinor: number; bills: number };
  topItems: { id: string; name: string; qty: number; amount: number }[];
  paymentMix: { id: string; amount: number }[];
  receivable: { total: number; n: number };
  payable: { total: number; overdue: number };
  lowStock: { id: string; name: string; unit: string; qtyMilli: number; reorderLevelMilli: number }[];
  recent: { id: string; number: string; date: string; totalMinor: number; kind: string; status: string; customer?: { name?: string }; createdByName?: string }[];
  openShifts: { id: string; register: string; openedByName: string; openedAt: string }[];
}

const QUICK_ACTIONS: { to: string; label: string; detail: string; permission: string; icon: typeof ScanBarcode; tone: string }[] = [
  { to: '/app/pos', label: 'New bill', detail: 'Scan and collect', permission: 'pos.sale.create', icon: ScanBarcode, tone: 'from-[#007f4c] to-[#16C784]' },
  { to: '/app/restaurant', label: 'Floor & orders', detail: 'Tables, KOTs, bills', permission: 'restaurant.order.view', icon: LayoutGrid, tone: 'from-[#f59e0b] to-[#ef4444]' },
  { to: '/app/kitchen', label: 'Kitchen display', detail: 'Live tickets', permission: 'restaurant.kitchen.view', icon: ChefHat, tone: 'from-[#ef4444] to-[#ec4899]' },
  { to: '/app/jobs', label: 'Job cards', detail: 'Repairs & service', permission: 'services.job.view', icon: Wrench, tone: 'from-[#0ea5a0] to-[#2f6fdc]' },
  { to: '/app/work-orders', label: 'Work orders', detail: 'Production floor', permission: 'manufacturing.workorder.view', icon: Factory, tone: 'from-[#64748b] to-[#334155]' },
  { to: '/app/purchases/new', label: 'Receive goods', detail: 'Supplier bill + stock', permission: 'purchasing.receipt.create', icon: PackageCheck, tone: 'from-[#0ea5a0] to-[#22c55e]' },
  { to: '/app/expiry', label: 'Expiry watch', detail: 'Batches to clear', permission: 'pharmacy.batch.view', icon: Pill, tone: 'from-[#ec4899] to-[#8b5cf6]' },
  { to: '/app/attendance', label: 'Attendance', detail: "Mark today's roll", permission: 'hrm.attendance.view', icon: CalendarCheck, tone: 'from-[#2f6fdc] to-[#0b7d74]' },
];

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

function BusinessPulse() {
  const can = useCan();
  const branchId = useTenant((s) => s.branchId);
  const session = useTenant((s) => s.session)!;
  const multi = session.branchAccess.all && session.branches.length > 1;
  const [scope, setScope] = useState<'branch' | 'all'>('branch');
  const effective = multi && scope === 'all' ? undefined : branchId ?? undefined;
  const q = useQuery({ queryKey: ['dashboard', effective ?? 'all'], queryFn: () => tenantApi.get<Dashboard>('/dashboard', { branchId: effective }), refetchInterval: 60_000 });
  const scopeTabs = multi ? (
    <Tabs value={scope} onChange={setScope} items={[{ value: 'branch', label: session.branches.find((b) => b.id === branchId)?.name ?? 'This branch' }, { value: 'all', label: `All ${session.branches.length} branches` }]} />
  ) : null;
  if (q.isLoading) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <div key={i} className="glass h-[118px] rounded-panel p-4"><Skeleton className="h-3 w-20" /><Skeleton className="mt-4 h-7 w-32" /></div>)}
      </div>
    );
  }
  if (q.isError) return <Panel><ErrorState error={q.error} onRetry={() => q.refetch()} /></Panel>;
  const d = q.data!;
  const trend = d.yesterday.salesMinor ? ((d.today.salesMinor - d.yesterday.salesMinor) / d.yesterday.salesMinor) * 100 : null;
  const avg = d.today.bills ? Math.round(d.today.salesMinor / d.today.bills) : 0;
  const fortnight = d.days.reduce((a, x) => a + x.salesMinor, 0);
  const showMargin = can('catalog.price.view');
  return (
    <div className="space-y-4">
      {scopeTabs}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Sales today" tone="brand" icon={<IndianRupee className="size-4" />} value={<CountUp value={d.today.salesMinor} />} trend={trend} sub="vs yesterday" />
        <StatTile label="Bills today" tone="accent" icon={<Receipt className="size-4" />} value={<CountUp value={d.today.bills} format={(n) => Math.round(n).toLocaleString('en-IN')} />} sub={d.today.bills ? `avg ${money(avg)} per bill` : 'no bills yet'} />
        <StatTile label="To collect" tone="warning" icon={<HandCoins className="size-4" />} value={<CountUp value={d.receivable.total} />} sub={`${d.receivable.n} customer${d.receivable.n === 1 ? '' : 's'} owe you`} />
        <StatTile label="To pay suppliers" tone="danger" icon={<Truck className="size-4" />} value={<CountUp value={d.payable.total} />} sub={d.payable.overdue ? <span className="font-medium text-danger">{money(d.payable.overdue)} overdue</span> : 'nothing overdue'} />
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Panel title="Last 14 days" actions={<span className="text-[12px] text-ink-3 tabular">{money(fortnight)} total{showMargin ? ` · ${money(d.days.reduce((a, x) => a + x.marginMinor, 0))} gross margin` : ''}</span>}>
          <BarChart label="Daily sales, last 14 days" height={170} data={d.days.map((x) => ({ key: x.date, label: new Date(x.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }), value: x.salesMinor, sub: `${x.bills} bills` }))} />
        </Panel>
        <Panel title="How customers paid today">
          <ShareBar parts={d.paymentMix.sort((a, b) => b.amount - a.amount).map((m) => ({ label: METHOD_LABEL[m.id] ?? m.id, value: m.amount }))} />
          {!!d.openShifts.length && (
            <div className="mt-4 border-t border-line pt-3">
              <p className="mb-1.5 text-[12px] font-semibold text-ink-3">Open counters</p>
              {d.openShifts.map((s) => (
                <p key={s.id} className="flex items-center gap-2 text-[13px]"><StatusDot tone="positive" /> {s.register} · {s.openedByName} <span className="ml-auto text-ink-3">{relative(s.openedAt)}</span></p>
              ))}
            </div>
          )}
        </Panel>
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Panel flush title="Best sellers today">
          {!d.topItems.length ? <p className="px-4 py-8 text-center text-[13px] text-ink-3">The first bill of the day will show here.</p> : (
            <ol className="divide-y divide-line">
              {d.topItems.map((t, i) => {
                const max = d.topItems[0]!.amount || 1;
                return (
                  <li key={t.id} className="relative px-4 py-2.5 text-[13px]">
                    <motion.span className="absolute inset-y-1 left-0 rounded-r-full bg-brand-soft/70" initial={{ width: 0 }} animate={{ width: `${(t.amount / max) * 100}%` }} transition={{ delay: i * 0.05, duration: 0.5 }} aria-hidden />
                    <span className="relative flex items-center gap-2">
                      <span className="w-4 text-ink-3 tabular">{i + 1}</span>
                      <span className="min-w-0 flex-1 truncate font-medium">{t.name}</span>
                      <span className="text-ink-3 tabular">{(t.qty / 1000).toLocaleString('en-IN')}</span>
                      <span className="w-20 text-right font-semibold tabular">{money(t.amount)}</span>
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
        </Panel>
        <Panel flush title="Running low" actions={can('inventory.stock.view') && <Link to="/app/stock" className="text-[12px] font-medium text-brand hover:underline">All stock</Link>}>
          {!d.lowStock.length ? <p className="flex items-center justify-center gap-2 px-4 py-8 text-[13px] text-positive"><Check className="size-4" /> Everything is above its reorder level.</p> : (
            <ul className="divide-y divide-line">
              {d.lowStock.map((p) => (
                <li key={p.id} className="flex items-center gap-2 px-4 py-2.5 text-[13px]">
                  <StatusDot tone={p.qtyMilli <= 0 ? 'danger' : 'warning'} />
                  <span className="min-w-0 flex-1 truncate">{p.name}</span>
                  <span className={clsx('font-semibold tabular', p.qtyMilli <= 0 ? 'text-danger' : 'text-warning')}>{(p.qtyMilli / 1000).toLocaleString('en-IN')} {p.unit}</span>
                  <span className="w-16 text-right text-2xs text-ink-3 tabular">min {(p.reorderLevelMilli / 1000).toLocaleString('en-IN')}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel flush title="Latest bills" actions={<Link to="/app/sales" className="text-[12px] font-medium text-brand hover:underline">All sales</Link>}>
          {!d.recent.length ? <p className="px-4 py-8 text-center text-[13px] text-ink-3">No bills yet.</p> : (
            <ul className="divide-y divide-line">
              {d.recent.map((r) => (
                <li key={r.id}>
                  <Link to={`/app/sales/${r.id}`} className="flex items-center gap-2 px-4 py-2.5 text-[13px] hover:bg-brand-soft/40">
                    <span className="min-w-0 flex-1">
                      <span className="block font-mono text-[12px]">{r.number}</span>
                      <span className="block truncate text-2xs text-ink-3">{r.customer?.name ?? 'Walk-in'} · {relative(r.date)}</span>
                    </span>
                    {r.kind === 'credit_note' && <Badge tone="warning">Return</Badge>}
                    {r.status === 'void' && <Badge tone="danger">Void</Badge>}
                    <span className={clsx('font-semibold tabular', r.kind === 'credit_note' && 'text-danger')}>{r.kind === 'credit_note' ? '−' : ''}{money(r.totalMinor)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}

export function HomePage() {
  const session = useTenant((s) => s.session)!;
  const can = useCan();
  const firstName = session.user.name.split(' ')[0];
  const actions = QUICK_ACTIONS.filter((a) => can(a.permission));
  const today = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
  return (
    <div className="space-y-5">
      <motion.section initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="glass-dark relative overflow-hidden rounded-[20px] px-6 py-6 text-white">
        <div className="pointer-events-none absolute -top-32 right-10 size-80 rounded-full bg-[#00B86B]/45 blur-3xl" aria-hidden />
        <div className="pointer-events-none absolute -bottom-36 left-1/3 size-80 rounded-full bg-[#0ea5a0]/35 blur-3xl" aria-hidden />
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[12.5px] text-white/55">{today} · {INDUSTRY_LABEL[session.organization.industry] ?? session.organization.industry}</p>
            <h1 className="mt-1 text-[26px] leading-8 font-semibold tracking-[-0.02em]">{greeting()}, {firstName}.</h1>
            <p className="mt-1 text-[13.5px] text-white/60">{session.organization.name}{session.branches.length > 1 ? ` · ${session.branches.length} branches` : ''}</p>
          </div>
          {actions.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {actions.slice(0, 4).map((a, i) => (
                <motion.div key={a.to} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 + i * 0.05 }}>
                  <Link to={a.to} className="group flex items-center gap-2.5 rounded-[14px] border border-white/10 bg-white/[0.07] py-2 pr-4 pl-2 transition hover:bg-white/[0.14]">
                    <span className={clsx('flex size-9 items-center justify-center rounded-[10px] bg-gradient-to-br text-white shadow-lg', a.tone)}><a.icon className="size-4" /></span>
                    <span>
                      <span className="block text-[13px] font-semibold">{a.label}</span>
                      <span className="block text-2xs text-white/50">{a.detail}</span>
                    </span>
                  </Link>
                </motion.div>
              ))}
            </div>
          )}
        </div>
      </motion.section>

      <HomeDashboard pulse={can('pos.sale.view') && session.activeModules.includes('pos') ? <BusinessPulse /> : null} />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex flex-col gap-4">
          <SetupChecklist />
          <DiscoverModules />
          {session.activeModules.length <= 1 && (
            <div className="rounded-panel border border-dashed border-line-strong px-5 py-4 text-[13px] text-ink-2">
              Billing, inventory, accounts and the other business modules appear here once they are activated for your organisation.
              {can('core.module.view') && (
                <>
                  {' '}
                  <Link to="/app/modules" className="font-medium text-brand hover:underline">See available modules</Link>
                </>
              )}
            </div>
          )}
        </div>
        <div className="flex flex-col gap-4">
          <SubscriptionPanel />
          {can('core.audit.view') && <RecentActivity />}
        </div>
      </div>
    </div>
  );
}
