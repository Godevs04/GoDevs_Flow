/** Saving a new purchase order exactly once; see lib/outbox. A change to a saved order needs no such care: sent twice, it is the same order. */
import { SALE_NOT_SAVED_CODES } from '@godevsflow/shared/billing';
import type { PurchaseDoc } from '@/api/types';
import { createOutbox } from '@/lib/outbox';
import { clearOrder, type OrderBody } from './draft';

export const { use: usePendingOrder, load: loadPendingOrder, submit: submitOrder, confirm: confirmOrder } = createOutbox<OrderBody, PurchaseDoc>({
  // The server looks for the saved order before it checks anything these codes stand for.
  name: 'pending-order', path: '/purchase-orders', noun: 'order', refused: (e) => SALE_NOT_SAVED_CODES.has(e.code), onSaved: clearOrder,
});
