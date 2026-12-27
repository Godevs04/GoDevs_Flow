import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Handshake, PackageSearch, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { ApiError, tenantApi } from '../../../lib/api';
import { countOf, date, money } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import { Badge, Button, Checkbox, Dialog, EmptyState, ErrorState, Field, Input, MoneyInput, PageHeader, Panel, RateInput, Select, Skeleton, StatTile, Table, TableSkeleton, Td, Th, Tr, pct, qty, toast } from '../../../ui';
import { today } from './shared';

export interface DealerClass { id: string; name: string; note?: string | null; discountRate: number; creditLimitMinor: number | null; creditDays: number | null; customerCount: number; priceLists: { id: string; name: string }[] }
export const useDealerClasses = (enabled = true) => useQuery({ queryKey: ['dealer-classes'], queryFn: () => tenantApi.get<{ items: DealerClass[] }>('/dealer-classes'), enabled, staleTime: 60_000 });
const RELATED = ['dealer-classes', 'dealer', 'price-lists', 'customers', 'customer', 'pos-quote'];

/** Groups of dealers with common terms. What stands on the customer itself always goes before the class. */
export function DealersPage() {
  const manage = useCan()('wholesale.dealer.manage');
  const [open, setOpen] = useState<DealerClass | 'new' | null>(null);
  const list = useDealerClasses();
  return (
    <>
      <PageHeader title="Dealer classes" description="Common terms for a group of dealers: discount, credit limit, credit days and price lists. Choose the class on the customer."
        actions={manage && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setOpen('new')}>New class</Button>} />
      <Panel flush>
        {list.isLoading ? <TableSkeleton cols={5} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data?.items.length ? <EmptyState icon={<Handshake className="size-6" />} title="No classes yet" body="For example Gold, Silver and New. A dealer without a class has only the terms on the customer." /> : (
          <Table><thead><tr><Th>Class</Th><Th align="right">Dealers</Th><Th align="right">Discount</Th><Th align="right">Credit limit</Th><Th align="right">Credit days</Th><Th>Price lists</Th></tr></thead>
            <tbody>{list.data.items.map((c) => <Tr key={c.id} onClick={() => setOpen(c)}><Td><button type="button" className="font-medium hover:text-brand">{c.name}</button>{c.note && <p className="text-2xs text-ink-3">{c.note}</p>}</Td><Td align="right">{c.customerCount}</Td><Td align="right">{c.discountRate ? pct(c.discountRate) : '—'}</Td><Td align="right">{c.creditLimitMinor ? money(c.creditLimitMinor) : '—'}</Td><Td align="right">{c.creditDays ?? '—'}</Td><Td className="text-ink-2">{c.priceLists.map((l) => l.name).join(', ') || '—'}</Td></Tr>)}</tbody></Table>
        )}
      </Panel>
      {open && <ClassDialog c={open === 'new' ? null : open} manage={manage} onClose={() => setOpen(null)} />}
    </>
  );
}

function ClassDialog({ c, manage, onClose }: { c: DealerClass | null; manage: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [d, setD] = useState({ name: c?.name ?? '', note: c?.note ?? '', discountRate: c?.discountRate ?? 0, creditLimitMinor: c?.creditLimitMinor ?? null as number | null, creditDays: c?.creditDays == null ? '' : String(c.creditDays) });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const done = (text: string) => { toast.success(text); RELATED.forEach((k) => void qc.invalidateQueries({ queryKey: [k] })); onClose(); };
  const save = useMutation({
    mutationFn: () => { const body = { ...d, note: d.note || undefined, creditDays: d.creditDays.trim() === '' ? null : Number(d.creditDays) }; return c ? tenantApi.put(`/dealer-classes/${c.id}`, body) : tenantApi.post('/dealer-classes', body); },
    onSuccess: () => done('Class saved'), onError: (e) => (e instanceof ApiError && e.details?.fields ? setErrors(e.details.fields) : toast.error(e)),
  });
  const remove = useMutation({ mutationFn: () => tenantApi.del(`/dealer-classes/${c!.id}`), onSuccess: () => done('Class removed'), onError: toast.error });
  return (
    <Dialog open onClose={onClose} title={c ? c.name : 'New dealer class'} footer={manage ? <>{c && <Button variant="danger" className="mr-auto" loading={remove.isPending} onClick={() => remove.mutate()}>Remove</Button>}<Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={d.name.trim().length < 2} loading={save.isPending} onClick={() => save.mutate()}>Save class</Button></> : <Button onClick={onClose}>Close</Button>}>
      <fieldset disabled={!manage} className="grid gap-3.5 sm:grid-cols-2">
        <Field label="Name" error={errors.name}>{(f) => <Input {...f} data-autofocus value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder="Gold" />}</Field>
        <Field label="Discount %" hint="Only for items without an agreed price" error={errors.discountRate}>{(f) => <RateInput {...f} value={d.discountRate} onChange={(discountRate) => setD({ ...d, discountRate })} />}</Field>
        <Field label="Credit limit" optional hint="For dealers without a limit of their own" error={errors.creditLimitMinor}>{(f) => <MoneyInput {...f} value={d.creditLimitMinor} onChange={(creditLimitMinor) => setD({ ...d, creditLimitMinor })} />}</Field>
        <Field label="Credit days" optional error={errors.creditDays}>{(f) => <Input {...f} type="number" min={0} max={365} value={d.creditDays} onChange={(e) => setD({ ...d, creditDays: e.target.value })} />}</Field>
        <Field label="Note" optional className="sm:col-span-2">{(f) => <Input {...f} value={d.note} onChange={(e) => setD({ ...d, note: e.target.value })} />}</Field>
      </fieldset>
      {!!c?.priceLists.length && <p className="mt-3 text-[13px] text-ink-3">Price lists: {c.priceLists.map((l) => l.name).join(', ')}. They are given to a class on the list itself.</p>}
    </Dialog>
  );
}

interface Summary {
  customer: { id: string; discountRate: number | null; creditLimitMinor: number; creditDays: number };
  dealerClass: { id: string; name: string } | null; ownPriceList: { id: string; name: string } | null; branches: { id: string; name: string }[];
  terms: { discountRate: number; lists: { id: string; name: string }[]; limitMinor: number; creditDays: number };
  credit: { owedMinor: number; onOrderMinor: number; limitMinor: number; leftMinor: number | null }; overdueMinor: number;
  openOrders: { id: string; number: string; date: string; promisedAt: string | null; totalMinor: number }[];
  unpaid: { id: string; number: string; date: string; dueDate: string; balanceMinor: number }[];
  purchases: { bills: number; totalMinor: number; last: string | null; everyDays: number | null };
  topItems: { productId: string | null; name: string; qtyMilli: number; totalMinor: number }[];
}
/** Everything about one dealer in one place: terms, room for credit, what is open and what they buy. */
export function DealerPanel({ customerId }: { customerId: string }) {
  const can = useCan();
  const q = useQuery({ queryKey: ['dealer', customerId], queryFn: () => tenantApi.get<Summary>(`/customers/${customerId}/dealer`) });
  const [editing, setEditing] = useState(false);
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <Skeleton className="m-4 h-60" />;
  const { terms: t, credit: c, ...s } = q.data;
  const rows = 'divide-y divide-line text-[13px]';
  return (
    <div className="space-y-5 p-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Room for credit" tone={c.leftMinor !== null && c.leftMinor < 0 ? 'danger' : 'brand'} value={c.leftMinor === null ? 'No limit set' : money(c.leftMinor)} sub={c.limitMinor ? `of ${money(c.limitMinor)}, after open orders` : 'Bills must be paid at once'} />
        <StatTile label="Overdue" tone={s.overdueMinor ? 'warning' : 'neutral'} value={money(s.overdueMinor)} sub={`${money(c.owedMinor)} owed in all`} />
        <StatTile label="Still to deliver" tone="accent" value={money(c.onOrderMinor)} sub={countOf(s.openOrders.length, 'open order')} />
        <StatTile label="Buys" tone="neutral" value={s.purchases.everyDays === null ? countOf(s.purchases.bills, 'bill') : `Every ${s.purchases.everyDays} days`} sub={s.purchases.last ? `Last on ${date(s.purchases.last)}, ${money(s.purchases.totalMinor)} in all` : 'Nothing yet'} />
      </div>
      <section>
        <div className="flex items-center justify-between"><h3 className="text-[14px] font-semibold">Terms</h3>{can('wholesale.dealer.manage') && <Button size="sm" icon={<Pencil className="size-3.5" />} onClick={() => setEditing(true)}>Change terms</Button>}</div>
        <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-2 text-[13px] sm:grid-cols-4">
          {([['Class', s.dealerClass?.name ?? 'None'], ['Discount', t.discountRate ? pct(t.discountRate) : 'None'], ['Credit days', String(t.creditDays)], ['Price lists', t.lists.map((l) => l.name).join(', ') || 'None'], ['Served by', s.branches.map((b) => b.name).join(', ') || 'Every branch']] as const).map(([k, v]) => <div key={k}><dt className="text-ink-3">{k}</dt><dd className="font-medium">{v}</dd></div>)}
        </dl>
      </section>
      <div className="grid gap-5 lg:grid-cols-3">
        <section><h3 className="text-[14px] font-semibold">Open orders</h3>{!s.openOrders.length ? <p className="mt-1 text-[13px] text-ink-3">None.</p> : <ul className={rows}>{s.openOrders.map((o) => <li key={o.id} className="flex justify-between gap-3 py-2"><Link className="font-mono text-brand hover:underline" to={`/app/sales-orders?id=${o.id}`}>{o.number}</Link><span className="text-ink-3">{o.promisedAt ? `for ${date(o.promisedAt)}` : date(o.date)}</span><span className="tabular">{money(o.totalMinor)}</span></li>)}</ul>}</section>
        <section><h3 className="text-[14px] font-semibold">Unpaid bills</h3>{!s.unpaid.length ? <p className="mt-1 text-[13px] text-ink-3">None.</p> : <ul className={rows}>{s.unpaid.map((u) => <li key={u.id} className="flex justify-between gap-3 py-2"><Link className="font-mono text-brand hover:underline" to={`/app/sales/${u.id}`}>{u.number}</Link><span className={new Date(u.dueDate) < new Date() ? 'text-danger' : 'text-ink-3'}>due {date(u.dueDate)}</span><span className="tabular">{money(u.balanceMinor)}</span></li>)}</ul>}</section>
        <section><h3 className="text-[14px] font-semibold">Buys most</h3>{!s.topItems.length ? <p className="mt-1 text-[13px] text-ink-3">Nothing yet.</p> : <ul className={rows}>{s.topItems.map((i) => <li key={i.productId ?? i.name} className="flex justify-between gap-3 py-2"><span className="min-w-0 truncate">{i.name}</span><span className="shrink-0 tabular">{qty(i.qtyMilli)} · {money(i.totalMinor)}</span></li>)}</ul>}</section>
      </div>
      {editing && <TermsDialog s={q.data} onClose={() => setEditing(false)} />}
    </div>
  );
}

function TermsDialog({ s, onClose }: { s: Summary; onClose: () => void }) {
  const qc = useQueryClient();
  const classes = useDealerClasses();
  const branches = useQuery({ queryKey: ['branches'], queryFn: () => tenantApi.get<{ items: { id: string; name: string }[] }>('/branches') });
  const [d, setD] = useState({ dealerClassId: s.dealerClass?.id ?? '', own: s.customer.discountRate !== null, discountRate: s.customer.discountRate ?? 0, branchIds: s.branches.map((b) => b.id) });
  const save = useMutation({
    mutationFn: () => tenantApi.put(`/customers/${s.customer.id}/dealer-terms`, { dealerClassId: d.dealerClassId || null, discountRate: d.own ? d.discountRate : null, branchIds: d.branchIds }),
    onSuccess: () => { toast.success('Terms saved'); RELATED.forEach((k) => void qc.invalidateQueries({ queryKey: [k] })); onClose(); }, onError: toast.error,
  });
  return (
    <Dialog open onClose={onClose} title="Dealer terms" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Save terms</Button></>}>
      <div className="space-y-3.5">
        <Field label="Class">{(f) => <Select {...f} value={d.dealerClassId} onChange={(e) => setD({ ...d, dealerClassId: e.target.value })}><option value="">No class</option>{classes.data?.items.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>}</Field>
        <Checkbox checked={d.own} onChange={(e) => setD({ ...d, own: e.target.checked })} label="A discount of their own" description="Instead of the discount of the class. Only for items without an agreed price." />
        {d.own && <Field label="Discount %">{(f) => <RateInput {...f} value={d.discountRate} onChange={(discountRate) => setD({ ...d, discountRate })} />}</Field>}
        {(branches.data?.items.length ?? 0) > 1 && <fieldset><legend className="mb-2 text-[13px] font-medium">Served by</legend><div className="flex flex-wrap gap-x-5 gap-y-2">{branches.data!.items.map((b) => <Checkbox key={b.id} checked={d.branchIds.includes(b.id)} onChange={(e) => setD({ ...d, branchIds: e.target.checked ? [...d.branchIds, b.id] : d.branchIds.filter((x) => x !== b.id) })} label={b.name} />)}</div><p className="mt-1 text-[12.5px] text-ink-3">None chosen: every branch may take orders.</p></fieldset>}
        <p className="text-[13px] text-ink-3">The credit limit, credit days and the agreed price list are under Edit on the customer.</p>
      </div>
    </Dialog>
  );
}

interface Back { productId: string; warehouseId: string; name: string; sku: string | null; unit: string | null; missingMilli: number; freeMilli: number; incomingMilli: number; orders: { id: string; number: string; customerName: string; promisedAt: string | null; missingMilli: number }[] }
/** What confirmed orders still lack. Free stock is given out to the earliest promise first. */
export function BackOrdersPage() {
  const manage = useCan()('wholesale.backorder.manage');
  const qc = useQueryClient();
  const branchId = useTenant((s) => s.branchId);
  const q = useQuery({ queryKey: ['back-orders', branchId], queryFn: () => tenantApi.get<{ items: Back[] }>('/back-orders', { branchId: branchId ?? undefined }) });
  const places = useQuery({ queryKey: ['warehouses'], queryFn: () => tenantApi.get<{ items: { id: string; name: string }[] }>('/warehouses') });
  const give = useMutation({
    mutationFn: (b: { warehouseId: string; productId?: string }) => tenantApi.post<{ orders: number; qtyMilli: number }>('/back-orders/allocate', b),
    onSuccess: (r) => { if (r.orders) toast.success(`${qty(r.qtyMilli)} kept for ${countOf(r.orders, 'order')}`); else toast.success('Nothing is free to give out.'); ['back-orders', 'sales-orders', 'sales-order', 'stock', 'product'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] })); },
    onError: toast.error,
  });
  const rows = q.data?.items ?? [];
  return (
    <>
      <PageHeader title="Back orders" description="Goods that confirmed orders still wait for. When stock comes in, keep it for them here: the earliest promise is served first." />
      {q.isLoading ? <Panel flush><TableSkeleton cols={5} /></Panel> : q.isError ? <Panel><ErrorState error={q.error} onRetry={() => q.refetch()} /></Panel> : !rows.length ? <Panel><EmptyState icon={<PackageSearch className="size-6" />} title="Nothing is missing" body="Every confirmed order has its goods." /></Panel> : [...new Set(rows.map((r) => r.warehouseId))].map((w) => {
        const here = rows.filter((r) => r.warehouseId === w);
        return (
          <Panel key={w} flush className="mb-4" title={places.data?.items.find((x) => x.id === w)?.name ?? 'Stock location'} actions={manage && here.some((r) => r.freeMilli > 0) && <Button size="sm" variant="primary" loading={give.isPending} onClick={() => give.mutate({ warehouseId: w })}>Keep all free stock</Button>}>
            <Table><thead><tr><Th>Item</Th><Th align="right">Missing</Th><Th align="right">Free now</Th><Th align="right">On the way</Th><Th>Waiting</Th><Th /></tr></thead>
              <tbody>{here.map((r) => (
                <Tr key={r.productId}><Td className="font-medium">{r.name}<span className="block font-mono text-2xs font-normal text-ink-3">{r.sku}</span></Td><Td align="right" className="font-medium text-warning">{qty(r.missingMilli)}</Td><Td align="right">{qty(r.freeMilli)}</Td><Td align="right" className="text-ink-2">{qty(r.incomingMilli)}</Td>
                  <Td>{r.orders.slice(0, 4).map((o) => <span key={o.id} className="block text-[12.5px]"><Link className="font-mono text-brand hover:underline" to={`/app/sales-orders?id=${o.id}`}>{o.number}</Link> {o.customerName}, {qty(o.missingMilli)}{o.promisedAt && <Badge tone={o.promisedAt.slice(0, 10) < today() ? 'danger' : 'neutral'} className="ml-1.5">{date(o.promisedAt)}</Badge>}</span>)}{r.orders.length > 4 && <span className="text-2xs text-ink-3">and {r.orders.length - 4} more</span>}</Td>
                  <Td align="right">{manage && r.freeMilli > 0 && <Button size="sm" disabled={give.isPending} aria-label={`Keep ${r.name}`} onClick={() => give.mutate({ warehouseId: w, productId: r.productId })}>Keep</Button>}</Td></Tr>
              ))}</tbody></Table>
          </Panel>
        );
      })}
    </>
  );
}

/** A list of chosen names with a way to add and to take away. */
export function Chosen({ items, onRemove, disabled }: { items: { id: string; name: string }[]; onRemove: (id: string) => void; disabled?: boolean }) {
  return <ul className="flex flex-wrap gap-2">{items.map((i) => <li key={i.id} className="flex items-center gap-1 rounded-control bg-sunken py-1 pr-1 pl-2.5 text-[13px]">{i.name}{!disabled && <Button size="sm" variant="ghost" aria-label={`Take ${i.name} off`} icon={<Trash2 className="size-3.5" />} onClick={() => onRemove(i.id)} />}</li>)}</ul>;
}
