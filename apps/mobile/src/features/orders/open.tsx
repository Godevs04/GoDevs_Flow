import { router } from 'expo-router';
import { useState } from 'react';
import { api, ApiError } from '@/api/client';
import type { Product, ProductDetail } from '@/api/types';
import { errorText } from '@/session/store';
import { ConfirmationDialog, toast } from '@/ui/sheet';
import { startChange, startFromList, useOrder, type Order, type OrderDraft, type ToBuy } from './draft';
import { usePendingOrder } from './submit';

const AT_ONCE = 8;
/** The items as they are now, so that a line can be ordered in one of its packs. One that is gone or closed to this person is left out. */
async function readItems(ids: string[]) {
  const found = new Map<string, Product>();
  const left = [...new Set(ids)];
  while (left.length) {
    await Promise.all(left.splice(0, AT_ONCE).map((id) => api.get<ProductDetail>(`/products/${id}`).then((d) => found.set(id, d.product), (e: unknown) => { if (!(e instanceof ApiError) || ![403, 404].includes(e.status)) throw e; })));
  }
  return found;
}
export async function fillChange(id: string) {
  const o = await api.get<Order>(`/purchase-orders/${id}`);
  startChange(o, await readItems(o.lines.map((l) => l.productId)));
}
/** The server takes 300 items on one order. */
const MOST = 300;
export async function fillFromList(rows: ToBuy[], branchId: string | null, supplier: OrderDraft['supplier']) {
  const some = rows.slice(0, MOST);
  startFromList(some, await readItems(some.map((r) => r.productId)), branchId, supplier);
  if (rows.length > MOST) toast(`The first ${MOST} items are on this order. Make another one for the rest.`);
}

/** Every way into the order form. Only one order can be open on the phone, and an unfinished one is not thrown away without asking. */
export function useOpenOrder() {
  const d = useOrder();
  const [instead, setInstead] = useState<{ fill: () => unknown } | null>(null);
  const [busy, setBusy] = useState(false);
  const show = () => router.push('/purchase-orders/edit');
  const go = async (fill: () => unknown) => {
    if (busy) return;
    setBusy(true);
    try { await fill(); show(); } catch (e) { toast(errorText(e), 'error'); } finally { setBusy(false); }
  };
  /** `id` names a saved order, so that going on with its unfinished change needs no question. */
  const open = (fill: () => unknown, id?: string) => {
    // An order without a clear reply comes first. The form then offers only the check.
    if (usePendingOrder.getState().phase !== 'idle' || (d.changed && id && d.edit?.id === id)) show();
    else if (d.changed) setInstead({ fill });
    else void go(fill);
  };
  const dialog = <ConfirmationDialog open={!!instead} danger title="Discard the unfinished order?" body={`You started ${d.edit ? `a change to ${d.edit.number}` : d.supplier ? `an order to ${d.supplier.name}` : 'an order'}. Only one can be open at a time. Nothing from it has been saved.`} confirm="Discard and go on" onClose={() => setInstead(null)} onConfirm={() => { const next = instead; setInstead(null); if (next) void go(next.fill); }} />;
  return { open, show, busy, dialog };
}
