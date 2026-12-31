/**
 * Built-in repeatable jobs. Each runs on the job scheduler (BullMQ job scheduler with Redis, a timer
 * in-process otherwise) and must be idempotent: it may run late, twice, or on any instance.
 *
 * Other modules add their own with `registerSchedule(name, everyMs, fn)` from lib/jobs/queue
 * (e.g. subscription renewals), before or after the server starts.
 */
import { config } from '../../config';
import { registerSchedule } from '../../lib/jobs/queue';
import { clearExpiredFiles, failDeadRuns } from './runs.service';
import { checkOnlinePayments } from '../platform/online-payments.service';
import { runRenewals } from '../platform/billing.service';
import { remindClosures } from '../platform/closure-watch';
import { remindTrials } from '../platform/customer-mail';
import { watchSystemMail } from '../platform/system-mail';
import { releaseExpiredHolds } from '../ecommerce/ecommerce.service';
import { sendExpiryNotices } from '../inventory/expiry-notices';
import { runEscalations } from '../customization/workflow.service';
import { clearOldApiRecords, sendDueWebhooks } from '../integrations/webhooks.service';
import { runScheduledNightAudits } from '../hotel/night-audit';

export const FIVE_MINUTES = 5 * 60_000;

export function registerCoreSchedules() {
  /** Approvals pending past their deadline become decidable by the escalation contact, who is notified. */
  registerSchedule('workflow.escalations', FIVE_MINUTES, () => runEscalations());
  /** Hotel branches with an automatic night audit: posts the due night once per business date. */
  registerSchedule('hotel.night-audit', FIVE_MINUTES, () => runScheduledNightAudits());
  /** Online store: unpaid online-payment orders whose stock hold has lapsed give the stock back (idempotent). */
  registerSchedule('ecommerce.release-holds', 60_000, () => releaseExpiredHolds(new Date()));
  /** Batches that expire: each step of each batch is told once, so an hourly look costs no message. */
  registerSchedule('stock.expiry-notices', 60 * 60_000, () => sendExpiryNotices());
  /** Webhooks: messages whose next try is due. */
  registerSchedule('webhooks.due', 60_000, () => sendDueWebhooks());
  /** Public API: request log and finished messages older than a month. */
  registerSchedule('api.clear-log', 6 * 60 * 60_000, () => clearOldApiRecords());
  /** Exports whose server stopped while it made them: they are ended, so that their owner can start them again. */
  registerSchedule('exports.end-dead', FIVE_MINUTES, () => failDeadRuns());
  /** Exports: files older than their download time. */
  registerSchedule('exports.clear-files', 60 * 60_000, () => clearExpiredFiles());
  /** Subscription payments: asks Razorpay about orders still open, in case a message got lost. */
  registerSchedule('saas.online-payments', FIVE_MINUTES, () => checkOnlinePayments());
  /** Free trials: a mail before the end and at the end, each once. */
  registerSchedule('saas.trial-reminders', 60 * 60_000, () => remindTrials());
  /** Closed businesses whose 30 days are over: a person has to erase them, and is told once. */
  registerSchedule('accounts.closures-due', 6 * 60 * 60_000, () => remindClosures());
  /** Our own mail: raises an alarm in the log when it keeps failing, and forgets old records. */
  registerSchedule('mail.watch', 60 * 60_000, () => watchSystemMail());
  /** SaaS subscriptions: renewal invoices, past-due, suspension after grace (idempotent per period). 0 turns it off. */
  if (config.SAAS_RENEWAL_INTERVAL_MINUTES > 0) registerSchedule('saas.renewals', config.SAAS_RENEWAL_INTERVAL_MINUTES * 60_000, () => runRenewals(new Date()));
}
