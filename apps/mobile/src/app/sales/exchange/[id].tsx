import * as Crypto from 'expo-crypto';
import { useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';
import { api, ApiError } from '@/api/client';
import { useDebounced, useScope, useWrite } from '@/api/hooks';
import type { Invoice, Product } from '@/api/types';
import { ProductSearch, type Found } from '@/features/sales/ProductSearch';
import { ReasonInput, returnedLines, returning, ReturnInputs, useReturnBill, type States, type Texts } from '@/features/sales/returning';
import { SerialSheet } from '@/features/sales/SerialSheet';
import { NO_SHIFT, useNoShift } from '@/features/sales/shift';
import { SizePickSheet } from '@/features/sizes';
import { useReturnRules } from '@/features/trade';
import { money, toMilli } from '@/lib/format';
import { errorText, useCan } from '@/session/store';
import { Button, Field, Notice, Panel, TextLink, Txt } from '@/ui/base';
import { SelectField, TextInput } from '@/ui/inputs';
import { Screen } from '@/ui/screen';
import { BottomSheet, toast } from '@/ui/sheet';
import { ErrorState, PermissionDeniedState, Skeleton } from '@/ui/states';
import { color, space } from '@/ui/theme';

interface Out { product: Pick<Product, 'id' | 'name' | 'unit' | 'tracking'>; pack?: { id: string; name: string }; text: string; serialNos: string[] }
interface Preview { creditMinor: number; totalMinor: number; toPayMinor: number; toGiveBackMinor: number }
const WAYS = [{ value: 'cash', label: 'Cash' }, { value: 'upi', label: 'UPI' }, { value: 'card', label: 'Card' }, { value: 'bank', label: 'Bank transfer' }];
const milliOf = (o: Out) => (o.product.tracking === 'serial' ? o.serialNos.length * 1000 : toMilli(o.text) ?? 0);

/** Goods back and other goods out, saved together. Every amount comes from the server. */
export default function Exchange() {
  const { id, number } = useLocalSearchParams<{ id: string; number?: string }>();
  const can = useCan();
  const scope = useScope();
  const { bill: v, atBranchId, query: q } = useReturnBill(id, number);
  const rules = useReturnRules();
  const [states, setStates] = useState<States>({});
  const [sizeFor, setSizeFor] = useState<number | null>(null);
  const [qtys, setQtys] = useState<Texts>({});
  const [out, setOut] = useState<Out[]>([]);
  const [adding, setAdding] = useState(false);
  const [units, setUnits] = useState<Out | null>(null);
  const [method, setMethod] = useState('cash');
  const [reason, setReason] = useState('');
  const [restock, setRestock] = useState(true);
  /** Once an answer is missing, only this exact request may be sent again: same key, same body. */
  const [frozen, setFrozen] = useState<{ key: string; body: unknown } | null>(null);
  const noShift = useNoShift(atBranchId ?? v?.branchId);
  const picked = v ? returning(v, qtys) : [];
  const { lines: returned, looked } = v ? returnedLines(v, qtys, states, rules) : { lines: [], looked: false };
  const lines = out.filter(milliOf).map((o) => ({ productId: o.product.id, ...(o.pack ? { unitId: o.pack.id } : {}), qtyMilli: milliOf(o), ...(o.serialNos.length ? { serialNos: o.serialNos } : {}) }));
  const goods = JSON.stringify({ returned, lines, atBranchId });
  const asked = useDebounced(goods);
  const sane = looked && picked.length > 0 && picked.every((p) => !p.bad);
  const preview = useQuery({ queryKey: [...scope.key, 'exchange', id, asked], queryFn: () => api.post<Preview>(`/sales/${id}/exchange/preview`, JSON.parse(asked)), enabled: sane && !frozen && scope.ready && asked === goods, retry: false, gcTime: 0 });
  const p = asked === goods ? preview.data : undefined;
  const pay = p?.toPayMinor ?? 0;
  const back = p?.toGiveBackMinor ?? 0;
  const ways = (back > 0 && v?.customerId ? [...WAYS, { value: 'store_credit', label: 'Store credit' }] : WAYS).filter((w) => back <= 0 || rules.allows(w.value));
  const way = ways.some((w) => w.value === method) ? method : ways[0]?.value ?? 'cash';
  const blocked = back > 0 && way === 'cash' && noShift;
  const save = useWrite((r: { key: string; body: unknown }) => api.post<{ sale: Invoice; creditNote: Invoice }>(`/sales/${id}/exchange`, r.body, { 'idempotency-key': r.key }), (r) => {
    toast(`Exchanged. New bill ${r.sale.number}`);
    router.replace({ pathname: '/sales/[id]', params: { id: r.sale.id } });
  });
  if (!can('pos.sale.refund') || !can('pos.sale.create')) return <Screen><PermissionDeniedState /></Screen>;
  if (!v) return <Screen>{q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : <Skeleton />}</Screen>;
  const swapped = sizeFor === null ? undefined : v.lines[sizeFor];
  const ready = sane && lines.length === out.length && out.length > 0 && !!p && !preview.isFetching && reason.trim().length >= 3 && !blocked;
  const submit = () => {
    const r = frozen ?? { key: Crypto.randomUUID(), body: { returned, lines, atBranchId, expectedTotalMinor: p?.totalMinor, reason: reason.trim(), restock, payments: pay > 0 ? [{ method: way, amountMinor: pay }] : [], refundMethod: back > 0 ? way : 'cash' } };
    save.mutate(r, { onError: (e) => {
      if (e instanceof ApiError && e.uncertain) setFrozen(r);
      else if (e instanceof ApiError && [404, 409, 422].includes(e.status)) setFrozen(null);
    } });
  };
  const add = ({ product, serialNo, unitId }: Found) => {
    const pack = product.packs?.find((x) => x.id === unitId);
    if (out.some((o) => o.product.id === product.id && o.pack?.id === pack?.id)) return `${product.name} is already in the list.`;
    const line: Out = { product, pack, text: '1', serialNos: serialNo ? [serialNo] : [] };
    setOut([...out, line]);
    setAdding(false);
    if (product.tracking === 'serial' && !serialNo) setUnits(line);
    return null;
  };
  return (
    <Screen footer={<Button label={frozen ? 'Check and finish this exchange' : pay > 0 ? `Collect ${money(pay)} and exchange` : back > 0 && way !== 'store_credit' ? `Give back ${money(back)} and exchange` : 'Exchange'} disabled={!frozen && !ready} loading={save.isPending} onPress={submit} />}>
      <Txt c={color.ink3}>{`${v.number}, ${money(v.totalMinor)}. The return and the new bill are saved together.`}</Txt>
      {frozen ? <Notice tone="warning">No clear reply came back, so this exchange may already be saved. Checking again is safe: it is saved only once.</Notice> : save.isError ? <Notice tone="danger">{errorText(save.error)}</Notice> : null}
      {atBranchId ? <Notice>Sold at another branch. The goods come into the stock of this branch.</Notice> : null}
      <ReturnInputs v={v} qtys={qtys} onChange={setQtys} locked={!!frozen} title="Coming back" states={states} onState={setStates} each={rules.each} inspect={rules.inspect}>
        {(index) => <TextLink label="Choose another size or colour" onPress={() => setSizeFor(index)} />}
      </ReturnInputs>
      <Panel title="Going out"><View style={s.form}>
        {out.map((o, i) => (
          <View key={`${o.product.id}${o.pack?.id ?? ''}`} style={s.gap}>
            {o.product.tracking === 'serial'
              ? <><Txt v="label">{o.product.name}</Txt><Button kind="secondary" disabled={!!frozen} label={o.serialNos.length ? o.serialNos.join(', ') : 'Choose serial numbers'} onPress={() => setUnits(o)} /></>
              : <TextInput label={o.product.name} hint={`In ${o.pack?.name ?? o.product.unit}`} keyboardType="decimal-pad" editable={!frozen} value={o.text} onChangeText={(text) => setOut(out.map((x, j) => (j === i ? { ...x, text } : x)))} error={milliOf(o) ? undefined : 'Enter a quantity above zero'} />}
            {frozen ? null : <TextLink label="Remove" onPress={() => setOut(out.filter((_, j) => j !== i))} />}
          </View>
        ))}
        {frozen ? null : <Button kind="secondary" label={out.length ? 'Add another item' : 'Choose the new item'} onPress={() => setAdding(true)} />}
      </View></Panel>
      {preview.isError && !frozen ? <Notice tone="danger">{errorText(preview.error)}</Notice> : null}
      {p ? (
        <Panel title="Amount"><View style={s.pad}>
          <Field label="Credit for the return" value={money(p.creditMinor)} /><Field label="New items" value={money(p.totalMinor)} />
          <Field strong label={pay > 0 ? 'Customer pays' : back > 0 ? 'Customer gets back' : 'Difference'} value={money(pay || back)} />
        </View></Panel>
      ) : null}
      {pay > 0 || back > 0 ? <SelectField label={pay > 0 ? 'Paid by' : 'Give back as'} value={way} options={ways} onChange={(m) => !frozen && setMethod(m)} /> : null}
      {blocked && !frozen ? <Notice tone="warning">{`${NO_SHIFT}, or give it back another way.`}</Notice> : null}
      <ReasonInput value={reason} onChange={setReason} reasons={rules.reasons} locked={!!frozen} />
      {rules.each ? null : <View style={s.switch}><View style={s.flex}><Txt v="label">Put returned items back in stock</Txt><Txt v="small" c={color.ink3}>Turn off for damaged goods.</Txt></View><Switch accessibilityLabel="Put returned items back in stock" value={restock} disabled={!!frozen} onValueChange={setRestock} trackColor={{ true: color.brand, false: color.lineStrong }} /></View>}
      <BottomSheet open={adding} title="Choose the new item" onClose={() => setAdding(false)} scroll={false}><ProductSearch sellable price onPick={(f) => { const problem = add(f); if (problem) toast(problem, 'error'); return problem; }} /></BottomSheet>
      {sizeFor !== null && swapped ? <SizePickSheet product={{ id: swapped.productId, name: swapped.name }} branchId={atBranchId ?? v.branchId} onClose={() => setSizeFor(null)} onPick={(product) => {
        const problem = add({ product });
        // As many go out as come back. The usual reason is filled in; it can be changed.
        if (!problem && product.tracking !== 'serial') setOut((all) => all.map((o) => (o.product.id === product.id ? { ...o, text: qtys[sizeFor] || '1' } : o)));
        if (problem) toast(problem, 'error');
        else if (!reason) setReason(rules.reasons[0] ?? '');
        setSizeFor(null);
      }} /> : null}
      {units ? <SerialSheet product={units.product} chosen={units.serialNos} onClose={() => setUnits(null)} onSave={(serialNos) => { setOut((all) => all.map((o) => (o.product.id === units.product.id ? { ...o, serialNos } : o))); setUnits(null); }} /> : null}
    </Screen>
  );
}
const s = StyleSheet.create({ form: { padding: space.lg, gap: space.lg }, gap: { gap: space.xs }, pad: { paddingVertical: space.sm }, switch: { flexDirection: 'row', alignItems: 'center', gap: space.lg }, flex: { flex: 1 } });
