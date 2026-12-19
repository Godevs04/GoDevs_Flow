/**
 * Payment gateway adapter seam for online orders.
 *
 * No gateway is wired yet: Razorpay is BLOCKED on test keys (docs/09-risks-and-dependencies.md).
 * Until a real adapter exists, online-payment orders are recorded as `pending` and only a staff
 * member holding `ecommerce.payment.create` can mark them paid after checking the bank/UPI
 * statement. A storefront request can never set a payment status.
 */
export interface PaymentIntent {
  status: 'pending';
  gateway: string;
  gatewayRef?: string;
  /** Shown to the shopper after checkout. */
  instructions: string;
}

export interface PaymentGateway {
  id: string;
  /** True only when the gateway has credentials and verified webhooks. */
  live: boolean;
  createIntent(order: { number: string; totalMinor: number }): Promise<PaymentIntent>;
}

/** Records the intent only; settlement is confirmed by staff (or, later, by a verified webhook). */
const pendingGateway: PaymentGateway = {
  id: 'manual',
  live: false,
  async createIntent(order) {
    return {
      status: 'pending',
      gateway: 'manual',
      instructions: `Online payment for order ${order.number} is awaiting confirmation. The store will share a payment link or confirm your transfer before dispatch.`,
    };
  },
};

export function paymentGateway(): PaymentGateway {
  // A Razorpay adapter plugs in here once RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET / RAZORPAY_WEBHOOK_SECRET exist.
  return pendingGateway;
}
