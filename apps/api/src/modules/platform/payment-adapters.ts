import { config } from '../../config';
import { AppError } from '../../lib/errors';
import { getBillingSettings } from './billing.service';

/**
 * Whether customers can pay, and with real money. Subscriptions are paid online through Razorpay only.
 *
 * A key must fit the server. A test key on a production server would start plans without money, and a live key on a
 * developer's computer would take real money for nothing. Both are refused as if there were no key. A staging server that
 * runs in production mode says so with RAZORPAY_ALLOW_TEST_KEY=1; customers then read that it is a test.
 */
export interface OnlinePayment {
  ready: boolean;
  test: boolean;
  /** For staff, when it is not ready. */
  problem?: string;
}

export function onlinePayment(): OnlinePayment {
  const key = config.RAZORPAY_KEY_ID ?? '';
  const test = key.startsWith('rzp_test_');
  const no = (problem: string) => ({ ready: false, test, problem });
  const missing = (['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET'] as const).filter((k) => !config[k]);
  if (missing.length) return no(`Not set on the server: ${missing.join(', ')}`);
  if (!test && !key.startsWith('rzp_live_')) return no('RAZORPAY_KEY_ID is not a Razorpay key id');
  if (test && config.isProd && config.RAZORPAY_ALLOW_TEST_KEY !== '1') return no('The server runs in production with a Razorpay test key, which brings no real money');
  if (!test && !config.isProd) return no('A live Razorpay key is used only in production');
  return { ready: true, test };
}

/** The made-up company of the demo data. No real invoice may carry it. */
export const DEMO_SELLER = { gstin: '33AAKCT4821M1Z7', pan: 'AAKCT4821M', email: 'billing@teamgodevs.demo' } as const;

/** Why invoices cannot go to real customers yet: they are tax documents and need the real seller. */
export async function sellerProblem(): Promise<string | undefined> {
  const s = await getBillingSettings();
  if (s.gstin === DEMO_SELLER.gstin || s.pan === DEMO_SELLER.pan || s.email?.endsWith('.demo')) return 'The seller settings still hold the made-up company of the demo data';
  if (s.updatedAt.getTime() === s.createdAt.getTime()) return 'The seller settings were never filled in';
  if (!s.gstin && s.gstRate > 0) return 'The seller settings charge GST without a GSTIN. Enter the GSTIN, or set the GST rate to 0 if the business is not registered';
  if (!s.email) return 'The seller settings have no billing email';
  return undefined;
}

/** Whether a customer may start a payment. Real money also needs the real seller; news of money already paid does not. */
export async function paymentOffer(): Promise<OnlinePayment> {
  const p = onlinePayment();
  const problem = p.ready && !p.test ? await sellerProblem() : undefined;
  return problem ? { ready: false, test: false, problem: `${problem} (Billing, Seller settings)` } : p;
}

function open(p: OnlinePayment): OnlinePayment {
  if (!p.ready) throw new AppError('INVALID_STATE', 'Online payment is not available yet. Your invoice stays open and nothing was charged. Please try again later or write to us.', { online: false });
  return p;
}
export const requireOnlinePayment = () => open(onlinePayment());
export const requirePaymentOffer = async () => open(await paymentOffer());
