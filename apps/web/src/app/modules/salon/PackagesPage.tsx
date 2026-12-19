import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Crown, ExternalLink, Plus, Ticket, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { tenantApi } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { date, money } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import { Badge, Button, Dialog, EmptyState, ErrorState, Field, Input, MoneyInput, PageHeader, Pager, Panel, PartyPicker, Select, Table, TableSkeleton, Tabs, Td, Th, Tr, pct, toast, type PartyLite } from '../../../ui';
import { PaymentsEditor, QuoteBreakup, newKey, toPayments, useBillQuote, type PayRow } from '../restaurant/payments';
import { useSalonServices, type Membership, type Pkg } from './shared';

interface PkgPlan { _id: string; name: string; priceMinor: number; taxRate: number; validityDays: number; active: boolean; items: { serviceId: string; name: string; sessions: number }[] }
interface MemPlan { _id: string; name: string; feeMinor: number; taxRate: number; discountRate: number; appliesTo: 'services' | 'all'; validityDays: number; active: boolean }

export function SalonPackagesPage() {
  const can = useCan();
  const [tab, setTab] = useState<'packages' | 'memberships' | 'plans'>('packages');
  const [sell, setSell] = useState<'package' | 'membership' | null>(null);
  return (
    <>
      <PageHeader title="Packages & memberships" description="Prepaid session packs are invoiced when sold and redeemed at zero on later visits. Memberships give a discount at checkout until they expire."
        actions={can('salon.package.create') && can('pos.sale.create') && <>
          <Button icon={<Crown className="size-4" />} onClick={() => setSell('membership')}>Sell membership</Button>
          <Button variant="primary" icon={<Ticket className="size-4" />} onClick={() => setSell('package')}>Sell package</Button>
        </>} />
      <Tabs className="mb-3" value={tab} onChange={setTab} items={[{ value: 'packages', label: 'Packages sold' }, { value: 'memberships', label: 'Members' }, { value: 'plans', label: 'Plans & prices' }]} />
      {tab === 'packages' ? <SoldPackages /> : tab === 'memberships' ? <Members /> : <Plans />}
      <SellDialog kind={sell} onClose={() => setSell(null)} />
    </>
  );
}

function SoldPackages() {
  const branchId = useTenant((s) => s.branchId);
  const [status, setStatus] = useState('active');
  const [pg, setPg] = useState(1);
  const r = useQuery({ queryKey: ['salon-packages', branchId, status, pg], queryFn: () => tenantApi.get<{ items: Pkg[]; total: number; limit: number }>('/salon/packages', { branchId: branchId ?? undefined, status: status || undefined, page: pg, limit: 50 }) });
  return (
    <Panel flush title={<Select aria-label="Status" className="h-8 w-44" value={status} onChange={(e) => (setStatus(e.target.value), setPg(1))}><option value="active">Active</option><option value="exhausted">Used up</option><option value="">All</option></Select>}>
      {r.isLoading ? <TableSkeleton cols={6} /> : r.isError ? <ErrorState error={r.error} onRetry={() => r.refetch()} /> : !r.data!.items.length ? <EmptyState icon={<Ticket className="size-6" />} title="No packages here" body="Sell a package to a client; their sessions show up here and at checkout." /> : (
        <>
          <Table>
            <thead><tr><Th>Package</Th><Th>Client</Th><Th>Sessions</Th><Th align="right">Paid</Th><Th>Sold</Th><Th>Valid till</Th><Th>Invoice</Th></tr></thead>
            <tbody>{r.data!.items.map((p) => {
              const total = p.items.reduce((a, i) => a + i.sessions, 0);
              const used = p.items.reduce((a, i) => a + i.used, 0);
              return (
                <Tr key={p._id}>
                  <Td><p className="font-medium">{p.name}</p><p className="font-mono text-2xs text-ink-3">{p.number}</p></Td>
                  <Td>{p.customer.name}<p className="text-2xs text-ink-3">{p.customer.phone}</p></Td>
                  <Td>
                    <div className="flex items-center gap-2">
                      <div className="flex gap-0.5" aria-label={`${used} of ${total} sessions used`}>{Array.from({ length: total }).map((_, k) => <span key={k} className={cn('h-2.5 w-3 rounded-[3px]', k < used ? 'bg-gradient-to-r from-fuchsia-500 to-pink-500' : 'bg-sunken ring-1 ring-line-strong')} />)}</div>
                      <span className="whitespace-nowrap text-2xs text-ink-3">{total - used} left</span>
                    </div>
                  </Td>
                  <Td align="right" className="tabular">{money(p.priceMinor)}</Td>
                  <Td className="whitespace-nowrap">{date(p.soldAt)}</Td>
                  <Td className="whitespace-nowrap">{p.expired ? <Badge tone="danger">Expired {date(p.expiresAt)}</Badge> : date(p.expiresAt)}</Td>
                  <Td className="whitespace-nowrap"><Link to={`/app/sales/${p.invoiceId}`} className="inline-flex items-center gap-1 text-brand hover:underline">{p.invoiceNumber}<ExternalLink className="size-3" /></Link></Td>
                </Tr>
              );
            })}</tbody>
          </Table>
          <Pager page={pg} total={r.data!.total} limit={r.data!.limit} onPage={setPg} />
        </>
      )}
    </Panel>
  );
}

function Members() {
  const [active, setActive] = useState(true);
  const r = useQuery({ queryKey: ['salon-members', active], queryFn: () => tenantApi.get<{ items: Membership[] }>('/salon/memberships', { active: active ? 'true' : undefined, limit: 200 }) });
  const now = Date.now();
  return (
    <Panel flush title={<label className="flex items-center gap-2 text-[13px] font-normal"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />Current members only</label>}>
      {r.isLoading ? <TableSkeleton cols={5} /> : r.isError ? <ErrorState error={r.error} onRetry={() => r.refetch()} /> : !r.data!.items.length ? <EmptyState icon={<Crown className="size-6" />} title="No members" /> : (
        <Table>
          <thead><tr><Th>Member</Th><Th>Plan</Th><Th align="right">Discount</Th><Th>From</Th><Th>Until</Th><Th>Invoice</Th></tr></thead>
          <tbody>{r.data!.items.map((m) => (
            <Tr key={m._id}>
              <Td className="font-medium">{m.customer.name}<p className="text-2xs font-normal text-ink-3">{m.number}</p></Td>
              <Td><Badge tone="violet"><Crown className="size-3" />{m.name}</Badge></Td>
              <Td align="right">{pct(m.discountRate)} {m.appliesTo === 'all' ? 'on all' : 'on services'}</Td>
              <Td>{date(m.startsAt)}</Td>
              <Td>{+new Date(m.endsAt) < now ? <Badge tone="danger">Ended {date(m.endsAt)}</Badge> : date(m.endsAt)}</Td>
              <Td><Link to={`/app/sales/${m.invoiceId}`} className="text-brand hover:underline">{m.invoiceNumber}</Link></Td>
            </Tr>
          ))}</tbody>
        </Table>
      )}
    </Panel>
  );
}

function Plans() {
  const can = useCan();
  const qc = useQueryClient();
  const services = useSalonServices();
  const pk = useQuery({ queryKey: ['salon-package-plans'], queryFn: () => tenantApi.get<{ items: PkgPlan[] }>('/salon/package-plans') });
  const mp = useQuery({ queryKey: ['salon-membership-plans'], queryFn: () => tenantApi.get<{ items: MemPlan[] }>('/salon/membership-plans') });
  const [pkgForm, setPkgForm] = useState({ name: '', validity: '180', items: [{ serviceId: '', sessions: '5' }] });
  const [pkgPrice, setPkgPrice] = useState<number | null>(null);
  const [memForm, setMemForm] = useState({ name: '', discount: '10', appliesTo: 'services', validity: '365' });
  const [fee, setFee] = useState<number | null>(null);
  const toggle = useMutation({ mutationFn: (p: PkgPlan) => tenantApi.patch(`/salon/package-plans/${p._id}`, { active: !p.active }), onSuccess: () => qc.invalidateQueries({ queryKey: ['salon-package-plans'] }), onError: toast.error });
  const addPkg = useMutation({
    mutationFn: () => tenantApi.post('/salon/package-plans', { name: pkgForm.name, priceMinor: pkgPrice ?? 0, validityDays: Number(pkgForm.validity), items: pkgForm.items.filter((i) => i.serviceId).map((i) => ({ serviceId: i.serviceId, sessions: Number(i.sessions) })) }),
    onSuccess: () => { toast.success('Package plan added'); setPkgForm({ name: '', validity: '180', items: [{ serviceId: '', sessions: '5' }] }); setPkgPrice(null); void qc.invalidateQueries({ queryKey: ['salon-package-plans'] }); },
    onError: toast.error,
  });
  const addMem = useMutation({
    mutationFn: () => tenantApi.post('/salon/membership-plans', { name: memForm.name, feeMinor: fee ?? 0, discountRate: Math.round(Number(memForm.discount) * 100), appliesTo: memForm.appliesTo, validityDays: Number(memForm.validity) }),
    onSuccess: () => { toast.success('Membership plan added'); setMemForm({ name: '', discount: '10', appliesTo: 'services', validity: '365' }); setFee(null); void qc.invalidateQueries({ queryKey: ['salon-membership-plans'] }); },
    onError: toast.error,
  });
  const listValue = (p: PkgPlan) => p.items.reduce((a, i) => a + i.sessions * (services.data?.items.find((s) => s._id === i.serviceId)?.salePriceMinor ?? 0), 0);
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <Panel title="Session packages" flush>
        {pk.isLoading ? <TableSkeleton cols={3} /> : pk.isError ? <ErrorState error={pk.error} /> : !pk.data!.items.length ? <EmptyState title="No package plans" /> : (
          <ul className="divide-y divide-line">{pk.data!.items.map((p) => {
            const lv = listValue(p);
            return (
              <li key={p._id} className={cn('flex items-center gap-3 px-4 py-2.5', !p.active && 'opacity-55')}>
                <div className="min-w-0 flex-1"><p className="font-medium">{p.name}</p><p className="text-2xs text-ink-3">{p.items.map((i) => `${i.sessions} × ${i.name}`).join(' + ')} · valid {p.validityDays} days</p></div>
                <div className="text-right"><p className="font-semibold tabular">{money(p.priceMinor)}</p>{lv > p.priceMinor && <p className="text-2xs text-positive">saves {money(lv - p.priceMinor)}</p>}</div>
                {can('salon.package.manage') && <Button size="sm" variant="ghost" onClick={() => toggle.mutate(p)}>{p.active ? 'Retire' : 'Reactivate'}</Button>}
              </li>
            );
          })}</ul>
        )}
        {can('salon.package.manage') && (
          <div className="space-y-2 border-t border-line p-4">
            <p className="text-[13px] font-semibold">New package</p>
            <div className="grid grid-cols-3 gap-2">
              <Input aria-label="Package name" className="col-span-3" placeholder="e.g. Hair spa × 6" value={pkgForm.name} onChange={(e) => setPkgForm({ ...pkgForm, name: e.target.value })} />
              {pkgForm.items.map((it, i) => (
                <div key={i} className="col-span-3 flex gap-2">
                  <Select aria-label="Service" value={it.serviceId} onChange={(e) => setPkgForm({ ...pkgForm, items: pkgForm.items.map((x, j) => (j === i ? { ...x, serviceId: e.target.value } : x)) })}><option value="">Service…</option>{(services.data?.items ?? []).map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}</Select>
                  <Input aria-label="Sessions" type="number" min={1} max={100} className="w-24" value={it.sessions} onChange={(e) => setPkgForm({ ...pkgForm, items: pkgForm.items.map((x, j) => (j === i ? { ...x, sessions: e.target.value } : x)) })} />
                  {pkgForm.items.length > 1 && <button aria-label="Remove" onClick={() => setPkgForm({ ...pkgForm, items: pkgForm.items.filter((_, j) => j !== i) })}><Trash2 className="size-4 text-ink-3" /></button>}
                </div>
              ))}
              <Button size="sm" variant="ghost" className="col-span-3 justify-self-start" icon={<Plus className="size-3.5" />} onClick={() => setPkgForm({ ...pkgForm, items: [...pkgForm.items, { serviceId: '', sessions: '1' }] })}>Another service</Button>
              <MoneyInput aria-label="Package price" placeholder="Price" value={pkgPrice} onChange={setPkgPrice} />
              <Select aria-label="Validity" value={pkgForm.validity} onChange={(e) => setPkgForm({ ...pkgForm, validity: e.target.value })}>{[90, 180, 365].map((d) => <option key={d} value={d}>{d} days</option>)}</Select>
              <Button variant="primary" disabled={pkgForm.name.trim().length < 3 || !pkgPrice || !pkgForm.items.some((i) => i.serviceId)} loading={addPkg.isPending} onClick={() => addPkg.mutate()}>Add</Button>
            </div>
          </div>
        )}
      </Panel>
      <Panel title="Memberships" flush>
        {mp.isLoading ? <TableSkeleton cols={3} /> : mp.isError ? <ErrorState error={mp.error} /> : !mp.data!.items.length ? <EmptyState title="No membership plans" /> : (
          <ul className="divide-y divide-line">{mp.data!.items.map((m) => (
            <li key={m._id} className="flex items-center gap-3 px-4 py-2.5">
              <span className="flex size-9 items-center justify-center rounded-[10px] bg-gradient-to-br from-violet-500 to-fuchsia-500 text-white"><Crown className="size-4" /></span>
              <div className="min-w-0 flex-1"><p className="font-medium">{m.name}</p><p className="text-2xs text-ink-3">{pct(m.discountRate)} off {m.appliesTo === 'all' ? 'services and products' : 'services'} · {m.validityDays} days</p></div>
              <p className="font-semibold tabular">{money(m.feeMinor)}</p>
            </li>
          ))}</ul>
        )}
        {can('salon.package.manage') && (
          <div className="grid grid-cols-2 gap-2 border-t border-line p-4">
            <p className="col-span-2 text-[13px] font-semibold">New membership</p>
            <Input aria-label="Membership name" className="col-span-2" placeholder="e.g. Platinum" value={memForm.name} onChange={(e) => setMemForm({ ...memForm, name: e.target.value })} />
            <MoneyInput aria-label="Membership fee" placeholder="Fee" value={fee} onChange={setFee} />
            <div className="relative"><Input aria-label="Discount %" inputMode="decimal" value={memForm.discount} onChange={(e) => setMemForm({ ...memForm, discount: e.target.value })} className="pr-7" /><span className="absolute top-1/2 right-2.5 -translate-y-1/2 text-2xs text-ink-3">%</span></div>
            <Select aria-label="Applies to" value={memForm.appliesTo} onChange={(e) => setMemForm({ ...memForm, appliesTo: e.target.value })}><option value="services">Services only</option><option value="all">Services and products</option></Select>
            <Select aria-label="Validity" value={memForm.validity} onChange={(e) => setMemForm({ ...memForm, validity: e.target.value })}>{[90, 180, 365].map((d) => <option key={d} value={d}>{d} days</option>)}</Select>
            <Button variant="primary" className="col-span-2" disabled={memForm.name.trim().length < 3 || fee == null || !(Number(memForm.discount) > 0 && Number(memForm.discount) <= 50)} loading={addMem.isPending} onClick={() => addMem.mutate()}>Add</Button>
          </div>
        )}
      </Panel>
    </div>
  );
}

function SellDialog({ kind, onClose }: { kind: 'package' | 'membership' | null; onClose: () => void }) {
  const qc = useQueryClient();
  const branchId = useTenant((s) => s.branchId);
  const [customer, setCustomer] = useState<PartyLite | null>(null);
  const [planId, setPlanId] = useState('');
  const [rows, setRows] = useState<PayRow[]>([{ method: 'upi', amountMinor: 0 }]);
  const [key, setKey] = useState(newKey);
  const [done, setDone] = useState<{ number: string; invoiceId: string; invoiceNumber: string } | null>(null);
  const plans = useQuery({ queryKey: [kind === 'package' ? 'salon-package-plans' : 'salon-membership-plans'], queryFn: () => tenantApi.get<{ items: (PkgPlan | MemPlan)[] }>(kind === 'package' ? '/salon/package-plans' : '/salon/membership-plans'), enabled: Boolean(kind) });
  useEffect(() => { if (kind) { setCustomer(null); setPlanId(''); setDone(null); setKey(newKey()); setRows([{ method: 'upi', amountMinor: 0 }]); } }, [kind]);
  const path = kind === 'package' ? '/salon/packages' : '/salon/memberships';
  const body = useMemo(() => ({ branchId, planId, customerId: customer?._id }), [branchId, planId, customer]);
  const quote = useBillQuote(path, body, Boolean(kind && planId && customer && !done));
  const due = quote.data?.totalMinor ?? 0;
  useEffect(() => setRows((r) => (r.length === 1 ? [{ ...r[0]!, amountMinor: due }] : r)), [due]);
  const sell = useMutation({
    mutationFn: () => { const p = toPayments(rows); return tenantApi.post<{ number: string; invoiceId: string; invoiceNumber: string }>(path, { ...body, payments: p.payments, tenderedMinor: p.tenderedMinor }, { 'idempotency-key': key }); },
    onSuccess: (r) => { setDone(r); toast.success(`${r.number} sold`); void qc.invalidateQueries({ queryKey: ['salon-packages'] }); void qc.invalidateQueries({ queryKey: ['salon-members'] }); void qc.invalidateQueries({ queryKey: ['salon-client'] }); },
    onError: toast.error,
  });
  if (!kind) return null;
  return (
    <Dialog open onClose={onClose} wide title={kind === 'package' ? 'Sell a package' : 'Sell a membership'}
      footer={done ? <><Link to={`/app/sales/${done.invoiceId}`}><Button icon={<ExternalLink className="size-4" />}>{done.invoiceNumber}</Button></Link><Button variant="primary" onClick={onClose}>Done</Button></>
        : <><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!customer || !planId || !quote.data} loading={sell.isPending} onClick={() => sell.mutate()}>Sell · {money(due)}</Button></>}>
      {done ? <p className="py-6 text-center text-[15px]">{done.number} issued to {customer?.name} with invoice {done.invoiceNumber}.</p> : (
        <div className="space-y-3">
          <Field label="Client">{(p) => <PartyPicker kind="customers" id={p.id} value={customer} onChange={setCustomer} />}</Field>
          <Field label={kind === 'package' ? 'Package' : 'Membership plan'}>{(p) => (
            <Select {...p} value={planId} onChange={(e) => setPlanId(e.target.value)}>
              <option value="">Choose…</option>
              {(plans.data?.items ?? []).filter((x) => x.active).map((x) => <option key={x._id} value={x._id}>{x.name} · {money('priceMinor' in x ? x.priceMinor : x.feeMinor)}</option>)}
            </Select>
          )}</Field>
          <div className="rounded-[12px] bg-sunken/70 p-3">{quote.isError ? <ErrorState error={quote.error} /> : planId && customer ? <QuoteBreakup q={quote.data} /> : <p className="text-[12.5px] text-ink-3">Choose the client and the plan.</p>}</div>
          <PaymentsEditor rows={rows} onChange={setRows} dueMinor={due} />
        </div>
      )}
    </Dialog>
  );
}
