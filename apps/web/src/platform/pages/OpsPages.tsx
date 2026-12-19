import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Lock, Plus, Server } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ApiError, platformApi } from '../../lib/api';
import { date, dateTime, money } from '../../lib/format';
import { usePlatform } from '../../lib/session';
import {
  Badge, Button, Dialog, Drawer, EmptyState, ErrorState, Field, Input, PageHeader, Panel, Select, Table, TableSkeleton, Tabs, Td, Th, toast, Tr, useDebounced,
} from '../../ui';

// ---- support access -----------------------------------------------------------

export interface SupportGrantRow {
  _id: string;
  organizationId: string;
  organization?: { name: string; slug: string } | null;
  reason: string;
  hours: number;
  grantedBy?: { name?: string };
  startsAt: string;
  expiresAt: string;
  revokedAt?: string;
  revokedBy?: { name?: string };
  accessCount: number;
  lastAccessAt?: string;
}

function remaining(expiresAt: string) {
  const ms = new Date(expiresAt).getTime() - Date.now();
  if (ms <= 0) return 'expired';
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return h ? `${h} h ${m} min left` : `${m} min left`;
}

export function SupportGrantsPage() {
  const navigate = useNavigate();
  const grants = useQuery({ queryKey: ['p', 'support', 'grants'], queryFn: () => platformApi.get<{ items: SupportGrantRow[] }>('/support/grants'), refetchInterval: 60_000 });
  return (
    <div>
      <PageHeader title="Support access" description="Tenants that have granted TeamGoDevs time-limited, read-only access. Without a grant no platform user can read a tenant’s business data." />
      <Panel flush>
        {grants.isLoading ? <TableSkeleton cols={5} /> : grants.isError ? <ErrorState error={grants.error} onRetry={() => grants.refetch()} /> : grants.data!.items.length === 0 ? (
          <EmptyState icon={<Lock className="size-5" />} title="No active grants" body="A tenant owner grants access from Administration → Support access, for up to 72 hours." />
        ) : (
          <Table>
            <thead><tr><Th>Tenant</Th><Th>Reason</Th><Th>Granted by</Th><Th>Ends</Th><Th align="right">Reads so far</Th></tr></thead>
            <tbody>
              {grants.data!.items.map((g) => (
                <Tr key={g._id} onClick={() => navigate(`/platform-admin/tenants/${g.organizationId}/support`)}>
                  <Td className="font-medium">{g.organization?.name ?? '—'}</Td>
                  <Td className="max-w-[360px] truncate text-ink-2" title={g.reason}>{g.reason}</Td>
                  <Td className="text-ink-2">{g.grantedBy?.name ?? '—'}</Td>
                  <Td className="tabular">{dateTime(g.expiresAt)} <span className="block text-[12px] text-ink-3">{remaining(g.expiresAt)}</span></Td>
                  <Td align="right">{g.accessCount}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Panel>
    </div>
  );
}

interface SupportMeta {
  organization: { _id: string; name: string };
  grant: SupportGrantRow | null;
  resources: { key: string; label: string; columns: { key: string; label: string; kind?: 'money' | 'date' | 'qty' | 'text' }[] }[];
}

type Cell = string | number | boolean | null | undefined;

function renderCell(v: Cell, kind?: string) {
  if (v == null || v === '') return <span className="text-ink-3">—</span>;
  if (kind === 'money') return money(Number(v));
  if (kind === 'date') return date(String(v));
  if (kind === 'qty') return (Number(v) / 1000).toLocaleString('en-IN', { maximumFractionDigits: 3 });
  return String(v);
}

/** Read-only tenant data under an active grant. Every page load is written to the tenant’s audit log. */
export function SupportViewPage() {
  const { id } = useParams();
  const meta = useQuery({ queryKey: ['p', 'support', id], queryFn: () => platformApi.get<SupportMeta>(`/tenants/${id}/support`) });
  const [resource, setResource] = useState('sales');
  const [q, setQ] = useState('');
  const search = useDebounced(q, 400);
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [resource, search]);
  const active = Boolean(meta.data?.grant);
  const data = useQuery({
    queryKey: ['p', 'support', id, resource, search, page],
    queryFn: () => platformApi.get<{ rows: (Record<string, Cell> & { _id: string })[]; total: number; pageSize: number }>(`/tenants/${id}/support/data/${resource}`, { q: search, page, pageSize: 25 }),
    enabled: active,
    placeholderData: keepPreviousData,
    retry: false,
  });
  const def = meta.data?.resources.find((r) => r.key === resource);
  const pages = data.data ? Math.max(1, Math.ceil(data.data.total / data.data.pageSize)) : 1;

  if (meta.isError) return <Panel><ErrorState error={meta.error} onRetry={() => meta.refetch()} /></Panel>;
  return (
    <div>
      <Link to={`/platform-admin/tenants/${id}`} className="mb-2 inline-flex items-center gap-1 text-[13px] text-ink-3 hover:text-ink"><ArrowLeft className="size-3.5" /> Tenant</Link>
      <PageHeader
        title={`Support view · ${meta.data?.organization.name ?? '…'}`}
        description="Read only. Each screen you open is recorded in this tenant’s audit log, which they can see."
        meta={meta.data?.grant ? <Badge tone="info">Access until {dateTime(meta.data.grant.expiresAt)} · {remaining(meta.data.grant.expiresAt)}</Badge> : meta.data ? <Badge tone="danger">No active grant</Badge> : null}
      />
      {meta.isLoading ? <Panel flush><TableSkeleton cols={4} /></Panel> : !active ? (
        <Panel>
          <EmptyState icon={<Lock className="size-5" />} title="This tenant has not granted support access" body="Ask the organisation owner to grant access from Administration → Support access. Grants last up to 72 hours and can be revoked at any time." />
        </Panel>
      ) : (
        <>
          <Panel className="mb-4">
            <p className="text-[13px]"><span className="font-medium">Reason given:</span> {meta.data!.grant!.reason}</p>
            <p className="text-[12px] text-ink-3">Granted by {meta.data!.grant!.grantedBy?.name ?? 'the owner'} on {dateTime(meta.data!.grant!.startsAt)} for {meta.data!.grant!.hours} hours.</p>
          </Panel>
          <Tabs value={resource} onChange={setResource} className="mb-3 flex-wrap" items={meta.data!.resources.map((r) => ({ value: r.key, label: r.label }))} />
          <Panel flush>
            <div className="flex items-center gap-2 border-b border-line p-3">
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${def?.label.toLowerCase() ?? ''}`} aria-label="Search" className="w-full max-w-xs" />
              {data.data && <span className="ml-auto text-[12px] text-ink-3 tabular">{data.data.total} records</span>}
            </div>
            {data.isLoading ? <TableSkeleton cols={def?.columns.length ?? 4} /> : data.isError ? <ErrorState error={data.error} onRetry={() => data.refetch()} /> : data.data!.rows.length === 0 ? (
              <EmptyState title="Nothing here" body="No records match." />
            ) : (
              <Table>
                <thead><tr>{def!.columns.map((c) => <Th key={c.key} align={c.kind === 'money' || c.kind === 'qty' ? 'right' : undefined}>{c.label}</Th>)}</tr></thead>
                <tbody>
                  {data.data!.rows.map((r) => (
                    <Tr key={r._id}>{def!.columns.map((c) => <Td key={c.key} align={c.kind === 'money' || c.kind === 'qty' ? 'right' : undefined}>{renderCell(r[c.key], c.kind)}</Td>)}</Tr>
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
        </>
      )}
    </div>
  );
}

// ---- deployments ----------------------------------------------------------------

interface Release { _id: string; version: string; title: string; notes?: string; releasedAt: string }
interface Deployment {
  _id: string; customerName: string; organizationId?: string; environment: 'production' | 'staging' | 'uat'; url: string; region: string; appVersion: string; dbHostLabel: string;
  status: 'active' | 'decommissioned'; notes?: string; lastDeployedAt?: string; history: { version: string; at: string; by: string }[]; behind: boolean; releasesBehind: number;
}

const emptyDeployment = { customerName: '', environment: 'production', url: 'https://', region: '', appVersion: '', dbHostLabel: '', notes: '' };

export function DeploymentsPage() {
  const role = usePlatform((s) => s.user?.role);
  const canEdit = role === 'super_admin' || role === 'operator';
  const qc = useQueryClient();
  const deployments = useQuery({ queryKey: ['p', 'deployments'], queryFn: () => platformApi.get<{ items: Deployment[]; latest: string | null }>('/deployments') });
  const releases = useQuery({ queryKey: ['p', 'releases'], queryFn: () => platformApi.get<{ items: Release[]; latest: string | null }>('/releases') });
  const [addOpen, setAddOpen] = useState(false);
  const [draft, setDraft] = useState(emptyDeployment);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [upgrade, setUpgrade] = useState<Deployment | null>(null);
  const [version, setVersion] = useState('');
  const [relOpen, setRelOpen] = useState(false);
  const [rel, setRel] = useState({ version: '', title: '', notes: '', releasedAt: new Date().toISOString().slice(0, 10) });
  const invalidate = () => Promise.all([qc.invalidateQueries({ queryKey: ['p', 'deployments'] }), qc.invalidateQueries({ queryKey: ['p', 'releases'] })]);
  const fieldErrors = (e: unknown) => (e instanceof ApiError && e.details?.fields ? setErrors(e.details.fields) : toast.error(e));

  const create = useMutation({
    mutationFn: () => platformApi.post('/deployments', { ...draft, notes: draft.notes || undefined }),
    onSuccess: async () => (setAddOpen(false), setDraft(emptyDeployment), setErrors({}), await invalidate(), toast.success('Deployment recorded')),
    onError: fieldErrors,
  });
  const record = useMutation({
    mutationFn: () => platformApi.post(`/deployments/${upgrade!._id}/version`, { version }),
    onSuccess: async () => (setUpgrade(null), await invalidate(), toast.success('Version recorded')),
    onError: (e) => toast.error(e),
  });
  const createRelease = useMutation({
    mutationFn: () => platformApi.post('/releases', { ...rel, notes: rel.notes || undefined }),
    onSuccess: async () => (setRelOpen(false), setRel({ version: '', title: '', notes: '', releasedAt: new Date().toISOString().slice(0, 10) }), setErrors({}), await invalidate(), toast.success('Release added')),
    onError: fieldErrors,
  });
  const decommission = useMutation({
    mutationFn: (d: Deployment) => platformApi.patch(`/deployments/${d._id}`, { status: d.status === 'active' ? 'decommissioned' : 'active' }),
    onSuccess: async () => (await invalidate(), toast.success('Deployment updated')),
    onError: (e) => toast.error(e),
  });
  const set = (k: keyof typeof emptyDeployment) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setDraft({ ...draft, [k]: e.target.value });
  const versions = releases.data?.items ?? [];

  return (
    <div>
      <PageHeader
        title="Dedicated deployments"
        description="Customers on their own environment, the release each one runs, and which are behind. Never store credentials here."
        actions={canEdit && <Button variant="primary" icon={<Plus className="size-4" />} disabled={!versions.length} title={versions.length ? undefined : 'Add a release first'} onClick={() => (setErrors({}), setDraft({ ...emptyDeployment, appVersion: releases.data?.latest ?? '' }), setAddOpen(true))}>Add deployment</Button>}
        meta={deployments.data?.latest && <Badge tone="brand">Latest release {deployments.data.latest}</Badge>}
      />
      <div className="grid gap-4 2xl:grid-cols-[minmax(0,1fr)_360px]">
        <Panel flush title="Deployments">
          {deployments.isLoading ? <TableSkeleton cols={6} /> : deployments.isError ? <ErrorState error={deployments.error} onRetry={() => deployments.refetch()} /> : deployments.data!.items.length === 0 ? (
            <EmptyState icon={<Server className="size-5" />} title="No dedicated deployments yet" body="Record each customer environment with its URL, region, version and a database host label." />
          ) : (
            <Table>
              <thead><tr><Th>Customer</Th><Th>Environment</Th><Th>Region</Th><Th>DB host</Th><Th>Version</Th><Th>Last deployed</Th>{canEdit && <Th align="right">Actions</Th>}</tr></thead>
              <tbody>
                {deployments.data!.items.map((d) => (
                  <Tr key={d._id} className={d.status === 'decommissioned' ? 'opacity-60' : undefined}>
                    <Td><span className="font-medium">{d.customerName}</span><a href={d.url} target="_blank" rel="noreferrer noopener" className="block text-[12px] text-brand hover:underline">{d.url.replace(/^https:\/\//, '')}</a></Td>
                    <Td className="capitalize">{d.environment}{d.status === 'decommissioned' && <Badge className="ml-1">decommissioned</Badge>}</Td>
                    <Td className="text-ink-2">{d.region}</Td>
                    <Td className="font-mono text-[12px] text-ink-2">{d.dbHostLabel}</Td>
                    <Td><span className="font-mono">{d.appVersion}</span> {d.behind ? <Badge tone="warning">{d.releasesBehind} behind</Badge> : d.status === 'active' ? <Badge tone="positive">Latest</Badge> : null}</Td>
                    <Td className="tabular text-ink-2">{date(d.lastDeployedAt)}</Td>
                    {canEdit && (
                      <Td align="right">
                        <div className="flex justify-end gap-1.5">
                          {d.status === 'active' && <Button size="sm" onClick={() => (setUpgrade(d), setVersion(deployments.data!.latest ?? d.appVersion))}>Record version</Button>}
                          <Button size="sm" variant="ghost" loading={decommission.isPending && decommission.variables?._id === d._id} onClick={() => decommission.mutate(d)}>{d.status === 'active' ? 'Decommission' : 'Reactivate'}</Button>
                        </div>
                      </Td>
                    )}
                  </Tr>
                ))}
              </tbody>
            </Table>
          )}
        </Panel>
        <Panel flush title="Releases" actions={role === 'super_admin' && <Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => (setErrors({}), setRelOpen(true))}>Add release</Button>}>
          {releases.isLoading ? <TableSkeleton rows={3} cols={2} /> : releases.isError ? <ErrorState error={releases.error} onRetry={() => releases.refetch()} /> : versions.length === 0 ? (
            <EmptyState title="No releases recorded" body="Add each version you ship, with notes." />
          ) : (
            <ul className="divide-y divide-line">
              {versions.map((r) => (
                <li key={r._id} className="px-4 py-3">
                  <p className="flex items-center gap-2"><span className="font-mono font-semibold">{r.version}</span><span className="font-medium">{r.title}</span>{r.version === releases.data!.latest && <Badge tone="brand">Latest</Badge>}</p>
                  <p className="text-[12px] text-ink-3">{date(r.releasedAt)}</p>
                  {r.notes && <p className="mt-1 text-[13px] whitespace-pre-line text-ink-2">{r.notes}</p>}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <Drawer open={addOpen} onClose={() => setAddOpen(false)} title="Add a dedicated deployment" subtitle="Record where it runs. Credentials belong in the secrets vault, not here."
        footer={<><Button onClick={() => setAddOpen(false)}>Cancel</Button><Button variant="primary" loading={create.isPending} onClick={() => create.mutate()}>Save deployment</Button></>}>
        <div className="flex flex-col gap-4">
          <Field label="Customer" error={errors.customerName}>{(p) => <Input {...p} value={draft.customerName} onChange={set('customerName')} data-autofocus />}</Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Environment" error={errors.environment}>{(p) => <Select {...p} value={draft.environment} onChange={set('environment')}><option value="production">Production</option><option value="staging">Staging</option><option value="uat">UAT</option></Select>}</Field>
            <Field label="Version" error={errors.appVersion}>{(p) => <Select {...p} value={draft.appVersion} onChange={set('appVersion')}><option value="">Choose…</option>{versions.map((r) => <option key={r._id} value={r.version}>{r.version} — {r.title}</option>)}</Select>}</Field>
          </div>
          <Field label="Environment URL" hint="https only, without user name or password" error={errors.url}>{(p) => <Input {...p} value={draft.url} onChange={set('url')} inputMode="url" />}</Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Region" error={errors.region}>{(p) => <Input {...p} value={draft.region} onChange={set('region')} placeholder="ap-south-1 (Mumbai)" />}</Field>
            <Field label="Database host label" hint="A name, e.g. mongo-prod-blr-1" error={errors.dbHostLabel}>{(p) => <Input {...p} value={draft.dbHostLabel} onChange={set('dbHostLabel')} className="font-mono" />}</Field>
          </div>
          <Field label="Notes" optional error={errors.notes}>{(p) => <Input {...p} value={draft.notes} onChange={set('notes')} />}</Field>
        </div>
      </Drawer>

      <Dialog open={upgrade !== null} onClose={() => setUpgrade(null)} title={`Record version for ${upgrade?.customerName}`}
        footer={<><Button onClick={() => setUpgrade(null)}>Cancel</Button><Button variant="primary" disabled={!version || version === upgrade?.appVersion} loading={record.isPending} onClick={() => record.mutate()}>Record</Button></>}>
        <p className="mb-3">Record this after the rollout has finished. Currently on <span className="font-mono">{upgrade?.appVersion}</span>.</p>
        <Field label="Now running">{(p) => <Select {...p} value={version} onChange={(e) => setVersion(e.target.value)}>{versions.map((r) => <option key={r._id} value={r.version}>{r.version} — {r.title}</option>)}</Select>}</Field>
      </Dialog>

      <Dialog open={relOpen} onClose={() => setRelOpen(false)} title="Add a release" wide
        footer={<><Button onClick={() => setRelOpen(false)}>Cancel</Button><Button variant="primary" loading={createRelease.isPending} onClick={() => createRelease.mutate()}>Add release</Button></>}>
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-[140px_1fr_160px] gap-3">
            <Field label="Version" error={errors.version}>{(p) => <Input {...p} value={rel.version} onChange={(e) => setRel({ ...rel, version: e.target.value })} placeholder="1.3.0" className="font-mono" data-autofocus />}</Field>
            <Field label="Title" error={errors.title}>{(p) => <Input {...p} value={rel.title} onChange={(e) => setRel({ ...rel, title: e.target.value })} />}</Field>
            <Field label="Released on" error={errors.releasedAt}>{(p) => <Input {...p} type="date" value={rel.releasedAt} onChange={(e) => setRel({ ...rel, releasedAt: e.target.value })} />}</Field>
          </div>
          <Field label="Release notes" optional error={errors.notes}>{(p) => <textarea {...p} rows={5} value={rel.notes} onChange={(e) => setRel({ ...rel, notes: e.target.value })} className="w-full rounded-control border border-line-strong bg-solid/90 p-3 text-[13px] focus:border-brand focus:ring-4 focus:ring-brand/15 focus:outline-none" />}</Field>
        </div>
      </Dialog>
    </div>
  );
}

