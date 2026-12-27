import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { api } from '@/api/client';
import { postOnceError, useApi, usePostOnce, useWrite, writeError } from '@/api/hooks';
import type { Hold, Product } from '@/api/types';
import { BatchField } from '@/features/batches';
import { ProductSearch } from '@/features/sales/ProductSearch';
import { useSellingLocation, useWarehouses } from '@/features/stock';
import { HOLD_STATUS } from '@/features/trade';
import { date, qty, toMilli } from '@/lib/format';
import { useCan } from '@/session/store';
import { Button, ListItem, Notice, Panel, Txt } from '@/ui/base';
import { SelectField, TextInput } from '@/ui/inputs';
import { BottomSheet, toast } from '@/ui/sheet';
import { color, space } from '@/ui/theme';

/** They stay in stock, but nobody can sell them until it is decided. */
export function HoldSheet({ onClose }: { onClose: () => void }) {
  const places = useWarehouses();
  const usual = useSellingLocation();
  const [product, setProduct] = useState<Product | null>(null);
  const [finding, setFinding] = useState(true);
  const [at, setAt] = useState('');
  const [batchId, setBatchId] = useState('');
  const [text, setText] = useState('1');
  const [reason, setReason] = useState('');
  const warehouseId = at || usual?.id || '';
  const n = toMilli(text);
  const save = usePostOnce<Hold>('/stock/holds', (h) => { toast(`${h.number}: no longer for sale`); onClose(); });
  const ready = product && warehouseId && n && reason.trim().length >= 3 && (product.tracking !== 'batch' || batchId);
  if (finding || !product) return (
    <BottomSheet open title="Which item?" scroll={false} onClose={product ? () => setFinding(false) : onClose}>
      <ProductSearch onPick={({ product: p }) => { if (!p.trackInventory) { toast(`${p.name} is not a stock item`, 'error'); return `${p.name} is not a stock item.`; } setProduct(p); setBatchId(''); setFinding(false); return null; }} />
    </BottomSheet>
  );
  return (
    <BottomSheet open title="Keep goods back" onClose={onClose} footer={<Button label="Keep back" disabled={!ready} loading={save.isPending} onPress={() => save.mutate({ warehouseId, productId: product.id, batchId: batchId || undefined, qtyMilli: n, reason: reason.trim() })} />}>
      <Txt v="small" c={color.ink3}>They stay in stock, but nobody can sell them until you decide.</Txt>
      {save.isError ? <Notice tone="danger">{postOnceError(save.error)}</Notice> : null}
      <Panel><ListItem first title={product.name} sub={product.sku} chevron onPress={() => setFinding(true)} /></Panel>
      <SelectField label="Location" value={warehouseId} options={places.map((w) => ({ value: w.id, label: w.name, sub: w.code }))} onChange={(w) => { setAt(w); setBatchId(''); }} />
      {product.tracking === 'batch' ? <BatchField productId={product.id} warehouseId={warehouseId} value={batchId} onChange={setBatchId} /> : null}
      <TextInput label={`Quantity in ${product.unit}`} value={text} onChangeText={setText} keyboardType="decimal-pad" selectTextOnFocus error={n ? undefined : 'Enter a quantity above zero'} />
      <TextInput label="Reason" placeholder="Sole came off, torn pack, waiting for the supplier" value={reason} onChangeText={setReason} maxLength={300} />
    </BottomSheet>
  );
}

type Action = 'release' | 'return_to_supplier' | 'write_off';
interface Decision { hold: Hold; receipts: { id: string; number: string; date: string; supplierName: string; supplierInvoiceNo?: string | null; leftMilli: number }[] }
const BUTTON: Record<Action, string> = { release: 'Put back on sale', write_off: 'Write off', return_to_supplier: 'Return to supplier' };
export function DecideSheet({ h, onClose }: { h: Hold; onClose: () => void }) {
  const can = useCan();
  const receipts = useApi<Decision>(`/stock/holds/${h.id}`).data?.receipts;
  const [action, setAction] = useState<Action>('release');
  const [reason, setReason] = useState('damage');
  const [receiptId, setReceiptId] = useState('');
  const [note, setNote] = useState('');
  const save = useWrite(() => api.post<Hold>(`/stock/holds/${h.id}/decide`, { action, note: note.trim() || undefined, ...(action === 'write_off' ? { reason } : {}), ...(action === 'return_to_supplier' ? { receiptId } : {}) }), (r) => { toast(`${r.number}: ${HOLD_STATUS[r.status].label.toLowerCase()}${r.resultNumber ? ` (${r.resultNumber})` : ''}`); onClose(); });
  const options = [{ value: 'release', label: 'Good again: put back on sale' }, ...(can('purchasing.return.create') ? [{ value: 'return_to_supplier', label: 'Send back to the supplier' }] : []), ...(can('inventory.adjustment.create') ? [{ value: 'write_off', label: 'Write off as a loss' }] : [])];
  return (
    <BottomSheet open title={h.product.name} onClose={onClose} footer={<Button kind={action === 'write_off' ? 'danger' : 'primary'} label={BUTTON[action]} disabled={action === 'return_to_supplier' && !receiptId} loading={save.isPending} onPress={() => save.mutate(undefined)} />}>
      {save.isError ? <Notice tone="danger">{writeError(save.error)}</Notice> : null}
      <Txt c={color.ink2}>{`${qty(h.qtyMilli, h.product.unit)} at ${h.warehouse.name}${h.batch ? `, batch ${h.batch.batchNo}` : ''}. Kept back because: ${h.reason}`}</Txt>
      <View style={s.form}>
        <SelectField label="Decision" value={action} options={options} onChange={(a) => setAction(a as Action)} />
        {action === 'write_off' ? <SelectField label="Loss is" value={reason} onChange={setReason} options={[{ value: 'damage', label: 'Damaged' }, { value: 'expiry', label: 'Expired' }, { value: 'wastage', label: 'Wastage' }, { value: 'other', label: 'Other' }]} /> : null}
        {action === 'return_to_supplier' && receipts ? (receipts.length ? <SelectField label="It came with" hint="The return reduces what you owe on this bill" value={receiptId} onChange={setReceiptId} options={receipts.map((r) => ({ value: r.id, label: `${r.supplierName}, ${r.supplierInvoiceNo || r.number}`, sub: `${date(r.date)}, ${qty(r.leftMilli)} left` }))} /> : <Notice tone="warning">No purchase of this item at this location is left to return against.</Notice>) : null}
        <TextInput label="Note (optional)" value={note} onChangeText={setNote} maxLength={300} />
      </View>
    </BottomSheet>
  );
}
const s = StyleSheet.create({ form: { gap: space.lg } });
