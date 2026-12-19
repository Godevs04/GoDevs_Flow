/**
 * Built-in repeatable jobs. Each runs on the job scheduler (BullMQ job scheduler with Redis, a timer
 * in-process otherwise) and must be idempotent: it may run late, twice, or on any instance.
 *
 * Other modules add their own with `registerSchedule(name, everyMs, fn)` from lib/jobs/queue
 * (e.g. subscription renewals), before or after the server starts.
 */
import { registerSchedule } from '../../lib/jobs/queue';
import { runEscalations } from '../customization/workflow.service';
import { runScheduledNightAudits } from '../hotel/night-audit';

export const FIVE_MINUTES = 5 * 60_000;

export function registerCoreSchedules() {
  /** Approvals pending past their deadline become decidable by the escalation contact, who is notified. */
  registerSchedule('workflow.escalations', FIVE_MINUTES, () => runEscalations());
  /** Hotel branches with an automatic night audit: posts the due night once per business date. */
  registerSchedule('hotel.night-audit', FIVE_MINUTES, () => runScheduledNightAudits());
}
