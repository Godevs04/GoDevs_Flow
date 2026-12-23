import { useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useApi } from '@/api/hooks';
import type { PurchaseDoc, PurchaseLine } from '@/api/types';
import { date, money, qty } from '@/lib/format';
import { Field, ListItem, Panel, StatusBadge, Txt } from '@/ui/base';
import { QueryScreen } from '@/ui/screen';
import { color, space, type } from '@/ui/theme';
import { dueBadge } from './index';

export default function Receipt() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useApi<{ receipt: PurchaseDoc & { lines: PurchaseLine[] } }>(`/purchases/${id}`);
  return (
    <QueryScreen query={q}>
      {({ receipt: r }) => (
        <>
          <View style={s.head}><Txt style={type.figure}>{money(r.totalMinor)}</Txt><StatusBadge {...dueBadge(r)} /><Txt v="small" c={color.ink3}>{r.number} · {date(r.date)}</Txt></View>
          <Panel><View style={s.pad}><Field label="Supplier" value={r.supplier.name ?? '—'} />{r.supplierInvoiceNo ? <Field label="Supplier bill" value={r.supplierInvoiceNo} /> : null}{r.dueDate ? <Field label="Due" value={date(r.dueDate)} /> : null}<Field label="Balance" value={money(r.balanceMinor)} strong /></View></Panel>
          <Panel title="Items">{r.lines.map((l, i) => <ListItem key={i} first={!i} title={l.name} sub={`${qty(l.qtyMilli, l.unit)} at ${money(l.unitPriceMinor)}`} meta={l.batchNo ? `Batch ${l.batchNo}` : null} value={money(l.totalMinor)} />)}</Panel>
          <Panel><View style={s.pad}><Field label="Taxable value" value={money(r.taxableMinor)} /><Field label="GST" value={money(r.taxMinor)} /><Field label="Total" value={money(r.totalMinor)} strong /></View></Panel>
        </>
      )}
    </QueryScreen>
  );
}
const s = StyleSheet.create({ head: { gap: space.sm }, pad: { paddingVertical: space.sm } });
