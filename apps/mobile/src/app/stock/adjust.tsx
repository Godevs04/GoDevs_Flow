import { router } from 'expo-router';
import { useState } from 'react';
import { postOnceError, usePostOnce } from '@/api/hooks';
import { lineGap, lineMilli, StockLines, useWarehouses, type StockLine } from '@/features/stock';
import { useCan } from '@/session/store';
import { Button, Notice } from '@/ui/base';
import { FilterChips, SelectField, TextInput } from '@/ui/inputs';
import { Screen } from '@/ui/screen';
import { ConfirmationDialog, toast } from '@/ui/sheet';
import { PermissionDeniedState } from '@/ui/states';

const REASONS = [{ value: 'damage', label: 'Damage' }, { value: 'expiry', label: 'Expired' }, { value: 'theft', label: 'Theft or loss' }, { value: 'wastage', label: 'Wastage' }, { value: 'correction', label: 'Correction' }, { value: 'other', label: 'Other' }];
export default function Adjust() {
  const can = useCan();
  const places = useWarehouses();
  const [at, setAt] = useState('');
  const [dir, setDir] = useState<'out' | 'in'>('out');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<StockLine[]>([]);
  const [ask, setAsk] = useState(false);
  const where = at || (places.length === 1 ? places[0]?.id ?? '' : '');
  const body = { warehouseId: where, reason, note: note.trim() || undefined, lines: lines.map((l) => ({ productId: l.product.id, qtyMilli: (dir === 'out' ? -1 : 1) * (lineMilli(l) ?? 0), ...(l.batchId ? { batchId: l.batchId } : {}) })) };
  const save = usePostOnce<{ number: string }>('/stock/adjustments', (a) => { toast(`Adjustment ${a.number} saved`); router.back(); });
  if (!can('inventory.adjustment.create')) return <Screen><PermissionDeniedState /></Screen>;
  return (
    <Screen footer={<Button label="Review adjustment" disabled={!where || !reason || !lines.length || lines.some((l) => lineGap(l, 'choose'))} onPress={() => setAsk(true)} />}>
      {save.isError ? <Notice tone="danger">{postOnceError(save.error)}</Notice> : null}
      <SelectField label="Location" value={where} options={places.map((w) => ({ value: w.id, label: w.name, sub: w.code }))} onChange={(w) => { setAt(w); setLines(lines.map((l) => ({ ...l, batchId: undefined }))); }} />
      <FilterChips label="Direction" value={dir} onChange={setDir} options={[{ value: 'out', label: 'Remove stock' }, { value: 'in', label: 'Add stock' }]} />
      <SelectField label="Reason" value={reason} options={REASONS} onChange={setReason} />
      <StockLines lines={lines} onChange={setLines} batches="choose" warehouseId={where} />
      <TextInput label="Note (optional)" value={note} onChangeText={setNote} maxLength={300} />
      <ConfirmationDialog open={ask} title={dir === 'out' ? 'Remove this stock?' : 'Add this stock?'} body={`${lines.length} ${lines.length === 1 ? 'item' : 'items'} at ${places.find((w) => w.id === where)?.name ?? ''}. Stock and accounts change at once.`} confirm="Save adjustment" loading={save.isPending} onClose={() => setAsk(false)} onConfirm={() => save.mutate(body, { onSettled: () => setAsk(false) })} />
    </Screen>
  );
}
