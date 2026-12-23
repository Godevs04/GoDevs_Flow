import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgePercent, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { offerText, type OfferKind } from '@godevsflow/shared/billing';
import { ApiError, tenantApi } from '../../../lib/api';
import { countOf, date, money } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import { Badge, Button, Checkbox, Dialog, Drawer, EmptyState, ErrorState, Field, Input, MoneyInput, PageHeader, Pager, Panel, ProductPicker, RateInput, SearchInput, Select, Skeleton, StatTile, Table, TableSkeleton, Tabs, Td, Th, Tr, toast, useDebounced, type ProductLite, type Tone } from '../../../ui';
import { clock, CUSTOMERS, type Offer, type State, type Target } from './offers';
import { today } from './shared';

const STATE: Record<State, { label: string; tone: Tone }> = {
  draft: { label: 'Draft', tone: 'neutral' }, scheduled: { label: 'Scheduled', tone: 'info' }, running: { label: 'Running', tone: 'positive' }, paused: { label: 'Paused', tone: 'warning' }, ended: { label: 'Ended', tone: 'neutral' }, over: { label: 'Dates passed', tone: 'neutral' },
};
const KINDS: { value: OfferKind; label: string; about: string }[] = [
  { value: 'multi_buy', label: 'Several for one price', about: 'Any 3 for ₹100. Items can be mixed.' },
  { value: 'buy_get', label: 'Buy some, get some', about: 'Buy 2, get 1 free or at a lower price.' },
  { value: 'bundle', label: 'Set at a fixed price', about: 'Shampoo and soap together for ₹250.' },
  { value: 'percent', label: 'Percentage off', about: '10% off items, or off the whole bill.' },
  { value: 'amount', label: 'Amount off', about: '₹20 off each, or ₹100 off the bill.' },
];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const minutes = (t: string) => { const [h, m] = t.split(':').map(Number); return h! * 60 + m!; };
const when = (o: Offer) => [
  o.startsOn || o.endsOn ? `${o.startsOn ? date(o.startsOn) : 'Now'} to ${o.endsOn ? date(o.endsOn) : 'no end date'}` : 'No end date',
  o.days.length ? o.days.map((d) => DAYS[d]).join(', ') : '', o.fromMinute != null && o.toMinute != null ? `${clock(o.fromMinute)} to ${clock(o.toMinute)}` : '',
].filter(Boolean).join(' · ');
const refresh = (qc: ReturnType<typeof useQueryClient>) => { for (const k of ['offers', 'pos-quote']) void qc.invalidateQueries({ queryKey: [k] }); };

export function OffersPage() {
  const manage = useCan()('pos.promotion.manage');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState<Offer | 'new' | null>(null);
  const dq = useDebounced(q);
  const list = useQuery({ queryKey: ['offers', dq, status, page], queryFn: () => tenantApi.get<{ items: Offer[]; total: number; limit: number }>('/promotions', { q: dq, status: status || undefined, page, limit: 25 }), placeholderData: (p) => p });
  const items = list.data?.items ?? [];
  return (
    <>
      <PageHeader title="Offers" description="The counter gives these by itself, on the website and in the mobile app. Tax is worked out on the lower price."
        actions={manage && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>New offer</Button>} />
      <Panel flush>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <SearchInput value={q} onChange={(v) => (setQ(v), setPage(1))} placeholder="Offer name" />
          <Tabs value={status} onChange={(v) => (setStatus(v), setPage(1))} items={[{ value: '', label: 'All' }, { value: 'active', label: 'Started' }, { value: 'draft', label: 'Drafts' }, { value: 'paused', label: 'Paused' }, { value: 'ended', label: 'Ended' }]} />
        </div>
        {list.isLoading ? <TableSkeleton cols={4} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !items.length ? (
          <EmptyState icon={<BadgePercent className="size-6" />} title={q || status ? 'No offer matches' : 'No offers yet'} body="Set up offers such as any 3 for ₹100, or buy 2 get 1 free. They start only when you press Start."
            action={manage && !q && !status && <Button variant="primary" onClick={() => setEditing('new')}>New offer</Button>} />
        ) : (
          <Table>
            <thead><tr><Th>Offer</Th><Th>What the customer gets</Th><Th>When</Th><Th>State</Th></tr></thead>
            <tbody>{items.map((o) => (
              <Tr key={o.id} onClick={() => setOpen(o.id)}>
                <Td className="font-medium">{o.name}</Td>
                <Td>{o.text}<span className="block max-w-[320px] truncate text-2xs text-ink-3">{o.items.map((i) => i.name).join(', ') || (o.onBill ? 'Whole bill' : 'All items')}</span></Td>
                <Td className="text-ink-2">{when(o)}</Td>
                <Td><Badge tone={STATE[o.state].tone}>{STATE[o.state].label}</Badge></Td>
              </Tr>
            ))}</tbody>
          </Table>
        )}
        {list.data && <Pager page={page} total={list.data.total} limit={list.data.limit} onPage={setPage} />}
      </Panel>
      {open && <OfferDrawer id={open} onClose={() => setOpen(null)} onEdit={(o) => (setOpen(null), setEditing(o))} />}
      {editing && <OfferEditor offer={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={(id) => (setEditing(null), setOpen(id))} />}
    </>
  );
}

function OfferDrawer({ id, onClose, onEdit }: { id: string; onClose: () => void; onEdit: (o: Offer) => void }) {
  const manage = useCan()('pos.promotion.manage');
  const session = useTenant((s) => s.session)!;
  const qc = useQueryClient();
  const [ending, setEnding] = useState(false);
  const q = useQuery({ queryKey: ['offers', 'one', id], queryFn: () => tenantApi.get<Offer>(`/promotions/${id}`) });
  const act = useMutation({
    mutationFn: (status: 'active' | 'paused' | 'ended') => tenantApi.post<Offer>(`/promotions/${id}/status`, { status }),
    onSuccess: (o) => { toast.success(o.state === 'running' ? 'The offer is running' : o.state === 'scheduled' ? 'The offer starts on its first day' : o.state === 'paused' ? 'The offer is paused' : 'The offer has ended'); setEnding(false); refresh(qc); },
    onError: toast.error,
  });
  const o = q.data;
  // Offers of other branches are shown, but only people who work at all of them may change them.
  const mine = o && manage && (session.branchAccess.all || (o.branchIds.length > 0 && o.branchIds.every((b) => session.branches.some((x) => x.id === b))));
  return (
    <Drawer open onClose={onClose} title={o?.name ?? 'Offer'} subtitle={o?.text}
      footer={o && mine && o.status !== 'ended' && <>
        <Button variant="danger" onClick={() => setEnding(true)}>End offer</Button>
        <Button onClick={() => onEdit(o)}>Edit</Button>
        {o.status === 'active' ? <Button variant="primary" loading={act.isPending} onClick={() => act.mutate('paused')}>Pause</Button> : <Button variant="primary" loading={act.isPending} onClick={() => act.mutate('active')}>{o.status === 'paused' ? 'Start again' : 'Start'}</Button>}
      </>}>
      {q.isLoading ? <Skeleton className="h-60" /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : o && (
        <div className="space-y-4">
          <Badge tone={STATE[o.state].tone}>{STATE[o.state].label}</Badge>
          <div className="grid grid-cols-2 gap-3">
            <StatTile label="Bills it was given on" value={(o.given?.bills ?? 0).toLocaleString('en-IN')} />
            <StatTile label="Given to customers" value={money(o.given?.savingMinor ?? 0)} />
          </div>
          <dl className="space-y-2 text-[13.5px]">
            {([['When', when(o)], ['For', CUSTOMERS[o.customers]], ['Branches', o.branchIds.length ? o.branchIds.map((b) => session.branches.find((x) => x.id === b)?.name ?? 'Another branch').join(', ') : 'All branches'],
              ...(o.maxPerBill ? [['Limit', `${o.maxPerBill} ${o.maxPerBill === 1 ? 'time' : 'times'} on one bill`]] : [])] as [string, string][]).map(([k, v]) => <div key={k} className="flex justify-between gap-6"><dt className="text-ink-3">{k}</dt><dd className="text-right">{v}</dd></div>)}
          </dl>
          {(['buy', 'get'] as const).map((role) => { const list = o.items.filter((i) => i.role === role); return !!list.length && (
            <div key={role}>
              <p className="mb-1 text-[13px] font-semibold">{role === 'get' ? 'They get' : o.kind === 'bundle' ? 'In the set' : 'Counts for'}</p>
              <ul className="divide-y divide-line rounded-control border border-line text-[13.5px]">{list.map((i, n) => <li key={n} className="flex justify-between px-3 py-2"><span>{i.name}{i.categoryId && <span className="text-ink-3"> (category)</span>}</span>{o.kind === 'bundle' && <span className="tabular">{i.qty}</span>}</li>)}</ul>
            </div>
          ); })}
        </div>
      )}
      <Dialog open={ending} onClose={() => setEnding(false)} tone="danger" title={`End ${o?.name ?? 'this offer'}?`} footer={<><Button onClick={() => setEnding(false)}>Keep it</Button><Button variant="danger" loading={act.isPending} onClick={() => act.mutate('ended')}>End offer</Button></>}>
        It cannot be started again. Bills that already had it stay as they are. To stop it for a while, pause it instead.
      </Dialog>
    </Drawer>
  );
}

type Row = { key: number; role: 'buy' | 'get'; product: ProductLite | null; categoryId: string; by: 'item' | 'category'; qty: number };
let n = 0;
const row = (role: Row['role'], t?: Target): Row => ({ key: ++n, role, by: t?.categoryId ? 'category' : 'item', categoryId: t?.categoryId ?? '', qty: t?.qty ?? 1, product: t?.productId ? ({ id: t.productId, name: t.name, sku: '', unit: 'pcs', salePriceMinor: 0, taxRate: 0, priceIncludesTax: true, kind: 'standard', tracking: 'none' }) : null });
/** Whole numbers only, empty while typing. */
function Count({ value, onChange, ...p }: { value: number | null; onChange: (v: number | null) => void; id?: string; invalid?: boolean; 'aria-label'?: string; 'aria-describedby'?: string; className?: string }) {
  return <Input {...p} inputMode="numeric" value={value ?? ''} onChange={(e) => { const t = e.target.value.replace(/\D/g, '').slice(0, 4); onChange(t ? Number(t) : null); }} />;
}

function OfferEditor({ offer, onClose, onSaved }: { offer: Offer | null; onClose: () => void; onSaved: (id: string) => void }) {
  const qc = useQueryClient();
  const session = useTenant((s) => s.session)!;
  const cats = useQuery({ queryKey: ['categories'], queryFn: () => tenantApi.get<{ items: { id: string; name: string }[] }>('/categories') });
  const only = !session.branchAccess.all;
  const [d, setD] = useState({
    name: offer?.name ?? '', kind: offer?.kind ?? 'multi_buy' as OfferKind, onBill: offer?.onBill ?? false, buyQty: offer?.buyQty ?? null, getQty: offer?.getQty ?? null, minQty: offer?.minQty ?? null, maxPerBill: offer?.maxPerBill ?? null,
    priceMinor: offer?.priceMinor ?? null, amountMinor: offer?.amountMinor ?? null, maxDiscountMinor: offer?.maxDiscountMinor ?? null, minBillMinor: offer?.minBillMinor ?? null, rate: offer?.rate ?? null as number | null,
    startsOn: offer?.startsOn ?? '', endsOn: offer?.endsOn ?? '', days: offer?.days ?? [], from: offer?.fromMinute != null ? clock(offer.fromMinute) : '', to: offer?.toMinute != null ? clock(offer.toMinute) : '',
    branchIds: offer?.branchIds ?? (only ? session.branches.map((b) => b.id) : []), customers: offer?.customers ?? 'all' as Offer['customers'], priority: offer?.priority ?? 0,
  });
  const [rows, setRows] = useState<Row[]>(() => offer?.items.length ? offer.items.map((i) => row(i.role, i)) : [row('buy')]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (p: Partial<typeof d>) => (setErrors({}), setD((x) => ({ ...x, ...p })));
  const setRow = (key: number, p: Partial<Row>) => (setErrors({}), setRows((all) => all.map((r) => (r.key === key ? { ...r, ...p } : r))));
  const off = d.kind === 'percent' || d.kind === 'amount';
  const onBill = off && d.onBill;
  const free = d.kind === 'buy_get' && (d.rate ?? 10_000) === 10_000;
  const used = onBill ? [] : rows.filter((r) => (r.by === 'item' ? r.product : r.categoryId) && (r.role === 'buy' || d.kind === 'buy_get'));
  const filled = { multi_buy: d.buyQty && d.priceMinor, buy_get: d.buyQty && d.getQty, bundle: d.priceMinor, percent: d.rate, amount: d.amountMinor }[d.kind];
  const save = useMutation({
    mutationFn: () => {
      const { from, to, ...x } = d;
      const body = { ...x, onBill, startsOn: d.startsOn || null, endsOn: d.endsOn || null, fromMinute: from ? minutes(from) : null, toMinute: to ? minutes(to) : null, items: used.map((r) => ({ role: r.role, qty: r.qty, ...(r.by === 'item' ? { productId: r.product!.id } : { categoryId: r.categoryId }) })) };
      return offer ? tenantApi.put<Offer>(`/promotions/${offer.id}`, body) : tenantApi.post<Offer>('/promotions', body);
    },
    onSuccess: (o) => { toast.success(offer ? 'Offer saved' : 'Saved as a draft. Press Start when it should be given.'); refresh(qc); onSaved(o.id); },
    onError: (e) => { if (e instanceof ApiError && e.details?.fields) setErrors(e.details.fields); toast.error(e); },
  });
  const targets = (role: Row['role'], title: string) => (
    <fieldset className="col-span-2">
      <legend className="mb-1.5 text-[13px] font-semibold">{title}</legend>
      <ul className="space-y-2">
        {rows.filter((r) => r.role === role).map((r) => (
          <li key={r.key} className={`grid items-start gap-2 ${d.kind === 'bundle' ? 'grid-cols-[112px_minmax(0,1fr)_64px_40px]' : 'grid-cols-[112px_minmax(0,1fr)_40px]'}`}>
            <Select aria-label="Item or category" value={r.by} onChange={(e) => setRow(r.key, { by: e.target.value as Row['by'] })}><option value="item">Item</option><option value="category">Category</option></Select>
            {r.by === 'item' ? <ProductPicker value={r.product} onChange={(product) => setRow(r.key, { product })} kinds="standard,finished_good,medicine,service,menu_item" /> : (
              <Select aria-label="Category" value={r.categoryId} onChange={(e) => setRow(r.key, { categoryId: e.target.value })}><option value="">Choose…</option>{cats.data?.items.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
            )}
            {d.kind === 'bundle' && <Count aria-label="How many in the set" value={r.qty} onChange={(v) => setRow(r.key, { qty: v ?? 1 })} />}
            <Button variant="ghost" aria-label="Remove" className="px-0" icon={<Trash2 className="size-4 shrink-0" />} onClick={() => setRows(rows.filter((x) => x.key !== r.key))} />
          </li>
        ))}
      </ul>
      <Button size="sm" variant="ghost" className="mt-1.5" icon={<Plus className="size-3.5" />} onClick={() => setRows([...rows, row(role)])}>Add item or category</Button>
    </fieldset>
  );
  return (
    <Drawer open onClose={onClose} width={620} title={offer ? `Edit ${offer.name}` : 'New offer'} subtitle={filled ? offerText({ ...d, onBill }) : 'Choose the kind of offer first.'}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={d.name.trim().length < 2 || !filled} loading={save.isPending} onClick={() => save.mutate()}>{offer ? 'Save offer' : 'Save as draft'}</Button></>}>
      <div className="grid grid-cols-2 gap-x-4 gap-y-3.5">
        {offer?.status === 'active' && <p className="col-span-2 rounded-control bg-warning-soft px-3 py-2 text-[13px] text-warning">This offer has started. Changes apply to the next bill; saved bills stay as they are.</p>}
        <Field label="Name" className="col-span-2" error={errors.name} hint="Printed on the bill">{(f) => <Input {...f} data-autofocus value={d.name} onChange={(e) => set({ name: e.target.value })} placeholder="Weekend biscuits" />}</Field>
        <Field label="Kind of offer" className="col-span-2" hint={KINDS.find((k) => k.value === d.kind)!.about}>{(f) => <Select {...f} value={d.kind} onChange={(e) => set({ kind: e.target.value as OfferKind, rate: null })}>{KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}</Select>}</Field>
        {d.kind === 'multi_buy' && <>
          <Field label="How many" error={errors.buyQty}>{(f) => <Count {...f} value={d.buyQty} onChange={(buyQty) => set({ buyQty })} />}</Field>
          <Field label="Price for all of them" error={errors.priceMinor}>{(f) => <MoneyInput {...f} value={d.priceMinor} onChange={(priceMinor) => set({ priceMinor })} />}</Field>
        </>}
        {d.kind === 'buy_get' && <>
          <Field label="Customer buys" error={errors.buyQty}>{(f) => <Count {...f} value={d.buyQty} onChange={(buyQty) => set({ buyQty })} />}</Field>
          <Field label="And gets" error={errors.getQty}>{(f) => <Count {...f} value={d.getQty} onChange={(getQty) => set({ getQty })} />}</Field>
          <Checkbox className={free ? 'col-span-2' : 'self-end pb-2'} checked={free} onChange={(e) => set({ rate: e.target.checked ? null : 5000 })} label="Those are free" />
          {!free && <Field label="Percent off those" error={errors.rate}>{(f) => <RateInput {...f} value={d.rate ?? 0} onChange={(v) => set({ rate: v })} />}</Field>}
        </>}
        {d.kind === 'bundle' && <Field label="Price of the set" error={errors.priceMinor}>{(f) => <MoneyInput {...f} value={d.priceMinor} onChange={(priceMinor) => set({ priceMinor })} />}</Field>}
        {d.kind === 'percent' && <Field label="Percent off" error={errors.rate}>{(f) => <RateInput {...f} value={d.rate ?? 0} onChange={(v) => set({ rate: v || null })} />}</Field>}
        {d.kind === 'amount' && <Field label={onBill ? 'Amount off the bill' : 'Amount off each'} error={errors.amountMinor}>{(f) => <MoneyInput {...f} value={d.amountMinor} onChange={(amountMinor) => set({ amountMinor })} />}</Field>}
        {off && <>
          <Field label="Taken off">{(f) => <Select {...f} value={d.onBill ? 'bill' : 'items'} onChange={(e) => set({ onBill: e.target.value === 'bill' })}><option value="items">Items</option><option value="bill">The whole bill</option></Select>}</Field>
          {!onBill && <Field label="Only from this many units" optional error={errors.minQty}>{(f) => <Count {...f} value={d.minQty} onChange={(minQty) => set({ minQty })} />}</Field>}
          <Field label="At most, on one bill" optional error={errors.maxDiscountMinor}>{(f) => <MoneyInput {...f} value={d.maxDiscountMinor} onChange={(maxDiscountMinor) => set({ maxDiscountMinor })} />}</Field>
        </>}
        {!onBill && targets('buy', d.kind === 'bundle' ? 'What is in the set' : d.kind === 'buy_get' ? 'What the customer buys' : off ? 'Which items (leave empty for all)' : 'Which items count')}
        {d.kind === 'buy_get' && targets('get', 'What they get (leave empty for the same items)')}
        {errors.items && <p role="alert" className="col-span-2 text-[12.5px] text-danger">{errors.items}</p>}
        <p className="col-span-2 mt-2 border-t border-line pt-3 text-[13px] font-semibold">When and for whom</p>
        <Field label="First day" optional>{(f) => <Input {...f} type="date" value={d.startsOn} onChange={(e) => set({ startsOn: e.target.value })} />}</Field>
        <Field label="Last day" optional error={errors.endsOn}>{(f) => <Input {...f} type="date" min={d.startsOn || today()} value={d.endsOn} onChange={(e) => set({ endsOn: e.target.value })} />}</Field>
        <Field label="From" optional error={errors.fromMinute}>{(f) => <Input {...f} type="time" value={d.from} onChange={(e) => set({ from: e.target.value })} />}</Field>
        <Field label="Until" optional error={errors.toMinute}>{(f) => <Input {...f} type="time" value={d.to} onChange={(e) => set({ to: e.target.value })} />}</Field>
        <fieldset className="col-span-2"><legend className="mb-1.5 text-[13px] font-medium">Days <span className="font-normal text-ink-3">(none chosen: every day)</span></legend>
          <div className="flex flex-wrap gap-x-4 gap-y-2">{DAYS.map((x, i) => <Checkbox key={x} checked={d.days.includes(i)} onChange={(e) => set({ days: e.target.checked ? [...d.days, i] : d.days.filter((y) => y !== i) })} label={x} />)}</div>
        </fieldset>
        <Field label="Customers">{(f) => <Select {...f} value={d.customers} onChange={(e) => set({ customers: e.target.value as Offer['customers'] })}>{Object.entries(CUSTOMERS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>}</Field>
        <Field label="Only on bills from" optional>{(f) => <MoneyInput {...f} value={d.minBillMinor} onChange={(minBillMinor) => set({ minBillMinor })} />}</Field>
        {!onBill && <Field label="Times on one bill" optional hint="Empty: no limit" error={errors.maxPerBill}>{(f) => <Count {...f} value={d.maxPerBill} onChange={(maxPerBill) => set({ maxPerBill })} />}</Field>}
        <Field label="Order" hint="A higher number is given first">{(f) => <Count {...f} value={d.priority} onChange={(v) => set({ priority: Math.min(100, v ?? 0) })} />}</Field>
        {(session.branches.length > 1 || only) && (
          <fieldset className="col-span-2"><legend className="mb-1.5 text-[13px] font-medium">Branches {!only && <span className="font-normal text-ink-3">(none chosen: all {countOf(session.branches.length, 'branch', 'branches')})</span>}</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-2">{session.branches.map((b) => <Checkbox key={b.id} checked={d.branchIds.includes(b.id)} onChange={(e) => set({ branchIds: e.target.checked ? [...d.branchIds, b.id] : d.branchIds.filter((y) => y !== b.id) })} label={b.name} />)}</div>
            {errors.branchIds && <p className="mt-1 text-[12.5px] text-danger">{errors.branchIds}</p>}
          </fieldset>
        )}
        <p className="col-span-2 text-[12.5px] text-ink-3">Not given on packs, on items whose price or discount was changed by hand, on items with their own offer price, on quotations or in the online shop. Items sold together at one price must have the same GST rate.</p>
      </div>
    </Drawer>
  );
}
