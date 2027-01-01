import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useApi } from '@/api/hooks';
import type { PurchaseDoc, PurchaseLine } from '@/api/types';
import { Attachments } from '@/features/Attachments';
import { BillPhotos } from '@/features/receiving/BillPhotos';
import { PurchaseGst } from '@/features/gst-credit';
import { lineText } from '@/features/sales/offers';
import { date, money, qty } from '@/lib/format';
import { useCan, useIsOwner } from '@/session/store';
import { Button, Field, ListItem, Notice, Panel, StatusBadge, Txt } from '@/ui/base';
import { CancelSheet } from '@/ui/CancelSheet';
import { QueryScreen } from '@/ui/screen';
import { color, space, type } from '@/ui/theme';
import { dueBadge } from './index';

export default function Receipt() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const owner = useIsOwner();
  const can = useCan();
  const [cancelling, setCancelling] = useState(false);
  const q = useApi<{ receipt: PurchaseDoc & { lines: PurchaseLine[] } }>(`/purchases/${id}`);
  return (
    <QueryScreen query={q}>
      {({ receipt: r }) => {
        const orderId = r.purchaseOrderId;
        return (
        <>
          <View style={s.head}><Txt style={type.figure}>{money(r.totalMinor)}</Txt><StatusBadge {...dueBadge(r)} /><Txt v="small" c={color.ink3}>{r.number} · {date(r.date)}</Txt></View>
          {r.voidReason ? <Notice tone="danger">Cancelled: {r.voidReason}</Notice> : null}
          <Panel><View style={s.pad}><Field label="Supplier" value={r.supplier.name ?? '—'} />{r.supplierInvoiceNo ? <Field label="Supplier bill" value={r.supplierInvoiceNo} /> : null}{r.dueDate ? <Field label="Due" value={date(r.dueDate)} /> : null}<Field label="Balance" value={money(r.balanceMinor)} strong /></View></Panel>
          <Panel title="Items">{r.lines.map((l, i) => <ListItem key={i} first={!i} title={l.name} sub={lineText(l)} meta={[l.freeQtyMilli ? `${qty(l.freeQtyMilli)} free` : '', l.batchNo ? `Batch ${l.batchNo}${l.expiryDate ? `, expires ${date(l.expiryDate)}` : ''}` : '', l.serialNos?.join(', ')].filter(Boolean).join(' · ') || null} value={money(l.totalMinor)} />)}</Panel>
          <Panel><View style={s.pad}><Field label="Taxable value" value={money(r.taxableMinor)} /><Field label={r.taxUse === 'cost' && r.taxMinor ? 'GST, part of the cost' : 'GST'} value={money(r.taxMinor)} /><Field label="Total" value={money(r.totalMinor)} strong /></View></Panel>
          <PurchaseGst receiptId={r.id} />
          {r.note ? <Panel title="Note"><Txt style={s.note}>{r.note}</Txt></Panel> : null}
          {orderId ? <Button kind="secondary" label="See the order" onPress={() => router.push({ pathname: '/purchase-orders/[id]', params: { id: orderId } })} /> : null}
          {can('documents.document.view') ? <Attachments entityType="purchase_receipt" entityId={r.id} title="Supplier's bill" name={`${r.number}-bill`.replace(/[^\w-]+/g, '-')} ask="Add a photo" photosTo={can('purchasing.receipt.create') ? `/purchases/${r.id}/files` : undefined} /> : <BillPhotos receiptId={r.id} name={`${r.number}-bill`.replace(/[^\w-]+/g, '-')} />}
          {r.kind !== 'return' && r.status !== 'void' && owner ? <Button kind="quiet" label="Cancel this goods receipt" onPress={() => setCancelling(true)} /> : null}
          {cancelling ? <CancelSheet path={`/purchases/${id}/void`} title="Cancel this goods receipt?" body={`${r.number} for ${money(r.totalMinor)} is cancelled. Its stock leaves again and the supplier's bill is reversed. This cannot be undone.`} confirm="Cancel receipt" done={`${r.number} cancelled`} onClose={() => setCancelling(false)} /> : null}
        </>
        );
      }}
    </QueryScreen>
  );
}
const s = StyleSheet.create({ head: { gap: space.sm }, pad: { paddingVertical: space.sm }, note: { padding: space.lg } });
