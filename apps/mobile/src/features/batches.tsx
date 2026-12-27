import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { api } from '@/api/client';
import { useApi, useWrite, writeError } from '@/api/hooks';
import type { BatchStatus, Hold, ProductDetail } from '@/api/types';
import { date, qty } from '@/lib/format';
import { useCan } from '@/session/store';
import { Button, Field, ListItem, Notice, Panel, StatusBadge } from '@/ui/base';
import { SelectField, TextInput } from '@/ui/inputs';
import { BottomSheet, toast } from '@/ui/sheet';
import { ErrorState, Skeleton } from '@/ui/states';
import { space } from '@/ui/theme';
import { BATCH_STATUS, HOLD_STATUS } from './trade';

interface Trace {
  batch: { id: string; batchNo: string; status: BatchStatus; statusReason?: string | null; mfgDate?: string | null; packedDate?: string | null; expiryDate?: string | null; bestBeforeDate?: string | null; product: { id: string; name: string; unit: string }; supplier?: { id: string; name: string } | null };
  stock: { warehouseId: string; warehouseName: string; qtyMilli: number }[]; holds: Hold[];
  receipts: { id: string; number: string; date: string; supplierName: string }[];
  bills: { id: string; number: string; date: string; customerName?: string | null; customerPhone?: string | null; qtyMilli: number; someReturned: boolean }[];
}

/** Where a batch came from, where it is and who bought it. A stopped batch cannot be sold at any branch. */
export function BatchSheet({ id, onClose }: { id: string; onClose: () => void }) {
  const can = useCan();
  const q = useApi<Trace>(`/stock/batches/${id}`);
  const [reason, setReason] = useState('');
  const set = useWrite((status: BatchStatus) => api.post(`/stock/batches/${id}/status`, { status, reason: reason.trim() }), (_o, status) => { setReason(''); toast(status === 'active' ? 'The batch may be sold again' : 'The batch can no longer be sold'); });
  const b = q.data?.batch;
  const ready = reason.trim().length >= 3;
  const mayChange = b && can(b.status === 'active' ? 'inventory.hold.create' : 'inventory.hold.approve');
  const action = (status: BatchStatus, label: string, kind: 'primary' | 'secondary' | 'danger') => <Button key={status} kind={kind} label={label} style={s.flex} disabled={!ready || set.isPending} loading={set.isPending && set.variables === status} onPress={() => set.mutate(status)} />;
  return (
    <BottomSheet open title={b ? `Batch ${b.batchNo}` : 'Batch'} onClose={onClose}>
      {q.data && b ? (
        <>
          <Panel><ListItem first title={b.product.name} sub={b.status !== 'active' ? b.statusReason : null} badge={<StatusBadge {...BATCH_STATUS[b.status]} />} /></Panel>
          <Panel><View style={s.pad}>
            {([['Made on', b.mfgDate], ['Packed on', b.packedDate], ['Best before', b.bestBeforeDate], ['Expires on', b.expiryDate]] as const).map(([k, v]) => (v ? <Field key={k} label={k} value={date(v)} /> : null))}
            {b.supplier ? <Field label="Supplier" value={b.supplier.name} /> : null}
          </View></Panel>
          <Panel title="In stock">{q.data.stock.length ? q.data.stock.map((x, i) => <ListItem key={x.warehouseId} first={!i} title={x.warehouseName} value={qty(x.qtyMilli, b.product.unit)} />) : <ListItem first title="Nothing left" />}</Panel>
          {q.data.holds.length ? <Panel title="Kept back">{q.data.holds.map((h, i) => <ListItem key={h.id} first={!i} title={h.reason} sub={`${h.number} · ${HOLD_STATUS[h.status].label}`} value={qty(h.qtyMilli)} />)}</Panel> : null}
          {q.data.receipts.length ? <Panel title="Came with">{q.data.receipts.map((r, i) => <ListItem key={r.id} first={!i} title={r.supplierName} sub={`${r.number} · ${date(r.date)}`} />)}</Panel> : null}
          {can('pos.sale.view') && q.data.bills.length ? <Panel title={`Sold on ${q.data.bills.length} ${q.data.bills.length === 1 ? 'bill' : 'bills'}`}>{q.data.bills.slice(0, 50).map((x, i) => <ListItem key={`${x.id}${i}`} first={!i} title={x.customerName ?? 'Walk-in customer'} sub={[x.number, x.customerPhone, date(x.date), x.someReturned ? 'some returned' : ''].filter(Boolean).join(' · ')} value={qty(x.qtyMilli)} />)}</Panel> : null}
          {mayChange ? (
            <Panel title={b.status === 'active' ? 'Stop selling this batch' : 'Allow selling it again'}><View style={s.form}>
              {set.isError ? <Notice tone="danger">{writeError(set.error)}</Notice> : null}
              <TextInput label="Reason" hint="It counts at every branch at once" value={reason} onChangeText={setReason} maxLength={300} />
              <View style={s.row}>{b.status === 'active' ? [action('quarantined', 'Keep back', 'secondary'), action('recalled', 'Recall', 'danger')] : action('active', 'Put back on sale', 'primary')}</View>
            </View></Panel>
          ) : null}
        </>
      ) : q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : <Skeleton rows={4} />}
    </BottomSheet>
  );
}

/** The batches of an item that are at one location. */
export function BatchField({ productId, warehouseId, value, onChange, error }: { productId: string; warehouseId: string; value: string; onChange: (id: string) => void; error?: string }) {
  const { data: d } = useApi<ProductDetail>(`/products/${productId}`, undefined, { enabled: !!warehouseId });
  const here = (d ? d.batches.map((b) => ({ b, d })) : []).flatMap(({ b, d: { stock, product } }) => {
    const n = stock.filter((x) => x.batchId === b.id && x.warehouseId === warehouseId).reduce((a, x) => a + x.qtyMilli, 0);
    return n > 0 ? [{ value: b.id, label: b.batchNo, sub: [`${qty(n, product.unit)} here`, b.expiryDate ? `expires ${date(b.expiryDate)}` : '', b.status && b.status !== 'active' ? BATCH_STATUS[b.status].label : ''].filter(Boolean).join(', ') }] : [];
  });
  return <SelectField label="Batch" value={value} options={here} onChange={onChange} error={error} hint={!warehouseId ? 'Choose the location first' : d && !here.length ? 'No batch of this item is at this location' : undefined} />;
}
const s = StyleSheet.create({ pad: { paddingVertical: space.sm }, form: { padding: space.lg, gap: space.lg }, row: { flexDirection: 'row', gap: space.md }, flex: { flex: 1 } });
