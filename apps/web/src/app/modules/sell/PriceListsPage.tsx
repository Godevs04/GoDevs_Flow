import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Tags, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { ApiError, tenantApi } from '../../../lib/api';
import { countOf, date, money } from '../../../lib/format';
import { useCan } from '../../../lib/session';
import { Badge, Button, Dialog, Drawer, EmptyState, ErrorState, Field, Input, MoneyInput, PageHeader, Panel, ProductPicker, QtyInput, Skeleton, Table, TableSkeleton, Td, Th, Tr, toast, type ProductLite } from '../../../ui';
import { today } from './shared';

export interface PriceList { id: string; name: string; note?: string | null; startsAt?: string | null; endsAt?: string | null; minOrderQtyMilli?: number | null; itemCount: number; customerCount: number }
interface Full extends PriceList { items: { productId: string; minQtyMilli: number; priceMinor: number; product: { name: string; sku: string; salePriceMinor: number; unit?: string } }[] }
export const usePriceLists = (enabled = true) => useQuery({ queryKey: ['price-lists'], queryFn: () => tenantApi.get<{ items: PriceList[] }>('/price-lists'), enabled, staleTime: 60_000 });

export function PriceListsPage() {
  const can = useCan();
  const [open, setOpen] = useState<string | 'new' | null>(null);
  const list = usePriceLists();
  const manage = can('wholesale.pricelist.manage');
  const state = (l: PriceList) => { const d = today(); return l.endsAt && l.endsAt.slice(0, 10) < d ? <Badge>Over</Badge> : l.startsAt && l.startsAt.slice(0, 10) > d ? <Badge tone="info">From {date(l.startsAt)}</Badge> : <Badge tone="positive">In use</Badge>; };
  return (
    <>
      <PageHeader title="Price lists" description="Prices agreed with dealers. Choose the list on the customer; the counter and sales orders then use it by themselves."
        actions={manage && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setOpen('new')}>New price list</Button>} />
      <Panel flush>
        {list.isLoading ? <TableSkeleton cols={4} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data?.items.length ? <EmptyState icon={<Tags className="size-6" />} title="No price lists yet" body="Without a list a customer pays the retail or the wholesale price of the item." /> : (
          <Table><thead><tr><Th>Name</Th><Th align="right">Prices</Th><Th align="right">Customers</Th><Th>Smallest order</Th><Th>Status</Th></tr></thead>
            <tbody>{list.data.items.map((l) => <Tr key={l.id} onClick={() => setOpen(l.id)}><Td><button type="button" className="font-medium hover:text-brand">{l.name}</button>{l.note && <p className="text-2xs text-ink-3">{l.note}</p>}</Td><Td align="right">{l.itemCount}</Td><Td align="right">{l.customerCount}</Td><Td className="text-ink-2">{l.minOrderQtyMilli ? `${l.minOrderQtyMilli / 1000} pieces` : '—'}</Td><Td>{state(l)}</Td></Tr>)}</tbody></Table>
        )}
      </Panel>
      {open && <ListDrawer id={open === 'new' ? null : open} manage={manage} onClose={() => setOpen(null)} />}
    </>
  );
}

function ListDrawer({ id, manage, onClose }: { id: string | null; manage: boolean; onClose: () => void }) {
  const q = useQuery({ queryKey: ['price-lists', id], queryFn: () => tenantApi.get<Full>(`/price-lists/${id}`), enabled: Boolean(id), gcTime: 0, refetchOnWindowFocus: false });
  if (id && !q.data) return <Drawer open onClose={onClose} title="Price list">{q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : <Skeleton className="h-60 w-full" />}</Drawer>;
  return <ListForm list={q.data ?? null} manage={manage} onClose={onClose} />;
}

interface Row { key: number; product: Pick<ProductLite, 'id' | 'name' | 'sku' | 'salePriceMinor'> | null; minQtyMilli: number | null; priceMinor: number | null }
const blank = (): Row => ({ key: Math.random(), product: null, minQtyMilli: null, priceMinor: null });
function ListForm({ list, manage, onClose }: { list: Full | null; manage: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [d, setD] = useState({ name: list?.name ?? '', note: list?.note ?? '', startsAt: list?.startsAt?.slice(0, 10) ?? '', endsAt: list?.endsAt?.slice(0, 10) ?? '', min: list?.minOrderQtyMilli ?? null as number | null });
  const [rows, setRows] = useState<Row[]>(() => (list ? list.items.map((i) => ({ key: Math.random(), product: { id: i.productId, ...i.product }, minQtyMilli: i.minQtyMilli || null, priceMinor: i.priceMinor })) : [blank()]));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [removing, setRemoving] = useState(false);
  const ready = rows.filter((r) => r.product && r.priceMinor !== null);
  const done = (text: string) => { toast.success(text); ['price-lists', 'pos-quote', 'customers', 'customer'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] })); onClose(); };
  const save = useMutation({
    mutationFn: () => {
      const body = { name: d.name, note: d.note || undefined, startsAt: d.startsAt || undefined, endsAt: d.endsAt || undefined, minOrderQtyMilli: d.min, items: ready.map((r) => ({ productId: r.product!.id, minQtyMilli: r.minQtyMilli ?? 0, priceMinor: r.priceMinor! })) };
      return list ? tenantApi.put(`/price-lists/${list.id}`, body) : tenantApi.post('/price-lists', body);
    },
    onSuccess: () => done('Price list saved'),
    onError: (e) => { if (e instanceof ApiError && e.details?.fields) setErrors(e.details.fields); toast.error(e); },
  });
  const remove = useMutation({ mutationFn: () => tenantApi.del(`/price-lists/${list!.id}`), onSuccess: () => done('Price list removed'), onError: (e) => (toast.error(e), setRemoving(false)) });
  const upd = (key: number, p: Partial<Row>) => (setErrors({}), setRows((x) => x.map((r) => (r.key === key ? { ...r, ...p } : r))));
  return (
    <Drawer open onClose={onClose} width={760} title={list ? list.name : 'New price list'} subtitle={list ? `${countOf(list.items.length, 'price')} in this list` : 'A price on a design counts for all its sizes and colours.'}
      footer={manage && <>{list && <Button variant="danger" className="mr-auto" onClick={() => setRemoving(true)}>Remove</Button>}<Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={d.name.trim().length < 2} loading={save.isPending} onClick={() => save.mutate()}>Save price list</Button></>}>
      <fieldset disabled={!manage}>
        <div className="grid gap-3.5 sm:grid-cols-3">
          <Field label="Name" error={errors.name} className="sm:col-span-2">{(f) => <Input {...f} value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder="Dealers, North zone" />}</Field>
          <Field label="Smallest order" optional hint="Pieces in one order">{(f) => <QtyInput {...f} value={d.min} onChange={(min) => setD({ ...d, min })} />}</Field>
          <Field label="From" optional>{(f) => <Input {...f} type="date" value={d.startsAt} onChange={(e) => setD({ ...d, startsAt: e.target.value })} />}</Field>
          <Field label="Until" optional error={errors.endsAt}>{(f) => <Input {...f} type="date" value={d.endsAt} onChange={(e) => setD({ ...d, endsAt: e.target.value })} />}</Field>
          <Field label="Note" optional>{(f) => <Input {...f} value={d.note} onChange={(e) => setD({ ...d, note: e.target.value })} />}</Field>
        </div>
        <table className="mt-4 w-full text-[13px]">
          <thead><tr className="text-left text-[12px] text-ink-3"><th className="py-1.5 font-medium">Item or design</th><th className="w-28 py-1.5 pl-2 font-medium">From quantity</th><th className="w-32 py-1.5 pl-2 font-medium">Price</th><th className="w-24 py-1.5 pl-2 text-right font-medium">Usual price</th><th className="w-10" /></tr></thead>
          <tbody>{rows.map((r) => {
            const n = ready.indexOf(r);
            const wrong = n >= 0 ? errors[`items.${n}.priceMinor`] ?? errors[`items.${n}.productId`] : undefined;
            return (
              <tr key={r.key} className="border-t border-line align-top">
                <td className="py-1.5">{list && r.product ? <span className="block py-2 font-medium">{r.product.name}<span className="block font-mono text-2xs font-normal text-ink-3">{r.product.sku}</span></span> : <ProductPicker value={r.product as ProductLite | null} onChange={(product) => upd(r.key, { product })} />}{wrong && <p role="alert" className="text-[12px] text-danger">{wrong}</p>}</td>
                <td className="py-1.5 pl-2"><QtyInput aria-label="From quantity" value={r.minQtyMilli} onChange={(minQtyMilli) => upd(r.key, { minQtyMilli })} /></td>
                <td className="py-1.5 pl-2"><MoneyInput aria-label="Price" value={r.priceMinor} onChange={(priceMinor) => upd(r.key, { priceMinor })} /></td>
                <td className="py-3 pl-2 text-right text-ink-3 tabular">{r.product ? money(r.product.salePriceMinor) : ''}</td>
                <td className="py-1.5 pl-1">{manage && <Button size="sm" variant="ghost" className="mt-1" aria-label="Remove price" icon={<Trash2 className="size-3.5" />} onClick={() => setRows(rows.filter((x) => x !== r))} />}</td>
              </tr>
            );
          })}</tbody>
        </table>
        {errors.items && <p role="alert" className="mt-1 text-[12.5px] text-danger">{errors.items}</p>}
        {manage && <Button size="sm" variant="ghost" className="mt-2" icon={<Plus className="size-3.5" />} onClick={() => setRows([...rows, blank()])}>Add price</Button>}
      </fieldset>
      <Dialog open={removing} onClose={() => setRemoving(false)} tone="danger" title={`Remove ${list?.name}?`} footer={<><Button onClick={() => setRemoving(false)}>Keep it</Button><Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate()}>Remove</Button></>}>Bills and orders already made keep their prices.</Dialog>
    </Drawer>
  );
}
