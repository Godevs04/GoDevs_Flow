import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, ArrowRightLeft, ChefHat, Combine, ExternalLink, Minus, Plus, Receipt, Search, StickyNote, Trash2, XCircle } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { tenantApi } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { money } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import { Badge, Button, Checkbox, Dialog, EmptyState, ErrorState, Field, Input, Kbd, MoneyInput, PartyPicker, Select, Skeleton, minutesSince, qty, toast, useNow, type PartyLite, type ProductLite } from '../../../ui';
import { useFloor } from './FloorPage';
import { PaymentsEditor, newKey, toPayments, type PayRow, QuoteBreakup, useBillQuote } from './payments';

interface OrderItem { _id: string; productId: string; name: string; qtyMilli: number; unitPriceMinor: number; modifiers: { name: string; priceMinor: number }[]; note?: string; station?: string; foodType?: string; status: 'new' | 'sent' | 'preparing' | 'ready' | 'served' | 'cancelled'; kotNo?: string; billedInvoiceId?: string; totalMinor: number; cancelReason?: string }
interface Order { _id: string; number: string; token?: number; branchId: string; type: 'dine_in' | 'takeaway' | 'delivery'; tableId?: string; tableName?: string; covers?: number; customer?: { name?: string; phone?: string; address?: string }; waiterName?: string; status: 'open' | 'billed' | 'cancelled'; items: OrderItem[]; kots: { no: string; at: string; station: string }[]; openedAt: string; amountMinor: number; itemCount: number; unsent: number; invoiceNumber?: string; invoiceId?: string }
interface Invoice { _id: string; number: string; totalMinor: number; balanceMinor?: number; changeMinor?: number }

const STATUS_TONE: Record<string, { label: string; cls: string }> = {
  new: { label: 'Not sent', cls: 'bg-danger-soft text-danger' },
  sent: { label: 'In kitchen', cls: 'bg-info-soft text-info' },
  preparing: { label: 'Cooking', cls: 'bg-warning-soft text-warning' },
  ready: { label: 'Ready', cls: 'bg-positive-soft text-positive' },
  served: { label: 'Served', cls: 'bg-[#eceefa] text-ink-2' },
  cancelled: { label: 'Cancelled', cls: 'bg-[#eceefa] text-ink-3 line-through' },
};

export function FoodDot({ type }: { type?: string }) {
  if (!type) return null;
  const border = type === 'veg' ? 'border-emerald-600' : type === 'egg' ? 'border-amber-500' : 'border-rose-700';
  const dot = type === 'veg' ? 'bg-emerald-600' : type === 'egg' ? 'bg-amber-500' : 'bg-rose-700';
  return <span title={type.replace('_', '-')} className={cn('inline-flex size-3.5 shrink-0 items-center justify-center rounded-[3px] border-[1.5px] bg-white', border)}><span className={cn('size-1.5 rounded-full', dot)} /></span>;
}

export function OrderPage() {
  const { id } = useParams();
  const can = useCan();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const now = useNow(30_000);
  const searchRef = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [modFor, setModFor] = useState<ProductLite | null>(null);
  const [cancelItem, setCancelItem] = useState<OrderItem | null>(null);
  const [noteFor, setNoteFor] = useState<OrderItem | null>(null);
  const [billOpen, setBillOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState<'transfer' | 'merge' | null>(null);
  const [cancelOrder, setCancelOrder] = useState(false);

  const order = useQuery({ queryKey: ['restaurant-order', id], queryFn: () => tenantApi.get<Order>(`/restaurant/orders/${id}`), refetchInterval: 15_000 });
  const menu = useQuery({ queryKey: ['menu-items'], queryFn: () => tenantApi.get<{ items: ProductLite[] }>('/products', { kind: 'menu_item', limit: 500 }), staleTime: 120_000 });
  const cats = useQuery({ queryKey: ['categories'], queryFn: () => tenantApi.get<{ items: { _id: string; name: string }[] }>('/categories') });
  const refresh = () => (qc.invalidateQueries({ queryKey: ['restaurant-order', id] }), qc.invalidateQueries({ queryKey: ['restaurant-floor'] }));
  const onErr = (e: unknown) => toast.error(e);

  const add = useMutation({
    mutationFn: (body: { productId: string; modifiers?: string[] }) => tenantApi.post(`/restaurant/orders/${id}/items`, { items: [{ productId: body.productId, qtyMilli: 1000, modifiers: body.modifiers ?? [] }] }),
    onSuccess: refresh, onError: onErr,
  });
  const patch = useMutation({
    mutationFn: ({ itemId, ...body }: { itemId: string; qtyMilli?: number; note?: string }) => tenantApi.patch(`/restaurant/orders/${id}/items/${itemId}`, body),
    onSuccess: refresh, onError: onErr,
  });
  const remove = useMutation({
    mutationFn: ({ itemId, reason }: { itemId: string; reason?: string }) => tenantApi.post(`/restaurant/orders/${id}/items/${itemId}/cancel`, reason ? { reason } : {}),
    onSuccess: () => (refresh(), setCancelItem(null)), onError: onErr,
  });
  const kot = useMutation({
    mutationFn: () => tenantApi.post<{ kots: { no: string; station: string }[] }>(`/restaurant/orders/${id}/kot`),
    onSuccess: (r) => (toast.success(`Sent ${r.kots.map((k) => `${k.no} → ${k.station}`).join(', ')}`), refresh()), onError: onErr,
  });

  const items = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (menu.data?.items ?? []).filter((p) => (!cat || p.categoryId === cat) && (!s || p.name.toLowerCase().includes(s) || p.sku.toLowerCase().includes(s)));
  }, [menu.data, q, cat]);
  const usedCats = useMemo(() => {
    const ids = new Set((menu.data?.items ?? []).map((p) => p.categoryId));
    return (cats.data?.items ?? []).filter((c) => ids.has(c._id));
  }, [menu.data, cats.data]);

  const pick = (p: ProductLite) => {
    if (!can('restaurant.order.edit')) return toast.error('Your role cannot add items to orders');
    if (p.menu?.modifiers?.length) setModFor(p);
    else add.mutate({ productId: p._id });
  };

  const o = order.data;
  const open = o?.status === 'open';
  const kotRef = useRef(kot.mutate);
  kotRef.current = kot.mutate;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F2' || (e.key === '/' && document.activeElement?.tagName !== 'INPUT')) { e.preventDefault(); searchRef.current?.focus(); }
      if (e.key === 'F8' && open) { e.preventDefault(); kotRef.current(); }
      if (e.key === 'F9' && open) { e.preventDefault(); setBillOpen(true); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (order.isLoading) return <div className="grid h-full grid-cols-[minmax(0,1fr)_420px] gap-4 p-4"><Skeleton className="rounded-panel" /><Skeleton className="rounded-panel" /></div>;
  if (order.isError || !o) return <div className="p-6"><ErrorState error={order.error} onRetry={() => order.refetch()} /></div>;

  const live = o.items.filter((i) => i.status !== 'cancelled');
  const billable = live.filter((i) => !i.billedInvoiceId);
  const groups = (['new', 'sent', 'preparing', 'ready', 'served'] as const).map((s) => ({ s, rows: billable.filter((i) => i.status === s) })).filter((g) => g.rows.length);
  const billed = live.filter((i) => i.billedInvoiceId);
  const cancelled = o.items.filter((i) => i.status === 'cancelled');
  const title = o.tableName ? `Table ${o.tableName}` : `${o.type === 'delivery' ? 'Delivery' : 'Takeaway'} · Token ${o.token ?? '—'}`;

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-3 lg:flex-row lg:p-4">
      <section className="glass flex min-h-0 flex-1 flex-col rounded-panel">
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          <Link to="/app/restaurant" className="flex size-10 items-center justify-center rounded-control border border-line-strong bg-solid/80 hover:border-brand/40" aria-label="Back to floor"><ArrowLeft className="size-4" /></Link>
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-3" />
            <input ref={searchRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search dish — Enter adds the first match (F2)" aria-label="Search menu"
              onKeyDown={(e) => { if (e.key === 'Enter' && items[0]) { pick(items[0]); setQ(''); } if (e.key === 'Escape') setQ(''); }}
              className="h-10 w-full rounded-control border border-line-strong bg-solid/90 pr-3 pl-9 text-[14px] focus:border-brand focus:ring-4 focus:ring-brand/15 focus:outline-none" />
          </div>
        </div>
        <div className="flex gap-1.5 overflow-x-auto border-b border-line px-3 py-2">
          {[{ _id: '', name: 'All' }, ...usedCats].map((c) => (
            <button key={c._id || 'all'} onClick={() => setCat(c._id)} className={cn('h-8 shrink-0 rounded-full px-3.5 text-[13px] font-medium transition', cat === c._id ? 'brand-gradient text-white shadow-sm' : 'bg-white/70 text-ink-2 hover:bg-white')}>{c.name}</button>
          ))}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {menu.isLoading ? <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-4">{Array.from({ length: 12 }).map((_, i) => <Skeleton key={i} className="h-20 rounded-[12px]" />)}</div>
            : menu.isError ? <ErrorState error={menu.error} onRetry={() => menu.refetch()} />
            : !items.length ? <EmptyState title={q ? `No dish matches “${q}”` : 'No menu items yet'} body="Menu items are products of type ‘Menu item’." action={can('catalog.product.create') && <Link to="/app/products" className="text-brand underline">Add menu items</Link>} />
            : (
              <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-4">
                {items.map((p) => (
                  <motion.button key={p._id} whileTap={{ scale: 0.96 }} disabled={!open || add.isPending} onClick={() => pick(p)}
                    className="flex min-h-[78px] flex-col rounded-[12px] border border-white/80 bg-white/75 p-2.5 text-left shadow-[0_1px_2px_rgb(20_24_50/0.05)] transition hover:border-brand/40 hover:bg-white hover:shadow-md disabled:opacity-60">
                    <span className="flex items-start gap-1.5"><FoodDot type={p.menu?.foodType} /><span className="line-clamp-2 text-[13px] leading-4 font-medium">{p.name}</span></span>
                    <span className="mt-auto flex items-center justify-between pt-1.5 text-[12.5px]">
                      <span className="font-semibold text-brand-strong tabular">{money(p.salePriceMinor)}</span>
                      {!!p.menu?.modifiers?.length && <span className="text-2xs text-ink-3">+ options</span>}
                    </span>
                  </motion.button>
                ))}
              </div>
            )}
        </div>
      </section>

      <section className="glass flex min-h-0 w-full flex-col rounded-panel lg:w-[440px]">
        <header className="border-b border-line p-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h1 className="text-[20px] font-semibold tracking-tight">{title}</h1>
              <p className="text-[12.5px] text-ink-3">{o.number} · {o.covers ? `${o.covers} guests · ` : ''}{minutesSince(o.openedAt, now)} min{o.waiterName ? ` · ${o.waiterName}` : ''}{o.customer?.name ? ` · ${o.customer.name}` : ''}</p>
            </div>
            {o.status !== 'open' && <Badge tone={o.status === 'billed' ? 'positive' : 'danger'}>{o.status}</Badge>}
          </div>
          {open && can('restaurant.order.edit') && (
            <div className="mt-2 flex flex-wrap gap-1">
              <Button size="sm" variant="ghost" icon={<ArrowRightLeft className="size-3.5" />} onClick={() => setMoveOpen('transfer')}>Move table</Button>
              <Button size="sm" variant="ghost" icon={<Combine className="size-3.5" />} onClick={() => setMoveOpen('merge')}>Merge</Button>
              {can('restaurant.order.void') && !billed.length && <Button size="sm" variant="ghost" className="text-danger" icon={<XCircle className="size-3.5" />} onClick={() => setCancelOrder(true)}>Cancel order</Button>}
            </div>
          )}
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
          {!billable.length && !billed.length && <EmptyState icon={<ChefHat className="size-6" />} title="Nothing ordered yet" body="Tap dishes on the left, then send the KOT to the kitchen." />}
          {groups.map((g) => (
            <div key={g.s} className="mb-2">
              <p className="px-2 pt-1 pb-1 text-[10.5px] font-semibold tracking-[0.1em] text-ink-3 uppercase">{STATUS_TONE[g.s]!.label} · {g.rows.length}</p>
              <ul>
                <AnimatePresence initial={false}>
                  {g.rows.map((i) => (
                    <motion.li key={i._id} layout initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
                      <div className="flex items-start gap-2 rounded-[10px] px-2 py-2 hover:bg-white/60">
                        <span className="pt-0.5"><FoodDot type={i.foodType} /></span>
                        <div className="min-w-0 flex-1">
                          <p className="text-[13.5px] leading-4 font-medium">{i.name}</p>
                          {!!i.modifiers.length && <p className="text-2xs text-ink-3">+ {i.modifiers.map((m) => m.name).join(', ')}</p>}
                          {i.note && <p className="text-2xs text-warning italic">“{i.note}”</p>}
                          <span className={cn('mt-1 inline-block rounded-full px-1.5 text-[10.5px] font-semibold', STATUS_TONE[i.status]!.cls)}>{STATUS_TONE[i.status]!.label}{i.kotNo ? ` · ${i.kotNo}` : ''}</span>
                        </div>
                        {i.status === 'new' && open ? (
                          <div className="flex items-center rounded-[9px] border border-line-strong bg-solid">
                            <button aria-label={`Decrease ${i.name}`} className="flex size-8 items-center justify-center text-ink-2 hover:text-brand" onClick={() => (i.qtyMilli <= 1000 ? remove.mutate({ itemId: i._id }) : patch.mutate({ itemId: i._id, qtyMilli: i.qtyMilli - 1000 }))}>{i.qtyMilli <= 1000 ? <Trash2 className="size-3.5" /> : <Minus className="size-3.5" />}</button>
                            <span className="w-6 text-center text-[13px] font-semibold tabular">{qty(i.qtyMilli)}</span>
                            <button aria-label={`Increase ${i.name}`} className="flex size-8 items-center justify-center text-ink-2 hover:text-brand" onClick={() => patch.mutate({ itemId: i._id, qtyMilli: i.qtyMilli + 1000 })}><Plus className="size-3.5" /></button>
                          </div>
                        ) : <span className="pt-0.5 text-[13px] font-semibold tabular">× {qty(i.qtyMilli)}</span>}
                        <div className="w-[74px] text-right">
                          <p className="text-[13px] font-semibold tabular">{money(i.totalMinor)}</p>
                          {open && i.status === 'new' && <button className="text-2xs text-ink-3 hover:text-brand" onClick={() => setNoteFor(i)}><StickyNote className="inline size-3" /> note</button>}
                          {open && i.status !== 'new' && i.status !== 'served' && can('restaurant.order.void') && <button className="text-2xs text-ink-3 hover:text-danger" onClick={() => setCancelItem(i)}>cancel</button>}
                        </div>
                      </div>
                    </motion.li>
                  ))}
                </AnimatePresence>
              </ul>
            </div>
          ))}
          {!!billed.length && <p className="px-2 pt-2 text-[12px] text-ink-3">{billed.length} item(s) already billed{o.invoiceNumber ? ` on ${o.invoiceNumber}` : ''}.</p>}
          {!!cancelled.length && <p className="px-2 pt-1 text-[12px] text-ink-3">{cancelled.length} cancelled: {cancelled.map((c) => `${c.name}${c.cancelReason ? ` (${c.cancelReason})` : ''}`).join(', ')}</p>}
        </div>
        <footer className="space-y-3 border-t border-line p-4">
          <div className="flex items-end justify-between">
            <span className="text-[12.5px] text-ink-3">{billable.length} to bill{o.unsent ? ` · ${o.unsent} not sent` : ''}</span>
            <motion.span key={o.amountMinor} initial={{ scale: 1.08, opacity: 0.6 }} animate={{ scale: 1, opacity: 1 }} className="text-[26px] leading-none font-semibold tracking-tight tabular">{money(o.amountMinor)}</motion.span>
          </div>
          {o.status === 'billed' && o.invoiceId && <Link to={`/app/sales/${o.invoiceId}`} className="flex items-center justify-center gap-1.5 text-[13px] font-medium text-brand">Invoice {o.invoiceNumber} <ExternalLink className="size-3.5" /></Link>}
          {open && (
            <div className="grid grid-cols-2 gap-2">
              <Button size="lg" disabled={!o.unsent || !can('restaurant.order.create')} loading={kot.isPending} icon={<ChefHat className="size-4" />} onClick={() => kot.mutate()}>Send KOT <Kbd>F8</Kbd></Button>
              <Button size="lg" variant="primary" disabled={!billable.length || !can('pos.sale.create')} icon={<Receipt className="size-4" />} onClick={() => setBillOpen(true)}>Bill <Kbd>F9</Kbd></Button>
            </div>
          )}
        </footer>
      </section>

      <ModifierDialog product={modFor} onClose={() => setModFor(null)} onAdd={(mods) => (add.mutate({ productId: modFor!._id, modifiers: mods }), setModFor(null))} />
      <NoteDialog item={noteFor} onClose={() => setNoteFor(null)} onSave={(note) => (patch.mutate({ itemId: noteFor!._id, note }), setNoteFor(null))} />
      <ReasonDialog open={Boolean(cancelItem)} title={`Cancel ${cancelItem?.name ?? ''}?`} body="It has already gone to the kitchen. The kitchen screen will drop it." loading={remove.isPending}
        onClose={() => setCancelItem(null)} onConfirm={(reason) => remove.mutate({ itemId: cancelItem!._id, reason })} />
      <CancelOrderDialog open={cancelOrder} onClose={() => setCancelOrder(false)} orderId={o._id} onDone={() => navigate('/app/restaurant')} />
      <MoveDialog mode={moveOpen} onClose={() => setMoveOpen(null)} order={o} onDone={refresh} />
      {billOpen && <BillDialog order={o} onClose={() => setBillOpen(false)} onBilled={refresh} />}
    </div>
  );
}

function ModifierDialog({ product, onClose, onAdd }: { product: ProductLite | null; onClose: () => void; onAdd: (mods: string[]) => void }) {
  const [sel, setSel] = useState<string[]>([]);
  useEffect(() => setSel([]), [product]);
  if (!product) return null;
  const extra = (product.menu?.modifiers ?? []).filter((m) => sel.includes(m.name)).reduce((a, m) => a + m.priceMinor, 0);
  return (
    <Dialog open onClose={onClose} title={product.name}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={() => onAdd(sel)}>Add · {money(product.salePriceMinor + extra)}</Button></>}>
      <div className="space-y-2">
        {(product.menu?.modifiers ?? []).map((m) => (
          <Checkbox key={m.name} checked={sel.includes(m.name)} onChange={(e) => setSel(e.target.checked ? [...sel, m.name] : sel.filter((x) => x !== m.name))}
            label={<span className="flex w-full justify-between gap-6">{m.name}<span className="text-ink-3 tabular">{m.priceMinor ? `+ ${money(m.priceMinor)}` : 'free'}</span></span>} />
        ))}
      </div>
    </Dialog>
  );
}

function NoteDialog({ item, onClose, onSave }: { item: OrderItem | null; onClose: () => void; onSave: (n: string) => void }) {
  const [note, setNote] = useState('');
  useEffect(() => setNote(item?.note ?? ''), [item]);
  if (!item) return null;
  const quick = ['Less spicy', 'Extra spicy', 'No onion', 'No garlic', 'Jain', 'Pack separately'];
  return (
    <Dialog open onClose={onClose} title={`Note for ${item.name}`} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={() => onSave(note)}>Save note</Button></>}>
      <Input data-autofocus aria-label="Note" value={note} maxLength={140} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && onSave(note)} placeholder="Printed on the KOT" />
      <div className="mt-2 flex flex-wrap gap-1.5">{quick.map((x) => <button key={x} type="button" onClick={() => setNote(note ? `${note}, ${x}` : x)} className="rounded-full bg-sunken px-2.5 py-1 text-[12px] hover:bg-brand-soft">{x}</button>)}</div>
    </Dialog>
  );
}

export function ReasonDialog({ open, title, body, onClose, onConfirm, loading, confirmLabel = 'Cancel it' }: { open: boolean; title: string; body: string; onClose: () => void; onConfirm: (r: string) => void; loading?: boolean; confirmLabel?: string }) {
  const [reason, setReason] = useState('');
  useEffect(() => setReason(''), [open]);
  return (
    <Dialog open={open} onClose={onClose} title={title} tone="danger"
      footer={<><Button onClick={onClose}>Keep</Button><Button variant="danger" disabled={reason.trim().length < 3} loading={loading} onClick={() => onConfirm(reason.trim())}>{confirmLabel}</Button></>}>
      <p className="mb-3">{body}</p>
      <Field label="Reason" hint="Recorded in the audit log">{(f) => <Input {...f} data-autofocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Customer changed mind, wrong item…" />}</Field>
    </Dialog>
  );
}

function CancelOrderDialog({ open, onClose, orderId, onDone }: { open: boolean; onClose: () => void; orderId: string; onDone: () => void }) {
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: (reason: string) => tenantApi.post(`/restaurant/orders/${orderId}/cancel`, { reason }),
    onSuccess: () => (toast.success('Order cancelled; table is free'), qc.invalidateQueries({ queryKey: ['restaurant-floor'] }), onDone()),
    onError: toast.error,
  });
  return <ReasonDialog open={open} title="Cancel the whole order?" body="All items are cancelled and the table is freed. Nothing is billed." loading={m.isPending} onClose={onClose} onConfirm={(r) => m.mutate(r)} />;
}

function MoveDialog({ mode, onClose, order, onDone }: { mode: 'transfer' | 'merge' | null; onClose: () => void; order: Order; onDone: () => void }) {
  const floor = useFloor(mode ? order.branchId : null);
  const [target, setTarget] = useState('');
  useEffect(() => setTarget(''), [mode]);
  const m = useMutation({
    mutationFn: () => (mode === 'transfer' ? tenantApi.post(`/restaurant/orders/${order._id}/transfer`, { tableId: target }) : tenantApi.post(`/restaurant/orders/${order._id}/merge`, { fromOrderId: target })),
    onSuccess: () => (toast.success(mode === 'transfer' ? 'Moved to the new table' : 'Orders merged'), onDone(), onClose()),
    onError: toast.error,
  });
  if (!mode) return null;
  const free = (floor.data?.tables ?? []).filter((t) => t.status === 'free' || t.status === 'reserved');
  const others = [
    ...(floor.data?.tables ?? []).filter((t) => t.order && t.order._id !== order._id).map((t) => ({ id: t.order!._id, label: `Table ${t.name} · ${money(t.order!.amountMinor)}` })),
    ...(floor.data?.takeaway ?? []).filter((t) => t._id !== order._id).map((t) => ({ id: t._id, label: `Token ${t.token ?? '—'} · ${money(t.amountMinor)}` })),
  ];
  return (
    <Dialog open onClose={onClose} title={mode === 'transfer' ? 'Move to another table' : 'Merge another order into this one'}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!target} loading={m.isPending} onClick={() => m.mutate()}>{mode === 'transfer' ? 'Move' : 'Merge'}</Button></>}>
      {floor.isLoading ? <Skeleton className="h-9" /> : mode === 'transfer' ? (
        !free.length ? <p>No free tables right now.</p> : (
          <div className="grid grid-cols-4 gap-2">
            {free.map((t) => <button key={t._id} onClick={() => setTarget(t._id)} className={cn('h-14 rounded-[12px] border text-[15px] font-semibold transition', target === t._id ? 'brand-gradient border-transparent text-white' : 'border-line-strong bg-solid hover:border-brand/40')}>{t.name}<span className="block text-2xs font-normal opacity-70">{t.seats} seats</span></button>)}
          </div>
        )
      ) : !others.length ? <p>There are no other open orders.</p> : (
        <>
          <Select aria-label="Order to merge" value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="">Choose order…</option>{others.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
          </Select>
          <p className="mt-2 text-[12.5px] text-ink-3">Its items and KOTs move here and its table is freed.</p>
        </>
      )}
    </Dialog>
  );
}

function BillDialog({ order, onClose, onBilled }: { order: Order; onClose: () => void; onBilled: () => void }) {
  const can = useCan();
  const navigate = useNavigate();
  const branchName = useTenant((s) => s.session?.branches.find((b) => b.id === order.branchId)?.name);
  const billable = order.items.filter((i) => i.status !== 'cancelled' && !i.billedInvoiceId);
  const [sel, setSel] = useState<string[]>(billable.filter((i) => i.status !== 'new').map((i) => i._id));
  const [customer, setCustomer] = useState<PartyLite | null>(null);
  const [discount, setDiscount] = useState<number | null>(null);
  const chosen = billable.filter((i) => sel.includes(i._id));
  const subtotal = chosen.reduce((a, i) => a + i.totalMinor, 0);
  const split0 = chosen.length !== billable.length;
  const quote = useBillQuote(`/restaurant/orders/${order._id}/bill`, { itemIds: split0 ? sel : undefined, customerId: customer?._id, billDiscountMinor: discount || undefined }, chosen.length > 0 && !chosen.some((i) => i.status === 'new'));
  const due = quote.data?.totalMinor ?? Math.max(0, subtotal - (discount ?? 0));
  const [rows, setRows] = useState<PayRow[]>([{ method: 'cash', amountMinor: due }]);
  const [key] = useState(newKey);
  const [result, setResult] = useState<Invoice | null>(null);
  useEffect(() => setRows((r) => (r.length === 1 ? [{ ...r[0]!, amountMinor: due }] : r)), [due]);
  const split = chosen.length !== billable.length;
  const bill = useMutation({
    mutationFn: () => {
      const { payments, tenderedMinor } = toPayments(rows, due);
      return tenantApi.post<Invoice>(`/restaurant/orders/${order._id}/bill`, {
        itemIds: split ? sel : undefined, customerId: customer?._id, billDiscountMinor: discount || undefined, payments, tenderedMinor,
      }, { 'idempotency-key': key });
    },
    onSuccess: (inv) => (setResult(inv), toast.success(`Invoice ${inv.number} created`), onBilled()),
    onError: toast.error,
  });
  const unsentChosen = chosen.some((i) => i.status === 'new');
  if (result) {
    const done = () => (onClose(), split ? undefined : navigate('/app/restaurant'));
    return (
      <Dialog open onClose={done} title="Bill settled" footer={<><Link to={`/app/sales/${result._id}`}><Button icon={<ExternalLink className="size-4" />}>Open invoice</Button></Link><Button variant="primary" onClick={done}>{split ? 'Back to order' : 'Back to floor'}</Button></>}>
        <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="py-2 text-center">
          <p className="text-[13px] text-ink-3">{branchName} · {result.number}</p>
          <p className="mt-1 text-[32px] font-semibold tracking-tight tabular">{money(result.totalMinor)}</p>
          {!!result.changeMinor && <p className="text-[15px] font-semibold text-accent">Return change {money(result.changeMinor)}</p>}
          {!!result.balanceMinor && <p className="text-[13px] text-warning">{money(result.balanceMinor)} on credit</p>}
          {split && <p className="mt-2 text-[12.5px] text-ink-3">Remaining items stay on the order for the next bill.</p>}
        </motion.div>
      </Dialog>
    );
  }
  return (
    <Dialog open onClose={onClose} wide title={`Bill ${order.tableName ? `table ${order.tableName}` : `token ${order.token ?? ''}`}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" size="lg" disabled={!chosen.length || unsentChosen} loading={bill.isPending} onClick={() => bill.mutate()}>Settle {money(due)}</Button></>}>
      <div className="grid gap-5 md:grid-cols-2">
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <p className="text-[12px] font-semibold text-ink-3 uppercase">Items {split && <Badge tone="violet">split bill</Badge>}</p>
            <button className="text-[12px] text-brand" onClick={() => setSel(sel.length === billable.length ? [] : billable.map((i) => i._id))}>{sel.length === billable.length ? 'Select none' : 'Select all'}</button>
          </div>
          <ul className="max-h-72 space-y-1 overflow-y-auto">
            {billable.map((i) => (
              <li key={i._id} className="flex items-center gap-2 text-[13px]">
                <Checkbox className="flex-1" checked={sel.includes(i._id)} onChange={(e) => setSel(e.target.checked ? [...sel, i._id] : sel.filter((x) => x !== i._id))}
                  label={<span>{qty(i.qtyMilli)} × {i.name}{i.status === 'new' && <span className="ml-1 text-2xs text-danger">not sent</span>}</span>} />
                <span className="tabular">{money(i.totalMinor)}</span>
              </li>
            ))}
          </ul>
          {unsentChosen && <p className="mt-2 text-[12px] text-danger">Send unsent items to the kitchen or untick them first.</p>}
        </div>
        <div className="space-y-3">
          {can('crm.customer.view') && <Field label="Customer" optional hint={order.customer?.phone ? `Order phone ${order.customer.phone} is used if left blank` : 'Needed for credit or loyalty'}>{(f) => <PartyPicker kind="customers" id={f.id} value={customer} onChange={setCustomer} />}</Field>}
          <Field label="Bill discount" optional hint="Above your role's limit needs a manager">{(f) => <MoneyInput {...f} value={discount} onChange={setDiscount} />}</Field>
          <div className="rounded-[12px] bg-sunken/70 p-3 text-[13px]">
            <div className="flex justify-between"><span className="text-ink-3">Menu amount</span><span className="tabular">{money(subtotal)}</span></div>
            {!!discount && <div className="flex justify-between"><span className="text-ink-3">Discount</span><span className="tabular">− {money(discount)}</span></div>}
            <div className="mt-1 border-t border-line pt-1"><QuoteBreakup q={quote.data} /></div>
          </div>
          <PaymentsEditor rows={rows} onChange={setRows} dueMinor={due} />
        </div>
      </div>
    </Dialog>
  );
}
