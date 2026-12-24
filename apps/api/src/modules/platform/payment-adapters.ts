import { config } from '../../config';
import { AppError } from '../../lib/errors';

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

export function requireOnlinePayment(): OnlinePayment {
  const p = onlinePayment();
  if (!p.ready) throw new AppError('INVALID_STATE', 'Online payment is not available yet. Your invoice stays open and nothing was charged. Please try again later or write to us.', { online: false });
  return p;
}
