import express, { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { AppError } from '../../lib/errors';
import { limiterHandler, limiterStore } from '../../middleware/security';
import { receiveEvent } from './online-payments.service';
import { onlinePayment } from './payment-adapters';

/**
 * Messages from Razorpay about subscription payments. No session: the signature over the unchanged body is the proof, so
 * this is mounted before the JSON parser. Answers within Razorpay's five seconds, because the work is done afterwards.
 */
export const gatewayWebhookRouter = Router();

/** Counts only what was refused, so Razorpay itself is never slowed down. */
const refused = rateLimit({ store: limiterStore('gateway-hook'), passOnStoreError: true, windowMs: 60_000, limit: 60, skipSuccessfulRequests: true, standardHeaders: 'draft-8', legacyHeaders: false, handler: limiterHandler });

gatewayWebhookRouter.post('/api/v1/webhooks/razorpay', refused, express.raw({ type: () => true, limit: '256kb' }), async (req, res) => {
  // Razorpay sends it again for a day, and the settings may be there by then.
  if (!onlinePayment().ready) { res.status(503).json({ error: { code: 'INTERNAL', message: 'Online payment is not set up' } }); return; }
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  if (!(await receiveEvent(raw, req.get('x-razorpay-signature') ?? '', req.get('x-razorpay-event-id')))) throw new AppError('UNAUTHENTICATED', 'Wrong signature');
  res.json({ received: true });
});
