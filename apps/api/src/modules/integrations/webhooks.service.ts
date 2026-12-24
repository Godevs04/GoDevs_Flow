/** Messages to other systems about what happened. Written down first, then sent, and tried again when it fails. */
import { TRIGGERS } from '@godevsflow/shared/customization';
import { API_LOG_DAYS, WEBHOOK_MAX_FAILURES, WEBHOOK_WAITS_MINUTES } from '@godevsflow/shared/entitlements';
import { pino } from 'pino';
import { config } from '../../config';
import { afterCommit } from '../../lib/after-commit';
import { db, type Prisma } from '../../db/client';
import { loadEntitlements } from '../../lib/entitlements';
import { newId } from '../../lib/ids';
import { defineJob, enqueue } from '../../lib/jobs/queue';
import { open } from '../../lib/secret-box';
import { requireTenant, runWithTenant, withoutTenant } from '../../lib/tenant-context';
import type { DomainEvent } from '../customization/workflow.service';
import { tenantAudit } from '../platform/billing.service';
import { sendWebhook } from './webhook-send';

const logger = pino({ name: 'webhooks', level: config.isTest ? 'silent' : config.LOG_LEVEL });
const MINUTE = 60_000;
export const secretOwner = (endpointId: string) => `webhook:${endpointId}`;

export const queueDelivery = (id: string) => {
  const { organizationId } = requireTenant();
  afterCommit(() => enqueue('webhook.deliver', { organizationId, id }));
};

/** Notes an event for every address that wants it. Runs as the tenant; never disturbs what caused the event. */
export async function tellWebhooks(ev: DomainEvent) {
  try {
    const wanting = await db().webhookEndpoint.findMany({ where: { status: 'active', events: { has: ev.type } }, select: { id: true } });
    if (!wanting.length || !(await loadEntitlements()).switches.includes('api.webhooks')) return;
    // Only the fields described for this event.
    const fields = Object.fromEntries(TRIGGERS[ev.type].fields.map((f) => [f.path, ev.payload[f.path] ?? null]));
    const eventId = newId();
    const payload = { id: eventId, type: ev.type, createdAt: new Date().toISOString(), record: { kind: ev.entity, id: ev.entityId, label: ev.label, branchId: ev.branchId ?? null }, data: fields };
    const rows = await db().webhookDelivery.createManyAndReturn({ data: wanting.map((w) => ({ endpointId: w.id, eventId, event: ev.type, payload: payload as Prisma.InputJsonValue, nextAttemptAt: new Date() })), select: { id: true } });
    for (const r of rows) queueDelivery(r.id);
  } catch (err) {
    logger.error({ err, event: ev.type }, 'webhook event not recorded');
  }
}

/** One attempt. Whoever changes the row first sends it, so two workers never send the same attempt. */
export async function attemptDelivery(id: string, now = new Date()) {
  const { organizationId } = requireTenant();
  const claimed = await db().webhookDelivery.updateMany({ where: { id, status: 'waiting', nextAttemptAt: { lte: now } }, data: { attempts: { increment: 1 }, nextAttemptAt: new Date(now.getTime() + 2 * MINUTE) } });
  if (!claimed.count) return;
  const d = await db().webhookDelivery.findUniqueOrThrow({ where: { id }, include: { endpoint: true } });
  const e = d.endpoint;
  const stop = e.status !== 'active' ? 'The address is switched off' : (await loadEntitlements()).switches.includes('api.webhooks') ? null : 'Webhooks are not part of the plan';
  if (stop) {
    await db().webhookDelivery.update({ where: { id }, data: { status: 'failed', error: stop, nextAttemptAt: null, finishedAt: now } });
    return;
  }
  const r = await sendWebhook(e.url, open(e.secret, secretOwner(e.id)), JSON.stringify(d.payload), { 'gdf-event': d.event, 'gdf-delivery': d.eventId });
  const wait = WEBHOOK_WAITS_MINUTES[d.attempts];
  const last = !r.ok && wait === undefined;
  await db().webhookDelivery.update({
    where: { id },
    data: { responseStatus: r.status, error: r.error, ...(r.ok ? { status: 'delivered', nextAttemptAt: null, finishedAt: new Date() } : last ? { status: 'failed', nextAttemptAt: null, finishedAt: new Date() } : { nextAttemptAt: new Date(now.getTime() + wait! * MINUTE) }) },
  });
  if (r.ok) { if (e.failures) await db().webhookEndpoint.update({ where: { id: e.id }, data: { failures: 0 } }); return; }
  if (!last) return;
  const { failures } = await db().webhookEndpoint.update({ where: { id: e.id }, data: { failures: { increment: 1 } }, select: { failures: true } });
  if (failures < WEBHOOK_MAX_FAILURES) return;
  const off = await db().webhookEndpoint.updateMany({ where: { id: e.id, status: 'active' }, data: { status: 'failing' } });
  if (off.count) await tenantAudit(organizationId, { kind: 'system', name: 'Webhooks' }, { action: 'webhook.switched_off', entity: 'webhook', entityId: e.id, summary: `Webhook address on ${new URL(e.url).host} switched off after ${failures} messages in a row failed` });
}

defineJob<{ organizationId: string; id: string }>('webhook.deliver', ({ organizationId, id }) => runWithTenant({ organizationId }, () => attemptDelivery(id)));

/** Sends what is due again, also what was left behind by a stopped server. */
export async function sendDueWebhooks(now = new Date()) {
  const due = await withoutTenant('webhooks: messages due in any business', () => db().webhookDelivery.findMany({ where: { status: 'waiting', nextAttemptAt: { lte: now } }, select: { id: true, organizationId: true }, orderBy: { nextAttemptAt: 'asc' }, take: 200 }));
  for (let i = 0; i < due.length; i += 10) {
    await Promise.all(due.slice(i, i + 10).map((d) => runWithTenant({ organizationId: d.organizationId }, () => attemptDelivery(d.id, now)).catch((err: unknown) => logger.error({ err, delivery: d.id }, 'webhook attempt failed'))));
  }
  return due.length;
}

/** Request log and finished messages are kept for a month. */
export async function clearOldApiRecords(now = new Date()) {
  const before = new Date(now.getTime() - API_LOG_DAYS * 86_400_000);
  return withoutTenant('public API: remove old log entries', async () => {
    const [a, b] = [await db().apiRequest.deleteMany({ where: { at: { lt: before } } }), await db().webhookDelivery.deleteMany({ where: { status: { not: 'waiting' }, createdAt: { lt: before } } })];
    return a.count + b.count;
  });
}
