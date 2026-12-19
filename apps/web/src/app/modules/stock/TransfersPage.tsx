import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { ArrowRight, PackageCheck, Plus, Trash2, Truck, Undo2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { ApiError, tenantApi } from '../../../lib/api';
import { dateTime } from '../../../lib/format';
import { useCan } from '../../../lib/session';
import { Badge, Button, Dialog, Drawer, EmptyState, ErrorState, Field, Input, PageHeader, Pager, Panel, ProductPicker, QtyInput, TableSkeleton, Tabs, qty, toast, type ProductLite } from '../../../ui';
import { BatchSelect, WarehouseSelect, statusLabel, statusTone, useDefaultWarehouse, useWarehouses, SerialPicker } from './common';

interface Transfer {
  _id: string; number: string; date: string; fromWarehouseId: string; toWarehouseId: string; status: 'in_transit' | 'received' | 'cancelled'; note?: string; receivedAt?: string;
  lines: { productId: string; name: string; sku: string; batchNo?: string; serialNos?: string[]; qtyMilli: number }[];
}

export function TransfersPage() {
  const can = useCan();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [status, setStatus] = useState('in_transit');
  const [pageNo, setPageNo] = useState(1);
  const [open, setOpen] = useState(params.get('new') === '1');
  const [acting, setActing] = useState<{ t: Transfer; action: 'receive' | 'cancel' } | null>(null);
  const whs = useWarehouses();
  const whName = new Map((whs.data ?? []).map((w) => [w._id, w.name]));
  const list = useQuery({
    queryKey: ['stock-transfers', status, pageNo],
    queryFn: () => tenantApi.get<{ items: Transfer[]; total: number; limit: number }>('/stock/transfers', { status: status === 'all' ? undefined : status, page: pageNo }),
    placeholderData: (p) => p,
  });
  const act = useMutation({
    mutationFn: (x: { t: Transfer; action: 'receive' | 'cancel' }) => tenantApi.post<Transfer>(`/stock/transfers/${x.t._id}/${x.action}`),
    onSuccess: (t, x) => {
      toast.success(x.action === 'receive' ? `${t.number} received into ${whName.get(t.toWarehouseId) ?? 'destination'}` : `${t.number} cancelled; stock returned`);
      ['stock-transfers', 'stock', 'products', 'stock-movements', 'stock-batches', 'stock-serials'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      setActing(null);
    },
    onError: (e) => (toast.error(e), setActing(null)),
  });
  const close = () => {
    setOpen(false);
    if (params.get('new')) setParams({}, { replace: true });
  };

  return (
    <>
      <PageHeader title="Stock transfers" description="Move stock between branches and godowns. Stock leaves the source on dispatch and lands only when the receiving side confirms."
        actions={can('inventory.transfer.create') && <Button variant="primary" icon={<Truck className="size-4" />} onClick={() => setOpen(true)}>New transfer</Button>} />
      <Panel flush>
        <div className="border-b border-line px-4 py-3">
          <Tabs value={status} onChange={(v) => (setStatus(v), setPageNo(1))} items={[{ value: 'in_transit', label: 'In transit' }, { value: 'received', label: 'Received' }, { value: 'cancelled', label: 'Cancelled' }, { value: 'all', label: 'All' }]} />
        </div>
        {list.isLoading ? <TableSkeleton cols={5} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data?.items.length ? (
          <EmptyState icon={<Truck className="size-6" />} title={status === 'in_transit' ? 'Nothing on the road' : 'No transfers here'}
            action={can('inventory.transfer.create') && <Button variant="primary" onClick={() => setOpen(true)}>Send stock</Button>} />
        ) : (
          <div className="divide-y divide-line">
            {list.data.items.map((t, i) => (
              <motion.div key={t._id} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 10) * 0.02 }} className="px-4 py-3">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-mono font-semibold">{t.number}</span>
                  <Badge tone={statusTone(t.status)}>{statusLabel(t.status)}</Badge>
                  <span className="flex items-center gap-2 text-[13px]">
                    <span className="rounded-full bg-sunken px-2.5 py-0.5 font-medium">{whName.get(t.fromWarehouseId) ?? '…'}</span>
                    <span className="relative flex w-14 items-center">
                      <span className="h-px w-full bg-gradient-to-r from-brand/30 to-accent/60" />
                      {t.status === 'in_transit' && <motion.span className="absolute size-1.5 rounded-full bg-brand" animate={{ left: ['0%', '95%'] }} transition={{ repeat: Infinity, duration: 1.6, ease: 'easeInOut' }} />}
                      <ArrowRight className="absolute -right-1 size-3.5 text-accent" />
                    </span>
                    <span className="rounded-full bg-accent-soft px-2.5 py-0.5 font-medium text-accent">{whName.get(t.toWarehouseId) ?? '…'}</span>
                  </span>
                  <span className="text-[12.5px] text-ink-3">{dateTime(t.date)}{t.receivedAt ? ` · received ${dateTime(t.receivedAt)}` : ''}</span>
                  {t.status === 'in_transit' && can('inventory.transfer.approve') && (
                    <span className="ml-auto flex gap-2">
                      <Button size="sm" variant="danger" icon={<Undo2 className="size-3.5" />} onClick={() => setActing({ t, action: 'cancel' })}>Cancel</Button>
                      <Button size="sm" variant="primary" icon={<PackageCheck className="size-3.5" />} onClick={() => setActing({ t, action: 'receive' })}>Receive</Button>
                    </span>
                  )}
                </div>
                <p className="mt-1.5 text-[12.5px] text-ink-2">
                  {t.lines.map((l, j) => <span key={j}>{j > 0 && ' · '}{l.name}{l.batchNo ? ` (${l.batchNo})` : ''}{l.serialNos?.length ? <span className="font-mono text-2xs text-ink-3"> [{l.serialNos.join(', ')}]</span> : null} <b className="tabular">× {qty(l.qtyMilli)}</b></span>)}
                </p>
                {t.note && <p className="mt-0.5 text-[12px] text-ink-3">{t.note}</p>}
              </motion.div>
            ))}
          </div>
        )}
        {list.data && <Pager page={pageNo} total={list.data.total} limit={list.data.limit} onPage={setPageNo} />}
      </Panel>
      <TransferDrawer open={open} onClose={close} />
      <Dialog open={Boolean(acting)} onClose={() => setActing(null)} title={acting?.action === 'receive' ? `Receive ${acting.t.number}?` : `Cancel ${acting?.t.number ?? ''}?`} tone={acting?.action === 'cancel' ? 'danger' : undefined}
        footer={<><Button onClick={() => setActing(null)}>Back</Button><Button variant={acting?.action === 'cancel' ? 'danger' : 'primary'} loading={act.isPending} onClick={() => acting && act.mutate(acting)}>{acting?.action === 'receive' ? 'Confirm receipt' : 'Cancel transfer'}</Button></>}>
        {acting?.action === 'receive' ? 'Confirm that every item listed arrived. Stock will be added to the destination now.' : 'Stock goes back to the source location. This cannot be undone.'}
      </Dialog>
    </>
  );
}

interface Line { key: number; product: ProductLite | null; qtyMilli: number | null; batchId: string; serialNos: string[] }
const newLine = (): Line => ({ key: Math.random(), product: null, qtyMilli: null, batchId: '', serialNos: [] });

function TransferDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const def = useDefaultWarehouse();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<Line[]>([newLine()]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    if (open) { setLines([newLine()]); setNote(''); setErrors({}); setTo(''); }
  }, [open]);
  useEffect(() => {
    if (!from && def) setFrom(def._id);
  }, [def, from]);
  const upd = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const valid = lines.filter((l) => l.product && l.qtyMilli);
  const save = useMutation({
    mutationFn: () => tenantApi.post<Transfer>('/stock/transfers', { fromWarehouseId: from, toWarehouseId: to, note: note || undefined, lines: valid.map((l) => ({ productId: l.product!._id, qtyMilli: l.qtyMilli!, batchId: l.batchId || undefined, ...(l.product!.tracking === 'serial' ? { serialNos: l.serialNos } : {}) })) }),
    onSuccess: (t) => {
      toast.success(`${t.number} dispatched`);
      ['stock-transfers', 'stock', 'products', 'stock-movements', 'stock-batches', 'stock-serials'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      onClose();
    },
    onError: (e) => (e instanceof ApiError && e.details?.fields ? setErrors(e.details.fields) : toast.error(e)),
  });
  return (
    <Drawer open={open} onClose={onClose} width={640} title="Send stock" subtitle="Stock is deducted from the source when you dispatch."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon={<Truck className="size-4" />} disabled={!from || !to || !valid.length} loading={save.isPending} onClick={() => save.mutate()}>Dispatch</Button></>}>
      <div className="grid grid-cols-[minmax(0,1fr)_auto_1fr] items-end gap-3">
        <Field label="From" error={errors.fromWarehouseId}>{(f) => <WarehouseSelect id={f.id} invalid={f.invalid} value={from} onChange={setFrom} />}</Field>
        <ArrowRight className="mb-2.5 size-4 text-ink-3" />
        <Field label="To" error={errors.toWarehouseId}>{(f) => <WarehouseSelect id={f.id} invalid={f.invalid} value={to} onChange={setTo} exclude={from} />}</Field>
        <Field label="Note" optional className="col-span-3">{(f) => <Input {...f} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Vehicle number, carrier or reason" />}</Field>
      </div>
      <div className="mt-4 space-y-2">
        {lines.map((l, i) => (
          <div key={l.key} className="rounded-[12px] border border-line bg-solid/70 p-2.5">
            <div className="flex gap-2">
              <ProductPicker className="flex-1" value={l.product} onChange={(p) => upd(l.key, { product: p, batchId: '', serialNos: [], qtyMilli: p?.tracking === 'serial' ? null : l.qtyMilli })} />
              <QtyInput className="w-32" aria-label={l.product?.tracking === 'serial' ? 'Quantity (from serial numbers)' : 'Quantity'} unit={l.product?.unit} value={l.qtyMilli} onChange={(v) => { if (l.product?.tracking !== 'serial') upd(l.key, { qtyMilli: v }); }}
                onKeyDown={(e) => { if (e.key === 'Enter' && i === lines.length - 1 && l.product && l.qtyMilli) { e.preventDefault(); setLines([...lines, newLine()]); } }} />
              <Button size="sm" variant="ghost" className="mt-1" aria-label="Remove line" icon={<Trash2 className="size-3.5" />} onClick={() => setLines(lines.length > 1 ? lines.filter((x) => x.key !== l.key) : [newLine()])} />
            </div>
            {l.product?.tracking === 'batch' && <div className="mt-2"><BatchSelect productId={l.product._id} warehouseId={from} value={l.batchId} onChange={(v) => upd(l.key, { batchId: v })} /></div>}
            {l.product?.tracking === 'serial' && <div className="mt-2"><SerialPicker productId={l.product._id} warehouseId={from} value={l.serialNos} label="Units to send" onChange={(v) => upd(l.key, { serialNos: v, qtyMilli: v.length ? v.length * 1000 : null })} /></div>}
          </div>
        ))}
      </div>
      <Button size="sm" variant="ghost" className="mt-2" icon={<Plus className="size-3.5" />} onClick={() => setLines([...lines, newLine()])}>Add line</Button>
    </Drawer>
  );
}
