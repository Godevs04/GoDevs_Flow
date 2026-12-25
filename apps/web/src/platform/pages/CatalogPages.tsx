import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ApiError, platformApi } from '../../lib/api';
import { dateTime, money } from '../../lib/format';
import { usePlatform } from '../../lib/session';
import { Badge, Button, Checkbox, Drawer, EmptyState, ErrorState, Field, Input, PageHeader, Panel, Select, Table, TableSkeleton, Td, Th, toast, Tr } from '../../ui';
import type { FeatureId } from '@godevsflow/shared/entitlements';
import { AdditionsButton, draftFeatures, FeatureFields, featuresOf, PublishBadge, PublishButton } from './plan-parts';
import { toMinor, toRupees } from './rupees';
import type { ModuleDef, Plan, PlatformEvent } from '../types';

interface PlanDraft {
  code: string;
  name: string;
  description: string;
  monthly: string;
  annual: string;
  setup: string;
  trialDays: string;
  includedModules: string[];
  users: string;
  branches: string;
  warehouses: string;
  status: Plan['status'];
  selfService: boolean;
  features: Partial<Record<FeatureId, boolean | string>>;
}

function PlanDrawer({ plan, open, onClose, modules }: { plan?: Plan; open: boolean; onClose: () => void; modules: ModuleDef[] }) {
  const qc = useQueryClient();
  const [d, setD] = useState<PlanDraft | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!open) return;
    setErrors({});
    setD({
      code: plan?.code ?? '', name: plan?.name ?? '', description: plan?.description ?? '',
      monthly: plan ? toRupees(plan.priceMonthlyMinor) : '', annual: plan ? toRupees(plan.priceAnnualMinor) : '', setup: plan ? toRupees(plan.setupFeeMinor) : '0',
      trialDays: String(plan?.trialDays ?? 14), includedModules: plan?.includedModules ?? [],
      users: String(plan?.limits.users ?? 5), branches: String(plan?.limits.branches ?? 1), warehouses: String(plan?.limits.warehouses ?? 2), status: plan?.status ?? 'draft',
      selfService: plan?.selfService ?? true, features: draftFeatures(plan?.features ?? {}),
    });
  }, [open, plan]);

  const save = useMutation({
    mutationFn: async () => {
      const e: Record<string, string> = {};
      const monthly = toMinor(d!.monthly), annual = toMinor(d!.annual), setup = toMinor(d!.setup);
      if (monthly === null) e.priceMonthlyMinor = 'Enter an amount like 1999 or 1999.00';
      if (annual === null) e.priceAnnualMinor = 'Enter an amount like 19990';
      if (setup === null) e.setupFeeMinor = 'Enter an amount';
      const features = featuresOf(d!.features, e);
      if (Object.keys(e).length) throw new ApiError(422, 'VALIDATION_FAILED', 'Check the highlighted fields', { fields: e });
      const body = {
        name: d!.name, description: d!.description, priceMonthlyMinor: monthly, priceAnnualMinor: annual, setupFeeMinor: setup,
        trialDays: Number(d!.trialDays), includedModules: d!.includedModules, status: d!.status, selfService: d!.selfService, features,
        limits: { users: Number(d!.users), branches: Number(d!.branches), warehouses: Number(d!.warehouses) },
      };
      return plan ? platformApi.patch(`/plans/${plan.id}`, body) : platformApi.post('/plans', { ...body, code: d!.code });
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['p', 'plans'] });
      toast.success(plan ? 'Plan saved. Present customers keep what they have.' : 'Plan saved. Customers cannot see it until you publish it.');
      onClose();
    },
    onError: (e) => {
      if (e instanceof ApiError && e.details?.fields) setErrors(e.details.fields);
      else toast.error(e);
    },
  });

  if (!d) return null;
  const set = (k: keyof PlanDraft) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setD({ ...d, [k]: e.target.value });
  const toggleModule = (id: string) => setD({ ...d, includedModules: d.includedModules.includes(id) ? d.includedModules.filter((m) => m !== id) : [...d.includedModules, id] });

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width={560}
      title={plan ? `Edit ${plan.name}` : 'New plan'}
      subtitle="Prices are in rupees, stored exactly in paise."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>{plan ? 'Save plan' : 'Create plan'}</Button></>}
    >
      <div className="flex flex-col gap-5">
        <div className="grid grid-cols-[minmax(0,1fr)_160px] gap-3">
          <Field label="Name" error={errors.name}>{(p) => <Input {...p} value={d.name} onChange={set('name')} data-autofocus />}</Field>
          <Field label="Code" error={errors.code} hint={plan ? 'Cannot change' : 'lowercase-with-dashes'}>{(p) => <Input {...p} value={d.code} onChange={set('code')} disabled={Boolean(plan)} className="font-mono" />}</Field>
        </div>
        <Field label="Description" optional error={errors.description}>{(p) => <Input {...p} value={d.description} onChange={set('description')} />}</Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Monthly (₹)" error={errors.priceMonthlyMinor}>{(p) => <Input {...p} value={d.monthly} onChange={set('monthly')} inputMode="decimal" className="tabular text-right" />}</Field>
          <Field label="Annual (₹)" error={errors.priceAnnualMinor}>{(p) => <Input {...p} value={d.annual} onChange={set('annual')} inputMode="decimal" className="tabular text-right" />}</Field>
          <Field label="Setup fee (₹)" error={errors.setupFeeMinor}>{(p) => <Input {...p} value={d.setup} onChange={set('setup')} inputMode="decimal" className="tabular text-right" />}</Field>
        </div>
        <div className="grid grid-cols-4 gap-3">
          <Field label="Trial days" error={errors.trialDays}>{(p) => <Input {...p} value={d.trialDays} onChange={set('trialDays')} inputMode="numeric" />}</Field>
          <Field label="Users" error={errors['limits.users']}>{(p) => <Input {...p} value={d.users} onChange={set('users')} inputMode="numeric" />}</Field>
          <Field label="Branches" error={errors['limits.branches']}>{(p) => <Input {...p} value={d.branches} onChange={set('branches')} inputMode="numeric" />}</Field>
          <Field label="Warehouses" error={errors['limits.warehouses']}>{(p) => <Input {...p} value={d.warehouses} onChange={set('warehouses')} inputMode="numeric" />}</Field>
        </div>
        <fieldset>
          <legend className="text-[13px] font-medium text-ink-2">Included modules</legend>
          <p className="text-[12px] text-ink-3">Draft modules can be included now; tenants receive them once published.</p>
          <div className="mt-2 grid grid-cols-2 gap-2 rounded-control border border-line p-3">
            {modules.filter((m) => m.moduleId !== 'core').map((m) => (
              <Checkbox key={m.moduleId} checked={d.includedModules.includes(m.moduleId)} onChange={() => toggleModule(m.moduleId)} label={m.name} description={m.lifecycle === 'published' ? undefined : 'Draft'} />
            ))}
          </div>
          {errors.includedModules && <p className="mt-1 text-[12px] text-danger">{errors.includedModules}</p>}
        </fieldset>
        <FeatureFields value={d.features} onChange={(features) => setD({ ...d, features })} errors={errors} />
        <Field label="Status" hint="Customers see a plan only after you publish it">{(p) => (
          <Select {...p} value={d.status} onChange={set('status')}>
            {(!plan || plan.status === 'draft') && <option value="draft">Draft: still being prepared</option>}
            <option value="active">Active: can be given to customers</option>
            {plan && <option value="archived">Archived: only present customers</option>}
          </Select>
        )}</Field>
        <Checkbox checked={d.selfService} onChange={(e) => setD({ ...d, selfService: e.target.checked })} label="Customers can choose it alone" description="Off for plans that are arranged with you, like Enterprise. Such a plan cannot be published." />
      </div>
    </Drawer>
  );
}

export function PlansPage() {
  const isSuper = usePlatform((s) => s.user!.role === 'super_admin');
  const plans = useQuery({ queryKey: ['p', 'plans'], queryFn: () => platformApi.get<{ items: Plan[] }>('/plans') });
  const modules = useQuery({ queryKey: ['p', 'modules'], queryFn: () => platformApi.get<{ items: ModuleDef[] }>('/modules') });
  const [editing, setEditing] = useState<Plan | 'new' | null>(null);
  const modName = new Map((modules.data?.items ?? []).map((m) => [m.moduleId, m.name]));

  return (
    <div>
      <PageHeader
        title="Plans & pricing"
        description="What tenants can subscribe to. Prices are without GST."
        actions={isSuper && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEditing('new')} disabled={!modules.data}>New plan</Button>}
      />
      <Panel flush>
        {plans.isLoading ? <TableSkeleton cols={6} /> : plans.isError ? <ErrorState error={plans.error} onRetry={() => plans.refetch()} /> : plans.data!.items.length === 0 ? (
          <EmptyState title="No plans yet" body="Create a plan so new organisations can start a trial." />
        ) : (
          <Table>
            <thead><tr><Th>Plan</Th><Th align="right">Monthly</Th><Th align="right">Annual</Th><Th align="right">Trial</Th><Th>Limits (users · branches · locations)</Th><Th>Modules</Th><Th align="right">Subscribers</Th>{isSuper && <Th />}</tr></thead>
            <tbody>
              {plans.data!.items.map((p) => (
                <Tr key={p.id} onClick={isSuper && modules.data ? () => setEditing(p) : undefined}>
                  <Td>
                    <span className="flex items-center gap-2 font-medium">{p.name}<PublishBadge x={p} /></span>
                    <span className="block font-mono text-2xs text-ink-3">{p.code}</span>
                  </Td>
                  <Td align="right">{money(p.priceMonthlyMinor)}</Td>
                  <Td align="right">{money(p.priceAnnualMinor)}</Td>
                  <Td align="right">{p.trialDays} d</Td>
                  <Td className="tabular text-ink-2">{p.limits.users} · {p.limits.branches} · {p.limits.warehouses}</Td>
                  <Td className="max-w-[280px] text-[12px] text-ink-2">{p.includedModules.map((m) => modName.get(m) ?? m).join(', ') || '—'}</Td>
                  <Td align="right">{p.subscribers}</Td>
                  {isSuper && <Td align="right"><span className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}><PublishButton kind="plans" x={p} canPublish={p.status === 'active' && p.selfService} />{p.subscribers > 0 && <AdditionsButton plan={p} />}</span></Td>}
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Panel>
      {modules.data && <PlanDrawer open={editing !== null} onClose={() => setEditing(null)} plan={editing && editing !== 'new' ? editing : undefined} modules={modules.data.items} />}
    </div>
  );
}

const LIFECYCLE_TONE = { draft: 'neutral', published: 'positive', retired: 'warning' } as const;

export function ModuleCatalogPage() {
  const qc = useQueryClient();
  const isSuper = usePlatform((s) => s.user!.role === 'super_admin');
  const modules = useQuery({ queryKey: ['p', 'modules'], queryFn: () => platformApi.get<{ items: ModuleDef[] }>('/modules') });
  const update = useMutation({
    mutationFn: ({ moduleId, body }: { moduleId: string; body: Record<string, unknown> }) => platformApi.patch(`/modules/${moduleId}`, body),
    onSuccess: async () => (await qc.invalidateQueries({ queryKey: ['p', 'modules'] }), toast.success('Module updated')),
    onError: (e) => toast.error(e),
  });
  const [priceEdit, setPriceEdit] = useState<{ id: string; value: string } | null>(null);
  const names = new Map((modules.data?.items ?? []).map((m) => [m.moduleId, m.name]));

  return (
    <div>
      <PageHeader title="Module catalogue" description="Modules ship with releases. Only modules implemented in the running release can be published." />
      <Panel flush>
        {modules.isLoading ? <TableSkeleton rows={10} cols={5} /> : modules.isError ? <ErrorState error={modules.error} onRetry={() => modules.refetch()} /> : (
          <Table>
            <thead><tr><Th>Module</Th><Th>Depends on</Th><Th>Release</Th><Th>Lifecycle</Th><Th align="right">Add-on price / month</Th><Th align="right">Active tenants</Th></tr></thead>
            <tbody>
              {modules.data!.items.map((m) => (
                <Tr key={m.moduleId}>
                  <Td>
                    <span className="block font-medium">{m.name}</span>
                    <span className="block font-mono text-2xs text-ink-3">{m.moduleId} · v{m.version}</span>
                  </Td>
                  <Td className="text-[12px] text-ink-2">{m.dependencies.map((d) => names.get(d) ?? d).join(', ') || '—'}</Td>
                  <Td>{m.implemented ? <Badge tone="positive">Implemented</Badge> : <Badge>Not in this release</Badge>}</Td>
                  <Td>
                    {isSuper && m.moduleId !== 'core' ? (
                      <Select
                        aria-label={`Lifecycle of ${m.name}`}
                        value={m.lifecycle}
                        onChange={(e) => update.mutate({ moduleId: m.moduleId, body: { lifecycle: e.target.value } })}
                        className="h-7 w-32 text-[13px]"
                      >
                        <option value="draft">Draft</option>
                        <option value="published" disabled={!m.implemented}>Published</option>
                        <option value="retired">Retired</option>
                      </Select>
                    ) : (
                      <Badge tone={LIFECYCLE_TONE[m.lifecycle]}>{m.lifecycle}</Badge>
                    )}
                  </Td>
                  <Td align="right">
                    {m.moduleId === 'core' ? <span className="text-ink-3">Included</span> : priceEdit?.id === m.moduleId ? (
                      <form
                        className="inline-flex gap-1"
                        onSubmit={(e) => {
                          e.preventDefault();
                          const minor = toMinor(priceEdit.value);
                          if (minor === null) return toast.error('Enter an amount like 499 or 499.00');
                          update.mutate({ moduleId: m.moduleId, body: { priceMonthlyMinor: minor } }, { onSuccess: () => setPriceEdit(null) });
                        }}
                      >
                        <Input autoFocus value={priceEdit.value} onChange={(e) => setPriceEdit({ ...priceEdit, value: e.target.value })} onKeyDown={(e) => e.key === 'Escape' && setPriceEdit(null)} className="h-7 w-24 text-right tabular" aria-label="Monthly price in rupees" />
                        <Button size="sm" type="submit" variant="primary">Save</Button>
                      </form>
                    ) : isSuper ? (
                      <button className="tabular hover:text-brand hover:underline" onClick={() => setPriceEdit({ id: m.moduleId, value: toRupees(m.priceMonthlyMinor) })}>{money(m.priceMonthlyMinor)}</button>
                    ) : money(m.priceMonthlyMinor)}
                  </Td>
                  <Td align="right">{m.activeTenants}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Panel>
    </div>
  );
}

export function PlatformAuditPage() {
  const logs = useInfiniteQuery({
    queryKey: ['p', 'audit'],
    queryFn: ({ pageParam }) => platformApi.get<{ items: PlatformEvent[]; nextBefore: string | null }>('/audit-logs', { before: pageParam, limit: 50 }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (l) => l.nextBefore ?? undefined,
  });
  const items = logs.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <div>
      <PageHeader title="Platform audit" description="Actions taken by TeamGoDevs staff. Append-only." />
      <Panel flush>
        {logs.isLoading ? <TableSkeleton rows={8} cols={3} /> : logs.isError ? <ErrorState error={logs.error} onRetry={() => logs.refetch()} /> : items.length === 0 ? <EmptyState title="No platform events yet" /> : (
          <Table>
            <thead><tr><Th>When</Th><Th>Operator</Th><Th>Event</Th><Th>IP</Th></tr></thead>
            <tbody>
              {items.map((e) => (
                <Tr key={e.id}>
                  <Td className="text-ink-2 tabular whitespace-nowrap">{dateTime(e.at)}</Td>
                  <Td>{e.actorName ?? <span className="text-ink-3">—</span>}</Td>
                  <Td>
                    <span className={e.action.endsWith('_failed') ? 'text-danger' : ''}>{e.summary ?? e.action}</span>
                    <span className="block font-mono text-2xs text-ink-3">{e.action}</span>
                  </Td>
                  <Td className="font-mono text-[12px] text-ink-3">{e.ip ?? '—'}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
        {logs.hasNextPage && <div className="border-t border-line p-3 text-center"><Button size="sm" loading={logs.isFetchingNextPage} onClick={() => logs.fetchNextPage()}>Load older events</Button></div>}
      </Panel>
    </div>
  );
}
