import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardCheck, PackageCheck, Pencil, Plus, Printer, Trash2, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { ApiError, postOnce, tenantApi } from '../../../lib/api';
import { countOf, date, dateTime, money } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import { Badge, Button, Dialog, Drawer, EmptyState, ErrorState, Field, Input, MoneyInput, PageHeader, Pager, Panel, PartyPicker, ProductPicker, QtyInput, RateInput, SearchInput, Select, Skeleton, Table, TableSkeleton, Tabs, Td, Th, Tr, qty, toast, useDebounced, type PartyLite, type ProductLite } from '../../../ui';
import { statusTone, SerialPicker } from '../stock/common';
import { SizeQtyDialog, isDesign } from '../stock/sizes';
import { ReasonField, ReturnLines, toReturn, useReturnRules, type Back, type ReturnBill } from './ReturnLines';
import { METHOD_LABEL, type Invoice } from './shared';

type Status = 'draft' | 'confirmed' | 'part_fulfilled' | 'fulfilled' | 'closed' | 'cancelled';
export const ORDER_STATUS: Record<Status, string> = { draft: 'Draft', confirmed: 'Confirmed', part_fulfilled: 'Partly delivered', fulfilled: 'Delivered', closed: 'Closed short', cancelled: 'Cancelled' };
interface Head { id: string; number: string; date: string; status: Status; branchId: string; warehouseId: string; customerId: string; customerName: string; customerPhone?: string | null; customerRef?: string | null; promisedAt?: string | null; note?: string | null; endReason?: string | null; creditApprovedByName?: string | null; quotationId?: string | null; totalMinor: number }
interface OLine { productId: string; name: string; sku: string; unit: string; qtyMilli: number; fulfilledQtyMilli: number; returnedQtyMilli?: number; heldQtyMilli: number; freeMilli: number; unitPriceMinor: number; discountRate: number; taxRate: number; totalMinor: number; tracking: 'none' | 'batch' | 'serial' }
interface Order extends Head { subtotalMinor: number; discountMinor: number; taxMinor: number; lines: OLine[] }
interface Challan { id: string; number: string; status: string; dispatchedAt?: string | null; deliveredAt?: string | null; receivedBy?: string | null; transporter?: string | null; vehicleNo?: string | null; lrNumber?: string | null }
interface Detail { challans?: Challan[]; credit?: { owedMinor: number; onOrderMinor: number; limitMinor: number; leftMinor: number | null } | null; history?: { id: string; at: string; summary: string; actorName?: string | null }[]; order: Order; bills: { id: string; number: string; date: string; totalMinor: number; balanceMinor: number; status: string }[]; customer: (PartyLite & { balanceMinor: number; creditLimitMinor: number }) | null }
const REFRESH = ['sales-orders', 'sales-order', 'stock', 'product', 'products', 'sales', 'customers', 'customer', 'dashboard'];
const useRefresh = () => { const qc = useQueryClient(); return () => REFRESH.forEach((k) => void qc.invalidateQueries({ queryKey: [k] })); };
const left = (l: OLine) => l.qtyMilli - l.fulfilledQtyMilli;

/** Orders of dealers: agreed first, kept in stock, delivered in one or more parts. Each delivery is an ordinary bill. */
export function SalesOrdersPage() {
  const can = useCan();
  const [params, setParams] = useSearchParams();
  const openId = params.get('id');
  const [status, setStatus] = useState('open');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Order | 'new' | null>(params.get('new') === '1' ? 'new' : null);
  const branchId = useTenant((s) => s.branchId);
  const dq = useDebounced(q.trim());
  const list = useQuery({
    queryKey: ['sales-orders', status, dq, page, branchId], placeholderData: (p) => p,
    queryFn: () => tenantApi.get<{ items: (Head & { orderedMilli: number; deliveredMilli: number; keptMilli: number })[]; total: number; limit: number; counts: Partial<Record<Status, number>> }>('/sales-orders', { status: status === 'all' ? undefined : status === 'open' ? 'draft,confirmed,part_fulfilled' : status, q: dq || undefined, page, branchId: branchId ?? undefined }),
  });
  const open = (id: string | null) => setParams(id ? { id } : {}, { replace: true });
  const c = list.data?.counts ?? {};
  return (
    <>
      <PageHeader title="Sales orders" description="What dealers have ordered. Goods are kept for a confirmed order and leave with a bill, all at once or in parts."
        actions={can('wholesale.order.create') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>New order</Button>} />
      <Panel flush>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <Tabs value={status} onChange={(v) => (setStatus(v), setPage(1))} items={[{ value: 'open', label: 'Open' }, { value: 'draft', label: 'Draft', count: c.draft }, { value: 'part_fulfilled', label: 'Partly delivered', count: c.part_fulfilled }, { value: 'fulfilled', label: 'Delivered' }, { value: 'closed,cancelled', label: 'Ended' }, { value: 'all', label: 'All' }]} />
          <SearchInput className="ml-auto w-72" value={q} onChange={(v) => (setQ(v), setPage(1))} placeholder="Number, customer or their reference" />
        </div>
        {list.isLoading ? <TableSkeleton cols={6} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data?.items.length ? (
          <EmptyState icon={<ClipboardCheck className="size-6" />} title={status === 'open' ? 'No open orders' : 'Nothing here'} action={can('wholesale.order.create') && <Button variant="primary" onClick={() => setEditing('new')}>New order</Button>} />
        ) : (
          <Table>
            <thead><tr><Th>Order</Th><Th>Customer</Th><Th>Promised</Th><Th align="right">Delivered</Th><Th align="right">Value</Th><Th>Status</Th></tr></thead>
            <tbody>{list.data.items.map((o) => (
              <Tr key={o.id} onClick={() => open(o.id)}>
                <Td><button type="button" className="font-mono text-[12.5px] font-medium hover:text-brand">{o.number}</button><p className="text-2xs text-ink-3">{date(o.date)}</p></Td>
                <Td className="font-medium">{o.customerName}{o.customerRef && <p className="text-2xs font-normal text-ink-3">Their ref. {o.customerRef}</p>}</Td>
                <Td className="text-ink-2">{o.promisedAt ? date(o.promisedAt) : '—'}</Td>
                <Td align="right">{qty(o.deliveredMilli)} of {qty(o.orderedMilli)}</Td>
                <Td align="right" className="font-medium">{money(o.totalMinor)}</Td>
                <Td><Badge tone={statusTone(o.status)}>{ORDER_STATUS[o.status]}</Badge></Td>
              </Tr>
            ))}</tbody>
          </Table>
        )}
        {list.data && <Pager page={page} total={list.data.total} limit={list.data.limit} onPage={setPage} />}
      </Panel>
      {editing && <OrderEditor order={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={(id) => { setEditing(null); open(id); }} />}
      <OrderDrawer id={openId} onClose={() => open(null)} onEdit={(o) => { open(null); setEditing(o); }} />
    </>
  );
}

function OrderDrawer({ id, onClose, onEdit }: { id: string | null; onClose: () => void; onEdit: (o: Order) => void }) {
  const can = useCan();
  const refresh = useRefresh();
  const q = useQuery({ queryKey: ['sales-order', id], queryFn: () => tenantApi.get<Detail>(`/sales-orders/${id}`), enabled: Boolean(id) });
  const [delivering, setDelivering] = useState(false);
  const [ending, setEnding] = useState(false);
  const [returning, setReturning] = useState(false);
  const act = useMutation({
    mutationFn: (what: 'confirm' | 'hold') => tenantApi.post<Order>(`/sales-orders/${id}/${what}`),
    onSuccess: (o, what) => {
      const short = o.lines.filter((l) => l.heldQtyMilli < left(l)).length;
      toast.success(`${o.number} ${what === 'confirm' ? 'confirmed. ' : ''}${short ? `Stock is short for ${countOf(short, 'item')}; the rest is kept.` : 'All goods are kept for it.'}`);
      refresh();
    },
    onError: toast.error,
  });
  const o = q.data?.order;
  const live = o?.status === 'confirmed' || o?.status === 'part_fulfilled';
  const may = can('wholesale.order.create');
  const short = o?.lines.some((l) => l.heldQtyMilli < left(l));
  const back = can('wholesale.dealer.view') && can('pos.sale.refund') && o?.lines.some((l) => l.fulfilledQtyMilli > (l.returnedQtyMilli ?? 0));
  const { credit, challans, history } = q.data ?? {};
  return (
    <Drawer open={Boolean(id)} onClose={onClose} width={720} title={o?.number ?? 'Sales order'} subtitle={o ? `${o.customerName}, ${date(o.date)}` : undefined}
      footer={o && (may || back) && <>
        {may && (live || o.status === 'draft') && <Button variant="danger" className="mr-auto" onClick={() => setEnding(true)}>{o.status === 'part_fulfilled' ? 'Close the rest' : 'Cancel order'}</Button>}
        {back && <Button icon={<Undo2 className="size-4" />} onClick={() => setReturning(true)}>Goods came back</Button>}
        {may && o.status === 'draft' && <><Button icon={<Pencil className="size-4" />} onClick={() => onEdit(o)}>Change</Button><Button variant="primary" loading={act.isPending} onClick={() => act.mutate('confirm')}>Confirm and keep stock</Button></>}
        {may && live && short && <Button loading={act.isPending} onClick={() => act.mutate('hold')}>Keep new stock</Button>}
        {may && live && can('pos.sale.create') && <Button variant="primary" icon={<PackageCheck className="size-4" />} onClick={() => setDelivering(true)}>Deliver and bill</Button>}
      </>}>
      {q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !o ? <Skeleton className="h-60 w-full" /> : (
        <div className="space-y-4 text-[13px]">
          <div className="flex flex-wrap items-center gap-2"><Badge tone={statusTone(o.status)}>{ORDER_STATUS[o.status]}</Badge>{o.promisedAt && <span className="text-ink-2">Promised for {date(o.promisedAt)}</span>}{o.customerRef && <span className="text-ink-2">Their ref. {o.customerRef}</span>}</div>
          {(o.note || o.endReason) && <p className="text-ink-2">{[o.note, o.endReason].filter(Boolean).join(' · ')}</p>}
          {credit && (live || o.status === 'draft') && <p className={credit.leftMinor !== null && credit.leftMinor < o.totalMinor && o.status === 'draft' ? 'text-warning' : 'text-ink-2'}>{credit.leftMinor === null ? 'No credit limit: bills of this order must be paid at once.' : `Room for credit before this order: ${money(credit.leftMinor)} of ${money(credit.limitMinor)}. Owed ${money(credit.owedMinor)}, on other orders ${money(credit.onOrderMinor)}.`}</p>}
          {o.creditApprovedByName && <p className="text-ink-2">Over the credit limit, approved by {o.creditApprovedByName}.</p>}
          <div className="overflow-x-auto"><table className="w-full">
            <thead><tr className="text-left text-[12px] text-ink-3"><th className="py-1.5 font-medium">Item</th>{['Ordered', 'Delivered', 'Kept', 'Free', 'Rate', 'Amount'].map((h) => <th key={h} className="py-1.5 pl-3 text-right font-medium">{h}</th>)}</tr></thead>
            <tbody>{o.lines.map((l) => (
              <tr key={l.productId} className="border-t border-line tabular">
                <td className="py-2"><Link to={`/app/products/${l.productId}`} className="font-medium hover:text-brand">{l.name}</Link><span className="block font-mono text-2xs text-ink-3">{l.sku}</span></td>
                <td className="py-2 pl-3 text-right">{qty(l.qtyMilli)}</td><td className="py-2 pl-3 text-right">{qty(l.fulfilledQtyMilli)}{!!l.returnedQtyMilli && <span className="block text-2xs text-ink-3">{qty(l.returnedQtyMilli)} came back</span>}</td>
                <td className={`py-2 pl-3 text-right ${live && l.heldQtyMilli < left(l) ? 'font-medium text-warning' : ''}`}>{qty(l.heldQtyMilli)}</td><td className="py-2 pl-3 text-right text-ink-3">{qty(l.freeMilli)}</td>
                <td className="py-2 pl-3 text-right">{money(l.unitPriceMinor)}{l.discountRate ? <span className="block text-2xs text-ink-3">−{l.discountRate / 100}%</span> : null}</td><td className="py-2 pl-3 text-right font-medium">{money(l.totalMinor)}</td>
              </tr>
            ))}</tbody>
          </table></div>
          <dl className="ml-auto w-64 space-y-1">{([['Discount', o.discountMinor], ['Tax', o.taxMinor]] as const).filter(([, v]) => v).map(([k, v]) => <div key={k} className="flex justify-between text-ink-2"><dt>{k}</dt><dd className="tabular">{money(v)}</dd></div>)}<div className="flex justify-between border-t border-line pt-1 text-[15px] font-semibold"><dt>Total</dt><dd className="tabular">{money(o.totalMinor)}</dd></div></dl>
          {!!q.data!.bills.length && <section><h3 className="mb-1 font-semibold">Deliveries</h3><ul className="divide-y divide-line">{q.data!.bills.map((b) => (
            <li key={b.id} className="flex items-center gap-3 py-2"><Link to={`/app/sales/${b.id}`} className="font-mono font-medium text-brand hover:underline">{b.number}</Link><span className="text-ink-3">{date(b.date)}{b.status === 'void' ? ', void' : ''}</span><span className="ml-auto text-right tabular">{money(b.totalMinor)}{b.balanceMinor > 0 && <span className="block text-2xs text-warning">{money(b.balanceMinor)} still owed</span>}</span><Link to={`/app/print/sale/${b.id}`} aria-label={`Print ${b.number}`} className="text-ink-3 hover:text-brand"><Printer className="size-4" /></Link></li>
          ))}</ul></section>}
          {!!challans?.length && <section><h3 className="mb-1 font-semibold">On the way</h3><ul className="divide-y divide-line">{challans.map((c) => <li key={c.id} className="flex flex-wrap items-center gap-x-3 py-2"><span className="font-mono font-medium">{c.number}</span><Badge tone={c.deliveredAt ? 'positive' : 'info'}>{c.deliveredAt ? `Arrived ${date(c.deliveredAt)}` : c.dispatchedAt ? `Left ${date(c.dispatchedAt)}` : 'To be sent'}</Badge><span className="text-ink-3">{[c.transporter, c.vehicleNo, c.lrNumber && `LR ${c.lrNumber}`, c.receivedBy && `received by ${c.receivedBy}`].filter(Boolean).join(', ')}</span></li>)}</ul></section>}
          {!!history?.length && <details><summary className="cursor-pointer font-semibold">History</summary><ol className="mt-1 space-y-1">{history.map((h) => <li key={h.id} className="text-ink-2"><span className="text-ink-3">{dateTime(h.at)}{h.actorName && `, ${h.actorName}`}:</span> {h.summary}</li>)}</ol></details>}
        </div>
      )}
      {o && returning && <OrderReturnDialog o={o} onClose={() => setReturning(false)} />}
      {o && delivering && <DeliverDialog detail={q.data!} onClose={() => setDelivering(false)} />}
      {o && ending && <EndDialog o={o} onClose={() => setEnding(false)} />}
    </Drawer>
  );
}

function EndDialog({ o, onClose }: { o: Order; onClose: () => void }) {
  const refresh = useRefresh();
  const [reason, setReason] = useState('');
  const end = useMutation({ mutationFn: () => tenantApi.post<Order>(`/sales-orders/${o.id}/end`, { reason }), onSuccess: (r) => { toast.success(`${r.number} ${r.status === 'closed' ? 'closed' : 'cancelled'}. Its goods are free again.`); refresh(); onClose(); }, onError: toast.error });
  return (
    <Dialog open onClose={onClose} tone="danger" title={o.status === 'part_fulfilled' ? `Close the rest of ${o.number}?` : `Cancel ${o.number}?`} footer={<><Button onClick={onClose}>Back</Button><Button variant="danger" disabled={reason.trim().length < 3} loading={end.isPending} onClick={() => end.mutate()}>{o.status === 'part_fulfilled' ? 'Close order' : 'Cancel order'}</Button></>}>
      <p className="text-[13px]">What was kept for this order is free to sell again. Bills already made stay as they are.</p>
      <Field label="Reason" className="mt-3">{(f) => <Input {...f} data-autofocus value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
    </Dialog>
  );
}

/** Goods of the order that come back, whichever delivery they were in. The server makes the credit notes. */
function OrderReturnDialog({ o, onClose }: { o: Order; onClose: () => void }) {
  const refresh = useRefresh();
  const rules = useReturnRules();
  const [back, setBack] = useState<Back>({});
  const [reason, setReason] = useState('');
  const methods = (['store_credit', 'cash', 'upi', 'card', 'bank'] as const).filter(rules.allows);
  const [method, setMethod] = useState<string>(methods[0] ?? 'store_credit');
  const [error, setError] = useState('');
  const bill = { id: o.id, number: o.number, branchId: o.branchId, customerId: o.customerId, balanceMinor: 0, lines: o.lines.map((l) => ({ ...l, qtyMilli: l.fulfilledQtyMilli })) } as unknown as ReturnBill;
  const lines = toReturn(back);
  const wrong = lines.some((l) => l.qtyMilli > o.lines[l.index]!.fulfilledQtyMilli - (o.lines[l.index]!.returnedQtyMilli ?? 0) || (rules.inspect && !l.condition));
  const save = useMutation({
    mutationFn: () => postOnce<{ creditNotes: { number: string; totalMinor: number }[] }>(`/sales-orders/${o.id}/return`, { lines, refundMethod: method, reason }),
    onSuccess: (r) => { toast.success(`Credit note ${r.creditNotes.map((n) => n.number).join(', ')} for ${money(r.creditNotes.reduce((a, n) => a + n.totalMinor, 0))}`); refresh(); onClose(); },
    onError: (e) => setError((e as Error).message),
  });
  return (
    <Dialog open wide onClose={onClose} title={`Goods back from ${o.number}`} footer={<><Button onClick={onClose}>Back</Button><Button variant="primary" disabled={!lines.length || wrong || reason.trim().length < 3} loading={save.isPending} onClick={() => (setError(''), save.mutate())}>Take back</Button></>}>
      <p className="mb-3 text-[13px]">What is still owed on the bills goes down first. Only the rest is given back.</p>
      <ReturnLines inv={bill} back={back} onChange={setBack} each={rules.each} inspect={rules.inspect} />
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Field label="Give the rest back as">{(f) => <Select {...f} value={method} onChange={(e) => setMethod(e.target.value)}>{methods.map((m) => <option key={m} value={m}>{m === 'store_credit' ? 'Store credit' : METHOD_LABEL[m]}</option>)}</Select>}</Field>
        <ReasonField value={reason} onChange={setReason} reasons={rules.reasons} />
      </div>
      {error && <p role="alert" className="mt-3 rounded-control bg-danger-soft px-3 py-2 text-[13px] text-danger">{error}</p>}
    </Dialog>
  );
}

function DeliverDialog({ detail, onClose }: { detail: Detail; onClose: () => void }) {
  const { order: o, customer } = detail;
  const refresh = useRefresh();
  const navigate = useNavigate();
  const rows = o.lines.map((l, index) => ({ l, index })).filter(({ l }) => left(l) > 0);
  const [amounts, setAmounts] = useState<Record<number, number | null>>(() => Object.fromEntries(rows.map(({ l, index }) => [index, l.tracking === 'serial' ? 0 : Math.max(0, Math.min(left(l), l.heldQtyMilli + Math.max(0, l.freeMilli)))])));
  const [serials, setSerials] = useState<Record<number, string[]>>({});
  const [paid, setPaid] = useState<number | null>(null);
  const [method, setMethod] = useState('cash');
  const [error, setError] = useState('');
  const amountOf = (l: OLine, i: number) => (l.tracking === 'serial' ? (serials[i]?.length ?? 0) * 1000 : amounts[i] ?? 0);
  const lines = rows.map(({ l, index }) => ({ index, qtyMilli: amountOf(l, index), ...(l.tracking === 'serial' ? { serialNos: serials[index] ?? [] } : {}) })).filter((l) => l.qtyMilli > 0);
  const tooMany = rows.some(({ l, index }) => amountOf(l, index) > left(l));
  const save = useMutation({
    mutationFn: () => postOnce<{ order: Order; sale: Invoice }>(`/sales-orders/${o.id}/deliver`, { lines, payments: paid ? [{ method, amountMinor: paid }] : [] }),
    onSuccess: (r) => { toast.success(`Bill ${r.sale.number} for ${money(r.sale.totalMinor)}`); refresh(); onClose(); void navigate(`/app/sales/${r.sale.id}`); },
    onError: (e) => { setError((e as Error).message); },
  });
  return (
    <Dialog open wide onClose={onClose} title={`Deliver ${o.number}`} footer={<><Button onClick={onClose}>Back</Button><Button variant="primary" disabled={!lines.length || tooMany} loading={save.isPending} onClick={() => (setError(''), save.mutate())}>Make the bill</Button></>}>
      <p className="mb-3 text-[13px]">Enter what leaves now. The rest stays on the order. The bill uses the prices agreed on the order.</p>
      <table className="w-full text-[13px]"><thead><tr className="text-left text-[12px] text-ink-3"><th className="py-1.5 font-medium">Item</th><th className="py-1.5 text-right font-medium">Open</th><th className="py-1.5 pl-3 text-right font-medium">Can go</th><th className="w-32 py-1.5 pl-3 font-medium">Now</th></tr></thead>
        <tbody>{rows.map(({ l, index }) => (
          <tr key={index} className="border-t border-line align-top"><td className="py-2">{l.name}{l.tracking === 'serial' && <SerialPicker productId={l.productId} warehouseId={o.warehouseId} value={serials[index] ?? []} label="Units that leave" onChange={(v) => setSerials({ ...serials, [index]: v })} />}</td>
            <td className="py-2 text-right tabular">{qty(left(l))}</td><td className="py-2 pl-3 text-right tabular">{qty(l.heldQtyMilli + Math.max(0, l.freeMilli))}</td>
            <td className="py-1.5 pl-3">{l.tracking === 'serial' ? <b className="tabular">{serials[index]?.length ?? 0}</b> : <QtyInput aria-label={`Deliver ${l.name}`} value={amounts[index] ?? null} invalid={(amounts[index] ?? 0) > left(l)} onChange={(v) => setAmounts({ ...amounts, [index]: v })} />}</td></tr>
        ))}</tbody></table>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <Field label="Paid now" optional hint="The rest is added to what the customer owes">{(f) => <MoneyInput {...f} value={paid} onChange={setPaid} />}</Field>
        <Field label="Paid by">{(f) => <Select {...f} value={method} onChange={(e) => setMethod(e.target.value)}>{['cash', 'upi', 'card', 'bank'].map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}</Select>}</Field>
      </div>
      {customer && <p className="mt-2 text-[12.5px] text-ink-3">{customer.name} owes {money(customer.balanceMinor)} now. Credit limit: {customer.creditLimitMinor ? money(customer.creditLimitMinor) : 'none, so the bill must be paid'}.</p>}
      {error && <p role="alert" className="mt-3 rounded-control bg-danger-soft px-3 py-2 text-[13px] text-danger">{error}</p>}
    </Dialog>
  );
}

interface ELine { key: number; product: ProductLite | null; qtyMilli: number | null; /** Typed by hand. Empty: the price agreed with the customer. */ priceMinor: number | null; discountRate: number }
const blank = (): ELine => ({ key: Math.random(), product: null, qtyMilli: 1000, priceMinor: null, discountRate: 0 });
interface Preview { subtotalMinor: number; discountMinor: number; taxMinor: number; totalMinor: number; units: number; belowMinimum: { minimumMilli: number; list: string } | null; lines: { unitPriceMinor: number; totalMinor: number }[] }

function OrderEditor({ order, onClose, onSaved }: { order: Order | null; onClose: () => void; onSaved: (id: string) => void }) {
  const can = useCan();
  const refresh = useRefresh();
  const branch = useTenant((s) => s.branchId);
  const [customer, setCustomer] = useState<PartyLite | null>(order ? { id: order.customerId, name: order.customerName, phone: order.customerPhone ?? undefined } : null);
  const [lines, setLines] = useState<ELine[]>(() => order?.lines.map((l) => ({ key: Math.random(), qtyMilli: l.qtyMilli, priceMinor: l.unitPriceMinor, discountRate: l.discountRate, product: { id: l.productId, name: l.name, sku: l.sku, unit: l.unit, salePriceMinor: l.unitPriceMinor, taxRate: l.taxRate, priceIncludesTax: true, kind: 'standard', tracking: l.tracking } })) ?? [blank()]);
  const [d, setD] = useState({ customerRef: order?.customerRef ?? '', promisedAt: order?.promisedAt?.slice(0, 10) ?? '', note: order?.note ?? '' });
  const [design, setDesign] = useState<{ key: number; id: string } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const upd = (key: number, p: Partial<ELine>) => (setErrors({}), setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...p } : l))));
  const ready = lines.filter((l) => l.product && l.qtyMilli);
  const body = { branchId: order?.branchId ?? branch, warehouseId: order?.warehouseId, customerId: customer?.id, customerRef: d.customerRef || undefined, promisedAt: d.promisedAt || undefined, note: d.note || undefined, lines: ready.map((l) => ({ productId: l.product!.id, qtyMilli: l.qtyMilli!, unitPriceMinor: l.priceMinor ?? undefined, discountRate: l.discountRate || undefined })) };
  const now = JSON.stringify([body.branchId, body.customerId, body.lines]);
  const asked = useDebounced(now, 300);
  const preview = useQuery({ queryKey: ['sales-orders', 'preview', asked], queryFn: () => tenantApi.post<Preview>('/sales-orders/preview', body), enabled: Boolean(customer && body.branchId && ready.length) && asked === now, retry: false, gcTime: 0, placeholderData: (p) => p });
  const p = preview.data;
  const save = useMutation({
    mutationFn: () => (order ? tenantApi.put<Order>(`/sales-orders/${order.id}`, body) : postOnce<Order>('/sales-orders', body)),
    onSuccess: (o) => { toast.success(`${o.number} saved as a draft`); refresh(); onSaved(o.id); },
    onError: (e) => { if (e instanceof ApiError && e.details?.fields) setErrors(e.details.fields); toast.error(e); },
  });
  const canPrice = can('catalog.price.edit');
  return (
    <Drawer open onClose={onClose} width={860} title={order ? `Change ${order.number}` : 'New sales order'} subtitle="Nothing leaves the stock until it is delivered."
      footer={<><span className="mr-auto text-[13px] text-ink-2 tabular" aria-live="polite">{p && ready.length ? <>{qty(p.units)} pieces, <b className="text-[16px] text-ink">{money(p.totalMinor)}</b></> : ''}</span><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!customer || !ready.length || preview.isError} loading={save.isPending} onClick={() => save.mutate()}>Save order</Button></>}>
      <div className="grid gap-3.5 sm:grid-cols-3">
        <Field label="Customer" className="sm:col-span-3" error={errors.customerId}>{(f) => <PartyPicker kind="customers" id={f.id} value={customer} onChange={setCustomer} />}</Field>
        <Field label="Their order number" optional>{(f) => <Input {...f} value={d.customerRef} onChange={(e) => setD({ ...d, customerRef: e.target.value })} />}</Field>
        <Field label="Promised for" optional>{(f) => <Input {...f} type="date" value={d.promisedAt} onChange={(e) => setD({ ...d, promisedAt: e.target.value })} />}</Field>
        <Field label="Note" optional>{(f) => <Input {...f} value={d.note} onChange={(e) => setD({ ...d, note: e.target.value })} />}</Field>
      </div>
      <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[640px] text-[13px]">
        <thead><tr className="text-left text-[12px] text-ink-3"><th className="py-1.5 font-medium">Item</th><th className="w-24 py-1.5 pl-2 font-medium">Qty</th><th className="w-32 py-1.5 pl-2 font-medium">Rate</th><th className="w-20 py-1.5 pl-2 font-medium">Disc %</th><th className="w-28 py-1.5 pl-2 text-right font-medium">Amount</th><th className="w-10" /></tr></thead>
        <tbody>{lines.map((l) => {
          const n = ready.indexOf(l);
          const agreed = p && n >= 0 && asked === now ? p.lines[n] : undefined;
          const wrong = n >= 0 ? Object.entries(errors).filter(([k]) => k.startsWith(`lines.${n}.`)).map(([, v]) => v) : [];
          return (
            <tr key={l.key} className="border-t border-line align-top">
              <td className="py-1.5"><ProductPicker value={l.product} onChange={(x) => (isDesign(x) ? setDesign({ key: l.key, id: x!.id }) : upd(l.key, { product: x, priceMinor: null }))} />{wrong.map((e) => <p key={e} role="alert" className="text-[12px] text-danger">{e}</p>)}</td>
              <td className="py-1.5 pl-2"><QtyInput aria-label="Quantity" value={l.qtyMilli} onChange={(qtyMilli) => upd(l.key, { qtyMilli })} /></td>
              <td className="py-1.5 pl-2">{canPrice ? <MoneyInput aria-label="Rate" value={l.priceMinor ?? agreed?.unitPriceMinor ?? null} onChange={(v) => upd(l.key, { priceMinor: v })} /> : <span className="block pt-2 tabular">{agreed ? money(agreed.unitPriceMinor) : '—'}</span>}</td>
              <td className="py-1.5 pl-2"><RateInput aria-label="Discount percent" value={l.discountRate} onChange={(discountRate) => upd(l.key, { discountRate })} /></td>
              <td className="py-1.5 pt-3.5 pl-2 text-right font-medium tabular">{agreed ? money(agreed.totalMinor) : '—'}</td>
              <td className="py-1.5 pl-1"><Button size="sm" variant="ghost" className="mt-1" aria-label="Remove line" icon={<Trash2 className="size-3.5" />} onClick={() => setLines(lines.length > 1 ? lines.filter((x) => x !== l) : [blank()])} /></td>
            </tr>
          );
        })}</tbody>
      </table></div>
      <Button size="sm" variant="ghost" className="mt-2" icon={<Plus className="size-3.5" />} onClick={() => setLines([...lines, blank()])}>Add line</Button>
      {p?.belowMinimum && <p role="status" className="mt-3 rounded-control bg-warning-soft px-3 py-2 text-[13px] text-warning">The price list “{p.belowMinimum.list}” starts at {qty(p.belowMinimum.minimumMilli)} pieces for each order. A manager can still confirm it.</p>}
      {preview.isError && <p role="alert" className="mt-3 rounded-control bg-danger-soft px-3 py-2 text-[13px] text-danger">{(preview.error as Error).message}</p>}
      {design && <SizeQtyDialog productId={design.id} action="Add to the order" onClose={() => setDesign(null)} onDone={(picks) => {
        const have = new Set(lines.flatMap((l) => (l.key !== design.key && l.product ? [l.product.id] : [])));
        const more = new Map(picks.map((x) => [x.product.id, x.qtyMilli]));
        setLines([...lines.filter((l) => l.key !== design.key && l.product).map((l) => (more.has(l.product!.id) ? { ...l, qtyMilli: (l.qtyMilli ?? 0) + more.get(l.product!.id)! } : l)), ...picks.filter((x) => !have.has(x.product.id)).map((x) => ({ ...blank(), product: x.product, qtyMilli: x.qtyMilli }))]);
        setDesign(null);
      }} />}
    </Drawer>
  );
}
