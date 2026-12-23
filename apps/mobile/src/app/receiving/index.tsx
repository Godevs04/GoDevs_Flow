import { router, useLocalSearchParams } from 'expo-router';
import { PackagePlus } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { api } from '@/api/client';
import { useDebounced, useList } from '@/api/hooks';
import type { Product, ProductDetail, PurchaseDoc, PurchaseLine } from '@/api/types';
import { clearDraft, isEmpty, startDirect, startOrder, useDraft } from '@/features/receiving/draft';
import { SupplierSheet } from '@/features/receiving/SupplierSheet';
import { confirmReceipt, usePendingReceipt } from '@/features/receiving/submit';
import { showReceipt } from '@/features/receiving/saved';
import { date, isoDay, money } from '@/lib/format';
import { errorText, useCan, useSession } from '@/session/store';
import { Button, ListItem, Notice, Panel, StatusBadge, Txt } from '@/ui/base';
import { BranchPicker, NeedBranch } from '@/ui/BranchPicker';
import { SearchInput } from '@/ui/inputs';
import { PagedList, Screen } from '@/ui/screen';
import { ConfirmationDialog } from '@/ui/sheet';
import { EmptyState, PermissionDeniedState, Skeleton } from '@/ui/states';
import { statusBadge } from '@/ui/status';
import { Unconfirmed } from '@/ui/Unconfirmed';
import { color, space } from '@/ui/theme';

type Order = PurchaseDoc & { lines: PurchaseLine[] };
async function openOrder(id: string) {
  const o = await api.get<Order>(`/purchase-orders/${id}`);
  if (!['approved', 'partially_received'].includes(o.status)) throw new Error(`${o.number} cannot be received. It has to be approved and still open.`);
  const open = o.lines.filter((l) => l.qtyMilli > (l.receivedQtyMilli ?? 0));
  const found = await Promise.all([...new Set(open.map((l) => l.productId))].map((p) => api.get<ProductDetail>(`/products/${p}`).then((d) => d.product)));
  startOrder(o, new Map<string, Product>(found.map((p) => [p.id, p])), isoDay());
}

export default function Receive() {
  const { orderId } = useLocalSearchParams<{ orderId?: string }>();
  const can = useCan();
  const branchId = useSession((s) => s.branchId);
  const ordersOnly = useSession((s) => Boolean(s.session?.requirePurchaseOrder));
  const phase = usePendingReceipt((s) => s.phase);
  const draft = useDraft();
  const [q, setQ] = useState('');
  const [suppliers, setSuppliers] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  /** What to start once the unfinished receipt is thrown away. */
  const [instead, setInstead] = useState<{ order?: string } | null>(null);
  const orders = can('purchasing.order.view');
  const direct = can('purchasing.supplier.view') && !ordersOnly;
  const list = useList<PurchaseDoc>('/purchase-orders', { q: useDebounced(q.trim()), branchId, status: 'approved,partially_received' }, orders && !!branchId);

  const open = async (id: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try { await openOrder(id); router.push('/receiving/items'); } catch (e) { setError(e); } finally { setBusy(false); }
  };
  const begin = (order?: string) => {
    if (draft.supplier && draft.order?.id === order && order) return router.push('/receiving/items');
    if (draft.supplier) return setInstead({ order });
    if (order) void open(order);
    else setSuppliers(true);
  };
  // Opened from an order: go straight to its items.
  const asked = useRef(false);
  useEffect(() => {
    if (!orderId || asked.current || phase !== 'idle' || !can('purchasing.receipt.create')) return;
    asked.current = true;
    begin(orderId);
  });

  if (!can('purchasing.receipt.create')) return <Screen><PermissionDeniedState /></Screen>;
  if (phase !== 'idle') return <Unconfirmed use={usePendingReceipt} confirm={confirmReceipt} onDone={showReceipt} noun="receipt" again="Do not enter it again." />;
  const counted = draft.lines.filter((l) => !isEmpty(l)).length;
  const head = (
    <>
      {error ? <Notice tone="danger">{errorText(error)}</Notice> : null}
      {draft.supplier ? <Panel title="Not finished"><ListItem first title={draft.supplier.name} sub={draft.order ? `Order ${draft.order.number}` : 'Without an order'} meta={`${counted} ${counted === 1 ? 'item' : 'items'} entered`} chevron onPress={() => router.push('/receiving/items')} /></Panel> : null}
      <BranchPicker />
      {!branchId ? <NeedBranch what="Goods arrive at one branch." /> : (
        <>
          {direct ? <Button kind={orders ? 'secondary' : 'primary'} icon={PackagePlus} label="Receive without an order" onPress={() => begin()} /> : null}
          {ordersOnly ? <Notice>Your business takes goods in only against an approved purchase order.</Notice> : null}
          {orders ? <><Txt v="heading">Orders on the way</Txt><SearchInput value={q} onChange={setQ} placeholder="Search order or supplier" /></> : direct ? null : <Txt c={color.ink3}>{ordersOnly ? 'Your role cannot see orders. Ask your administrator.' : 'Your role can neither see orders nor choose a supplier. Ask your administrator.'}</Txt>}
        </>
      )}
      <SupplierSheet open={suppliers} onClose={() => setSuppliers(false)} onPick={(x) => { setSuppliers(false); if (!branchId) return; startDirect(x, branchId, isoDay()); router.push('/receiving/items'); }} />
      <ConfirmationDialog open={!!instead} danger title="Discard the unfinished receipt?" body={`You started a receipt from ${draft.supplier?.name}. Only one can be open at a time. Nothing from it has been saved.`} confirm="Discard and start new" onClose={() => setInstead(null)} onConfirm={() => { const next = instead; setInstead(null); clearDraft(); if (next?.order) void open(next.order); else setSuppliers(true); }} />
    </>
  );
  if (busy) return <Screen><Skeleton rows={4} /></Screen>;
  if (!orders || !branchId) return <Screen>{head}</Screen>;
  return (
    <PagedList query={list} noun="orders" header={<View style={s.gap}>{head}</View>} empty={<EmptyState title="No order is waiting" body="Orders appear here once they are approved." />}
      render={(o) => <ListItem title={o.supplier.name ?? 'Supplier'} sub={o.number} meta={o.expectedDate ? `Expected ${date(o.expectedDate)}` : date(o.date)} value={money(o.totalMinor)} badge={<StatusBadge {...statusBadge(o.status)} />} onPress={() => begin(o.id)} />} />
  );
}
const s = StyleSheet.create({ gap: { gap: space.lg } });
