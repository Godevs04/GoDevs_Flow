/** Submitting a sale exactly once; see lib/outbox. */
import { SALE_NOT_SAVED_CODES } from '@godevsflow/shared/billing';
import type { Invoice } from '@/api/types';
import { createOutbox, type Outgoing } from '@/lib/outbox';
import { clearCart, type SaleBody } from './cart';

export type PendingSale = Outgoing<SaleBody>;
export const { use: usePending, load: loadPending, submit: submitSale, confirm: confirmPending, definitelyNotSaved } = createOutbox<SaleBody, Invoice>({
  name: 'pending-sale', path: '/sales', noun: 'sale', refused: (e) => SALE_NOT_SAVED_CODES.has(e.code), onSaved: clearCart,
});
