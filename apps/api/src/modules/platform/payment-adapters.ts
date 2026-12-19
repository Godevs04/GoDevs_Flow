import { config } from '../../config';
import { AppError } from '../../lib/errors';

/**
 * How a tenant pays a TeamGoDevs invoice. Every adapter either returns real instructions or
 * refuses clearly — none pretends a payment succeeded. Confirmation always happens on the
 * platform side (an admin today, a verified gateway webhook once a gateway is wired in).
 */
export interface CheckoutInvoice {
  number: string;
  totalMinor: number;
  amountPaidMinor: number;
  bank?: { accountName?: string | null; bankName?: string | null; accountNumber?: string | null; ifsc?: string | null; upiId?: string | null } | null;
}

export type CheckoutStart =
  | { provider: 'manual'; amountMinor: number; reference: string; bank: CheckoutInvoice['bank']; instructions: string };

export interface PaymentAdapter {
  readonly id: 'manual' | 'razorpay';
  readonly label: string;
  isConfigured(): boolean;
  startCheckout(invoice: CheckoutInvoice): Promise<CheckoutStart>;
}

export const manualAdapter: PaymentAdapter = {
  id: 'manual',
  label: 'Bank transfer / UPI (confirmed by TeamGoDevs)',
  isConfigured: () => true,
  async startCheckout(inv) {
    return {
      provider: 'manual',
      amountMinor: inv.totalMinor - inv.amountPaidMinor,
      reference: inv.number,
      bank: inv.bank ?? null,
      instructions: `Pay the amount by bank transfer or UPI quoting ${inv.number}, then submit the UTR / UPI reference here. TeamGoDevs confirms it against the bank statement, usually within one working day.`,
    };
  },
};

export const razorpayAdapter: PaymentAdapter = {
  id: 'razorpay',
  label: 'Razorpay (cards, netbanking, UPI)',
  isConfigured: () => Boolean(config.RAZORPAY_KEY_ID && config.RAZORPAY_KEY_SECRET),
  async startCheckout() {
    if (!razorpayAdapter.isConfigured()) {
      throw new AppError('INVALID_STATE', 'Online payment through Razorpay is not configured yet. Pay by bank transfer or UPI and submit the reference.', { provider: 'razorpay', configured: false });
    }
    // Keys exist but the order/webhook flow is not part of this release: refuse rather than fake a payment.
    throw new AppError('INVALID_STATE', 'Razorpay checkout is not enabled in this release. Pay by bank transfer or UPI and submit the reference.', { provider: 'razorpay', configured: true });
  },
};

export const PAYMENT_ADAPTERS: Record<PaymentAdapter['id'], PaymentAdapter> = { manual: manualAdapter, razorpay: razorpayAdapter };

export function paymentMethods() {
  return Object.values(PAYMENT_ADAPTERS).map((a) => ({ id: a.id, label: a.label, configured: a.isConfigured() }));
}
