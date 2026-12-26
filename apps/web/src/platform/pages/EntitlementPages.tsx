import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { FEATURE_IDS, featureDef, isFeature, type AddonGrants, type FeatureId } from '@godevsflow/shared/entitlements';
import { ApiError, platformApi } from '../../lib/api';
import { date, money } from '../../lib/format';
import { usePlatform } from '../../lib/session';
import { Badge, Button, Dialog, Drawer, EmptyState, ErrorState, Field, Input, PageHeader, Panel, Select, Table, TableSkeleton, Td, Th, toast, Tr } from '../../ui';
import type { Plan } from '../types';
import { PublishBadge, PublishButton } from './plan-parts';
import { toMinor, toRupees } from './rupees';

type Billing = 'recurring' | 'one_time' | 'contract';
type Kind = 'capacity' | 'feature' | 'usage' | 'enterprise';
interface Addon {
  id: string; code: string; name: string; description: string | null; kind: Kind; billing: Billing; grants: AddonGrants; priceMonthlyMinor: number | null; priceAnnualMinor: number | null; priceOnceMinor: number | null;
  validDays: number | null; maxQuantity: number; status: Plan['status']; publishedAt: string | null; customers: number;
}
const KIND: Record<Kind, string> = { capacity: 'More capacity', feature: 'A feature', usage: 'More use', enterprise: 'Enterprise' };
const BILLING: Record<Billing, string> = { recurring: 'With every period', one_time: 'Once', contract: 'By contract' };
const built = FEATURE_IDS.filter((id) => featureDef(id).state !== 'planned');
const brings = (g: AddonGrants) => (Object.entries(g) as [FeatureId, true | number][]).map(([id, v]) => (v === true ? featureDef(id).name : `+${v.toLocaleString('en-IN')} ${featureDef(id).unit}`)).join(', ');
const fields = (e: unknown) => (e instanceof ApiError && e.details?.fields) || {};
const optional = (v: string) => (v.trim() ? toMinor(v) : null);

export function AddonsPage() {
  const isSuper = usePlatform((s) => s.user!.role === 'super_admin');
  const q = useQuery({ queryKey: ['p', 'addons'], queryFn: () => platformApi.get<{ items: Addon[] }>('/addons') });
  const [editing, setEditing] = useState<Addon | 'new' | null>(null);
  return (
    <div>
      <PageHeader title="Add-ons" description="Extra users, branches, storage and features on top of a plan. Prices are without GST. Modules have their own catalogue." actions={isSuper && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>New add-on</Button>} />
      <Panel flush>
        {q.isLoading ? <TableSkeleton cols={6} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data!.items.length ? <EmptyState title="No add-ons yet" body="Make one, set its price, and publish it when customers may buy it." /> : (
          <Table>
            <thead><tr><Th>Add-on</Th><Th>Brings</Th><Th>Paid</Th><Th align="right">Price</Th><Th align="right">Customers</Th>{isSuper && <Th />}</tr></thead>
            <tbody>{q.data!.items.map((a) => (
              <Tr key={a.id} onClick={isSuper ? () => setEditing(a) : undefined}>
                <Td><span className="flex items-center gap-2 font-medium">{a.name}<PublishBadge x={a} /></span><span className="block font-mono text-2xs text-ink-3">{a.code}</span></Td>
                <Td className="text-ink-2">{brings(a.grants)}</Td>
                <Td className="text-ink-2">{BILLING[a.billing]}</Td>
                <Td align="right">{a.billing === 'contract' ? '—' : a.billing === 'one_time' ? (a.priceOnceMinor === null ? 'Not set' : money(a.priceOnceMinor)) : a.priceMonthlyMinor === null || a.priceAnnualMinor === null ? 'Not set' : <>{money(a.priceMonthlyMinor)} a month<span className="block text-2xs text-ink-3">{money(a.priceAnnualMinor)} a year</span></>}</Td>
                <Td align="right">{a.customers}</Td>
                {isSuper && <Td align="right"><span onClick={(e) => e.stopPropagation()}><PublishButton kind="addons" x={a} canPublish={a.status === 'active' && a.billing !== 'contract'} /></span></Td>}
              </Tr>
            ))}</tbody>
          </Table>
        )}
      </Panel>
      {editing && <AddonDrawer key={editing === 'new' ? 'new' : editing.id} addon={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function AddonDrawer({ addon, onClose }: { addon: Addon | null; onClose: () => void }) {
  const qc = useQueryClient();
  const first = addon ? (Object.entries(addon.grants)[0] as [FeatureId, true | number]) : (['users', 5] as [FeatureId, number]);
  const several = addon !== null && Object.keys(addon.grants).length > 1;
  const [d, setD] = useState({
    code: addon?.code ?? '', name: addon?.name ?? '', description: addon?.description ?? '', kind: addon?.kind ?? ('capacity' as Kind), billing: addon?.billing ?? ('recurring' as Billing), feature: first[0], amount: first[1] === true ? '1' : String(first[1]),
    monthly: addon?.priceMonthlyMinor != null ? toRupees(addon.priceMonthlyMinor) : '', annual: addon?.priceAnnualMinor != null ? toRupees(addon.priceAnnualMinor) : '', once: addon?.priceOnceMinor != null ? toRupees(addon.priceOnceMinor) : '',
    days: addon?.validDays ? String(addon.validDays) : '', max: String(addon?.maxQuantity ?? 1), status: addon?.status ?? ('draft' as Plan['status']),
  });
  const set = (k: keyof typeof d) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setD({ ...d, [k]: e.target.value });
  const isSwitch = featureDef(d.feature).kind === 'switch';
  const save = useMutation({
    mutationFn: () => {
      const body = {
        name: d.name, description: d.description, kind: d.kind, billing: d.billing, ...(several ? {} : { grants: { [d.feature]: isSwitch ? true : Number(d.amount) } }),
        priceMonthlyMinor: d.billing === 'recurring' ? optional(d.monthly) : null, priceAnnualMinor: d.billing === 'recurring' ? optional(d.annual) : null, priceOnceMinor: d.billing === 'one_time' ? optional(d.once) : null,
        validDays: d.billing === 'one_time' && d.days ? Number(d.days) : null, maxQuantity: Number(d.max), status: d.status,
      };
      return addon ? platformApi.patch(`/addons/${addon.id}`, body) : platformApi.post('/addons', { ...body, code: d.code });
    },
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['p', 'addons'] }); toast.success(addon ? 'Saved. Present customers keep what they bought.' : 'Saved. Customers cannot see it until you publish it.'); onClose(); },
    onError: (e) => { if (!Object.keys(fields(e)).length) toast.error(e); },
  });
  const err = fields(save.error);
  return (
    <Drawer open onClose={onClose} width={520} title={addon ? `Edit ${addon.name}` : 'New add-on'} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Save add-on</Button></>}>
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-[minmax(0,1fr)_160px] gap-3">
          <Field label="Name" error={err.name}>{(p) => <Input {...p} value={d.name} onChange={set('name')} data-autofocus />}</Field>
          <Field label="Code" error={err.code} hint={addon ? 'Cannot change' : 'lowercase-with-dashes'}>{(p) => <Input {...p} value={d.code} onChange={set('code')} disabled={addon !== null} className="font-mono" />}</Field>
        </div>
        <Field label="Description" optional error={err.description} hint="Customers read this">{(p) => <Input {...p} value={d.description} onChange={set('description')} />}</Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Kind">{(p) => <Select {...p} value={d.kind} onChange={set('kind')}>{Object.entries(KIND).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>}</Field>
          <Field label="Paid">{(p) => <Select {...p} value={d.billing} onChange={set('billing')}>{Object.entries(BILLING).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>}</Field>
        </div>
        {several ? <p className="text-[13px] text-ink-2">Brings {brings(addon.grants)}.</p> : (
          <div className="grid grid-cols-[minmax(0,1fr)_140px] gap-3">
            <Field label="What each one brings" error={err.grants ?? err[`grants.${d.feature}`]}>{(p) => <Select {...p} value={d.feature} onChange={set('feature')}>{built.map((id) => <option key={id} value={id}>{featureDef(id).name}{featureDef(id).state === 'preview' ? ' (not approved for sale)' : ''}</option>)}</Select>}</Field>
            {!isSwitch && <Field label={`How many ${featureDef(d.feature).unit}`}>{(p) => <Input {...p} value={d.amount} onChange={set('amount')} inputMode="numeric" className="tabular text-right" />}</Field>}
          </div>
        )}
        {d.billing === 'recurring' && <div className="grid grid-cols-2 gap-3"><Field label="A month (₹)" error={err.priceMonthlyMinor} hint="Empty: not decided">{(p) => <Input {...p} value={d.monthly} onChange={set('monthly')} inputMode="decimal" className="tabular text-right" />}</Field><Field label="A year (₹)" error={err.priceAnnualMinor}>{(p) => <Input {...p} value={d.annual} onChange={set('annual')} inputMode="decimal" className="tabular text-right" />}</Field></div>}
        {d.billing === 'one_time' && <div className="grid grid-cols-2 gap-3"><Field label="Price (₹)" error={err.priceOnceMinor} hint="Empty: not decided">{(p) => <Input {...p} value={d.once} onChange={set('once')} inputMode="decimal" className="tabular text-right" />}</Field><Field label="Works for (days)" error={err.validDays} hint="Empty: for good">{(p) => <Input {...p} value={d.days} onChange={set('days')} inputMode="numeric" />}</Field></div>}
        <div className="grid grid-cols-2 gap-3">
          <Field label="At most, for each customer" error={err.maxQuantity}>{(p) => <Input {...p} value={d.max} onChange={set('max')} inputMode="numeric" />}</Field>
          <Field label="Status">{(p) => <Select {...p} value={d.status} onChange={set('status')}>{(!addon || addon.status === 'draft') && <option value="draft">Draft</option>}<option value="active">Active</option>{addon && <option value="archived">Archived</option>}</Select>}</Field>
        </div>
      </div>
    </Drawer>
  );
}

// ---- one customer ---------------------------------------------------------------------

interface Overview {
  period: string;
  features: { id: FeatureId; name: string; on: boolean }[];
  limits: { id: FeatureId; name: string; kind: 'limit' | 'allowance'; unit: string; used: number; limit: number | null }[];
  addons: { id: string; name: string; quantity: number; source: 'purchase' | 'contract'; endsAt: string | null }[];
  exceptions: { id: string; name: string; value: boolean | number | null; reason: string; endsAt: string | null }[];
}
const shown = (v: boolean | number | null) => (v === true ? 'on' : v === false ? 'off' : v === null ? 'unlimited' : v.toLocaleString('en-IN'));

export function TenantEntitlements({ id }: { id: string }) {
  const qc = useQueryClient();
  const isSuper = usePlatform((s) => s.user!.role === 'super_admin');
  const q = useQuery({ queryKey: ['p', 'tenant-entitlements', id], queryFn: () => platformApi.get<Overview>(`/tenants/${id}/entitlements`) });
  const [form, setForm] = useState<'exception' | 'addon' | 'usage' | null>(null);
  const done = () => qc.invalidateQueries({ queryKey: ['p', 'tenant-entitlements', id] });
  const end = useMutation({ mutationFn: (path: string) => platformApi.post(`/tenants/${id}/${path}/end`), onSuccess: async () => (await done(), toast.success('Ended')), onError: toast.error });
  if (q.isError) return <Panel title="Features and use"><ErrorState error={q.error} onRetry={() => q.refetch()} /></Panel>;
  const d = q.data;
  return (
    <Panel title="Features and use" actions={isSuper && <span className="flex flex-wrap gap-1"><Button size="sm" onClick={() => setForm('exception')}>Make an exception</Button><Button size="sm" onClick={() => setForm('addon')}>Give an add-on</Button><Button size="sm" variant="ghost" onClick={() => setForm('usage')}>Correct use</Button></span>}>
      {!d ? <TableSkeleton rows={3} cols={3} /> : (
        <div className="flex flex-col gap-4 text-[13px]">
          <p className="flex flex-wrap gap-1.5">{d.features.map((f) => <Badge key={f.id} tone={f.on ? 'positive' : 'neutral'}>{f.name}: {f.on ? 'on' : 'off'}</Badge>)}</p>
          <ul className="grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-2">{d.limits.map((l) => <li key={l.id} className="flex justify-between gap-3"><span className="text-ink-2">{l.name}{l.kind === 'allowance' ? ` (${d.period})` : ''}</span><span className="tabular">{l.used.toLocaleString('en-IN')} of {shown(l.limit)}</span></li>)}</ul>
          {d.addons.length > 0 && <ul className="flex flex-col gap-1.5 border-t border-line pt-3">{d.addons.map((a) => <li key={a.id} className="flex items-center gap-2"><span className="flex-1">{a.quantity} × {a.name} <span className="text-ink-3">{a.source === 'contract' ? 'by contract' : 'bought'}{a.endsAt ? `, until ${date(a.endsAt)}` : ''}</span></span>{isSuper && a.source === 'contract' && <Button size="sm" variant="ghost" onClick={() => end.mutate(`addons/${a.id}`)}>End</Button>}</li>)}</ul>}
          {d.exceptions.length > 0 && <ul className="flex flex-col gap-1.5 border-t border-line pt-3">{d.exceptions.map((x) => <li key={x.id} className="flex items-center gap-2"><span className="flex-1">{x.name}: <b>{shown(x.value)}</b> <span className="text-ink-3">{x.reason}{x.endsAt ? `, until ${date(x.endsAt)}` : ''}</span></span>{isSuper && <Button size="sm" variant="ghost" onClick={() => end.mutate(`exceptions/${x.id}`)}>End</Button>}</li>)}</ul>}
        </div>
      )}
      {form === 'exception' && <ExceptionDialog id={id} onClose={() => setForm(null)} onDone={done} />}
      {form === 'addon' && <GiveDialog id={id} onClose={() => setForm(null)} onDone={done} />}
      {form === 'usage' && d && <UsageDialog id={id} period={d.period} onClose={() => setForm(null)} onDone={done} />}
    </Panel>
  );
}

type Form = { id: string; onClose: () => void; onDone: () => Promise<void> };
/** Sends a form, shows what is wrong beside the fields, closes when done. */
function useSend(path: string, { onClose, onDone }: Pick<Form, 'onClose' | 'onDone'>) {
  const m = useMutation({ mutationFn: (body: object) => platformApi.post(path, body), onSuccess: async () => { onClose(); await onDone(); toast.success('Saved. It works from now on.'); }, onError: (e) => { if (!Object.keys(fields(e)).length) toast.error(e); } });
  return { send: m.mutate, pending: m.isPending, err: fields(m.error) };
}
const endOf = (day: string) => (day ? new Date(`${day}T23:59:59`).toISOString() : null);

function ExceptionDialog({ id, ...f }: Form) {
  const [d, setD] = useState({ feature: 'users' as FeatureId, on: 'true', amount: '', reason: '', until: '' });
  const { send, pending, err } = useSend(`/tenants/${id}/exceptions`, f);
  const isSwitch = featureDef(d.feature).kind === 'switch';
  return (
    <Dialog open onClose={f.onClose} title="Make an exception" footer={<><Button onClick={f.onClose}>Cancel</Button><Button variant="primary" loading={pending} onClick={() => send({ feature: d.feature, value: isSwitch ? d.on === 'true' : d.amount.trim() ? Number(d.amount) : null, reason: d.reason, endsAt: endOf(d.until) })}>Save</Button></>}>
      <div className="flex flex-col gap-3">
        <p className="text-[13px] text-ink-2">It takes the place of what the plan and add-ons bring for this feature. The customer sees it in their audit log.</p>
        <Field label="Feature" error={err.feature}>{(p) => <Select {...p} value={d.feature} onChange={(e) => isFeature(e.target.value) && setD({ ...d, feature: e.target.value })}>{built.map((x) => <option key={x} value={x}>{featureDef(x).name}</option>)}</Select>}</Field>
        {isSwitch ? <Field label="Set to" error={err.value}>{(p) => <Select {...p} value={d.on} onChange={(e) => setD({ ...d, on: e.target.value })}><option value="true">On</option><option value="false">Off</option></Select>}</Field>
          : <Field label={`Amount (${featureDef(d.feature).unit})`} hint="Empty: unlimited" error={err.value}>{(p) => <Input {...p} value={d.amount} inputMode="numeric" onChange={(e) => setD({ ...d, amount: e.target.value })} />}</Field>}
        <Field label="Reason" error={err.reason}>{(p) => <Input {...p} value={d.reason} onChange={(e) => setD({ ...d, reason: e.target.value })} />}</Field>
        <Field label="Until" optional error={err.endsAt}>{(p) => <Input {...p} type="date" value={d.until} onChange={(e) => setD({ ...d, until: e.target.value })} />}</Field>
      </div>
    </Dialog>
  );
}

function GiveDialog({ id, ...f }: Form) {
  const addons = useQuery({ queryKey: ['p', 'addons'], queryFn: () => platformApi.get<{ items: Addon[] }>('/addons') });
  const active = (addons.data?.items ?? []).filter((a) => a.status === 'active');
  const [d, setD] = useState({ addonId: '', quantity: '1', note: '', until: '' });
  const { send, pending, err } = useSend(`/tenants/${id}/addons`, f);
  return (
    <Dialog open onClose={f.onClose} title="Give an add-on" footer={<><Button onClick={f.onClose}>Cancel</Button><Button variant="primary" loading={pending} disabled={!d.addonId} onClick={() => send({ addonId: d.addonId, quantity: Number(d.quantity), note: d.note, endsAt: endOf(d.until) })}>Give</Button></>}>
      <div className="flex flex-col gap-3">
        <p className="text-[13px] text-ink-2">For what a contract includes. It starts now and is not put on any invoice: bill it as the contract says.</p>
        <Field label="Add-on" error={err.addonId} hint={addons.isSuccess && !active.length ? 'There is no active add-on yet' : undefined}>{(p) => <Select {...p} value={d.addonId} onChange={(e) => setD({ ...d, addonId: e.target.value })}><option value="">Choose</option>{active.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select>}</Field>
        <Field label="How many" error={err.quantity}>{(p) => <Input {...p} value={d.quantity} inputMode="numeric" onChange={(e) => setD({ ...d, quantity: e.target.value })} />}</Field>
        <Field label="Contract or reason" error={err.note}>{(p) => <Input {...p} value={d.note} onChange={(e) => setD({ ...d, note: e.target.value })} />}</Field>
        <Field label="Until" optional error={err.endsAt}>{(p) => <Input {...p} type="date" value={d.until} onChange={(e) => setD({ ...d, until: e.target.value })} />}</Field>
      </div>
    </Dialog>
  );
}

function UsageDialog({ id, period, ...f }: Form & { period: string }) {
  const meters = built.filter((x) => featureDef(x).kind === 'allowance');
  const [d, setD] = useState({ meter: meters[0]!, period, quantity: '', reason: '' });
  const { send, pending, err } = useSend(`/tenants/${id}/usage-corrections`, f);
  return (
    <Dialog open onClose={f.onClose} title="Correct what was counted" footer={<><Button onClick={f.onClose}>Cancel</Button><Button variant="primary" loading={pending} onClick={() => send({ ...d, quantity: Number(d.quantity) })}>Correct</Button></>}>
      <div className="flex flex-col gap-3">
        <Field label="What" error={err.meter}>{(p) => <Select {...p} value={d.meter} onChange={(e) => setD({ ...d, meter: e.target.value as FeatureId })}>{meters.map((x) => <option key={x} value={x}>{featureDef(x).name}</option>)}</Select>}</Field>
        <Field label="Month" error={err.period}>{(p) => <Input {...p} type="month" value={d.period} onChange={(e) => setD({ ...d, period: e.target.value })} />}</Field>
        <Field label="Add or take away" error={err.quantity} hint="For example -20">{(p) => <Input {...p} value={d.quantity} onChange={(e) => setD({ ...d, quantity: e.target.value })} />}</Field>
        <Field label="Reason" error={err.reason}>{(p) => <Input {...p} value={d.reason} onChange={(e) => setD({ ...d, reason: e.target.value })} />}</Field>
      </div>
    </Dialog>
  );
}

// ---- how customers move ----------------------------------------------------------------

interface Insights {
  days: number; trials: { started: number; paid: number }; moves: { from: string; to: string; customers: number }[]; cancelled: number;
  features: { id: string; name: string; refused: number; limit: number; followed: number }[]; addons: { name: string; customers: number }[]; usage: { id: string; name: string; quantity: number; customers: number }[];
}

export function InsightsPage() {
  const [days, setDays] = useState('90');
  const q = useQuery({ queryKey: ['p', 'insights', days], queryFn: () => platformApi.get<Insights>('/upgrade-insights', { days }) });
  const d = q.data;
  const none = <p className="px-4 py-6 text-center text-[13px] text-ink-3">Nothing in this time.</p>;
  return (
    <div>
      <PageHeader title="Upgrades" description="How customers move between plans, and what they looked for and did not have. Totals only." actions={<Select aria-label="Time" value={days} onChange={(e) => setDays(e.target.value)}><option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="365">Last year</option></Select>} />
      {q.isError ? <Panel><ErrorState error={q.error} onRetry={() => q.refetch()} /></Panel> : !d ? <Panel flush><TableSkeleton cols={4} /></Panel> : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Panel title="Trials and cancellations">
            <ul className="flex flex-col gap-1.5 text-[13px]">
              <li className="flex justify-between"><span>Trials started</span><span className="tabular">{d.trials.started}</span></li>
              <li className="flex justify-between"><span>Of these, now paying</span><span className="tabular">{d.trials.paid}{d.trials.started ? ` (${Math.round((d.trials.paid / d.trials.started) * 100)}%)` : ''}</span></li>
              <li className="flex justify-between"><span>Subscriptions ended</span><span className="tabular">{d.cancelled}</span></li>
            </ul>
          </Panel>
          <Panel flush title="Paid moves between plans">{!d.moves.length ? none : <Table><thead><tr><Th>From</Th><Th>To</Th><Th align="right">Customers</Th></tr></thead><tbody>{d.moves.map((m) => <Tr key={m.from + m.to}><Td className="capitalize">{m.from}</Td><Td className="capitalize">{m.to}</Td><Td align="right">{m.customers}</Td></Tr>)}</tbody></Table>}</Panel>
          <Panel flush title="What customers looked for" className="lg:col-span-2">{!d.features.length ? none : <Table><thead><tr><Th>Feature</Th><Th align="right">Not in their plan</Th><Th align="right">Limit reached</Th><Th align="right">Looked at the options</Th></tr></thead><tbody>{d.features.map((f) => <Tr key={f.id}><Td>{f.name}</Td><Td align="right">{f.refused}</Td><Td align="right">{f.limit}</Td><Td align="right">{f.followed}</Td></Tr>)}</tbody></Table>}</Panel>
          <Panel flush title="Add-ons in use">{!d.addons.length ? none : <Table><thead><tr><Th>Add-on</Th><Th align="right">Customers</Th></tr></thead><tbody>{d.addons.map((a) => <Tr key={a.name}><Td>{a.name}</Td><Td align="right">{a.customers}</Td></Tr>)}</tbody></Table>}</Panel>
          <Panel flush title="Use this month">{!d.usage.length ? none : <Table><thead><tr><Th>What</Th><Th align="right">Total</Th><Th align="right">Customers</Th></tr></thead><tbody>{d.usage.map((u) => <Tr key={u.id}><Td>{u.name}</Td><Td align="right">{u.quantity.toLocaleString('en-IN')}</Td><Td align="right">{u.customers}</Td></Tr>)}</tbody></Table>}</Panel>
        </div>
      )}
    </div>
  );
}
