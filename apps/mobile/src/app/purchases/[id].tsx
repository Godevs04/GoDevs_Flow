import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useApi } from '@/api/hooks';
import type { PurchaseDoc, PurchaseLine } from '@/api/types';
import { lineText } from '@/features/sales/offers';
import { date, money } from '@/lib/format';
import { useIsOwner } from '@/session/store';
import { Button, Field, ListItem, Notice, Panel, StatusBadge, Txt } from '@/ui/base';
import { CancelSheet } from '@/ui/CancelSheet';
import { QueryScreen } from '@/ui/screen';
import { color, space, type } from '@/ui/theme';
import { dueBadge } from './index';

export default function Receipt() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const owner = useIsOwner();
  const [cancelling, setCancelling] = useState(false);
  const q = useApi<{ receipt: PurchaseDoc & { lines: PurchaseLine[] } }>(`/purchases/${id}`);
  return (
    <QueryScreen query={q}>
      {({ receipt: r }) => (
        <>
          <View style={s.head}><Txt style={type.figure}>{money(r.totalMinor)}</Txt><StatusBadge {...dueBadge(r)} /><Txt v="small" c={color.ink3}>{r.number} · {date(r.date)}</Txt></View>
          {r.voidReason ? <Notice tone="danger">Cancelled: {r.voidReason}</Notice> : null}
          <Panel><View style={s.pad}><Field label="Supplier" value={r.supplier.name ?? '—'} />{r.supplierInvoiceNo ? <Field label="Supplier bill" value={r.supplierInvoiceNo} /> : null}{r.dueDate ? <Field label="Due" value={date(r.dueDate)} /> : null}<Field label="Balance" value={money(r.balanceMinor)} strong /></View></Panel>
          <Panel title="Items">{r.lines.map((l, i) => <ListItem key={i} first={!i} title={l.name} sub={lineText(l)} meta={l.batchNo ? `Batch ${l.batchNo}` : null} value={money(l.totalMinor)} />)}</Panel>
          <Panel><View style={s.pad}><Field label="Taxable value" value={money(r.taxableMinor)} /><Field label="GST" value={money(r.taxMinor)} /><Field label="Total" value={money(r.totalMinor)} strong /></View></Panel>
          {r.kind !== 'return' && r.status !== 'void' && owner ? <Button kind="quiet" label="Cancel this goods receipt" onPress={() => setCancelling(true)} /> : null}
          {cancelling ? <CancelSheet path={`/purchases/${id}/void`} title="Cancel this goods receipt?" body={`${r.number} for ${money(r.totalMinor)} is cancelled. Its stock leaves again and the supplier's bill is reversed. This cannot be undone.`} confirm="Cancel receipt" done={`${r.number} cancelled`} onClose={() => setCancelling(false)} /> : null}
        </>
      )}
    </QueryScreen>
  );
}
const s = StyleSheet.create({ head: { gap: space.sm }, pad: { paddingVertical: space.sm } });
