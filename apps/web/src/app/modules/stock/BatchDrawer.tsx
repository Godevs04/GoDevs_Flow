import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { tenantApi } from '../../../lib/api';
import { date } from '../../../lib/format';
import { useCan } from '../../../lib/session';
import { Badge, Button, Drawer, ErrorState, Field, Input, Skeleton, qty, toast } from '../../../ui';
import { HOLD_STATUS, type Hold } from './QuarantinePage';

interface Trace {
  batch: { id: string; batchNo: string; status: 'active' | 'quarantined' | 'recalled'; statusReason?: string | null; mfgDate?: string | null; packedDate?: string | null; expiryDate?: string | null; bestBeforeDate?: string | null; product: { id: string; name: string; unit: string }; supplier?: { id: string; name: string } | null };
  stock: { warehouseId: string; warehouseName: string; qtyMilli: number }[]; holds: Hold[];
  receipts: { id: string; number: string; date: string; supplierName: string }[];
  bills: { id: string; number: string; date: string; customerName?: string | null; customerPhone?: string | null; qtyMilli: number; someReturned: boolean }[];
}
export const BATCH_STATUS = { active: { label: 'On sale', tone: 'positive' }, quarantined: { label: 'Kept back', tone: 'warning' }, recalled: { label: 'Recalled', tone: 'danger' } } as const;

/** Where a batch came from, where it is and who bought it. A stopped batch cannot be sold at any branch. */
export function BatchDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const qc = useQueryClient();
  const can = useCan();
  const [reason, setReason] = useState('');
  const q = useQuery({ queryKey: ['batch', id], queryFn: () => tenantApi.get<Trace>(`/stock/batches/${id}`), enabled: Boolean(id) });
  const set = useMutation({
    mutationFn: (status: Trace['batch']['status']) => tenantApi.post(`/stock/batches/${id}/status`, { status, reason }),
    onSuccess: (_r, status) => { toast.success(status === 'active' ? 'The batch may be sold again' : 'The batch can no longer be sold'); setReason(''); ['batch', 'stock-batches', 'products', 'product', 'stock'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] })); },
    onError: toast.error,
  });
  const t = q.data;
  const b = t?.batch;
  const ready = reason.trim().length >= 3;
  return (
    <Drawer open={Boolean(id)} onClose={() => (setReason(''), onClose())} width={560} title={b ? `Batch ${b.batchNo}` : 'Batch'} subtitle={b?.product.name}>
      {q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !t || !b ? <Skeleton className="h-60 w-full" /> : (
        <div className="space-y-5 text-[13px]">
          <div><Badge tone={BATCH_STATUS[b.status].tone}>{BATCH_STATUS[b.status].label}</Badge>{b.statusReason && b.status !== 'active' && <span className="ml-2 text-ink-2">{b.statusReason}</span>}</div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2">{([['Made on', b.mfgDate], ['Packed on', b.packedDate], ['Best before', b.bestBeforeDate], ['Expires on', b.expiryDate]] as const).filter(([, v]) => v).map(([k, v]) => <div key={k}><dt className="text-ink-3">{k}</dt><dd className="font-medium">{date(v!)}</dd></div>)}{b.supplier && <div><dt className="text-ink-3">Supplier</dt><dd className="font-medium">{b.supplier.name}</dd></div>}</dl>
          <Part title="In stock" empty="Nothing left">{t.stock.map((s) => <Row key={s.warehouseId} left={s.warehouseName} right={qty(s.qtyMilli, b.product.unit)} />)}</Part>
          {!!t.holds.length && <Part title="Kept back">{t.holds.map((h) => <Row key={h.id} left={`${h.number}: ${h.reason}`} sub={HOLD_STATUS[h.status].label} right={qty(h.qtyMilli)} />)}</Part>}
          {!!t.receipts.length && <Part title="Came with">{t.receipts.map((r) => <Row key={r.id} left={<Link className="font-medium text-brand hover:underline" to={`/app/purchases/${r.id}`}>{r.number}</Link>} sub={`${r.supplierName}, ${date(r.date)}`} />)}</Part>}
          {can('pos.sale.view') && <Part title={`Sold on ${t.bills.length} ${t.bills.length === 1 ? 'bill' : 'bills'}`} empty="Not sold yet">{t.bills.map((s, i) => <Row key={i} left={<Link className="font-medium text-brand hover:underline" to={`/app/sales/${s.id}`}>{s.number}</Link>} sub={[s.customerName, s.customerPhone, date(s.date), s.someReturned ? 'some returned' : ''].filter(Boolean).join(', ')} right={qty(s.qtyMilli)} />)}</Part>}
          {(b.status === 'active' ? can('inventory.hold.create') : can('inventory.hold.approve')) && (
            <div className="rounded-control border border-line p-3">
              <Field label={b.status === 'active' ? 'Stop selling this batch' : 'Allow selling it again'} hint="It counts at every branch at once">{(f) => <Input {...f} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason" />}</Field>
              <div className="mt-2 flex gap-2">
                {b.status === 'active' ? <><Button size="sm" disabled={!ready} loading={set.isPending} onClick={() => set.mutate('quarantined')}>Keep back</Button><Button size="sm" variant="danger" disabled={!ready} loading={set.isPending} onClick={() => set.mutate('recalled')}>Recall</Button></>
                  : <Button size="sm" variant="primary" disabled={!ready} loading={set.isPending} onClick={() => set.mutate('active')}>Put back on sale</Button>}
              </div>
            </div>
          )}
        </div>
      )}
    </Drawer>
  );
}
function Part({ title, empty, children }: { title: string; empty?: string; children: React.ReactNode[] }) {
  return <section><h3 className="mb-1 text-[13px] font-semibold">{title}</h3>{children.length ? <ul className="divide-y divide-line">{children}</ul> : <p className="text-ink-3">{empty}</p>}</section>;
}
function Row({ left, sub, right }: { left: React.ReactNode; sub?: string; right?: string }) {
  return <li className="flex items-start justify-between gap-3 py-1.5"><span className="min-w-0">{left}{sub && <span className="block text-[12px] text-ink-3">{sub}</span>}</span>{right && <b className="tabular">{right}</b>}</li>;
}
