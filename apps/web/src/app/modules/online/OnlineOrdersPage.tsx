import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import { Banknote, Box, CheckCircle2, ExternalLink, MapPin, PackageCheck, Phone, ShoppingBag, Truck, Undo2, XCircle } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { tenantApi } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { date, dateTime, money, relative } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import { Badge, Button, Dialog, Drawer, EmptyState, ErrorState, Field, Input, PageHeader, Panel, SearchInput, Select, Skeleton, Table, TableSkeleton, Tabs, Td, Th, toast, useDebounced } from '../../../ui';
import { newKey } from '../restaurant/payments';
import { Attachments } from '../documents/Attachments';
import { COURIERS, PAYMENT, STATUS, type OnlineOrder, type OrderStatus } from './shared';

const BOARD: { id: OrderStatus; hint: string; tone: string }[] = [
  { id: 'new', hint: 'Stock is held from checkout; check and confirm', tone: 'from-sky-400/15' },
  { id: 'confirmed', hint: 'Stock reserved; pick and pack', tone: 'from-violet-400/15' },
  { id: 'packed', hint: 'Ready for the courier; shipping issues the invoice', tone: 'from-indigo-400/15' },
  { id: 'shipped', hint: 'With the courier', tone: 'from-teal-400/15' },
];
const CLOSED = 'delivered,cancelled,rto,returned';

type Counts = Record<string, { n: number; valueMinor: number }>;

export function OnlineOrdersPage() {
  const branchId = useTenant((s) => s.branchId);
  const [params, setParams] = useSearchParams();
  const [view, setView] = useState<'board' | 'closed'>('board');
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const openId = params.get('order');
  const setOpen = (id: string | null) => setParams((p) => { if (id) p.set('order', id); else p.delete('order'); return p; }, { replace: true });
  const list = useQuery({
    queryKey: ['online-orders', view, dq, branchId],
    queryFn: () => tenantApi.get<{ items: OnlineOrder[]; total: number; counts: Counts }>('/online-orders', { status: view === 'board' ? 'new,confirmed,packed,shipped' : CLOSED, q: dq, limit: 300 }),
    refetchInterval: 60_000,
  });
  const counts = list.data?.counts ?? {};
  const items = list.data?.items ?? [];
  const pendingPay = items.filter((o) => o.paymentStatus === 'pending').length;

  return (
    <>
      <PageHeader title="Online orders" description="Storefront orders from confirmation to doorstep. Confirming reserves stock; shipping issues the GST invoice."
        meta={<>
          {BOARD.map((b) => <Badge key={b.id} tone={STATUS[b.id].tone}>{STATUS[b.id].label} {counts[b.id]?.n ?? 0}</Badge>)}
          {!!counts.delivered?.n && <span className="text-[12.5px] text-ink-3">Delivered so far: <b className="text-ink tabular">{counts.delivered.n}</b> orders · <b className="text-ink tabular">{money(counts.delivered.valueMinor)}</b></span>}
        </>} />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Tabs value={view} onChange={setView} items={[{ value: 'board', label: 'In progress', count: BOARD.reduce((a, b) => a + (counts[b.id]?.n ?? 0), 0) }, { value: 'closed', label: 'Delivered & closed', count: CLOSED.split(',').reduce((a, s) => a + (counts[s]?.n ?? 0), 0) }]} />
        <SearchInput value={q} onChange={setQ} placeholder="Order, customer, phone or AWB" />
        {view === 'board' && pendingPay > 0 && <Badge tone="danger">{pendingPay} awaiting payment confirmation</Badge>}
      </div>
      {list.isLoading ? (view === 'board' ? <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">{BOARD.map((b) => <Skeleton key={b.id} className="h-80 rounded-panel" />)}</div> : <Panel flush><TableSkeleton cols={6} /></Panel>)
        : list.isError ? <Panel><ErrorState error={list.error} onRetry={() => list.refetch()} /></Panel>
        : view === 'closed' ? <ClosedTable items={items} onOpen={setOpen} q={dq} />
        : !items.length && !dq ? <Panel><EmptyState icon={<ShoppingBag className="size-6" />} title="No orders in progress" body="Orders placed on your storefront appear here. Publish items in Online catalogue and share your store link." action={<Link to="/app/online-catalogue"><Button variant="primary">Open online catalogue</Button></Link>} /></Panel>
        : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            {BOARD.map((b) => {
              const col = items.filter((o) => o.status === b.id);
              return (
                <section key={b.id} aria-label={STATUS[b.id].label} className={cn('glass flex min-h-[320px] flex-col rounded-panel bg-gradient-to-b to-transparent', b.tone)}>
                  <header className="px-4 pt-3 pb-2">
                    <h2 className="flex items-center justify-between text-[13px] font-semibold">{STATUS[b.id].label}<Badge>{col.length}</Badge></h2>
                    <p className="text-2xs text-ink-3">{b.hint}</p>
                  </header>
                  <div className="flex-1 space-y-2 px-3 pb-3">
                    <AnimatePresence>
                      {col.map((o) => (
                        <motion.button key={o._id} layout layoutId={o._id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} onClick={() => setOpen(o._id)}
                          className="block w-full rounded-[12px] border border-white bg-white/85 p-3 text-left shadow-sm transition hover:border-brand/40 focus-visible:ring-4 focus-visible:ring-brand/20 focus-visible:outline-none">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate text-[13.5px] font-semibold">{o.customer.name}</p>
                              <p className="font-mono text-2xs text-ink-3">{o.number}</p>
                            </div>
                            <span className="text-[13px] font-semibold tabular">{money(o.totalMinor)}</span>
                          </div>
                          <p className="mt-1 truncate text-[12.5px] text-ink-2">{o.lines.map((l) => `${l.qtyMilli / 1000} × ${l.name}`).join(', ')}</p>
                          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-2xs text-ink-3">
                            <Badge tone={PAYMENT[o.paymentStatus].tone}>{PAYMENT[o.paymentStatus].label}</Badge>
                            <span className="inline-flex items-center gap-0.5"><MapPin className="size-3" />{o.shipTo.city}</span>
                            <span className="ml-auto">{relative(o.placedAt)}</span>
                          </div>
                          {o.courier?.awb && <p className="mt-1 font-mono text-2xs text-ink-3">{o.courier.name} · {o.courier.awb}</p>}
                        </motion.button>
                      ))}
                    </AnimatePresence>
                    {!col.length && <p className="py-6 text-center text-[12.5px] text-ink-3">Nothing here</p>}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      {openId && <OrderDrawer id={openId} onClose={() => setOpen(null)} />}
    </>
  );
}

function ClosedTable({ items, onOpen, q }: { items: OnlineOrder[]; onOpen: (id: string) => void; q: string }) {
  return (
    <Panel flush>
      {!items.length ? <EmptyState title={q ? `No closed order matches “${q}”` : 'No delivered or closed orders yet'} /> : (
        <Table>
          <thead><tr><Th>Order</Th><Th>Customer</Th><Th>Placed</Th><Th>Status</Th><Th>Payment</Th><Th>Invoice</Th><Th align="right">Total</Th></tr></thead>
          <tbody>
            {items.map((o) => (
              <tr key={o._id} tabIndex={0} onClick={() => onOpen(o._id)} onKeyDown={(e) => e.key === 'Enter' && onOpen(o._id)} className="cursor-pointer hover:bg-brand-soft/40 focus-visible:bg-brand-soft focus-visible:outline-none">
                <Td className="font-mono text-[12.5px] font-medium whitespace-nowrap">{o.number}</Td>
                <Td><span className="font-medium">{o.customer.name}</span><span className="block text-2xs text-ink-3">{o.shipTo.city}, {o.shipTo.state}</span></Td>
                <Td className="whitespace-nowrap text-ink-2">{date(o.placedAt)}</Td>
                <Td><Badge tone={STATUS[o.status].tone}>{STATUS[o.status].label}</Badge></Td>
                <Td><Badge tone={PAYMENT[o.paymentStatus].tone}>{PAYMENT[o.paymentStatus].label}</Badge></Td>
                <Td className="font-mono text-[12px] text-ink-2">{o.invoiceNumber ?? '—'}{!!o.creditNotes?.length && <span className="block text-2xs text-warning">{o.creditNotes.map((c) => c.number).join(', ')}</span>}</Td>
                <Td align="right" className="font-semibold">{money(o.totalMinor)}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Panel>
  );
}

interface Detail { order: OnlineOrder; reservations: { productId: string; qtyMilli: number; status: string; expiresAt?: string }[]; serialChoices?: Record<string, string[]>; invoice: { _id: string; number: string; totalMinor: number; balanceMinor: number; status: string } | null; creditNotes: { _id: string; number: string; totalMinor: number }[]; branchName?: string }

type Action = 'ship' | 'deliver' | 'cancel' | 'rto' | 'return' | 'payment' | 'refund' | 'pack' | null;

function OrderDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const can = useCan();
  const qc = useQueryClient();
  const [action, setAction] = useState<Action>(null);
  const d = useQuery({ queryKey: ['online-order', id], queryFn: () => tenantApi.get<Detail>(`/online-orders/${id}`) });
  const refresh = () => (qc.invalidateQueries({ queryKey: ['online-orders'] }), qc.invalidateQueries({ queryKey: ['online-order', id] }));
  const step = useMutation({
    mutationFn: (path: string) => tenantApi.post<OnlineOrder>(`/online-orders/${id}/${path}`),
    onSuccess: (o) => (toast.success(`${o.number} ${STATUS[o.status].label.toLowerCase()}`), refresh()),
    onError: toast.error,
  });
  const o = d.data?.order;
  const edit = can('ecommerce.order.edit');
  const serialLines = Object.keys(d.data?.serialChoices ?? {}).length > 0;
  const holdUntil = d.data?.reservations.filter((r) => r.status === 'active' && r.expiresAt).map((r) => r.expiresAt!).sort()[0];
  return (
    <Drawer open onClose={onClose} width={620} title={o ? `${o.number} · ${o.customer.name}` : 'Order'} subtitle={o ? `Placed ${dateTime(o.placedAt)}${d.data?.branchName ? ` · billed from ${d.data.branchName}` : ''}` : undefined}
      footer={o && (
        <div className="flex w-full flex-wrap items-center gap-2">
          {['new', 'confirmed', 'packed'].includes(o.status) && can('ecommerce.order.void') && <Button variant="danger" icon={<XCircle className="size-4" />} onClick={() => setAction('cancel')}>Cancel order</Button>}
          {o.status === 'shipped' && can('ecommerce.order.refund') && <Button variant="danger" icon={<Undo2 className="size-4" />} onClick={() => setAction('rto')}>Returned to origin</Button>}
          {o.status === 'delivered' && can('ecommerce.order.refund') && <Button icon={<Undo2 className="size-4" />} onClick={() => setAction('return')}>Customer return</Button>}
          {o.paymentStatus === 'pending' && !['cancelled', 'rto', 'returned'].includes(o.status) && can('ecommerce.payment.create') && <Button icon={<Banknote className="size-4" />} onClick={() => setAction('payment')}>Confirm payment</Button>}
          {o.paymentStatus === 'refund_pending' && can('ecommerce.order.refund') && <Button icon={<Banknote className="size-4" />} onClick={() => setAction('refund')}>Record refund</Button>}
          <span className="flex-1" />
          {edit && o.status === 'new' && <Button variant="primary" icon={<CheckCircle2 className="size-4" />} loading={step.isPending} onClick={() => step.mutate('confirm')}>{o.reserved ? 'Confirm order' : 'Confirm & reserve stock'}</Button>}
          {edit && o.status === 'confirmed' && <Button variant="primary" icon={<Box className="size-4" />} loading={step.isPending} onClick={() => (serialLines ? setAction('pack') : step.mutate('pack'))}>{serialLines ? 'Pick serials & pack' : 'Mark packed'}</Button>}
          {edit && o.status === 'packed' && <Button variant="primary" icon={<Truck className="size-4" />} disabled={o.paymentMethod === 'online' && o.paymentStatus !== 'paid'} title={o.paymentMethod === 'online' && o.paymentStatus !== 'paid' ? 'Confirm the online payment first' : undefined} onClick={() => setAction('ship')}>Ship & invoice</Button>}
          {edit && o.status === 'shipped' && <Button variant="primary" icon={<PackageCheck className="size-4" />} onClick={() => setAction('deliver')}>Mark delivered</Button>}
        </div>
      )}>
      {d.isLoading ? <div className="space-y-3"><Skeleton className="h-24" /><Skeleton className="h-40" /></div>
        : d.isError ? <ErrorState error={d.error} onRetry={() => d.refetch()} />
        : o && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={STATUS[o.status].tone}>{STATUS[o.status].label}</Badge>
              <Badge tone={PAYMENT[o.paymentStatus].tone}>{o.paymentMethod === 'cod' ? 'Cash on delivery' : 'Online'} · {PAYMENT[o.paymentStatus].label}</Badge>
              {o.reserved && <Badge tone="violet">{holdUntil ? `Stock held until ${dateTime(holdUntil)} unless paid` : 'Stock reserved'}</Badge>}
              {o.interState && <Badge tone="info">IGST (inter-state)</Badge>}
            </div>
            <Stepper status={o.status} />
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-[12px] border border-line bg-white/60 p-3 text-[13px]">
                <p className="mb-1 text-2xs font-semibold tracking-wide text-ink-3 uppercase">Deliver to</p>
                <p className="font-medium">{o.customer.name}</p>
                <p className="text-ink-2">{o.shipTo.line1}{o.shipTo.line2 ? `, ${o.shipTo.line2}` : ''}</p>
                {o.shipTo.landmark && <p className="text-ink-2">Landmark: {o.shipTo.landmark}</p>}
                <p className="text-ink-2">{o.shipTo.city}, {o.shipTo.state} {o.shipTo.postalCode}</p>
                <p className="mt-1 inline-flex items-center gap-1 text-ink-2"><Phone className="size-3.5 text-ink-3" /><a className="hover:underline" href={`tel:${o.customer.phone}`}>{o.customer.phone}</a>{o.customer.email && ` · ${o.customer.email}`}</p>
              </div>
              <div className="rounded-[12px] border border-line bg-white/60 p-3 text-[13px]">
                <p className="mb-1 text-2xs font-semibold tracking-wide text-ink-3 uppercase">Billing & dispatch</p>
                {d.data?.invoice ? <p>Invoice <Link className="font-mono text-brand hover:underline" to={`/app/sales/${d.data.invoice._id}`}>{d.data.invoice.number}</Link>{d.data.invoice.balanceMinor > 0 && <span className="text-warning"> · {money(d.data.invoice.balanceMinor)} due</span>}</p> : <p className="text-ink-3">Invoice is issued when the parcel ships.</p>}
                {o.courier?.awb && <p className="mt-1">{o.courier.name} · <span className="font-mono">{o.courier.awb}</span>{o.courier.trackingUrl && <a className="ml-1 inline-flex items-center gap-0.5 text-brand hover:underline" href={o.courier.trackingUrl} target="_blank" rel="noreferrer noopener">Track <ExternalLink className="size-3" /></a>}</p>}
                {o.payment?.reference && <p className="mt-1 text-ink-2">Payment: {o.payment.method?.toUpperCase()} {o.payment.reference}{o.payment.by ? ` · ${o.payment.by}` : ''}{o.payment.receiptNumber && <> · receipt <span className="font-mono">{o.payment.receiptNumber}</span></>}</p>}
                {o.refund?.reference && <p className="mt-1 text-ink-2">Refund: {o.refund.method?.toUpperCase()} {o.refund.reference}{o.refund.amountMinor ? ` · ${money(o.refund.amountMinor)}` : ''}{o.refund.journalId ? ' · posted to the books' : ''}</p>}
                {!!d.data?.creditNotes.length && <p className="mt-1">Credit notes: {d.data.creditNotes.map((c) => <Link key={c._id} className="mr-1 font-mono text-brand hover:underline" to={`/app/sales/${c._id}`}>{c.number}</Link>)}</p>}
                {o.cancelReason && <p className="mt-1 text-ink-2">Cancelled: {o.cancelReason}</p>}
              </div>
            </div>
            <Table>
              <thead><tr><Th>Item</Th><Th align="right">Qty</Th><Th align="right">Price</Th><Th align="right">Total</Th></tr></thead>
              <tbody>
                {o.lines.map((l, i) => (
                  <tr key={i}>
                    <Td><span className="font-medium">{l.name}</span><span className="block font-mono text-2xs text-ink-3">{[l.sku, ...(l.serialNos ?? [])].filter(Boolean).join(' · ')}</span></Td>
                    <Td align="right">{l.qtyMilli / 1000}</Td>
                    <Td align="right">{money(l.unitPriceMinor)}{l.discountMinor > 0 && <span className="block text-2xs text-positive">− {money(l.discountMinor)}</span>}</Td>
                    <Td align="right">{money(l.totalMinor)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <dl className="ml-auto max-w-xs space-y-1 text-[13px]">
              <Row k="Items" v={money(o.subtotalMinor)} />
              {o.discountMinor > 0 && <Row k={`Coupon ${o.couponCode ?? ''}`} v={`− ${money(o.discountMinor)}`} tone="text-positive" />}
              <Row k="Shipping" v={o.shippingMinor ? money(o.shippingMinor) : 'Free'} />
              <Row k="GST included" v={money(o.taxMinor)} tone="text-ink-3" />
              {!!o.roundOffMinor && <Row k="Round off" v={money(o.roundOffMinor)} tone="text-ink-3" />}
              <div className="flex justify-between border-t border-line pt-1 text-[15px] font-semibold"><dt>Total</dt><dd className="tabular">{money(o.totalMinor)}</dd></div>
            </dl>
            {o.note && <p className="rounded-[10px] bg-warning-soft px-3 py-2 text-[13px]">Customer note: {o.note}</p>}
            <section>
              <h3 className="mb-1.5 text-[13px] font-semibold">Timeline</h3>
              <ol className="space-y-1.5 border-l border-line pl-3 text-[12.5px]">
                {[...(o.history ?? [])].reverse().map((h, i) => (
                  <li key={i}><Badge tone={STATUS[h.status as OrderStatus]?.tone ?? 'neutral'}>{STATUS[h.status as OrderStatus]?.label ?? h.status}</Badge> <span className="text-ink-3">{dateTime(h.at)} · {h.by}</span>{h.note && <span className="block text-ink-2">{h.note}</span>}</li>
                ))}
              </ol>
            </section>
            <Attachments entityType="online_order" entityId={o._id} title="Files (courier slips, photos)" />
          </div>
        )}
      {o && action === 'ship' && <ShipDialog order={o} onClose={() => setAction(null)} onDone={refresh} />}
      {o && action === 'pack' && <PackDialog order={o} choices={d.data?.serialChoices ?? {}} onClose={() => setAction(null)} onDone={refresh} />}
      {o && action === 'deliver' && <DeliverDialog order={o} balance={d.data?.invoice?.balanceMinor ?? 0} onClose={() => setAction(null)} onDone={refresh} />}
      {o && action === 'cancel' && <ReasonDialog order={o} kind="cancel" onClose={() => setAction(null)} onDone={refresh} />}
      {o && action === 'rto' && <ReasonDialog order={o} kind="rto" paid={(d.data?.invoice?.balanceMinor ?? 0) < (d.data?.invoice?.totalMinor ?? 0)} onClose={() => setAction(null)} onDone={refresh} />}
      {o && action === 'return' && <ReturnDialog order={o} onClose={() => setAction(null)} onDone={refresh} />}
      {o && (action === 'payment' || action === 'refund') && <PaymentDialog order={o} kind={action} onClose={() => setAction(null)} onDone={refresh} />}
    </Drawer>
  );
}

const Row = ({ k, v, tone }: { k: string; v: string; tone?: string }) => <div className={cn('flex justify-between', tone)}><dt>{k}</dt><dd className="tabular">{v}</dd></div>;

function Stepper({ status }: { status: OrderStatus }) {
  const steps: OrderStatus[] = ['new', 'confirmed', 'packed', 'shipped', 'delivered'];
  const idx = steps.indexOf(status);
  const off = idx < 0;
  return (
    <ol className="flex items-center gap-1" aria-label="Fulfilment progress">
      {steps.map((s, i) => (
        <li key={s} className="flex flex-1 items-center gap-1">
          <span className={cn('h-1.5 flex-1 rounded-full', !off && i <= idx ? 'brand-gradient' : 'bg-line')} />
          <span className={cn('text-2xs', !off && i <= idx ? 'font-semibold text-ink' : 'text-ink-3')}>{STATUS[s].label}</span>
        </li>
      ))}
    </ol>
  );
}

function ShipDialog({ order, onClose, onDone }: { order: OnlineOrder; onClose: () => void; onDone: () => void }) {
  const [courierName, setCourier] = useState(COURIERS[0]!);
  const [awb, setAwb] = useState('');
  const [trackingUrl, setUrl] = useState('');
  const ship = useMutation({
    mutationFn: () => tenantApi.post<{ invoice: { number: string } }>(`/online-orders/${order._id}/ship`, { courierName, awb, trackingUrl: trackingUrl || undefined }),
    onSuccess: (r) => (toast.success(`Shipped · invoice ${r.invoice.number}`), onDone(), onClose()),
    onError: toast.error,
  });
  return (
    <Dialog open onClose={onClose} title={`Ship ${order.number}`} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={awb.trim().length < 4} loading={ship.isPending} onClick={() => ship.mutate()}>Ship & create invoice</Button></>}>
      <div className="space-y-3">
        <p className="text-[13px]">The GST invoice for {money(order.totalMinor)} is issued now and stock leaves the online warehouse. {order.paymentMethod === 'cod' ? 'The amount stays due until the courier remits it.' : 'The online payment is recorded on the invoice.'}</p>
        <Field label="Courier">{(f) => <Select {...f} value={courierName} onChange={(e) => setCourier(e.target.value)}>{COURIERS.map((c) => <option key={c}>{c}</option>)}</Select>}</Field>
        <Field label="AWB / tracking number">{(f) => <Input {...f} autoFocus value={awb} onChange={(e) => setAwb(e.target.value.toUpperCase())} placeholder="EK123456789IN" />}</Field>
        <Field label="Tracking link" optional>{(f) => <Input {...f} value={trackingUrl} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />}</Field>
      </div>
    </Dialog>
  );
}

function DeliverDialog({ order, balance, onClose, onDone }: { order: OnlineOrder; balance: number; onClose: () => void; onDone: () => void }) {
  const [codMethod, setMethod] = useState<'bank' | 'cash' | 'upi'>('bank');
  const [reference, setRef] = useState('');
  const go = useMutation({
    mutationFn: () => tenantApi.post<{ receipt: { number: string } | null }>(`/online-orders/${order._id}/deliver`, order.paymentMethod === 'cod' ? { codMethod, reference: reference || undefined } : {}),
    onSuccess: (r) => (toast.success(r.receipt ? `Delivered · receipt ${r.receipt.number}` : 'Delivered'), onDone(), onClose()),
    onError: toast.error,
  });
  const cod = order.paymentMethod === 'cod' && balance > 0;
  return (
    <Dialog open onClose={onClose} title={`Delivered: ${order.number}`} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={go.isPending} onClick={() => go.mutate()}>{cod ? `Mark delivered & receipt ${money(balance)}` : 'Mark delivered'}</Button></>}>
      {cod ? (
        <div className="space-y-3">
          <p className="text-[13px]">The courier collected {money(balance)} cash on delivery. Record how it reached you; a customer receipt settles the invoice.</p>
          <Field label="Received as">{(f) => <Select {...f} value={codMethod} onChange={(e) => setMethod(e.target.value as typeof codMethod)}><option value="bank">Courier remittance to bank</option><option value="upi">UPI</option><option value="cash">Cash handed over</option></Select>}</Field>
          <Field label="Remittance reference" optional>{(f) => <Input {...f} value={reference} onChange={(e) => setRef(e.target.value)} placeholder="COD remittance UTR" />}</Field>
        </div>
      ) : <p className="text-[13px]">Confirm the courier has delivered the parcel.</p>}
    </Dialog>
  );
}

function ReasonDialog({ order, kind, paid, onClose, onDone }: { order: OnlineOrder; kind: 'cancel' | 'rto'; paid?: boolean; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [refundMethod, setRefund] = useState('upi');
  const [key] = useState(newKey);
  const go = useMutation({
    mutationFn: () => tenantApi.post(`/online-orders/${order._id}/${kind}`, kind === 'rto' ? { reason, refundMethod: paid ? refundMethod : undefined } : { reason }, kind === 'rto' ? { 'idempotency-key': key } : undefined),
    onSuccess: () => (toast.success(kind === 'cancel' ? 'Order cancelled' : 'Marked returned to origin; credit note issued'), onDone(), onClose()),
    onError: toast.error,
  });
  return (
    <Dialog open onClose={onClose} tone="danger" title={kind === 'cancel' ? `Cancel ${order.number}?` : `${order.number} returned to origin`}
      footer={<><Button onClick={onClose}>Back</Button><Button variant="danger" disabled={reason.trim().length < 3} loading={go.isPending} onClick={() => go.mutate()}>{kind === 'cancel' ? 'Cancel order' : 'Issue credit note & restock'}</Button></>}>
      <div className="space-y-3">
        <p className="text-[13px]">{kind === 'cancel'
          ? `Reserved stock is released${order.couponCode ? ' and the coupon redemption is returned' : ''}.${order.paymentStatus === 'paid' ? ' The online payment is marked as a refund due.' : ''}`
          : 'The whole invoice, including shipping, is credited and the goods go back into the online warehouse.'}</p>
        <Field label="Reason">{(f) => <Input {...f} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder={kind === 'cancel' ? 'Customer asked to cancel' : 'Address not found / refused'} />}</Field>
        {kind === 'rto' && paid && <Field label="Refund to customer by">{(f) => <Select {...f} value={refundMethod} onChange={(e) => setRefund(e.target.value)}><option value="upi">UPI</option><option value="bank">Bank transfer</option><option value="card">Card reversal</option><option value="store_credit">Store credit</option></Select>}</Field>}
      </div>
    </Dialog>
  );
}

function ReturnDialog({ order, onClose, onDone }: { order: OnlineOrder; onClose: () => void; onDone: () => void }) {
  const [qty, setQty] = useState<number[]>(order.lines.map(() => 0));
  const [reason, setReason] = useState('');
  const [refundMethod, setRefund] = useState('upi');
  const [restock, setRestock] = useState(true);
  const [key] = useState(newKey);
  const lines = qty.map((q, index) => ({ index, qtyMilli: q * 1000 })).filter((l) => l.qtyMilli > 0);
  const go = useMutation({
    mutationFn: () => tenantApi.post<{ creditNote: { number: string } }>(`/online-orders/${order._id}/return`, { lines, refundMethod, reason, restock }, { 'idempotency-key': key }),
    onSuccess: (r) => (toast.success(`Credit note ${r.creditNote.number} issued`), onDone(), onClose()),
    onError: toast.error,
  });
  return (
    <Dialog open onClose={onClose} wide title={`Return from ${order.number}`} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!lines.length || reason.trim().length < 3} loading={go.isPending} onClick={() => go.mutate()}>Issue credit note</Button></>}>
      <div className="space-y-3">
        <ul className="divide-y divide-line rounded-[12px] border border-line">
          {order.lines.map((l, i) => (
            <li key={i} className="flex items-center gap-3 px-3 py-2 text-[13px]">
              <span className="flex-1">{l.name}<span className="block text-2xs text-ink-3">Bought {l.qtyMilli / 1000} · {money(l.totalMinor)}</span></span>
              <label className="text-2xs text-ink-3">Return qty
                <Input type="number" min={0} max={l.qtyMilli / 1000} className="mt-0.5 h-8 w-20" value={qty[i]} onChange={(e) => setQty(qty.map((x, j) => (j === i ? Math.max(0, Math.min(l.qtyMilli / 1000, Math.floor(Number(e.target.value) || 0))) : x)))} />
              </label>
            </li>
          ))}
        </ul>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Reason">{(f) => <Input {...f} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Colour different from photo" />}</Field>
          <Field label="Refund by">{(f) => <Select {...f} value={refundMethod} onChange={(e) => setRefund(e.target.value)}><option value="upi">UPI</option><option value="bank">Bank transfer</option><option value="card">Card reversal</option><option value="cash">Cash</option><option value="store_credit">Store credit</option></Select>}</Field>
        </div>
        <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" className="size-4 accent-brand" checked={restock} onChange={(e) => setRestock(e.target.checked)} /> Put the items back into stock (uncheck if damaged)</label>
        <p className="text-2xs text-ink-3">Shipping is not refunded on customer returns. GST is reversed proportionally on the credit note.</p>
      </div>
    </Dialog>
  );
}

/** Packing a serial-tracked line: pick which units go in the parcel (from stock at the online warehouse). */
function PackDialog({ order, choices, onClose, onDone }: { order: OnlineOrder; choices: Record<string, string[]>; onClose: () => void; onDone: () => void }) {
  const [picked, setPicked] = useState<Record<string, string[]>>({});
  const idx = Object.keys(choices);
  const need = (i: string) => Math.round(order.lines[Number(i)]!.qtyMilli / 1000);
  const ready = idx.every((i) => (picked[i]?.length ?? 0) === need(i));
  const go = useMutation({
    mutationFn: () => tenantApi.post<OnlineOrder>(`/online-orders/${order._id}/pack`, { serials: idx.map((i) => ({ index: Number(i), serialNos: picked[i] ?? [] })) }),
    onSuccess: (o) => (toast.success(`${o.number} packed`), onDone(), onClose()),
    onError: toast.error,
  });
  const toggle = (i: string, sn: string) => setPicked((p) => {
    const cur = p[i] ?? [];
    return { ...p, [i]: cur.includes(sn) ? cur.filter((x) => x !== sn) : cur.length < need(i) ? [...cur, sn] : cur };
  });
  return (
    <Dialog open onClose={onClose} wide title={`Pack ${order.number}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon={<Box className="size-4" />} disabled={!ready} loading={go.isPending} onClick={() => go.mutate()}>Mark packed</Button></>}>
      <p className="mb-3 text-[13px] text-ink-2">Scan or pick the serial number of each unit going into the parcel. They are printed on the invoice when it ships.</p>
      <div className="space-y-4">
        {idx.map((i) => {
          const l = order.lines[Number(i)]!;
          const list = choices[i] ?? [];
          return (
            <fieldset key={i}>
              <legend className="mb-1.5 text-[13px] font-medium">{l.name} <span className="text-ink-3">· {picked[i]?.length ?? 0} of {need(i)} picked</span></legend>
              {!list.length ? <p className="text-[12.5px] text-danger">No serials of this item are in stock at the online warehouse. Receive stock first.</p> : (
                <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
                  {list.map((sn) => {
                    const on = picked[i]?.includes(sn) ?? false;
                    return <button key={sn} type="button" aria-pressed={on} onClick={() => toggle(i, sn)}
                      className={cn('h-7 rounded-full border px-2.5 font-mono text-[12px] transition-colors', on ? 'border-brand/40 bg-brand-soft text-brand' : 'border-line-strong text-ink-2 hover:border-brand/40')}>{sn}</button>;
                  })}
                </div>
              )}
            </fieldset>
          );
        })}
      </div>
    </Dialog>
  );
}

function PaymentDialog({ order, kind, onClose, onDone }: { order: OnlineOrder; kind: 'payment' | 'refund'; onClose: () => void; onDone: () => void }) {
  const [method, setMethod] = useState('upi');
  const [reference, setRef] = useState('');
  const go = useMutation({
    mutationFn: () => tenantApi.post(`/online-orders/${order._id}/${kind === 'payment' ? 'payment' : 'refund-payment'}`, { method, reference }),
    onSuccess: () => (toast.success(kind === 'payment' ? 'Payment confirmed' : 'Refund recorded'), onDone(), onClose()),
    onError: toast.error,
  });
  return (
    <Dialog open onClose={onClose} title={kind === 'payment' ? `Confirm payment for ${order.number}` : `Record refund for ${order.number}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={reference.trim().length < 4} loading={go.isPending} onClick={() => go.mutate()}>{kind === 'payment' ? `Confirm ${money(order.totalMinor)} received` : `Record ${money(order.totalMinor)} refunded`}</Button></>}>
      <div className="space-y-3">
        <p className="text-[13px]">{kind === 'payment' ? 'Check the amount in your bank or UPI statement first. The online gateway is not connected yet, so payments are confirmed here. A receipt is posted to the books as the customer\'s advance, and settles the invoice when the order ships.' : 'Record the refund you sent for this cancelled prepaid order. It is posted to the books against the payment receipt.'}</p>
        <Field label="Method">{(f) => <Select {...f} value={method} onChange={(e) => setMethod(e.target.value)}><option value="upi">UPI</option><option value="bank">Bank transfer</option><option value="card">Card</option></Select>}</Field>
        <Field label="UTR / reference">{(f) => <Input {...f} autoFocus value={reference} onChange={(e) => setRef(e.target.value)} />}</Field>
      </div>
    </Dialog>
  );
}
