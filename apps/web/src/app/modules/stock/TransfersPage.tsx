import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { ArrowRight, Check, HandHelping, PackageCheck, Plus, Trash2, Truck, Undo2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { ApiError, postOnce, tenantApi } from '../../../lib/api';
import { dateTime } from '../../../lib/format';
import { useCan } from '../../../lib/session';
import { Badge, Button, Dialog, Drawer, EmptyState, ErrorState, Field, Input, PageHeader, Pager, Panel, ProductPicker, QtyInput, Select, TableSkeleton, Tabs, qty, toast, type ProductLite } from '../../../ui';
import { BatchSelect, statusLabel, statusTone, useDefaultWarehouse, SerialPicker } from './common';
import { SizeQtyDialog, isDesign } from './sizes';

interface Transfer {
  id: string; number: string; date: string; fromWarehouseId: string; toWarehouseId: string; status: 'requested' | 'approved' | 'rejected' | 'in_transit' | 'received' | 'cancelled'; note?: string; decisionNote?: string | null; receivedAt?: string;
  fromName?: string; toName?: string; mySide?: { from: boolean; to: boolean };
  lines: { productId: string; name: string; sku: string; batchNo?: string; serialNos?: string[]; qtyMilli: number; requestedQtyMilli?: number | null; receivedQtyMilli?: number | null; damagedQtyMilli?: number | null }[];
}
type Step = 'receive' | 'cancel' | 'approve' | 'reject' | 'dispatch';
const REFRESH = ['stock-transfers', 'stock', 'products', 'product', 'stock-movements', 'stock-batches', 'stock-serials'];

export function TransfersPage() {
  const can = useCan();
  const [params, setParams] = useSearchParams();
  const [status, setStatus] = useState('in_transit');
  const [pageNo, setPageNo] = useState(1);
  const [open, setOpen] = useState(params.get('new') === '1');
  const [acting, setActing] = useState<{ t: Transfer; step: Step } | null>(null);
  const [mode, setMode] = useState<'send' | 'ask'>('send');
  const list = useQuery({
    queryKey: ['stock-transfers', status, pageNo],
    queryFn: () => tenantApi.get<{ items: Transfer[]; total: number; limit: number; open?: Record<string, number> }>('/stock/transfers', { status: status === 'all' ? undefined : status, page: pageNo }),
    placeholderData: (p) => p,
  });
  const close = () => {
    setOpen(false);
    if (params.get('new')) setParams({}, { replace: true });
  };

  return (
    <>
      <PageHeader title="Stock transfers" description="Move stock between branches and godowns. Stock leaves the source on dispatch and lands only when the receiving side confirms."
        actions={can('inventory.transfer.create') && <><Button icon={<HandHelping className="size-4" />} onClick={() => (setMode('ask'), setOpen(true))}>Ask for stock</Button><Button variant="primary" icon={<Truck className="size-4" />} onClick={() => (setMode('send'), setOpen(true))}>New transfer</Button></>} />
      <Panel flush>
        <div className="border-b border-line px-4 py-3">
          <Tabs value={status} onChange={(v) => (setStatus(v), setPageNo(1))} items={[{ value: 'requested', label: 'Asked for', count: list.data?.open?.requested }, { value: 'approved', label: 'To send', count: list.data?.open?.approved }, { value: 'in_transit', label: 'In transit', count: list.data?.open?.in_transit }, { value: 'received', label: 'Received' }, { value: 'cancelled', label: 'Cancelled' }, { value: 'all', label: 'All' }]} />
        </div>
        {list.isLoading ? <TableSkeleton cols={5} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data?.items.length ? (
          <EmptyState icon={<Truck className="size-6" />} title={status === 'in_transit' ? 'Nothing on the road' : 'No transfers here'}
            action={can('inventory.transfer.create') && <Button variant="primary" onClick={() => (setMode('send'), setOpen(true))}>Send stock</Button>} />
        ) : (
          <div className="divide-y divide-line">
            {list.data.items.map((t, i) => (
              <motion.div key={t.id} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 10) * 0.02 }} className="px-4 py-3">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-mono font-semibold">{t.number}</span>
                  <Badge tone={statusTone(t.status)}>{statusLabel(t.status)}</Badge>
                  <span className="flex items-center gap-2 text-[13px]">
                    <span className="rounded-full bg-sunken px-2.5 py-0.5 font-medium">{t.fromName ?? '…'}</span>
                    <span className="relative flex w-14 items-center">
                      <span className="h-px w-full bg-brand/30" />
                      {t.status === 'in_transit' && <motion.span className="absolute size-1.5 rounded-full bg-brand" animate={{ left: ['0%', '95%'] }} transition={{ repeat: Infinity, duration: 1.6, ease: 'easeInOut' }} />}
                      <ArrowRight className="absolute -right-1 size-3.5 text-accent" />
                    </span>
                    <span className="rounded-full bg-accent-soft px-2.5 py-0.5 font-medium text-accent">{t.toName ?? '…'}</span>
                  </span>
                  <span className="text-[12.5px] text-ink-3">{dateTime(t.date)}{t.receivedAt ? ` · received ${dateTime(t.receivedAt)}` : ''}</span>
                  <span className="ml-auto flex flex-wrap gap-2"><Steps t={t} onStep={(step) => setActing({ t, step })} /></span>
                </div>
                <p className="mt-1.5 text-[12.5px] text-ink-2">
                  {t.lines.map((l, j) => <span key={j}>{j > 0 && ' · '}{l.name}{l.batchNo ? ` (${l.batchNo})` : ''}{l.serialNos?.length ? <span className="font-mono text-2xs text-ink-3"> [{l.serialNos.join(', ')}]</span> : null} <b className="tabular">× {qty(l.qtyMilli)}</b>{l.requestedQtyMilli != null && l.requestedQtyMilli !== l.qtyMilli ? ` (asked ${qty(l.requestedQtyMilli)})` : ''}{l.receivedQtyMilli != null && l.receivedQtyMilli !== l.qtyMilli ? <span className="text-warning"> ({qty(l.receivedQtyMilli)} arrived{l.damagedQtyMilli ? `, ${qty(l.damagedQtyMilli)} damaged` : ''})</span> : null}</span>)}
                </p>
                {(t.note || t.decisionNote) && <p className="mt-0.5 text-[12px] text-ink-3">{[t.note, t.decisionNote].filter(Boolean).join(' · ')}</p>}
              </motion.div>
            ))}
          </div>
        )}
        {list.data && <Pager page={pageNo} total={list.data.total} limit={list.data.limit} onPage={setPageNo} />}
      </Panel>
      <TransferDrawer open={open} ask={mode === 'ask'} onClose={close} />
      {acting && <StepDialog key={`${acting.t.id}-${acting.step}`} t={acting.t} step={acting.step} onClose={() => setActing(null)} />}
    </>
  );
}

/** What this person may do next: the sending side agrees and sends, the receiving side receives. */
function Steps({ t, onStep }: { t: Transfer; onStep: (s: Step) => void }) {
  const can = useCan();
  const side = t.mySide ?? { from: true, to: true };
  const approve = can('inventory.transfer.approve');
  const create = can('inventory.transfer.create');
  const cancel = t.status === 'in_transit' ? approve && side.from : (t.status === 'requested' || t.status === 'approved') && ((create && side.to) || (approve && side.from));
  return (
    <>
      {cancel && <Button size="sm" variant="danger" icon={<Undo2 className="size-3.5" />} onClick={() => onStep('cancel')}>{t.status === 'in_transit' ? 'Cancel' : 'Withdraw'}</Button>}
      {t.status === 'requested' && approve && side.from && <><Button size="sm" icon={<X className="size-3.5" />} onClick={() => onStep('reject')}>Refuse</Button><Button size="sm" variant="primary" icon={<Check className="size-3.5" />} onClick={() => onStep('approve')}>Agree</Button></>}
      {t.status === 'approved' && create && side.from && <Button size="sm" variant="primary" icon={<Truck className="size-3.5" />} onClick={() => onStep('dispatch')}>Send</Button>}
      {t.status === 'in_transit' && approve && side.to && <Button size="sm" variant="primary" icon={<PackageCheck className="size-3.5" />} onClick={() => onStep('receive')}>Receive</Button>}
    </>
  );
}

const STEP: Record<Step, { title: string; button: string; done: string }> = {
  approve: { title: 'Agree to', button: 'Agree', done: 'agreed' }, reject: { title: 'Refuse', button: 'Refuse', done: 'refused' }, dispatch: { title: 'Send', button: 'Send', done: 'sent' },
  receive: { title: 'Receive', button: 'Confirm receipt', done: 'received' }, cancel: { title: 'Cancel', button: 'Cancel transfer', done: 'cancelled' },
};
function StepDialog({ t, step, onClose }: { t: Transfer; step: Step; onClose: () => void }) {
  const qc = useQueryClient();
  const [note, setNote] = useState('');
  const [amounts, setAmounts] = useState(() => t.lines.map((l) => l.qtyMilli as number | null));
  const [damaged, setDamaged] = useState(() => t.lines.map(() => null as number | null));
  const [serials, setSerials] = useState<Record<number, string[]>>({});
  // Only the serial numbers must be chosen by hand. Batches that expire first go first.
  const kinds = useQuery({ queryKey: ['transfer-kinds', t.id], enabled: step === 'dispatch', queryFn: () => Promise.all(t.lines.map((l) => tenantApi.get<{ product: ProductLite }>(`/products/${l.productId}`).then((r) => r.product.tracking))) });
  const byLine = <T,>(fn: (i: number) => T) => t.lines.map((_l, index) => fn(index));
  const body = {
    approve: () => ({ approve: true, note: note || undefined, lines: byLine((index) => ({ index, qtyMilli: amounts[index] ?? 0 })) }),
    reject: () => ({ approve: false, note }),
    dispatch: () => ({ lines: byLine((index) => (kinds.data?.[index] === 'serial' ? { index, qtyMilli: (serials[index]?.length ?? 0) * 1000, serialNos: serials[index] ?? [] } : { index, qtyMilli: amounts[index] ?? 0 })).filter((l) => l.qtyMilli > 0) }),
    receive: () => ({ note: note || undefined, lines: byLine((index) => ({ index, receivedQtyMilli: amounts[index] ?? 0, damagedQtyMilli: damaged[index] ?? 0 })) }),
    cancel: () => ({}),
  }[step];
  const act = useMutation({
    mutationFn: () => tenantApi.post<Transfer & { adjustments?: { number: string }[] }>(`/stock/transfers/${t.id}/${step === 'approve' || step === 'reject' ? 'decide' : step}`, body()),
    onSuccess: (r) => { toast.success(`${t.number} ${STEP[step].done}${r.adjustments?.length ? `. The difference is written off in ${r.adjustments.map((a) => a.number).join(', ')}` : ''}`); REFRESH.forEach((k) => void qc.invalidateQueries({ queryKey: [k] })); onClose(); },
    onError: toast.error,
  });
  const danger = step === 'cancel' || step === 'reject';
  const counts = step === 'approve' || step === 'dispatch' || step === 'receive';
  const short = step === 'receive' ? t.lines.some((l, i) => (amounts[i] ?? 0) + (damaged[i] ?? 0) < l.qtyMilli || (damaged[i] ?? 0) > 0) : false;
  const tooMany = t.lines.some((l, i) => (amounts[i] ?? 0) + (step === 'receive' ? damaged[i] ?? 0 : 0) > l.qtyMilli);
  const nothing = step !== 'receive' && counts && t.lines.every((_l, i) => !(amounts[i] ?? 0));
  return (
    <Dialog open wide={counts} onClose={onClose} title={`${STEP[step].title} ${t.number}?`} tone={danger ? 'danger' : undefined}
      footer={<><Button onClick={onClose}>Back</Button><Button variant={danger ? 'danger' : 'primary'} disabled={(step === 'reject' && note.trim().length < 3) || (counts && tooMany) || nothing || (step === 'dispatch' && !kinds.data)} loading={act.isPending} onClick={() => act.mutate()}>{STEP[step].button}</Button></>}>
      {step === 'cancel' && <p>{t.status === 'in_transit' ? 'Stock goes back to the source location. This cannot be undone.' : 'The request is withdrawn. Nothing has been sent yet.'}</p>}
      {step === 'receive' && <p className="mb-3 text-[13px]">Count what arrived. If everything did, just confirm. What is missing or damaged is written off and stays visible on the transfer.</p>}
      {step === 'approve' && <p className="mb-3 text-[13px]">You may agree to less than was asked. Nothing leaves your stock until it is sent.</p>}
      {step === 'dispatch' && <p className="mb-3 text-[13px]">Stock leaves {t.fromName ?? 'the source'} now. For items with batches, the one that expires first is taken.</p>}
      {counts && (
        <table className="w-full text-[13px]">
          <thead><tr className="text-left text-[12px] text-ink-3"><th className="py-1.5 font-medium">Item</th><th className="py-1.5 text-right font-medium">{step === 'receive' ? 'Sent' : step === 'approve' ? 'Asked for' : 'Agreed'}</th><th className="w-32 py-1.5 pl-3 font-medium">{step === 'receive' ? 'Arrived good' : 'Send'}</th>{step === 'receive' && <th className="w-32 py-1.5 pl-3 font-medium">Damaged</th>}</tr></thead>
          <tbody>{t.lines.map((l, i) => (
            <tr key={i} className="border-t border-line align-top">
              <td className="py-2">{l.name}{l.batchNo ? <span className="block text-2xs text-ink-3">Batch {l.batchNo}</span> : null}
                {step === 'dispatch' && kinds.data?.[i] === 'serial' && <SerialPicker productId={l.productId} warehouseId={t.fromWarehouseId} value={serials[i] ?? []} label="Units to send" onChange={(v) => setSerials({ ...serials, [i]: v })} />}</td>
              <td className="py-2 text-right tabular">{qty(l.qtyMilli)}</td>
              <td className="py-1.5 pl-3">{step === 'dispatch' && kinds.data?.[i] === 'serial' ? <b className="tabular">{serials[i]?.length ?? 0}</b> : <QtyInput aria-label={`${step === 'receive' ? 'Arrived' : 'Send'}: ${l.name}`} disabled={step === 'receive' && Boolean(l.serialNos?.length)} invalid={(amounts[i] ?? 0) > l.qtyMilli} value={amounts[i]!} onChange={(v) => setAmounts(amounts.map((x, j) => (j === i ? v : x)))} />}</td>
              {step === 'receive' && <td className="py-1.5 pl-3"><QtyInput aria-label={`Damaged: ${l.name}`} disabled={Boolean(l.serialNos?.length)} value={damaged[i]!} onChange={(v) => { setDamaged(damaged.map((x, j) => (j === i ? v : x))); setAmounts(amounts.map((x, j) => (j === i && (x ?? 0) + (v ?? 0) > l.qtyMilli ? Math.max(0, l.qtyMilli - (v ?? 0)) : x))); }} /></td>}
            </tr>
          ))}</tbody>
        </table>
      )}
      {short && <p role="status" className="mt-2 text-[13px] text-warning">Less arrived in good state than was sent. The difference is written off at your location.</p>}
      {step !== 'cancel' && step !== 'dispatch' && <Field label={step === 'reject' ? 'Why not' : 'Note'} optional={step !== 'reject'} className="mt-3">{(f) => <Input {...f} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>}
    </Dialog>
  );
}

interface Place { id: string; name: string; branchName: string; mine: boolean }

interface Line { key: number; product: ProductLite | null; qtyMilli: number | null; batchId: string; serialNos: string[] }
const newLine = (): Line => ({ key: Math.random(), product: null, qtyMilli: null, batchId: '', serialNos: [] });

function TransferDrawer({ open, ask, onClose }: { open: boolean; ask: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const def = useDefaultWarehouse();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<Line[]>([newLine()]);
  const [sizing, setSizing] = useState<{ key: number; id: string } | null>(null);
  // Any place can be asked for goods or sent goods, also one of a branch this person does not work at.
  const places = useQuery({ queryKey: ['transfer-places'], queryFn: () => tenantApi.get<{ items: Place[] }>('/stock/transfer-places'), enabled: open });
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    if (open) { setLines([newLine()]); setNote(''); setErrors({}); setFrom(ask ? '' : def?.id ?? ''); setTo(ask ? def?.id ?? '' : ''); }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- starts afresh each time it opens
  }, [open, ask]);
  useEffect(() => {
    if (def && !ask && !from) setFrom(def.id);
    if (def && ask && !to) setTo(def.id);
  }, [def, from, to, ask]);
  const upd = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const valid = lines.filter((l) => l.product && l.qtyMilli);
  const save = useMutation({
    mutationFn: () => postOnce<Transfer>(ask ? '/stock/transfers/request' : '/stock/transfers', { fromWarehouseId: from, toWarehouseId: to, note: note || undefined, lines: valid.map((l) => ({ productId: l.product!.id, qtyMilli: l.qtyMilli!, ...(ask ? {} : { batchId: l.batchId || undefined, ...(l.product!.tracking === 'serial' ? { serialNos: l.serialNos } : {}) }) })) }),
    onSuccess: (t) => {
      toast.success(`${t.number} ${ask ? 'asked for. The other side decides.' : 'dispatched'}`);
      REFRESH.forEach((k) => void qc.invalidateQueries({ queryKey: [k] }));
      onClose();
    },
    onError: (e) => (e instanceof ApiError && e.details?.fields ? setErrors(e.details.fields) : toast.error(e)),
  });
  return (
    <Drawer open={open} onClose={onClose} width={640} title={ask ? 'Ask for stock' : 'Send stock'} subtitle={ask ? 'Nothing moves until the other side agrees and sends it.' : 'Stock is deducted from the source when you dispatch.'}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon={<Truck className="size-4" />} disabled={!from || !to || !valid.length} loading={save.isPending} onClick={() => save.mutate()}>{ask ? 'Ask' : 'Dispatch'}</Button></>}>
      <div className="grid grid-cols-[minmax(0,1fr)_auto_1fr] items-end gap-3">
        <Field label="From" error={errors.fromWarehouseId}>{(f) => <PlaceSelect id={f.id} invalid={f.invalid} places={places.data?.items} mine={!ask} value={from} onChange={setFrom} exclude={ask ? to : ''} />}</Field>
        <ArrowRight className="mb-2.5 size-4 text-ink-3" />
        <Field label="To" error={errors.toWarehouseId}>{(f) => <PlaceSelect id={f.id} invalid={f.invalid} places={places.data?.items} mine={ask} value={to} onChange={setTo} exclude={ask ? '' : from} />}</Field>
        <Field label="Note" optional className="col-span-3">{(f) => <Input {...f} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Vehicle number, carrier or reason" />}</Field>
      </div>
      <div className="mt-4 space-y-2">
        {lines.map((l, i) => (
          <div key={l.key} className="rounded-control border border-line bg-solid/70 p-2.5">
            <div className="flex gap-2">
              <ProductPicker className="flex-1" value={l.product} onChange={(p) => (isDesign(p) ? setSizing({ key: l.key, id: p!.id }) : upd(l.key, { product: p, batchId: '', serialNos: [], qtyMilli: p?.tracking === 'serial' && !ask ? null : l.qtyMilli }))} />
              <QtyInput className="w-32" aria-label={!ask && l.product?.tracking === 'serial' ? 'Quantity (from serial numbers)' : 'Quantity'} unit={l.product?.unit} value={l.qtyMilli} onChange={(v) => { if (ask || l.product?.tracking !== 'serial') upd(l.key, { qtyMilli: v }); }}
                onKeyDown={(e) => { if (e.key === 'Enter' && i === lines.length - 1 && l.product && l.qtyMilli) { e.preventDefault(); setLines([...lines, newLine()]); } }} />
              <Button size="sm" variant="ghost" className="mt-1" aria-label="Remove line" icon={<Trash2 className="size-3.5" />} onClick={() => setLines(lines.length > 1 ? lines.filter((x) => x.key !== l.key) : [newLine()])} />
            </div>
            {!ask && l.product?.tracking === 'batch' && <div className="mt-2"><BatchSelect productId={l.product.id} warehouseId={from} value={l.batchId} onChange={(v) => upd(l.key, { batchId: v })} /></div>}
            {!ask && l.product?.tracking === 'serial' && <div className="mt-2"><SerialPicker productId={l.product.id} warehouseId={from} value={l.serialNos} label="Units to send" onChange={(v) => upd(l.key, { serialNos: v, qtyMilli: v.length ? v.length * 1000 : null })} /></div>}
          </div>
        ))}
      </div>
      <Button size="sm" variant="ghost" className="mt-2" icon={<Plus className="size-3.5" />} onClick={() => setLines([...lines, newLine()])}>Add line</Button>
      {sizing && <SizeQtyDialog productId={sizing.id} action="Add to the transfer" onClose={() => setSizing(null)} onDone={(picks) => {
        setLines((ls) => [...ls.filter((x) => x.key !== sizing.key && x.product), ...picks.map((p) => ({ ...newLine(), product: p.product, qtyMilli: p.qtyMilli }))]);
        setSizing(null);
      }} />}
    </Drawer>
  );
}

function PlaceSelect({ id, invalid, places, mine, value, onChange, exclude }: { id?: string; invalid?: boolean; places?: Place[]; mine: boolean; value: string; onChange: (v: string) => void; exclude: string }) {
  const list = (places ?? []).filter((p) => p.id !== exclude && (!mine || p.mine));
  return <Select id={id} invalid={invalid} value={value} onChange={(e) => onChange(e.target.value)}>{!value && <option value="">Choose location…</option>}{list.map((p) => <option key={p.id} value={p.id}>{p.name}, {p.branchName}</option>)}</Select>;
}
