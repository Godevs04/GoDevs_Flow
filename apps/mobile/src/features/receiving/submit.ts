/** Saving a goods receipt exactly once; see lib/outbox. */
import { SALE_NOT_SAVED_CODES } from '@godevsflow/shared/billing';
import type { PurchaseDoc } from '@/api/types';
import { cashQuestion } from '@/features/sales/cash';
import { createOutbox } from '@/lib/outbox';
import { clearDraft, type ReceiptBody } from './draft';
import type { SeparateFrom } from './SameDelivery';

const REFUSED = new Set(['POSSIBLE_DUPLICATE', 'PURCHASE_ORDER_REQUIRED']);

export type SavedReceipt = PurchaseDoc & { fromDrawer?: boolean };
export const { use: usePendingReceipt, load: loadPendingReceipt, submit: submitReceipt, confirm: confirmReceipt } = createOutbox<ReceiptBody & { separateFrom?: SeparateFrom }, SavedReceipt>({
  name: 'pending-receipt', path: '/purchases', noun: 'receipt',
  // A saved receipt is returned before any of these checks, so each of them means it was not saved.
  refused: (e) => SALE_NOT_SAVED_CODES.has(e.code) || REFUSED.has(e.code) || !!cashQuestion(e), onSaved: clearDraft,
});
