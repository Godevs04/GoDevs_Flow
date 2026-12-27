import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { postOnceError, useApi, usePostOnce } from '@/api/hooks';
import type { Transfer } from '@/api/types';
import { lineMilli, StockLines, useWarehouses, type StockLine } from '@/features/stock';
import { useCan } from '@/session/store';
import { Button, Notice, Txt } from '@/ui/base';
import { FilterChips, SelectField, TextInput } from '@/ui/inputs';
import { Screen } from '@/ui/screen';
import { toast } from '@/ui/sheet';
import { PermissionDeniedState } from '@/ui/states';
import { color } from '@/ui/theme';

/** Every location, by name only: a person of one branch asks another for goods without seeing its stock. */
interface Place { id: string; name: string; branchName: string; mine: boolean }
/** Sending takes the goods out of stock at once. Asking moves nothing until the other side agrees and sends. */
export default function NewTransfer() {
  const can = useCan();
  const start = useLocalSearchParams<{ ask?: string }>().ask === '1' ? 'ask' : 'send';
  const [mode, setMode] = useState<'send' | 'ask'>(start);
  const ask = mode === 'ask';
  const all = useApi<{ items: Place[] }>('/stock/transfer-places', undefined, { enabled: can('inventory.transfer.create') }).data?.items ?? [];
  const mine = useWarehouses().map((w) => ({ value: w.id, label: w.name, sub: w.code }));
  const any = all.length ? all.map((p) => ({ value: p.id, label: p.name, sub: p.branchName })) : mine;
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<StockLine[]>([]);
  const body = { fromWarehouseId: from, toWarehouseId: to, note: note.trim() || undefined, lines: lines.map((l) => ({ productId: l.product.id, qtyMilli: lineMilli(l) })) };
  const done = (t: Transfer) => { toast(ask ? `${t.number} asked for` : `Transfer ${t.number} sent`); router.back(); };
  const send = usePostOnce<Transfer>('/stock/transfers', done);
  const request = usePostOnce<Transfer>('/stock/transfers/request', done);
  const save = ask ? request : send;
  if (!can('inventory.transfer.create')) return <Screen><PermissionDeniedState /></Screen>;
  const same = !!from && from === to;
  // Units with their own numbers are chosen when the other side sends them; the website offers that for a direct transfer.
  const turn = (m: 'send' | 'ask') => { setMode(m); setFrom(''); setTo(''); if (m === 'send') setLines(lines.filter((l) => l.product.tracking !== 'serial')); };
  return (
    <>
      <Stack.Screen options={{ title: ask ? 'Ask for stock' : 'New transfer' }} />
      <Screen footer={<Button label={ask ? 'Ask for these' : 'Send transfer'} loading={save.isPending} disabled={!from || !to || same || !lines.length || lines.some((l) => !lineMilli(l))} onPress={() => save.mutate(body)} />}>
        {save.isError ? <Notice tone="danger">{postOnceError(save.error)}</Notice> : null}
        <FilterChips label="What do you want to do" value={mode} onChange={turn} options={[{ value: 'send', label: 'Send stock' }, { value: 'ask', label: 'Ask for stock' }]} />
        <Txt v="small" c={color.ink3}>{ask ? 'Nothing moves until the other side agrees and sends it.' : 'Stock leaves the first location now. For items with batches, the one that expires first is taken.'}</Txt>
        <SelectField label="From" value={from} options={ask ? any : mine} onChange={setFrom} />
        <SelectField label="To" value={to} options={ask ? mine : any} onChange={setTo} error={same ? 'Choose a different location' : undefined} />
        <StockLines lines={lines} onChange={setLines} batches="first" serials={ask} />
        <TextInput label="Note (optional)" value={note} onChangeText={setNote} maxLength={300} />
      </Screen>
    </>
  );
}
