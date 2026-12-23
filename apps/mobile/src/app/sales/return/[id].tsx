import * as Crypto from 'expo-crypto';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';
import { api, ApiError } from '@/api/client';
import { useApi, useWrite } from '@/api/hooks';
import type { FullInvoice, Invoice } from '@/api/types';
import { money, qty } from '@/lib/format';
import { toMilli } from '@/lib/format';
import { errorText, useCan } from '@/session/store';
import { Button, Notice, Panel, Txt } from '@/ui/base';
import { SelectField, TextInput } from '@/ui/inputs';
import { Screen } from '@/ui/screen';
import { toast } from '@/ui/sheet';
import { ErrorState, PermissionDeniedState, Skeleton } from '@/ui/states';
import { color, space } from '@/ui/theme';

const REFUND = [{ value: 'cash', label: 'Cash' }, { value: 'upi', label: 'UPI' }, { value: 'card', label: 'Card' }, { value: 'bank', label: 'Bank transfer' }];
const CUSTOMER_REFUND = [{ value: 'store_credit', label: 'Store credit' }, { value: 'adjust_balance', label: 'Reduce what they owe' }];

export default function ReturnItems() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const can = useCan();
  const q = useApi<{ invoice: FullInvoice }>(`/sales/${id}`);
  const [qtys, setQtys] = useState<Record<number, string>>({});
  const [method, setMethod] = useState('cash');
  const [reason, setReason] = useState('');
  const [restock, setRestock] = useState(true);
  /** Once an answer is missing, only this exact request may be sent again: same key, same body. */
  const [frozen, setFrozen] = useState<{ key: string; body: unknown } | null>(null);
  const save = useWrite((r: { key: string; body: unknown }) => api.post<Invoice>(`/sales/${id}/return`, r.body, { 'idempotency-key': r.key }), (cn) => {
    toast(`Credit note ${cn.number} saved`);
    router.replace({ pathname: '/sales/[id]', params: { id: cn.id } });
  });
  if (!can('pos.sale.refund')) return <Screen><PermissionDeniedState /></Screen>;
  if (!q.data) return <Screen>{q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : <Skeleton />}</Screen>;
  const v = q.data.invoice;
  const rows = v.lines.map((l, index) => ({ l, index, left: l.qtyMilli - (l.returnedQtyMilli ?? 0) })).filter((r) => r.left > 0 && !r.l.nonReturnable);
  const picked = rows.flatMap(({ l, index, left }) => {
    const text = qtys[index];
    if (!text || text === '0') return [];
    const milli = toMilli(text);
    return [{ index, qtyMilli: milli ?? 0, bad: !milli || milli > left || (l.serialNos.length > 0 && milli % 1000 !== 0) }];
  });
  const valid = picked.length > 0 && picked.every((p) => !p.bad) && reason.trim().length >= 3;
  const submit = () => {
    const r = frozen ?? { key: Crypto.randomUUID(), body: { lines: picked.map(({ index, qtyMilli }) => ({ index, qtyMilli })), refundMethod: method, reason: reason.trim(), restock } };
    save.mutate(r, { onError: (e) => {
      if (e instanceof ApiError && e.uncertain) setFrozen(r);
      else if (e instanceof ApiError && [404, 409, 422].includes(e.status)) setFrozen(null);
    } });
  };
  return (
    <Screen footer={<Button label={frozen ? 'Check and finish this return' : 'Refund and save'} disabled={!frozen && !valid} loading={save.isPending} onPress={submit} />}>
      <Txt c={color.ink3}>{v.number}, {money(v.totalMinor)}. The server works out the refund from the original prices.</Txt>
      {frozen ? <Notice tone="warning">No clear reply came back, so this return may already be saved. Checking again is safe: it is saved only once.</Notice> : save.isError ? <Notice tone="danger">{errorText(save.error)}</Notice> : null}
      {rows.length ? (
        <Panel title="Items to return"><View style={s.form}>
          {rows.map(({ l, index, left }) => <TextInput key={index} label={l.name} hint={`Up to ${qty(left, l.unit)}`} placeholder="0" keyboardType="decimal-pad" editable={!frozen} value={qtys[index] ?? ''} onChangeText={(t) => setQtys((x) => ({ ...x, [index]: t }))} error={picked.find((p) => p.index === index)?.bad ? `Enter a quantity up to ${qty(left, l.unit)}` : undefined} />)}
        </View></Panel>
      ) : <Notice>Nothing on this invoice can be returned.</Notice>}
      <SelectField label="Refund by" value={method} options={v.customerId ? [...REFUND, ...CUSTOMER_REFUND] : REFUND} onChange={(m) => !frozen && setMethod(m)} />
      <TextInput label="Reason" value={reason} onChangeText={setReason} editable={!frozen} maxLength={300} />
      <View style={s.switch}><View style={s.flex}><Txt v="label">Put items back in stock</Txt><Txt v="small" c={color.ink3}>Turn off for damaged goods.</Txt></View><Switch accessibilityLabel="Put items back in stock" value={restock} disabled={!!frozen} onValueChange={setRestock} trackColor={{ true: color.brand, false: color.lineStrong }} /></View>
    </Screen>
  );
}
const s = StyleSheet.create({ form: { padding: space.lg, gap: space.lg }, switch: { flexDirection: 'row', alignItems: 'center', gap: space.lg }, flex: { flex: 1 } });
