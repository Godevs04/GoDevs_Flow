import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { api } from '@/api/client';
import { postOnceError, useDebounced, usePostOnce, useScope } from '@/api/hooks';
import type { SalesOrder } from '@/api/types';
import type { CartCustomer } from '@/features/sales/cart';
import { CustomerSheet } from '@/features/sales/CustomerSheet';
import { lineMilli, StockLines, type StockLine } from '@/features/stock';
import { isoDay, money, qty } from '@/lib/format';
import { errorText, useCan, useSession } from '@/session/store';
import { Button, Field, ListItem, Notice, Panel, TextLink } from '@/ui/base';
import { NeedBranch } from '@/ui/BranchPicker';
import { DatePicker, TextInput } from '@/ui/inputs';
import { Screen } from '@/ui/screen';
import { toast } from '@/ui/sheet';
import { PermissionDeniedState } from '@/ui/states';
import { space } from '@/ui/theme';

interface Preview { subtotalMinor: number; discountMinor: number; taxMinor: number; totalMinor: number; units: number; belowMinimum: { minimumMilli: number; list: string } | null; lines: { unitPriceMinor: number; totalMinor: number }[] }
/** An order taken at the dealer's shop. Prices come from the server: the agreed price list, or the usual ones. */
export default function NewSalesOrder() {
  const can = useCan();
  const scope = useScope();
  const branchId = useSession((s) => s.branchId);
  const [customer, setCustomer] = useState<CartCustomer | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [lines, setLines] = useState<StockLine[]>([]);
  const [ref, setRef] = useState('');
  const [by, setBy] = useState('');
  const [note, setNote] = useState('');
  const goods = lines.map((l) => ({ productId: l.product.id, qtyMilli: lineMilli(l) }));
  const complete = !!customer && !!branchId && goods.length > 0 && goods.every((l) => l.qtyMilli);
  const priced = JSON.stringify({ branchId, customerId: customer?.id, lines: goods });
  const asked = useDebounced(priced);
  const preview = useQuery({ queryKey: [...scope.key, 'sales-order', asked], queryFn: () => api.post<Preview>('/sales-orders/preview', JSON.parse(asked)), enabled: complete && scope.ready && asked === priced, retry: false, gcTime: 0 });
  const p = asked === priced ? preview.data : undefined;
  const save = usePostOnce<SalesOrder>('/sales-orders', (o) => { toast(`${o.number} saved as a draft`); router.replace({ pathname: '/sales-orders/[id]', params: { id: o.id } }); });
  if (!can('wholesale.order.create')) return <Screen><PermissionDeniedState /></Screen>;
  if (!branchId) return <Screen><NeedBranch what="An order is delivered from one branch, which keeps the stock for it." /></Screen>;
  return (
    <Screen footer={<Button label={p ? `Save order, ${money(p.totalMinor)}` : 'Save order'} disabled={!complete || !p} loading={save.isPending} onPress={() => save.mutate({ ...JSON.parse(priced), customerRef: ref.trim() || undefined, promisedAt: by || undefined, note: note.trim() || undefined })} />}>
      {save.isError ? <Notice tone="danger">{postOnceError(save.error)}</Notice> : null}
      <Panel><ListItem first title={customer?.name ?? 'Choose the customer'} sub={customer ? customer.phone : 'The dealer who orders'} chevron onPress={() => setChoosing(true)} /></Panel>
      <StockLines lines={lines} onChange={setLines} batches="first" serials />
      {preview.isError && complete ? <Notice tone="danger">{errorText(preview.error)}</Notice> : null}
      {p ? (
        <Panel title="Amount"><View style={s.pad}>
          {lines.map((l, i) => <Field key={l.product.id} label={`${l.product.name}, ${qty(lineMilli(l) ?? 0)} at ${money(p.lines[i]?.unitPriceMinor)}`} value={money(p.lines[i]?.totalMinor)} />)}
          {p.taxMinor ? <Field label="Tax in it" value={money(p.taxMinor)} /> : null}<Field strong label="Total" value={money(p.totalMinor)} />
        </View></Panel>
      ) : null}
      {p?.belowMinimum ? <Notice tone="warning">{`The price list “${p.belowMinimum.list}” starts at ${qty(p.belowMinimum.minimumMilli)} pieces for each order. A manager can still confirm it.`}</Notice> : null}
      <DatePicker label="Promised for (optional)" value={by} min={isoDay()} onChange={setBy} />
      {by ? <TextLink label="Leave the date open" onPress={() => setBy('')} /> : null}
      <TextInput label="Their reference (optional)" value={ref} onChangeText={setRef} maxLength={60} />
      <TextInput label="Note (optional)" value={note} onChangeText={setNote} maxLength={500} multiline />
      <CustomerSheet open={choosing} onClose={() => setChoosing(false)} onPick={(c) => { setChoosing(false); if (c) setCustomer(c); }} named />
    </Screen>
  );
}
const s = StyleSheet.create({ pad: { paddingVertical: space.sm } });
