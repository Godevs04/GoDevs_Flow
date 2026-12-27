import * as Crypto from 'expo-crypto';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';
import { api, ApiError } from '@/api/client';
import { useWrite } from '@/api/hooks';
import type { Invoice } from '@/api/types';
import { ReasonInput, returnedLines, returning, ReturnInputs, useReturnBill, type States, type Texts } from '@/features/sales/returning';
import { NO_SHIFT, useNoShift } from '@/features/sales/shift';
import { useReturnRules } from '@/features/trade';
import { money } from '@/lib/format';
import { errorText, useCan } from '@/session/store';
import { Button, Notice, Txt } from '@/ui/base';
import { SelectField } from '@/ui/inputs';
import { Screen } from '@/ui/screen';
import { toast } from '@/ui/sheet';
import { ErrorState, PermissionDeniedState, Skeleton } from '@/ui/states';
import { color, space } from '@/ui/theme';

const REFUND = [{ value: 'cash', label: 'Cash' }, { value: 'upi', label: 'UPI' }, { value: 'card', label: 'Card' }, { value: 'bank', label: 'Bank transfer' }];
const CUSTOMER_REFUND = [{ value: 'store_credit', label: 'Store credit' }, { value: 'adjust_balance', label: 'Reduce what they owe' }];

export default function ReturnItems() {
  const { id, number } = useLocalSearchParams<{ id: string; number?: string }>();
  const can = useCan();
  const { bill: v, atBranchId, query: q } = useReturnBill(id, number);
  const rules = useReturnRules();
  const [states, setStates] = useState<States>({});
  const [qtys, setQtys] = useState<Texts>({});
  const [asked, setMethod] = useState('cash');
  const [reason, setReason] = useState('');
  const [restock, setRestock] = useState(true);
  /** Once an answer is missing, only this exact request may be sent again: same key, same body. */
  const [frozen, setFrozen] = useState<{ key: string; body: unknown } | null>(null);
  const ways = (v?.customerId ? [...REFUND, ...CUSTOMER_REFUND] : REFUND).filter((w) => rules.allows(w.value));
  const method = ways.some((w) => w.value === asked) ? asked : ways[0]?.value ?? 'cash';
  const noShift = useNoShift(atBranchId ?? v?.branchId) && method === 'cash' && (v?.payments?.some((p) => p.amountMinor > 0) ?? true);
  const save = useWrite((r: { key: string; body: unknown }) => api.post<Invoice>(`/sales/${id}/return`, r.body, { 'idempotency-key': r.key }), (cn) => {
    toast(`Credit note ${cn.number} saved`);
    router.replace({ pathname: '/sales/[id]', params: { id: cn.id } });
  });
  if (!can('pos.sale.refund')) return <Screen><PermissionDeniedState /></Screen>;
  if (!v) return <Screen>{q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : <Skeleton />}</Screen>;
  const picked = returning(v, qtys);
  const { lines, looked } = returnedLines(v, qtys, states, rules);
  const valid = looked && picked.length > 0 && picked.every((p) => !p.bad) && reason.trim().length >= 3;
  const submit = () => {
    const r = frozen ?? { key: Crypto.randomUUID(), body: { lines, atBranchId, refundMethod: method, reason: reason.trim(), restock } };
    save.mutate(r, { onError: (e) => {
      if (e instanceof ApiError && e.uncertain) setFrozen(r);
      else if (e instanceof ApiError && [404, 409, 422].includes(e.status)) setFrozen(null);
    } });
  };
  return (
    <Screen footer={<Button label={frozen ? 'Check and finish this return' : 'Refund and save'} disabled={!frozen && !valid} loading={save.isPending} onPress={submit} />}>
      <Txt c={color.ink3}>{v.number}, {money(v.totalMinor)}. The server works out the refund from the original prices.{v.balanceMinor > 0 && v.customerId ? ` ${money(v.balanceMinor)} is still owed on this bill: the return reduces that first, and only the rest is refunded.` : ''}</Txt>
      {frozen ? <Notice tone="warning">No clear reply came back, so this return may already be saved. Checking again is safe: it is saved only once.</Notice> : save.isError ? <Notice tone="danger">{errorText(save.error)}</Notice> : null}
      {atBranchId ? <Notice>Sold at another branch. The goods come into the stock of this branch.</Notice> : null}
      <ReturnInputs v={v} qtys={qtys} onChange={setQtys} locked={!!frozen} states={states} onState={setStates} each={rules.each} inspect={rules.inspect} />
      <SelectField label="Refund by" value={method} options={ways} onChange={(m) => !frozen && setMethod(m)} />
      {noShift && !frozen ? <Notice tone="warning">{`${NO_SHIFT}, or refund another way.`}</Notice> : null}
      <ReasonInput value={reason} onChange={setReason} reasons={rules.reasons} locked={!!frozen} />
      {rules.each ? null : <View style={s.switch}><View style={s.flex}><Txt v="label">Put items back in stock</Txt><Txt v="small" c={color.ink3}>Turn off for damaged goods.</Txt></View><Switch accessibilityLabel="Put items back in stock" value={restock} disabled={!!frozen} onValueChange={setRestock} trackColor={{ true: color.brand, false: color.lineStrong }} /></View>}
    </Screen>
  );
}
const s = StyleSheet.create({ switch: { flexDirection: 'row', alignItems: 'center', gap: space.lg }, flex: { flex: 1 } });
