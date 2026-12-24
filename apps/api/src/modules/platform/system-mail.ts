import { afterCommit } from '../../lib/after-commit';
import { defineJob, enqueue, jobsLogger } from '../../lib/jobs/queue';
import { absoluteLink, deliveryAdapter, PermanentDeliveryError, type OutgoingMessage } from '../customization/delivery.adapters';

/**
 * Mail from GoDevsFlow itself to one person: confirming an address, a new password, an answer from support, a payment.
 * (Alerts a business sets up for its own staff go through notify.service.) Sent after the transaction commits and tried
 * again when the mail server does not answer.
 */
export const mailConfigured = () => deliveryAdapter('email').configured;

interface SystemMail extends OutgoingMessage { to: string }

/** Queues one message. Returns false, and sends nothing, when this server has no mail account: say so, never pretend. */
export function sendSystemMail(to: string, msg: OutgoingMessage): boolean {
  if (!mailConfigured()) return false;
  afterCommit(() => enqueue<SystemMail>('system.mail', { to, title: msg.title, body: msg.body, link: absoluteLink(msg.link) }));
  return true;
}

defineJob<SystemMail>('system.mail', async ({ to, ...msg }) => {
  try {
    await deliveryAdapter('email').send(to, msg);
  } catch (err) {
    if (!(err instanceof PermanentDeliveryError)) throw err;
    // Trying again cannot help. Neither the address nor the text goes into the log: a link in it may be a key.
    jobsLogger.warn({ reason: err.message, job: 'system.mail' }, 'mail refused');
  }
  // The text can hold a link that opens an account, so nothing of it stays behind. A failure is in the log.
}, { attempts: 5, backoffMs: 15_000, removeOnComplete: true, removeOnFail: true });
