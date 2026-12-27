import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, Check } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { PERMISSION_RESOURCES } from '@godevsflow/shared/permissions';
import { refresh, tenantApi } from '../../lib/api';
import { countOf, date, INDUSTRY_LABEL } from '../../lib/format';
import { useCan, useTenant } from '../../lib/session';
import { Badge, Button, Checkbox, Dialog, ErrorState, PageHeader, Panel, Select, Field, Skeleton, Table, Td, Th, Tr, toast } from '../../ui';

// ---------------------------------------------------------------- apply the setup of the trade

interface Review { industry: { key: string; name: string } | null; isNew: boolean; categories: string[]; roles: { missing: { key: string; name: string; description: string }[]; behind: { key: string; name: string; adds: string[] }[] } }
/** "Offers: view" for `pos.promotion.view`. */
const permissionLabel = (key: string) => {
  const [module, resource, action] = key.split('.') as [string, string, string];
  return `${PERMISSION_RESOURCES[module]?.find((r) => r.key === resource)?.label ?? resource}: ${action.replace('_', ' ')}`;
};

export function SetupDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const mayRoles = useCan()('core.role.manage');
  const [ticked, setTicked] = useState<string[]>([]);
  const q = useQuery({ queryKey: ['setup-review'], queryFn: () => tenantApi.get<Review>('/setup/industry'), gcTime: 0 });
  const apply = useMutation({
    mutationFn: () => tenantApi.post<{ changed: boolean }>('/setup/industry', { updateRoles: ticked }),
    onSuccess: async (r) => { await refresh('tenant'); await qc.invalidateQueries(); toast.success(r.changed ? 'The setup is applied' : 'Everything was already in place'); onClose(); },
    onError: toast.error,
  });
  const r = q.data;
  const nothing = r && !r.isNew && !(mayRoles && r.roles.missing.length) && !ticked.length;
  return (
    <Dialog open wide onClose={onClose} title={r?.industry ? `Setup for ${r.industry.name.toLowerCase()}` : 'Setup'}
      footer={<><Button onClick={onClose}>Close</Button><Button variant="primary" disabled={!r || nothing} loading={apply.isPending} onClick={() => apply.mutate()}>Apply setup</Button></>}>
      {q.isLoading ? <Skeleton className="h-40" /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : r && (
        <div className="space-y-4 text-[13.5px]">
          <p>This only adds. Modules you switched off, your groups, prices and records stay as they are.</p>
          {r.isNew && <p className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-positive" />Modules of your trade that you have not chosen yourself are switched on{r.categories.length ? `, and these groups are added: ${r.categories.join(', ')}` : ''}.</p>}
          {!!r.roles.missing.length && <div>
            <p className="font-semibold text-ink">{mayRoles ? 'New roles that will be added' : 'New roles (ask someone who manages roles to add them)'}</p>
            <ul className="mt-1 space-y-1">{r.roles.missing.map((x) => <li key={x.key}><span className="font-medium text-ink">{x.name}</span>: {x.description}</li>)}</ul>
          </div>}
          {mayRoles && !!r.roles.behind.length && <div>
            <p className="font-semibold text-ink">Your roles that differ from the standard</p>
            <p className="mb-2">You may have changed these on purpose, so they stay as they are. Tick a role only if it should also get what is listed.</p>
            <div className="max-h-64 space-y-3 overflow-y-auto rounded-control border border-line p-3">
              {r.roles.behind.map((x) => <Checkbox key={x.key} checked={ticked.includes(x.key)} onChange={(e) => setTicked(e.target.checked ? [...ticked, x.key] : ticked.filter((k) => k !== x.key))} label={x.name} description={x.adds.map(permissionLabel).join(', ')} />)}
            </div>
          </div>}
          {nothing && !r.roles.behind.length && <p>Your workspace already has everything this setup brings.</p>}
        </div>
      )}
    </Dialog>
  );
}

// ---------------------------------------------------------------- change the kind of business

interface Rule { allowed: boolean; reason: string; nextFreeAt: string | null }
interface Overview { rule: Rule; history: { id: string; from: string; to: string; basis: string; changedByName: string | null; at: string }[]; choices: { key: string; name: string | null; about: string | null; ready: boolean }[] }
interface Preview {
  from: { key: string; name: string }; to: { key: string; name: string; ready: boolean }; rule: Rule; canChange: boolean; blockers: { module: string; count: number; message: string }[];
  modulesOn: { id: string; name: string }[]; modulesOff: { id: string; name: string }[]; words: { from: string; to: string }[]; categories: string[]; rolesMissing: string[];
  records: { bills: number; items: number; customers: number; stockMovements: number; journals: number };
}
const BASIS: Record<string, string> = { trial: 'During the trial', free: 'Free change', granted: 'Allowed by TeamGoDevs', policy: 'Allowed' };

export function IndustryPage() {
  const qc = useQueryClient();
  const now = useTenant((s) => s.session!.organization.industry);
  const [to, setTo] = useState('');
  const [sure, setSure] = useState(false);
  const q = useQuery({ queryKey: ['industry-change'], queryFn: () => tenantApi.get<Overview>('/setup/industry/change') });
  const preview = useQuery({ queryKey: ['industry-change', 'preview', now, to], queryFn: () => tenantApi.post<Preview>('/setup/industry/preview', { industry: to }), enabled: Boolean(to), gcTime: 0, retry: false });
  const change = useMutation({
    mutationFn: () => tenantApi.post<{ name: string }>('/setup/industry/change', { from: now, industry: to, confirm: true }),
    onSuccess: async (r) => { await refresh('tenant'); setTo(''); setSure(false); await qc.invalidateQueries(); toast.success(`Your workspace is now set up for ${r.name.toLowerCase()}`); },
    onError: (e) => { toast.error(e); void preview.refetch(); },
  });
  if (q.isLoading) return <Skeleton className="h-80 w-full" />;
  if (q.isError) return <Panel><ErrorState error={q.error} onRetry={() => q.refetch()} /></Panel>;
  const { rule, history, choices } = q.data!;
  const p = to && !preview.isFetching ? preview.data : undefined;
  return (
    <>
      <Link to="/app/settings" className="mb-2 inline-flex items-center gap-1 text-[13px] text-ink-3 hover:text-brand"><ArrowLeft className="size-3.5" /> Organisation</Link>
      <PageHeader title="Kind of business" description="It decides your menu, words, dashboard and the trade modules in your plan. Bills, stock and accounts are never changed or deleted." />
      <div className="grid max-w-3xl gap-4">
        <Panel>
          <p className={rule.allowed ? 'text-[13.5px] text-ink-2' : 'text-[13.5px] font-medium text-warning'} role="status">{rule.reason}</p>
          <Field label="Change to" className="mt-4 max-w-sm">{(f) => (
            <Select {...f} value={to} onChange={(e) => (setTo(e.target.value), setSure(false))}>
              <option value="">{INDUSTRY_LABEL[now] ?? now} (now)</option>
              {choices.filter((c) => c.key !== now).map((c) => <option key={c.key} value={c.key}>{INDUSTRY_LABEL[c.key] ?? c.key}{c.ready ? '' : ' (no ready-made setup)'}</option>)}
            </Select>
          )}</Field>
          {choices.find((c) => c.key === to)?.about && <p className="mt-2 max-w-xl text-[13px] text-ink-2">{choices.find((c) => c.key === to)!.about}</p>}
        </Panel>
        {to && preview.isFetching && <Skeleton className="h-60 w-full" />}
        {to && preview.isError && !preview.isFetching && <Panel><ErrorState error={preview.error} onRetry={() => preview.refetch()} /></Panel>}
        {p && (
          <Panel title={`From ${p.from.name.toLowerCase()} to ${p.to.name.toLowerCase()}`}>
            {!!p.blockers.length && (
              <div role="alert" className="mb-4 rounded-control border border-warning/30 bg-warning-soft px-3 py-2.5 text-[13.5px]">
                <p className="flex items-center gap-2 font-semibold text-warning"><AlertTriangle className="size-4" />Finish these first</p>
                <ul className="mt-1 list-disc pl-6">{p.blockers.map((b, i) => <li key={i}>{b.count} {b.message} ({b.module})</li>)}</ul>
              </div>
            )}
            <dl className="divide-y divide-line text-[13.5px]">
              {([
                ['Switched on', p.modulesOn.map((m) => m.name).join(', ') || 'Nothing new'],
                ['Switched off', p.modulesOff.length ? `${p.modulesOff.map((m) => m.name).join(', ')}. The records are kept and return if you switch it on again.` : 'Nothing'],
                ...(p.words.length ? [['Words', p.words.map((w) => `“${w.from}” will say “${w.to}”`).join(', ')]] : []),
                ...(p.categories.length ? [['Groups added', p.categories.join(', ')]] : []),
                ...(p.rolesMissing.length ? [['New roles', `${p.rolesMissing.join(', ')}. Add them afterwards with Review setup.`]] : []),
                ['Kept unchanged', `${countOf(p.records.bills, 'bill')}, ${countOf(p.records.items, 'item')}, ${countOf(p.records.customers, 'customer')}, ${countOf(p.records.stockMovements, 'stock entry', 'stock entries')} and ${countOf(p.records.journals, 'account entry', 'account entries')}`],
              ] as [string, string][]).map(([k, v]) => <div key={k} className="grid grid-cols-[130px_minmax(0,1fr)] gap-3 py-2.5"><dt className="text-ink-3">{k}</dt><dd>{v}</dd></div>)}
            </dl>
            {!p.rule.allowed ? <p className="mt-3 text-[13.5px] text-warning">{p.rule.reason}</p> : (
              <div className="mt-4 border-t border-line pt-4">
                <Checkbox checked={sure} disabled={!p.canChange} onChange={(e) => setSure(e.target.checked)} label="I have read what changes" description={p.rule.reason} />
                <Button className="mt-3" variant="primary" disabled={!sure || !p.canChange} loading={change.isPending} onClick={() => change.mutate()}>Change to {p.to.name.toLowerCase()}</Button>
              </div>
            )}
          </Panel>
        )}
        {!!history.length && (
          <Panel flush title="Earlier changes">
            <Table><thead><tr><Th>Date</Th><Th>Change</Th><Th>By</Th><Th /></tr></thead>
              <tbody>{history.map((h) => <Tr key={h.id}><Td className="text-ink-2">{date(h.at)}</Td><Td>{h.from} to {h.to}</Td><Td className="text-ink-2">{h.changedByName ?? '—'}</Td><Td align="right"><Badge tone="neutral">{BASIS[h.basis] ?? h.basis}</Badge></Td></Tr>)}</tbody></Table>
          </Panel>
        )}
      </div>
    </>
  );
}
