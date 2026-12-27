import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ApiError, postOnce, tenantApi } from '../../../lib/api';
import { date, dateTime } from '../../../lib/format';
import { useCan } from '../../../lib/session';
import { Badge, Button, Dialog, Drawer, EmptyState, ErrorState, Field, Input, PageHeader, Pager, Panel, ProductPicker, QtyInput, Select, Skeleton, Table, TableSkeleton, Tabs, Td, Th, qty, toast, type ProductLite } from '../../../ui';
import { BatchSelect, WarehouseSelect, useDefaultWarehouse } from './common';

export interface Hold {
  id: string; number: string; createdAt: string; status: 'open' | 'released' | 'written_off' | 'returned_to_supplier'; qtyMilli: number; reason: string; note?: string | null; decidedAt?: string | null; resultNumber?: string | null;
  product: { id: string; name: string; sku: string; unit: string }; warehouse: { id: string; name: string }; batch?: { id: string; batchNo: string; expiryDate?: string | null } | null;
}
export const HOLD_STATUS: Record<Hold['status'], { label: string; tone: 'warning' | 'positive' | 'danger' | 'info' }> = { open: { label: 'Kept back', tone: 'warning' }, released: { label: 'Back on sale', tone: 'positive' }, written_off: { label: 'Written off', tone: 'danger' }, returned_to_supplier: { label: 'Returned to supplier', tone: 'info' } };
const REFRESH = ['stock-holds', 'stock', 'products', 'product', 'stock-batches', 'batch', 'stock-movements'];

/** Goods that are in the shop but not for sale until somebody has decided. */
export function QuarantinePage() {
  const can = useCan();
  const [params, setParams] = useSearchParams();
  const [status, setStatus] = useState('open');
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(params.get('new') === '1');
  const [deciding, setDeciding] = useState<string | null>(null);
  const list = useQuery({ queryKey: ['stock-holds', status, page], queryFn: () => tenantApi.get<{ items: Hold[]; total: number; limit: number; open: number }>('/stock/holds', { status: status === 'all' ? undefined : status, page }), placeholderData: (p) => p });
  return (
    <>
      <PageHeader title="Quarantine" description="Goods that are here but not for sale: damaged, returned or to be checked. They count as stock until you release them, write them off or send them back."
        actions={can('inventory.hold.create') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setAdding(true)}>Keep goods back</Button>} />
      <Panel flush>
        <div className="border-b border-line px-4 py-3"><Tabs value={status} onChange={(v) => (setStatus(v), setPage(1))} items={[{ value: 'open', label: list.data ? `To decide (${list.data.open})` : 'To decide' }, { value: 'released', label: 'Back on sale' }, { value: 'written_off', label: 'Written off' }, { value: 'returned_to_supplier', label: 'Returned' }, { value: 'all', label: 'All' }]} /></div>
        {list.isLoading ? <TableSkeleton cols={5} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data?.items.length ? <EmptyState icon={<ShieldAlert className="size-6" />} title={status === 'open' ? 'Nothing is waiting for a decision' : 'Nothing here'} /> : (
          <Table>
            <thead><tr><Th>Item</Th><Th>Reason</Th><Th>Location</Th><Th align="right">Qty</Th><Th>Status</Th><Th /></tr></thead>
            <tbody>{list.data.items.map((h) => (
              <tr key={h.id} className="border-t border-line">
                <Td><Link to={`/app/products/${h.product.id}`} className="font-medium hover:text-brand">{h.product.name}</Link><p className="font-mono text-2xs text-ink-3">{h.number} · {h.product.sku}{h.batch ? ` · batch ${h.batch.batchNo}` : ''}</p></Td>
                <Td className="text-ink-2">{h.reason}<p className="text-2xs text-ink-3">{dateTime(h.createdAt)}</p></Td>
                <Td className="text-ink-2">{h.warehouse.name}</Td>
                <Td align="right" className="font-medium">{qty(h.qtyMilli, h.product.unit)}</Td>
                <Td><Badge tone={HOLD_STATUS[h.status].tone}>{HOLD_STATUS[h.status].label}</Badge>{h.resultNumber && <p className="font-mono text-2xs text-ink-3">{h.resultNumber}</p>}</Td>
                <Td align="right">{h.status === 'open' && can('inventory.hold.approve') && <Button size="sm" onClick={() => setDeciding(h.id)}>Decide</Button>}</Td>
              </tr>
            ))}</tbody>
          </Table>
        )}
        {list.data && <Pager page={page} total={list.data.total} limit={list.data.limit} onPage={setPage} />}
      </Panel>
      {adding && <HoldDialog onClose={() => { setAdding(false); if (params.get('new')) setParams({}, { replace: true }); }} />}
      {deciding && <DecideDialog id={deciding} onClose={() => setDeciding(null)} />}
    </>
  );
}

function HoldDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const def = useDefaultWarehouse();
  const [wh, setWh] = useState('');
  const warehouseId = wh || def?.id || '';
  const [product, setProduct] = useState<ProductLite | null>(null);
  const [batchId, setBatchId] = useState('');
  const [n, setN] = useState<number | null>(1000);
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: () => postOnce<Hold>('/stock/holds', { warehouseId, productId: product!.id, batchId: batchId || undefined, qtyMilli: n, reason }),
    onSuccess: (h) => { toast.success(`${h.number}: no longer for sale`); REFRESH.forEach((k) => void qc.invalidateQueries({ queryKey: [k] })); onClose(); },
    onError: (e) => (e instanceof ApiError && e.details?.fields ? setErrors(e.details.fields) : toast.error(e)),
  });
  return (
    <Drawer open onClose={onClose} title="Keep goods back" subtitle="They stay in stock, but nobody can sell them until you decide." footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!product || !n || reason.trim().length < 3 || (product.tracking === 'batch' && !batchId)} loading={save.isPending} onClick={() => save.mutate()}>Keep back</Button></>}>
      <div className="grid gap-3.5 sm:grid-cols-2">
        <Field label="Item" className="sm:col-span-2" error={errors.productId}>{(f) => <ProductPicker id={f.id} value={product} onChange={(p) => (setProduct(p), setBatchId(''))} />}</Field>
        <Field label="Location" error={errors.warehouseId}>{(f) => <WarehouseSelect id={f.id} value={warehouseId} onChange={setWh} />}</Field>
        <Field label="Quantity" error={errors.qtyMilli}>{(f) => <QtyInput {...f} unit={product?.unit} value={n} onChange={setN} />}</Field>
        {product?.tracking === 'batch' && <Field label="Batch" className="sm:col-span-2" error={errors.batchId}>{(f) => <BatchSelect id={f.id} productId={product.id} warehouseId={warehouseId} value={batchId} onChange={setBatchId} />}</Field>}
        <Field label="Reason" className="sm:col-span-2" error={errors.reason}>{(f) => <Input {...f} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Sole came off, torn pack, waiting for the supplier" />}</Field>
      </div>
    </Drawer>
  );
}

type Action = 'release' | 'return_to_supplier' | 'write_off';
function DecideDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient();
  const can = useCan();
  const q = useQuery({ queryKey: ['stock-holds', 'one', id], queryFn: () => tenantApi.get<{ hold: Hold; receipts: { id: string; number: string; date: string; supplierName: string; supplierInvoiceNo?: string | null; leftMilli: number }[] }>(`/stock/holds/${id}`) });
  const [action, setAction] = useState<Action>('release');
  const [reason, setReason] = useState('damage');
  const [receiptId, setReceiptId] = useState('');
  const [note, setNote] = useState('');
  const h = q.data?.hold;
  const receipts = q.data?.receipts ?? [];
  const save = useMutation({
    mutationFn: () => tenantApi.post<Hold>(`/stock/holds/${id}/decide`, { action, note: note || undefined, ...(action === 'write_off' ? { reason } : {}), ...(action === 'return_to_supplier' ? { receiptId } : {}) }),
    onSuccess: (r) => { toast.success(`${r.number}: ${HOLD_STATUS[r.status].label.toLowerCase()}${r.resultNumber ? ` (${r.resultNumber})` : ''}`); [...REFRESH, 'purchases', 'purchase', 'stock-adjustments'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] })); onClose(); },
    onError: toast.error,
  });
  return (
    <Dialog open onClose={onClose} title={h ? `What happens to ${h.product.name}?` : 'Decide'}
      footer={<><Button onClick={onClose}>Back</Button><Button variant={action === 'write_off' ? 'danger' : 'primary'} disabled={!h || (action === 'return_to_supplier' && !receiptId)} loading={save.isPending} onClick={() => save.mutate()}>{{ release: 'Put back on sale', write_off: 'Write off', return_to_supplier: 'Return to supplier' }[action]}</Button></>}>
      {q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !h ? <Skeleton className="h-32 w-full" /> : (
        <div className="grid gap-3.5">
          <p className="text-[13px] text-ink-2">{qty(h.qtyMilli, h.product.unit)} at {h.warehouse.name}{h.batch ? `, batch ${h.batch.batchNo}` : ''}. Kept back because: {h.reason}</p>
          <Field label="Decision">{(f) => <Select {...f} value={action} onChange={(e) => setAction(e.target.value as Action)}>
            <option value="release">Good again: put back on sale</option>
            {can('purchasing.return.create') && <option value="return_to_supplier">Send back to the supplier</option>}
            {can('inventory.adjustment.create') && <option value="write_off">Write off as a loss</option>}
          </Select>}</Field>
          {action === 'write_off' && <Field label="Loss is">{(f) => <Select {...f} value={reason} onChange={(e) => setReason(e.target.value)}><option value="damage">Damaged</option><option value="expiry">Expired</option><option value="wastage">Wastage</option><option value="other">Other</option></Select>}</Field>}
          {action === 'return_to_supplier' && (receipts.length ? <Field label="It came with" hint="The return reduces what you owe on this bill">{(f) => <Select {...f} value={receiptId} onChange={(e) => setReceiptId(e.target.value)}><option value="">Choose the purchase…</option>{receipts.map((r) => <option key={r.id} value={r.id}>{r.supplierName}, {r.supplierInvoiceNo || r.number}, {date(r.date)} ({qty(r.leftMilli)} left)</option>)}</Select>}</Field>
            : <p role="status" className="text-[13px] text-warning">No purchase of this item at this location is left to return against.</p>)}
          <Field label="Note" optional>{(f) => <Input {...f} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
        </div>
      )}
    </Dialog>
  );
}
