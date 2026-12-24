import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Building2, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { platformApi } from '../../lib/api';
import { date, daysUntil, INDUSTRY_LABEL, countOf } from '../../lib/format';
import { usePlatform } from '../../lib/session';
import { Badge, Button, Dialog, EmptyState, ErrorState, Field, Input, Meta, PageHeader, Panel, Select, Skeleton, Table, TableSkeleton, Td, Th, toast, Tr, type Tone } from '../../ui';
import { TenantEntitlements } from './EntitlementPages';
import type { ModuleDef, Plan, TenantDetail, TenantRow } from '../types';
import { TenantBillingPanel, TenantSupportCard } from './TenantBilling';

function SubscriptionBadge({ sub, status }: { sub: TenantRow['subscription']; status: TenantRow['status'] }) {
  if (status === 'suspended') return <Badge tone="danger">Suspended</Badge>;
  if (!sub) return <Badge>No subscription</Badge>;
  if (sub.standing === 'lapsed') return <Badge tone="danger">{sub.status === 'trialing' ? 'Trial expired' : 'Lapsed'}</Badge>;
  if (sub.standing === 'grace') return <Badge tone="warning">Grace period</Badge>;
  if (sub.status === 'trialing') {
    const d = daysUntil(sub.trialEndsAt);
    return <Badge tone="info">Trial · {d}d left</Badge>;
  }
  return <Badge tone="positive">Active</Badge>;
}

export function TenantsPage() {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  useEffect(() => {
    const t = setTimeout(() => (setSearch(q), setPage(1)), 250);
    return () => clearTimeout(t);
  }, [q]);
  const tenants = useQuery({
    queryKey: ['p', 'tenants', { search, status, page }],
    queryFn: () => platformApi.get<{ items: TenantRow[]; total: number; pageSize: number }>('/tenants', { q: search, status, page, pageSize: 25 }),
    placeholderData: keepPreviousData,
  });
  const pages = tenants.data ? Math.max(1, Math.ceil(tenants.data.total / tenants.data.pageSize)) : 1;

  return (
    <div>
      <PageHeader title="Tenants" description="Organisations using GoDevsFlow. Business records stay private to each tenant." />
      <Panel flush>
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          <div className="relative w-full max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ink-3" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, workspace ID or GSTIN" aria-label="Search tenants" className="pl-8" />
          </div>
          <Select value={status} onChange={(e) => (setStatus(e.target.value), setPage(1))} className="w-40" aria-label="Status">
            <option value="">All statuses</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
          </Select>
          {tenants.data && <span className="ml-auto text-[12px] text-ink-3 tabular">{countOf(tenants.data.total, 'tenant')}</span>}
        </div>
        {tenants.isLoading ? (
          <TableSkeleton cols={6} />
        ) : tenants.isError ? (
          <ErrorState error={tenants.error} onRetry={() => tenants.refetch()} />
        ) : tenants.data!.items.length === 0 ? (
          <EmptyState icon={<Building2 className="size-5" />} title="No tenants match" />
        ) : (
          <Table>
            <thead>
              <tr><Th>Organisation</Th><Th>Industry</Th><Th>Location</Th><Th>Plan</Th><Th>Status</Th><Th align="right">Users</Th><Th>Since</Th></tr>
            </thead>
            <tbody>
              {tenants.data!.items.map((t) => (
                <Tr key={t.id} onClick={() => navigate(`/platform-admin/tenants/${t.id}`)}>
                  <Td>
                    <span className="block font-medium">{t.name}</span>
                    <span className="block font-mono text-2xs text-ink-3">{t.slug}</span>
                  </Td>
                  <Td className="text-ink-2">{INDUSTRY_LABEL[t.industry] ?? t.industry}</Td>
                  <Td className="text-ink-2">{[t.address?.city, t.address?.state].filter(Boolean).join(', ') || '—'}</Td>
                  <Td className="capitalize">{t.subscription?.planCode ?? '—'}</Td>
                  <Td><SubscriptionBadge sub={t.subscription} status={t.status} /></Td>
                  <Td align="right">{t.activeUsers}</Td>
                  <Td className="text-ink-2 tabular">{date(t.createdAt)}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
        {pages > 1 && (
          <div className="flex items-center justify-end gap-2 border-t border-line px-3 py-2 text-[13px]">
            <span className="text-ink-3 tabular">Page {page} of {pages}</span>
            <Button size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
            <Button size="sm" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Next</Button>
          </div>
        )}
      </Panel>
    </div>
  );
}

const ENT_TONE: Record<string, Tone> = { activated: 'positive', available: 'info', deactivated: 'neutral', suspended: 'danger' };

function UsageBar({ label, used, limit }: { label: string; used: number; limit?: number }) {
  const pct = limit ? Math.min(100, (used / limit) * 100) : 0;
  return (
    <div>
      <div className="flex justify-between text-[13px]"><span className="text-ink-2">{label}</span><span className="tabular">{used}{limit ? ` / ${limit}` : ''}</span></div>
      <div className="mt-1 h-1.5 rounded-full bg-sunken"><div className={`h-full rounded-full ${pct >= 100 ? 'bg-warning' : 'bg-brand'}`} style={{ width: `${pct}%` }} /></div>
    </div>
  );
}

export function TenantDetailPage() {
  const { id } = useParams();
  const qc = useQueryClient();
  const role = usePlatform((s) => s.user!.role);
  const isSuper = role === 'super_admin';
  const canOperate = isSuper || role === 'operator';
  const t = useQuery({ queryKey: ['p', 'tenant', id], queryFn: () => platformApi.get<TenantDetail>(`/tenants/${id}`) });
  const plans = useQuery({ queryKey: ['p', 'plans'], queryFn: () => platformApi.get<{ items: Plan[] }>('/plans'), enabled: canOperate });
  const modules = useQuery({ queryKey: ['p', 'modules'], queryFn: () => platformApi.get<{ items: ModuleDef[] }>('/modules') });
  const [suspendOpen, setSuspendOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [subForm, setSubForm] = useState<{ planId: string; status: string; interval: string; currentPeriodEnd: string; reason: string } | null>(null);

  useEffect(() => {
    const s = t.data?.subscription;
    if (s) setSubForm({ planId: s.planId, status: s.status, interval: s.interval, currentPeriodEnd: s.currentPeriodEnd.slice(0, 10), reason: '' });
  }, [t.data?.subscription]);

  const invalidate = () => Promise.all([qc.invalidateQueries({ queryKey: ['p', 'tenant', id] }), qc.invalidateQueries({ queryKey: ['p', 'tenants'] }), qc.invalidateQueries({ queryKey: ['p', 'overview'] })]);
  const suspend = useMutation({
    mutationFn: () => platformApi.post(`/tenants/${id}/suspend`, { reason }),
    onSuccess: async () => (setSuspendOpen(false), setReason(''), await invalidate(), toast.success('Tenant suspended; all sessions ended')),
    onError: (e) => toast.error(e),
  });
  const reactivate = useMutation({
    mutationFn: () => platformApi.post(`/tenants/${id}/reactivate`),
    onSuccess: async () => (await invalidate(), toast.success('Tenant reactivated')),
    onError: (e) => toast.error(e),
  });
  const saveSub = useMutation({
    mutationFn: () => platformApi.put(`/tenants/${id}/subscription`, { ...subForm, currentPeriodEnd: new Date(`${subForm!.currentPeriodEnd}T23:59:59`).toISOString() }),
    onSuccess: async () => (await invalidate(), toast.success('Subscription updated')),
    onError: (e) => toast.error(e),
  });
  const [allowOpen, setAllowOpen] = useState(false);
  const allow = useMutation({
    mutationFn: () => platformApi.post(`/tenants/${id}/industry-changes`, { reason }),
    onSuccess: async () => (setAllowOpen(false), setReason(''), await invalidate(), toast.success('One more change is allowed')),
    onError: (e) => toast.error(e),
  });
  const setEnt = useMutation({
    mutationFn: ({ moduleId, status }: { moduleId: string; status: 'available' | 'suspended' }) => platformApi.put(`/tenants/${id}/modules/${moduleId}`, { status }),
    onSuccess: async () => (await invalidate(), toast.success('Entitlement updated')),
    onError: (e) => toast.error(e),
  });

  if (t.isLoading) return <div className="space-y-3"><Skeleton className="h-6 w-60" /><Skeleton className="h-40 w-full" /></div>;
  if (t.isError) return <Panel><ErrorState error={t.error} onRetry={() => t.refetch()} /></Panel>;
  const { organization: o, subscription: s, entitlements, usage, owner, industryChanges } = t.data!;
  const entBy = new Map(entitlements.map((e) => [e.moduleId, e]));
  const sellable = (modules.data?.items ?? []).filter((m) => m.lifecycle === 'published' && m.moduleId !== 'core');

  return (
    <div>
      <Link to="/platform-admin/tenants" className="mb-2 inline-flex items-center gap-1 text-[13px] text-ink-3 hover:text-ink"><ArrowLeft className="size-3.5" /> Tenants</Link>
      <PageHeader
        title={o.name}
        meta={<><SubscriptionBadge sub={s} status={o.status} /><span className="font-mono text-[12px] text-ink-3">{o.slug}</span></>}
        actions={canOperate && (o.status === 'active'
          ? <Button variant="danger" onClick={() => setSuspendOpen(true)}>Suspend tenant</Button>
          : <Button variant="primary" loading={reactivate.isPending} onClick={() => reactivate.mutate()}>Reactivate</Button>)}
      />
      {o.status === 'suspended' && o.suspendedReason && (
        <div className="mb-4 rounded-panel border border-danger/20 bg-danger-soft px-4 py-2.5 text-[13px] text-danger">Suspended: {o.suspendedReason}</div>
      )}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex flex-col gap-4">
          <Panel title="Subscription">
            {!s ? <p className="text-ink-3">No subscription record.</p> : (
              <div className="flex flex-col gap-4">
                <Meta items={[
                  ['Plan', <span className="capitalize">{s.planCode} · {s.interval}</span>],
                  ['Status', s.status.replace('_', ' ')],
                  ['Current period', `${date(s.currentPeriodStart)} – ${date(s.currentPeriodEnd)}`],
                  ...(s.trialEndsAt ? [['Trial ends', date(s.trialEndsAt)] as [string, string]] : []),
                ]} />
                {isSuper && subForm && plans.data && (
                  <div className="grid grid-cols-1 gap-3 border-t border-line pt-4 sm:grid-cols-[1.3fr_1fr_1fr_1fr_auto] sm:items-end">
                    <Field label="Plan">{(p) => <Select {...p} value={subForm.planId} onChange={(e) => setSubForm({ ...subForm, planId: e.target.value })}>{plans.data.items.map((pl) => <option key={pl.id} value={pl.id}>{pl.name}</option>)}</Select>}</Field>
                    <Field label="Status">{(p) => (
                      <Select {...p} value={subForm.status} onChange={(e) => setSubForm({ ...subForm, status: e.target.value })}>
                        {['trialing', 'active', 'past_due', 'suspended', 'cancelled'].map((x) => <option key={x} value={x}>{x.replace('_', ' ')}</option>)}
                      </Select>
                    )}</Field>
                    <Field label="Billing">{(p) => <Select {...p} value={subForm.interval} onChange={(e) => setSubForm({ ...subForm, interval: e.target.value })}><option value="monthly">Monthly</option><option value="annual">Annual</option></Select>}</Field>
                    <Field label="Period ends">{(p) => <Input {...p} type="date" value={subForm.currentPeriodEnd} onChange={(e) => setSubForm({ ...subForm, currentPeriodEnd: e.target.value })} />}</Field>
                    <Field className="sm:col-span-4" label="Reason" hint="Such as the contract number. No invoice is made. Shown to the customer and kept in the audit logs.">{(p) => <Input {...p} value={subForm.reason} onChange={(e) => setSubForm({ ...subForm, reason: e.target.value })} maxLength={200} />}</Field>
                    <Button variant="primary" disabled={subForm.reason.trim().length < 3} loading={saveSub.isPending} onClick={() => saveSub.mutate()}>Apply</Button>
                  </div>
                )}
              </div>
            )}
          </Panel>
          <Panel flush title="Module entitlements">
            {sellable.length === 0 ? (
              <p className="px-4 py-6 text-[13px] text-ink-3">No modules are published yet. Publish implemented modules from the module catalogue.</p>
            ) : (
              <Table>
                <thead><tr><Th>Module</Th><Th>Entitlement</Th><Th>Source</Th>{canOperate && <Th align="right">Action</Th>}</tr></thead>
                <tbody>
                  {sellable.map((m) => {
                    const e = entBy.get(m.moduleId);
                    return (
                      <Tr key={m.moduleId}>
                        <Td className="font-medium">{m.name}</Td>
                        <Td>{e ? <Badge tone={ENT_TONE[e.status]}>{e.status}</Badge> : <span className="text-ink-3">Not entitled</span>}</Td>
                        <Td className="text-ink-2">{e?.source ?? '—'}</Td>
                        {canOperate && (
                          <Td align="right">
                            {e && e.status !== 'suspended'
                              ? <Button size="sm" variant="ghost" onClick={() => setEnt.mutate({ moduleId: m.moduleId, status: 'suspended' })}>Suspend</Button>
                              : (e || isSuper) && <Button size="sm" onClick={() => setEnt.mutate({ moduleId: m.moduleId, status: 'available' })}>{e ? 'Restore' : 'Grant'}</Button>}
                          </Td>
                        )}
                      </Tr>
                    );
                  })}
                </tbody>
              </Table>
            )}
          </Panel>
          <TenantEntitlements id={id!} />
          <TenantBillingPanel id={id!} plans={plans.data?.items.filter((p) => p.status === 'active' && (isSuper || (p.publishedAt && p.selfService)))} canOperate={canOperate} subscriptionStatus={s?.status} />
        </div>
        <div className="flex flex-col gap-4">
          <TenantSupportCard id={id!} />
          <Panel title="Profile">
            <Meta items={[
              ['Industry', INDUSTRY_LABEL[o.industry] ?? o.industry],
              ['Owner', owner ? <span>{owner.name}<span className="block text-[12px] text-ink-3">{owner.email}</span></span> : '—'],
              ['GSTIN', o.gstin ? <span className="font-mono">{o.gstin}</span> : '—'],
              ['Location', [o.address?.city, o.address?.state].filter(Boolean).join(', ') || '—'],
              ['Registered', date(o.createdAt)],
            ]} />
          </Panel>
          <Panel title="Change of industry" actions={canOperate && <Button size="sm" onClick={() => setAllowOpen(true)}>Allow one more</Button>}>
            <p className="text-[13px] text-ink-2">{o.extraIndustryChanges ? `${o.extraIndustryChanges} extra ${o.extraIndustryChanges === 1 ? 'change is' : 'changes are'} allowed and not used.` : 'No extra change is allowed at present.'}</p>
            {!!industryChanges.length && <ul className="mt-2 space-y-1 text-[13px]">{industryChanges.map((c) => <li key={c.id}>{date(c.at)}: {c.from} to {c.to}</li>)}</ul>}
          </Panel>
          <Panel title="Usage against plan limits">
            <div className="flex flex-col gap-3">
              <UsageBar label="Active users" used={usage.users} limit={s?.limits?.users} />
              <UsageBar label="Branches" used={usage.branches} limit={s?.limits?.branches} />
              <UsageBar label="Warehouses" used={usage.warehouses} limit={s?.limits?.warehouses} />
            </div>
          </Panel>
          <p className="px-1 text-[12px] text-ink-3">Platform staff see account metadata only. Business records are readable only while the tenant’s owner has granted support access, and every read is shown in the tenant’s audit log.</p>
        </div>
      </div>
      <Dialog open={allowOpen} onClose={() => setAllowOpen(false)} title={`Allow ${o.name} one more change of industry?`} footer={<><Button onClick={() => setAllowOpen(false)}>Cancel</Button><Button variant="primary" disabled={reason.trim().length < 3} loading={allow.isPending} onClick={() => allow.mutate()}>Allow one change</Button></>}>
        <p className="mb-3">The owner makes the change after seeing what it does. No record is deleted.</p>
        <Field label="Reason (kept in the audit log)">{(p) => <Input {...p} value={reason} onChange={(e) => setReason(e.target.value)} data-autofocus />}</Field>
      </Dialog>
      <Dialog
        open={suspendOpen}
        onClose={() => setSuspendOpen(false)}
        title={`Suspend ${o.name}?`}
        tone="danger"
        footer={<><Button onClick={() => setSuspendOpen(false)}>Cancel</Button><Button variant="danger" disabled={reason.trim().length < 3} loading={suspend.isPending} onClick={() => suspend.mutate()}>Suspend now</Button></>}
      >
        <p className="mb-3">Every user is signed out immediately and cannot sign in until reactivated. Data is not deleted.</p>
        <Field label="Reason (recorded in the audit log and shown to the tenant)">{(p) => <Input {...p} value={reason} onChange={(e) => setReason(e.target.value)} data-autofocus />}</Field>
      </Dialog>
    </div>
  );
}
