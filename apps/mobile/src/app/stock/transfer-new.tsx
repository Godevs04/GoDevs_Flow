import { router } from 'expo-router';
import { useState } from 'react';
import { postOnceError, usePostOnce } from '@/api/hooks';
import type { Transfer } from '@/api/types';
import { lineMilli, StockLines, useWarehouses, type StockLine } from '@/features/stock';
import { useCan } from '@/session/store';
import { Button, Notice } from '@/ui/base';
import { SelectField, TextInput } from '@/ui/inputs';
import { Screen } from '@/ui/screen';
import { toast } from '@/ui/sheet';
import { PermissionDeniedState } from '@/ui/states';

export default function NewTransfer() {
  const can = useCan();
  const places = useWarehouses().map((w) => ({ value: w.id, label: w.name, sub: w.code }));
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<StockLine[]>([]);
  const body = { fromWarehouseId: from, toWarehouseId: to, note: note.trim() || undefined, lines: lines.map((l) => ({ productId: l.product.id, qtyMilli: lineMilli(l) })) };
  const save = usePostOnce<Transfer>('/stock/transfers', (t) => { toast(`Transfer ${t.number} sent`); router.back(); });
  if (!can('inventory.transfer.create')) return <Screen><PermissionDeniedState /></Screen>;
  const same = !!from && from === to;
  return (
    <Screen footer={<Button label="Send transfer" loading={save.isPending} disabled={!from || !to || same || !lines.length || lines.some((l) => !lineMilli(l))} onPress={() => save.mutate(body)} />}>
      {save.isError ? <Notice tone="danger">{postOnceError(save.error)}</Notice> : null}
      <SelectField label="From" value={from} options={places} onChange={setFrom} />
      <SelectField label="To" value={to} options={places} onChange={setTo} error={same ? 'Choose a different location' : undefined} />
      <StockLines lines={lines} onChange={setLines} />
      <TextInput label="Note (optional)" value={note} onChangeText={setNote} maxLength={300} />
    </Screen>
  );
}
