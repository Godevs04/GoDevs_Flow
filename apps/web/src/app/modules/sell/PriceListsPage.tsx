import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Tags, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { ApiError, tenantApi } from '../../../lib/api';
import { countOf, date, dateTime, indiaDay, money } from '../../../lib/format';
import { useCan } from '../../../lib/session';
import { Badge, Button, Dialog, Drawer, EmptyState, ErrorState, Field, Input, MoneyInput, PageHeader, Panel, PartyPicker, ProductPicker, QtyInput, RateInput, Select, Skeleton, Table, TableSkeleton, Td, Th, Tr, pct, toast, type ProductLite } from '../../../ui';
import { Chosen, useDealerClasses } from './DealersPage';
import { today } from './shared';

/** The server keeps the start of the day in India, which is the evening before in the time it sends. */
const dayOf = (v?: string | null) => (v ? indiaDay(new Date(v)) : '');

interface Named { id: string; name: string }
export interface PriceList { id: string; name: string; note?: string | null; startsAt?: string | null; endsAt?: string | null; minOrderQtyMilli?: number | null; priority: number; version: number; itemCount: number; ruleCount: number; customerCount: number; assignedCount: number; /** Changes that wait for approval. */ waiting: number }
interface Full extends PriceList {
  items: { productId: string; minQtyMilli: number; priceMinor: number; product: { name: string; sku: string; salePriceMinor: number; unit?: string } }[];
  rules: { categoryId: string | null; minQtyMilli: number; discountRate: number }[]; classes: Named[]; assigned: Named[]; customers: Named[];
}
export const usePriceLists = (enabled = true) => useQuery({ queryKey: ['price-lists'], queryFn: () => tenantApi.get<{ items: PriceList[] }>('/price-lists'), enabled, staleTime: 60_000 });
const RELATED = ['price-lists', 'dealer-classes', 'dealer', 'pos-quote', 'customers', 'customer'];

/** One price per item for every plan with price lists. Dates, quantities, discounts by category, classes and versions belong to advanced wholesale. */
export function PriceListsPage() {
  const can = useCan();
  const [params, setParams] = useSearchParams();
  const [adding, setAdding] = useState(false);
  const open = adding ? 'new' : params.get('list');
  const setOpen = (id: string | null) => { setAdding(id === 'new'); setParams(id && id !== 'new' ? { list: id } : {}, { replace: true }); };
  const list = usePriceLists();
  const manage = can('wholesale.pricelist.manage');
  const advanced = can('wholesale.dealer.view');
  const state = (l: PriceList) => { const d = today(); return l.endsAt && dayOf(l.endsAt) < d ? <Badge>Over</Badge> : l.startsAt && dayOf(l.startsAt) > d ? <Badge tone="info">From {date(l.startsAt)}</Badge> : l.version === 0 ? <Badge>Not yet in use</Badge> : <Badge tone="positive">In use</Badge>; };
  return (
    <>
      <PageHeader title="Price lists" description="Prices agreed with dealers. Choose the list on the customer; the counter and sales orders then use it by themselves."
        actions={manage && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setOpen('new')}>New price list</Button>} />
      <Panel flush>
        {list.isLoading ? <TableSkeleton cols={4} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data?.items.length ? <EmptyState icon={<Tags className="size-6" />} title="No price lists yet" body="Without a list a customer pays the retail or the wholesale price of the item." /> : (
          <Table><thead><tr><Th>Name</Th><Th align="right">Prices</Th><Th align="right">Customers</Th>{advanced && <><Th align="right">Priority</Th><Th>Smallest order</Th></>}<Th>Status</Th></tr></thead>
            <tbody>{list.data.items.map((l) => <Tr key={l.id} onClick={() => setOpen(l.id)}><Td><button type="button" className="font-medium hover:text-brand">{l.name}</button>{l.note && <p className="text-2xs text-ink-3">{l.note}</p>}</Td><Td align="right">{l.itemCount}{!!l.ruleCount && <span className="block text-2xs text-ink-3">{countOf(l.ruleCount, 'discount')}</span>}</Td><Td align="right">{l.customerCount}{!!l.assignedCount && <span className="block text-2xs text-ink-3">+ {l.assignedCount} by class or name</span>}</Td>{advanced && <><Td align="right">{l.priority}</Td><Td className="text-ink-2">{l.minOrderQtyMilli ? `${l.minOrderQtyMilli / 1000} pieces` : '—'}</Td></>}<Td><span className="flex flex-wrap gap-1.5">{state(l)}{l.waiting > 0 && <Badge tone="warning">Waits for approval</Badge>}</span></Td></Tr>)}</tbody></Table>
        )}
      </Panel>
      {open && <ListDrawer key={open} id={open === 'new' ? null : open} manage={manage} advanced={advanced} onClose={() => setOpen(null)} />}
    </>
  );
}

function ListDrawer({ id, manage, advanced, onClose }: { id: string | null; manage: boolean; advanced: boolean; onClose: () => void }) {
  const q = useQuery({ queryKey: ['price-lists', id], queryFn: () => tenantApi.get<Full>(`/price-lists/${id}`), enabled: Boolean(id), gcTime: 0, refetchOnWindowFocus: false });
  if (id && !q.data) return <Drawer open onClose={onClose} title="Price list">{q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : <Skeleton className="h-60 w-full" />}</Drawer>;
  return <ListForm key={q.data?.version} list={q.data ?? null} manage={manage} advanced={advanced} onClose={onClose} />;
}

interface Row { key: number; product: Pick<ProductLite, 'id' | 'name' | 'sku' | 'salePriceMinor'> | null; minQtyMilli: number | null; priceMinor: number | null }
interface Rule { key: number; categoryId: string | null; minQtyMilli: number | null; discountRate: number }
const blank = (): Row => ({ key: Math.random(), product: null, minQtyMilli: null, priceMinor: null });
function ListForm({ list, manage, advanced, onClose }: { list: Full | null; manage: boolean; advanced: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [d, setD] = useState({ name: list?.name ?? '', note: list?.note ?? '', startsAt: dayOf(list?.startsAt), endsAt: dayOf(list?.endsAt), min: list?.minOrderQtyMilli ?? null as number | null, priority: String(list?.priority ?? 0) });
  const [rows, setRows] = useState<Row[]>(() => (list ? list.items.filter((i) => advanced || !i.minQtyMilli).map((i) => ({ key: Math.random(), product: { id: i.productId, ...i.product }, minQtyMilli: i.minQtyMilli || null, priceMinor: i.priceMinor })) : [blank()]));
  const [rules, setRules] = useState<Rule[]>(() => (list?.rules ?? []).map((r) => ({ ...r, key: Math.random(), minQtyMilli: r.minQtyMilli || null })));
  const [classes, setClasses] = useState<Named[]>(list?.classes ?? []);
  const [assigned, setAssigned] = useState<Named[]>(list?.assigned ?? []);
  const known = useDealerClasses(advanced);
  const cats = useQuery({ queryKey: ['categories'], queryFn: () => tenantApi.get<{ items: Named[] }>('/categories'), enabled: advanced });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [removing, setRemoving] = useState(false);
  const [history, setHistory] = useState(false);
  const ready = rows.filter((r) => r.product && r.priceMinor !== null);
  const unused = advanced ? 0 : (list?.items.filter((i) => i.minQtyMilli).length ?? 0) + (list?.rules.length ?? 0);
  const done = (text: string) => { toast.success(text); RELATED.forEach((k) => void qc.invalidateQueries({ queryKey: [k] })); onClose(); };
  const save = useMutation({
    mutationFn: () => {
      const items = ready.map((r) => ({ productId: r.product!.id, minQtyMilli: (advanced && r.minQtyMilli) || 0, priceMinor: r.priceMinor! }));
      const body = { name: d.name, note: d.note || undefined, items, ...(advanced ? { startsAt: d.startsAt || undefined, endsAt: d.endsAt || undefined, minOrderQtyMilli: d.min, priority: Math.trunc(Number(d.priority) || 0), rules: rules.map((r) => ({ categoryId: r.categoryId, minQtyMilli: r.minQtyMilli ?? 0, discountRate: r.discountRate })), classIds: classes.map((c) => c.id), customerIds: assigned.map((c) => c.id) } : {}) };
      return list ? tenantApi.put<{ waiting: boolean }>(`/price-lists/${list.id}`, body) : tenantApi.post<{ waiting: boolean }>('/price-lists', body);
    },
    onSuccess: (r) => done(r.waiting ? 'Sent for approval. Until then nothing changes.' : 'Price list saved'),
    onError: (e) => { if (e instanceof ApiError && e.details?.fields) setErrors(e.details.fields); toast.error(e); },
  });
  const remove = useMutation({ mutationFn: () => tenantApi.del(`/price-lists/${list!.id}`), onSuccess: () => done('Price list removed'), onError: (e) => (toast.error(e), setRemoving(false)) });
  const upd = (key: number, p: Partial<Row>) => (setErrors({}), setRows((x) => x.map((r) => (r.key === key ? { ...r, ...p } : r))));
  const updRule = (key: number, p: Partial<Rule>) => (setErrors({}), setRules((x) => x.map((r) => (r.key === key ? { ...r, ...p } : r))));
  const th = 'py-1.5 pl-2 font-medium';
  return (
    <Drawer open onClose={onClose} width={advanced ? 820 : 720} title={list ? list.name : 'New price list'} subtitle={list ? `${countOf(list.items.length, 'price')} in this list` : 'A price on a design counts for all its sizes and colours.'}
      footer={<>{manage && list && <Button variant="danger" className="mr-auto" onClick={() => setRemoving(true)}>Remove</Button>}{advanced && list && <Button onClick={() => setHistory(true)}>Versions{list.version > 1 ? ` (${list.version})` : ''}</Button>}{manage && <><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={d.name.trim().length < 2} loading={save.isPending} onClick={() => save.mutate()}>Save price list</Button></>}</>}>
      <fieldset disabled={!manage} className="space-y-6">
        <div className="grid gap-3.5 sm:grid-cols-3">
          <Field label="Name" error={errors.name} className="sm:col-span-2">{(f) => <Input {...f} value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder="Dealers, North zone" />}</Field>
          <Field label="Note" optional>{(f) => <Input {...f} value={d.note} onChange={(e) => setD({ ...d, note: e.target.value })} />}</Field>
          {advanced && <>
            <Field label="From" optional>{(f) => <Input {...f} type="date" value={d.startsAt} onChange={(e) => setD({ ...d, startsAt: e.target.value })} />}</Field>
            <Field label="Until" optional error={errors.endsAt}>{(f) => <Input {...f} type="date" value={d.endsAt} onChange={(e) => setD({ ...d, endsAt: e.target.value })} />}</Field>
            <Field label="Smallest order" optional hint="Pieces in one order">{(f) => <QtyInput {...f} value={d.min} onChange={(min) => setD({ ...d, min })} />}</Field>
            <Field label="Priority" hint="With several lists for a dealer, the higher number counts first." className="sm:col-span-3" error={errors.priority}>{(f) => <Input {...f} type="number" min={-1000} max={1000} className="w-32" value={d.priority} onChange={(e) => setD({ ...d, priority: e.target.value })} />}</Field>
          </>}
        </div>
        <section>
          <table className="w-full text-[13px]">
            <thead><tr className="text-left text-[12px] text-ink-3"><th className="py-1.5 font-medium">Item or design</th>{advanced && <th className={`w-28 ${th}`}>From quantity</th>}<th className={`w-32 ${th}`}>Price</th><th className={`w-24 text-right ${th}`}>Usual price</th><th className="w-10" /></tr></thead>
            <tbody>{rows.map((r) => {
              const n = ready.indexOf(r);
              const wrong = n >= 0 ? errors[`items.${n}.priceMinor`] ?? errors[`items.${n}.productId`] : undefined;
              return (
                <tr key={r.key} className="border-t border-line align-top">
                  <td className="py-1.5">{list && r.product ? <span className="block py-2 font-medium">{r.product.name}<span className="block font-mono text-2xs font-normal text-ink-3">{r.product.sku}</span></span> : <ProductPicker value={r.product as ProductLite | null} onChange={(product) => upd(r.key, { product })} />}{wrong && <p role="alert" className="text-[12px] text-danger">{wrong}</p>}</td>
                  {advanced && <td className="py-1.5 pl-2"><QtyInput aria-label="From quantity" value={r.minQtyMilli} onChange={(minQtyMilli) => upd(r.key, { minQtyMilli })} /></td>}
                  <td className="py-1.5 pl-2"><MoneyInput aria-label="Price" value={r.priceMinor} onChange={(priceMinor) => upd(r.key, { priceMinor })} /></td>
                  <td className="py-3 pl-2 text-right text-ink-3 tabular">{r.product ? money(r.product.salePriceMinor) : ''}</td>
                  <td className="py-1.5 pl-1">{manage && <Button size="sm" variant="ghost" className="mt-1" aria-label="Remove price" icon={<Trash2 className="size-3.5" />} onClick={() => setRows(rows.filter((x) => x !== r))} />}</td>
                </tr>
              );
            })}</tbody>
          </table>
          {errors.items && <p role="alert" className="mt-1 text-[12.5px] text-danger">{errors.items}</p>}
          {unused > 0 && <p className="mt-2 text-[12.5px] text-ink-3">This list also has {countOf(unused, 'rule')} by quantity or category. Your plan does not use them; they stay stored.</p>}
          {manage && <Button size="sm" variant="ghost" className="mt-2" icon={<Plus className="size-3.5" />} onClick={() => setRows([...rows, blank()])}>Add price</Button>}
        </section>
        {advanced && <section>
          <h3 className="text-[14px] font-semibold">Discounts by category</h3>
          <p className="text-[13px] text-ink-3">For items without a price above. The discount comes off the usual price.</p>
          {rules.map((r) => (
            <div key={r.key} className="mt-2 grid grid-cols-[1fr_7rem_6rem_2.5rem] items-center gap-2">
              <Select aria-label="Category" value={r.categoryId ?? ''} onChange={(e) => updRule(r.key, { categoryId: e.target.value || null })}><option value="">All items</option>{cats.data?.items.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
              <QtyInput aria-label="Discount from quantity" value={r.minQtyMilli} onChange={(minQtyMilli) => updRule(r.key, { minQtyMilli })} />
              <RateInput value={r.discountRate} onChange={(discountRate) => updRule(r.key, { discountRate })} />
              {manage && <Button size="sm" variant="ghost" aria-label="Remove discount" icon={<Trash2 className="size-3.5" />} onClick={() => setRules(rules.filter((x) => x !== r))} />}
            </div>
          ))}
          {errors.rules && <p role="alert" className="mt-1 text-[12.5px] text-danger">{errors.rules}</p>}
          {manage && <Button size="sm" variant="ghost" className="mt-2" icon={<Plus className="size-3.5" />} onClick={() => setRules([...rules, { key: Math.random(), categoryId: null, minQtyMilli: null, discountRate: 0 }])}>Add discount</Button>}
        </section>}
        {advanced && <section className="space-y-3">
          <div><h3 className="text-[14px] font-semibold">Who it is for</h3><p className="text-[13px] text-ink-3">{list?.customers.length ? `Chosen on ${countOf(list.customers.length, 'customer')}: ${list.customers.slice(0, 5).map((c) => c.name).join(', ')}${list.customers.length > 5 ? '…' : ''}. ` : ''}Give it to whole classes or to single dealers here.</p></div>
          <Chosen items={classes} disabled={!manage} onRemove={(id) => setClasses(classes.filter((c) => c.id !== id))} />
          <Chosen items={assigned} disabled={!manage} onRemove={(id) => setAssigned(assigned.filter((c) => c.id !== id))} />
          {manage && <div className="grid gap-3 sm:grid-cols-2">
            <Select aria-label="Add a class" value="" onChange={(e) => { const c = known.data?.items.find((x) => x.id === e.target.value); if (c) setClasses([...classes, { id: c.id, name: c.name }]); }}><option value="">Add a class…</option>{known.data?.items.filter((c) => !classes.some((x) => x.id === c.id)).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
            <PartyPicker kind="customers" value={null} placeholder="Add a dealer…" onChange={(p) => p && !assigned.some((x) => x.id === p.id) && setAssigned([...assigned, { id: p.id, name: p.name }])} />
          </div>}
        </section>}
      </fieldset>
      {history && list && <Versions list={list} manage={manage} onClose={() => setHistory(false)} />}
      <Dialog open={removing} onClose={() => setRemoving(false)} tone="danger" title={`Remove ${list?.name}?`} footer={<><Button onClick={() => setRemoving(false)}>Keep it</Button><Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate()}>Remove</Button></>}>Bills and orders already made keep their prices.</Dialog>
    </Drawer>
  );
}

interface Version { id: string; version: number; status: 'pending' | 'active' | 'rejected' | 'replaced'; createdAt: string; createdByName?: string | null; decidedByName?: string | null; decisionNote?: string | null; note?: string | null; content: { items: { productId: string; name: string; minQtyMilli: number; priceMinor: number }[]; rules?: { minQtyMilli: number; discountRate: number }[] } }
const VERSION = { pending: ['Waits for approval', 'warning'], active: ['In use', 'positive'], rejected: ['Turned down', 'danger'], replaced: ['Earlier', 'neutral'] } as const;
/** What the list was, who changed it, and changes that wait. Prices are compared with the list as it is now. */
function Versions({ list, manage, onClose }: { list: Full; manage: boolean; onClose: () => void }) {
  const approve = useCan()('wholesale.pricelist.approve');
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['price-lists', list.id, 'versions'], queryFn: () => tenantApi.get<{ items: Version[] }>(`/price-lists/${list.id}/versions`) });
  const [open, setOpen] = useState<number | null>(null);
  const [no, setNo] = useState<{ version: number; note: string } | null>(null);
  const act = useMutation({
    mutationFn: ({ version, what, note }: { version: number; what: 'approve' | 'reject' | 'restore'; note?: string }) => tenantApi.post<{ waiting?: boolean }>(`/price-lists/${list.id}/versions/${version}/${what}`, note ? { note } : {}),
    onSuccess: (r, v) => { toast.success(v.what === 'approve' ? 'Approved and in use' : v.what === 'reject' ? 'Turned down' : r.waiting ? 'Sent for approval' : `Version ${v.version} is in use again`); setNo(null); RELATED.forEach((k) => void qc.invalidateQueries({ queryKey: [k] })); if (v.what === 'restore') onClose(); },
    onError: toast.error,
  });
  const now = new Map(list.items.map((i) => [`${i.productId}:${i.minQtyMilli}`, i.priceMinor]));
  return (
    <Dialog open wide onClose={onClose} title={`Versions of ${list.name}`} footer={<Button onClick={onClose}>Close</Button>}>
      {q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data ? <Skeleton className="h-40" /> : !q.data.items.length ? <p className="text-[13px] text-ink-3">The next change will be kept here.</p> : (
        <ul className="divide-y divide-line text-[13px]">{q.data.items.map((v) => {
          const then = new Set(v.content.items.map((i) => `${i.productId}:${i.minQtyMilli}`));
          const differs = v.content.items.filter((i) => now.get(`${i.productId}:${i.minQtyMilli}`) !== i.priceMinor);
          const gone = list.items.filter((i) => !then.has(`${i.productId}:${i.minQtyMilli}`));
          return (
            <li key={v.id} className="py-3">
              <div className="flex flex-wrap items-center gap-2"><b>Version {v.version}</b><Badge tone={VERSION[v.status][1]}>{VERSION[v.status][0]}</Badge><span className="text-ink-3">{dateTime(v.createdAt)}{v.createdByName && `, ${v.createdByName}`}</span>
                <span className="ml-auto flex gap-2">
                  {v.status !== 'active' && <Button size="sm" variant="ghost" aria-expanded={open === v.version} onClick={() => setOpen(open === v.version ? null : v.version)}>Compare</Button>}
                  {v.status === 'pending' && approve && <><Button size="sm" onClick={() => setNo({ version: v.version, note: '' })}>Turn down</Button><Button size="sm" variant="primary" loading={act.isPending} onClick={() => act.mutate({ version: v.version, what: 'approve' })}>Approve</Button></>}
                  {v.status === 'replaced' && manage && <Button size="sm" loading={act.isPending} onClick={() => act.mutate({ version: v.version, what: 'restore' })}>Use again</Button>}
                </span></div>
              {(v.note || v.decisionNote || v.decidedByName) && <p className="mt-0.5 text-ink-2">{[v.note, v.decidedByName && `Decided by ${v.decidedByName}`, v.decisionNote].filter(Boolean).join('. ')}</p>}
              {open === v.version && <ul className="mt-2 rounded-control bg-sunken/60 p-3">{differs.map((i, n) => { const from = now.get(`${i.productId}:${i.minQtyMilli}`); return <li key={n} className="flex justify-between gap-3 py-0.5"><span>{i.name}{i.minQtyMilli ? `, from ${i.minQtyMilli / 1000}` : ''}</span><span className="tabular"><span className="text-ink-3">{from === undefined ? 'not in the list' : money(from)} now, </span>{money(i.priceMinor)} here</span></li>; })}
                {gone.map((i) => <li key={`${i.productId}:${i.minQtyMilli}`} className="flex justify-between gap-3 py-0.5"><span>{i.product.name}{i.minQtyMilli ? `, from ${i.minQtyMilli / 1000}` : ''}</span><span className="text-ink-3">not in this version</span></li>)}
                {!!v.content.rules?.length && <li className="py-0.5 text-ink-3">Category discounts here: {v.content.rules.map((r) => pct(r.discountRate)).join(', ')}</li>}
                {!differs.length && !gone.length && <li className="text-ink-3">The same item prices as now.</li>}</ul>}
              {no?.version === v.version && <div className="mt-2 flex items-end gap-2"><Field label="Why?" className="flex-1">{(f) => <Input {...f} data-autofocus value={no.note} onChange={(e) => setNo({ ...no, note: e.target.value })} />}</Field><Button variant="danger" disabled={no.note.trim().length < 3} loading={act.isPending} onClick={() => act.mutate({ version: v.version, what: 'reject', note: no.note.trim() })}>Turn down</Button></div>}
            </li>
          );
        })}</ul>
      )}
    </Dialog>
  );
}
