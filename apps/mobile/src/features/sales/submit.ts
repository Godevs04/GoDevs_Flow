/** Submitting a sale exactly once; see lib/outbox. */
import { SALE_NOT_SAVED_CODES } from '@godevsflow/shared/billing';
import type { ApiError } from '@/api/client';
import type { Invoice } from '@/api/types';
import { createOutbox, type Outgoing } from '@/lib/outbox';
import { clearCart, type SaleBody } from './cart';

export type PendingSale = Outgoing<SaleBody>;
export const { use: usePending, load: loadPending, submit: submitSale, confirm: confirmPending, definitelyNotSaved } = createOutbox<SaleBody, Invoice>({
  name: 'pending-sale', path: '/sales', noun: 'sale', refused: (e) => SALE_NOT_SAVED_CODES.has(e.code), onSaved: clearCart,
});

/** Why a sale was refused. Each branch has its own stock, so a refusal for stock names the branch. */
export function refusal(e: ApiError, branch: string, several: boolean) {
  if (e.details?.totalChanged) return 'A price or offer has changed. Check the new total below. Nothing was billed.';
  if (e.code === 'OFFLINE') return e.message;
  const why = /[.!?]$/.test(e.message) ? e.message : `${e.message}.`;
  if (e.code !== 'INSUFFICIENT_STOCK') return `${why} Nothing was billed.`;
  return `${why} This is the stock of ${branch}. Nothing was billed.${several ? ' To bill from another branch, change it on Home.' : ''}`;
}
