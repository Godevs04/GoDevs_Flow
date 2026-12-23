import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CloudRain, CloudSun, HardHat, MapPin, Plus, Sun, Thermometer, Warehouse } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { tenantApi } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { date, money } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import { Badge, Button, Dialog, EmptyState, ErrorState, Field, Input, PageHeader, Panel, Skeleton, toast } from '../../../ui';
import { NewProject } from '../projects/ProjectsPage';
import { BudgetBar, Figure, PROJECT_STATUS, Progress, rupees, type Actuals, type Budget } from '../projects/shared';

export interface SiteRow {
  id: string; code: string; name: string; status: string; customer?: { name: string }; site?: { warehouseId?: string; name?: string; address?: string; city?: string }; startDate?: string; endDate?: string;
  progress: number | null; activities: { name: string; percent: number }[]; lastReport: { date: string; weather: string; notes?: string; hindrances?: string } | null;
  siteStock: { items: number; valueMinor?: number }; labour7d: { manDays: number; amountMinor?: number }; pendingRequests: number; pendingBills: number;
  money: (Actuals & { budgetMinor: number; budget: Budget; contractValueMinor: number }) | null;
}

export const WEATHER: Record<string, { label: string; icon: React.ReactNode }> = {
  sunny: { label: 'Sunny', icon: <Sun className="size-3.5 text-amber-500" /> }, cloudy: { label: 'Cloudy', icon: <CloudSun className="size-3.5 text-sky-500" /> },
  light_rain: { label: 'Light rain', icon: <CloudRain className="size-3.5 text-sky-600" /> }, heavy_rain: { label: 'Heavy rain', icon: <CloudRain className="size-3.5 text-indigo-600" /> },
  hot: { label: 'Very hot', icon: <Thermometer className="size-3.5 text-rose-500" /> },
};

export function useSites() {
  return useQuery({ queryKey: ['construction', 'dashboard'], queryFn: () => tenantApi.get<{ items: SiteRow[]; canSeeCosts: boolean }>('/construction/dashboard') });
}

export function SiteDashboardPage() {
  const can = useCan();
  const navigate = useNavigate();
  const branchId = useTenant((s) => s.branchId);
  const res = useSites();
  const [creating, setCreating] = useState(false);
  const [siteFor, setSiteFor] = useState<SiteRow | null>(null);
  const items = res.data?.items ?? [];
  const live = items.filter((p) => ['active', 'planning', 'on_hold'].includes(p.status));
  const done = items.filter((p) => !['active', 'planning', 'on_hold'].includes(p.status));
  return (
    <>
      <PageHeader title="Site dashboard" description="Each construction project with its site store, progress from daily reports, and cost to date against budget and contract value."
        meta={<Badge tone="brand">{live.length} live site{live.length === 1 ? '' : 's'}</Badge>}
        actions={can('projects.project.create') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>New construction project</Button>} />
      {res.isLoading ? <div className="grid grid-cols-1 gap-4 xl:grid-cols-2"><Skeleton className="h-80 rounded-panel" /><Skeleton className="h-80 rounded-panel" /></div>
        : res.isError ? <Panel><ErrorState error={res.error} onRetry={() => res.refetch()} /></Panel>
        : !items.length ? <Panel><EmptyState icon={<HardHat className="size-6" />} title="No construction projects yet" body="Create a construction project, then set up its site store to receive and issue materials." action={can('projects.project.create') && <Button variant="primary" onClick={() => setCreating(true)}>New construction project</Button>} /></Panel>
        : (
          <>
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">{live.map((p) => <SiteCard key={p.id} p={p} onSetup={() => setSiteFor(p)} />)}</div>
            {!!done.length && <>
              <h2 className="mt-8 mb-3 text-[13px] font-semibold text-ink-2">Completed and closed</h2>
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">{done.map((p) => <SiteCard key={p.id} p={p} onSetup={() => setSiteFor(p)} />)}</div>
            </>}
          </>
        )}
      <NewProject construction open={creating} onClose={() => setCreating(false)} branchId={branchId} onCreated={(id) => navigate(`/app/projects/${id}`)} />
      {siteFor && <SiteSetup p={siteFor} onClose={() => setSiteFor(null)} />}
    </>
  );
}

function SiteCard({ p, onSetup }: { p: SiteRow; onSetup: () => void }) {
  const can = useCan();
  const m = p.money;
  const margin = m ? m.contractValueMinor - m.costMinor : 0;
  return (
    <article className="glass rounded-panel p-4">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Link to={`/app/projects/${p.id}`} className="text-[15px] font-semibold hover:text-brand">{p.name}</Link>
          <p className="text-[12px] text-ink-3"><span className="font-mono">{p.code}</span>{p.customer?.name ? ` · ${p.customer.name}` : ''}</p>
          {p.site?.warehouseId ? <p className="mt-0.5 flex items-center gap-1 text-[12px] text-ink-2"><MapPin className="size-3 shrink-0" />{[p.site.address, p.site.city].filter(Boolean).join(', ') || p.site.name}</p>
            : !['active', 'planning', 'on_hold'].includes(p.status) ? null
            : can('construction.site.manage') ? <Button size="sm" className="mt-1.5" icon={<Warehouse className="size-3.5" />} onClick={onSetup}>Set up site store</Button> : <p className="mt-0.5 text-[12px] text-warning">Site store not set up</p>}
        </div>
        <Badge tone={PROJECT_STATUS[p.status]?.tone}>{PROJECT_STATUS[p.status]?.label}</Badge>
      </header>
      <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-[150px_1fr]">
        <div className="flex flex-col items-center justify-center rounded-panel bg-solid p-3">
          <Ring value={p.progress} />
          <p className="mt-1 text-2xs text-ink-3">{p.progress == null ? 'No progress reported' : 'Average of reported activities'}</p>
        </div>
        <div className="space-y-2.5">
          {m ? <>
            <BudgetBar label="Cost vs budget" budgetMinor={m.budgetMinor} actualMinor={m.costMinor} />
            <div className="grid grid-cols-3 gap-2">
              <Figure label="Contract" value={rupees(m.contractValueMinor)} />
              <Figure label="Billed" value={rupees(m.billedMinor)} />
              <Figure label="Margin on contract" value={rupees(margin)} tone={margin >= 0 ? 'positive' : 'danger'} sub={m.contractValueMinor ? `${Math.round((margin / m.contractValueMinor) * 100)}% of contract` : undefined} />
            </div>
            <div className="grid grid-cols-4 gap-1 text-2xs text-ink-2">
              {[['Material', m.materialMinor], ['Labour', m.labourMinor + m.siteLabourMinor], ['Subcontract', m.subcontractMinor], ['Other', m.expenseMinor]].map(([l, v]) => <div key={l as string} className="rounded-[8px] bg-sunken/60 px-2 py-1"><p className="text-ink-3">{l}</p><p className="font-medium tabular">{rupees(v as number)}</p></div>)}
            </div>
          </> : <p className="text-[12.5px] text-ink-3">Costs are visible to project managers and accounts.</p>}
          <div className="flex flex-wrap gap-1.5">
            <Badge tone="violet">{p.labour7d.manDays} man-days this week</Badge>
            <Badge tone="accent">{p.siteStock.items} item{p.siteStock.items === 1 ? '' : 's'} at site{p.siteStock.valueMinor !== undefined ? ` · ${money(p.siteStock.valueMinor)}` : ''}</Badge>
            {!!p.pendingRequests && <Link to="/app/construction/materials"><Badge tone="warning">{p.pendingRequests} material request{p.pendingRequests > 1 ? 's' : ''} to approve</Badge></Link>}
            {!!p.pendingBills && <Link to="/app/construction/contractors"><Badge tone="warning">{p.pendingBills} RA bill{p.pendingBills > 1 ? 's' : ''} to approve</Badge></Link>}
          </div>
        </div>
      </div>
      {p.lastReport && (
        <footer className="mt-3 rounded-control border border-line bg-solid p-2.5 text-[12.5px]">
          <p className="flex items-center gap-1.5 text-2xs text-ink-3">Last report {date(p.lastReport.date)} · {WEATHER[p.lastReport.weather]?.icon}{WEATHER[p.lastReport.weather]?.label}</p>
          {p.lastReport.notes && <p className="mt-0.5 line-clamp-2">{p.lastReport.notes}</p>}
          {p.lastReport.hindrances && <p className="mt-0.5 text-warning">Hindrance: {p.lastReport.hindrances}</p>}
        </footer>
      )}
      {!!p.activities.length && (
        <ul className="mt-3 grid grid-cols-1 gap-x-4 gap-y-1.5 sm:grid-cols-2">{p.activities.slice(0, 8).map((a) => (
          <li key={a.name} className="text-[12px]"><div className="flex justify-between"><span className="truncate">{a.name}</span><span className="tabular text-ink-3">{a.percent}%</span></div><Progress value={a.percent} label={a.name} /></li>
        ))}</ul>
      )}
    </article>
  );
}

function Ring({ value }: { value: number | null }) {
  const r = 38;
  const c = 2 * Math.PI * r;
  const v = value ?? 0;
  return (
    <svg viewBox="0 0 100 100" className="size-24" role="img" aria-label={value == null ? 'No progress reported' : `${v}% complete`}>
      <defs><linearGradient id="ring" x1="0" x2="1"><stop offset="0" stopColor="#0ea5a0" /><stop offset="1" stopColor="#007f4c" /></linearGradient></defs>
      <circle cx="50" cy="50" r={r} fill="none" stroke="currentColor" className="text-sunken" strokeWidth="10" />
      <circle cx="50" cy="50" r={r} fill="none" stroke="url(#ring)" strokeWidth="10" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - v / 100)} transform="rotate(-90 50 50)" style={{ transition: 'stroke-dashoffset .8s cubic-bezier(.2,.8,.2,1)' }} />
      <text x="50" y="55" textAnchor="middle" className={cn('fill-current text-[20px] font-semibold', value == null && 'text-ink-3')}>{value == null ? '—' : `${v}%`}</text>
    </svg>
  );
}

function SiteSetup({ p, onClose }: { p: SiteRow; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ name: `${p.code} site`, address: '', city: '' });
  const save = useMutation({
    mutationFn: () => tenantApi.post(`/construction/projects/${p.id}/site`, { name: f.name, address: f.address || undefined, city: f.city || undefined }),
    onSuccess: () => (toast.success('Site store created'), qc.invalidateQueries({ queryKey: ['construction'] }), qc.invalidateQueries({ queryKey: ['projects'] }), onClose()),
    onError: toast.error,
  });
  return (
    <Dialog open onClose={onClose} title={`Set up the site store for ${p.code}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Create site store</Button></>}>
      <p className="mb-3 text-[13px] text-ink-2">The site becomes a stock location in this branch. Materials are transferred or delivered to it, and consumption is issued from it to the project.</p>
      <div className="grid gap-3">
        <Field label="Site name">{(x) => <Input {...x} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />}</Field>
        <Field label="Address" optional>{(x) => <Input {...x} value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} />}</Field>
        <Field label="Town / city" optional>{(x) => <Input {...x} value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} />}</Field>
      </div>
    </Dialog>
  );
}
