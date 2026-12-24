import type { NotificationsConfig, Recipient } from '@godevsflow/shared/customization';
import { pino } from 'pino';
import { config } from '../../config';
import { db, inTransaction } from '../../db/client';
import type { NotificationChannel, NotificationDeliveryStatus } from '../../generated/prisma/client';
import { afterCommit } from '../../lib/after-commit';
import { defineJob, enqueue } from '../../lib/jobs/queue';
import { isUuid } from '../../lib/list';
import { currentTenant, currentTx, runWithTenant } from '../../lib/tenant-context';
import { recordUsage } from '../../lib/entitlements';
import { emitToUser } from '../../realtime';
import { getConfig } from './config.service';
import { absoluteLink, deliveryAdapter, PermanentDeliveryError } from './delivery.adapters';
import { mailsLastDay } from '../platform/system-mail';

export const logger = pino({ name: 'customization', level: config.isTest ? 'silent' : config.LOG_LEVEL });

export interface Message {
  event: string;
  title: string;
  body?: string;
  link?: string;
}

export type ChannelName = 'in_app' | 'email' | 'whatsapp';
type External = 'email' | 'whatsapp';
type RecipientRef = { kind: 'role' | 'user'; id: string };

/** Whether each outside channel has a provider configured (shown in the notification rules editor). */
export function channelStatus() {
  return { in_app: true, email: deliveryAdapter('email').configured, whatsapp: deliveryAdapter('whatsapp').configured };
}

const idsOf = (recipients: readonly RecipientRef[], kind: 'role' | 'user') => [...new Set(recipients.filter((r) => r.kind === kind).map((r) => String(r.id).toLowerCase()).filter(isUuid))];

/** Resolves role/user recipients to active users of the current organisation. */
export async function resolveRecipients(recipients: readonly RecipientRef[]) {
  const userIds = idsOf(recipients, 'user');
  const roleIds = idsOf(recipients, 'role');
  if (!userIds.length && !roleIds.length) return [];
  return db().user.findMany({
    where: { status: 'active', OR: [{ id: { in: userIds } }, { roles: { some: { roleId: { in: roleIds } } } }] },
    select: { id: true, name: true, email: true, emailVerifiedAt: true, phone: true },
  });
}

export async function recipientNames(recipients: readonly Recipient[]) {
  const [roles, users] = await Promise.all([
    db().role.findMany({ where: { id: { in: idsOf(recipients, 'role') } }, select: { id: true, name: true } }),
    db().user.findMany({ where: { id: { in: idsOf(recipients, 'user') } }, select: { id: true, name: true } }),
  ]);
  const m = new Map([...roles, ...users].map((x) => [x.id, x.name]));
  return (r: { id: string }) => m.get(String(r.id).toLowerCase());
}

type DeliveryPlan = { channel: NotificationChannel; status: NotificationDeliveryStatus; to?: string; detail?: string; log: { status: NotificationDeliveryStatus; detail?: string }[] };

/** Why an alert was not mailed; the person is then asked in the app to confirm the address. */
export const UNCONFIRMED = 'address not confirmed';

/** The initial delivery entry for an outside channel: queued when it can be sent, otherwise an honest skip. */
function plan(channel: External, to: string | null | undefined, confirmed = true): DeliveryPlan {
  const skip = (detail: string): DeliveryPlan => ({ channel, status: 'skipped', to: to ?? undefined, detail, log: [{ status: 'skipped', detail }] });
  if (!to) return skip(channel === 'email' ? 'no email address' : 'no mobile number on the user');
  if (!deliveryAdapter(channel).configured) return skip('not configured');
  // The text is the business's own, and anybody can add a "colleague" with a stranger's address.
  if (!confirmed) return skip(UNCONFIRMED);
  return { channel, status: 'queued', to, log: [{ status: 'queued' }] };
}

/** Notifications as the API returns them: deliveries with their attempt log, oldest first. */
export const notificationInclude = {
  deliveries: {
    orderBy: { channel: 'asc' },
    select: { channel: true, status: true, to: true, detail: true, attempts: true, providerId: true, updatedAt: true, log: { orderBy: { at: 'asc' }, select: { at: true, status: true, detail: true } } },
  },
} as const;

/**
 * Delivers a message to users on the given channels. In-app is immediate; email and WhatsApp are
 * queued jobs with retry/backoff whose every attempt is logged on the notification. The live push and
 * the queued sends happen once the surrounding transaction (if any) has committed.
 * Never throws: notifications must not break business actions.
 */
export async function deliver(recipients: readonly RecipientRef[], msg: Message, channels: readonly ChannelName[] = ['in_app'], opts: { exceptUserId?: string } = {}) {
  try {
    const users = (await resolveRecipients(recipients)).filter((u) => u.id !== String(opts.exceptUserId ?? '').toLowerCase());
    const orgId = currentTenant()?.organizationId;
    for (const u of users) {
      const plans: DeliveryPlan[] = [];
      if (channels.includes('in_app')) plans.push({ channel: 'in_app', status: 'delivered', log: [] });
      if (channels.includes('email')) plans.push(plan('email', u.email, Boolean(u.emailVerifiedAt)));
      if (channels.includes('whatsapp')) plans.push(plan('whatsapp', u.phone));
      const n = await db().notification.create({
        data: {
          userId: u.id, event: msg.event, title: msg.title.slice(0, 160), body: msg.body?.slice(0, 600), link: msg.link,
          ...(channels.includes('in_app') ? {} : { readAt: new Date() }),
          deliveries: { create: plans.map((p) => ({ channel: p.channel, status: p.status, to: p.to, detail: p.detail, log: { create: p.log } })) },
        },
      });
      if (!orgId) continue;
      const queued = plans.filter((p) => p.status === 'queued').map((p) => p.channel);
      const publish = async () => {
        if (channels.includes('in_app')) emitToUser(orgId, u.id, 'notification', { id: n.id, title: n.title, body: n.body, link: n.link, event: n.event, createdAt: n.createdAt });
        for (const channel of queued) await enqueue('notify.deliver', { organizationId: orgId, notificationId: n.id, channel });
      };
      // Inside a transaction, push and send only once the notification is committed; otherwise now.
      if (currentTx()) afterCommit(publish);
      else await publish();
    }
    return users.length;
  } catch (err) {
    logger.error({ err }, 'notification delivery failed');
    return 0;
  }
}

interface DeliverJob { organizationId: string; notificationId: string; channel: External }

/** Sends one queued email/WhatsApp delivery. Transient failures are retried with exponential backoff (5 attempts). */
/** All businesses share one mail account. Their alerts leave a third of its day for sign-in and payment mails, and one business gets a sixth at most. Runs as the tenant. */
async function alertsUsedUp() {
  if (!config.MAIL_DAILY_LIMIT) return false;
  const { own, alerts } = await mailsLastDay();
  if (own + alerts >= Math.floor((config.MAIL_DAILY_LIMIT * 2) / 3)) return true;
  const here = await db().notificationDelivery.count({ where: { channel: 'email', status: 'sent', updatedAt: { gte: new Date(Date.now() - 86_400_000) } } });
  return here >= Math.ceil(config.MAIL_DAILY_LIMIT / 6);
}

defineJob<DeliverJob>('notify.deliver', async (data, ctx) => {
  await runWithTenant({ organizationId: data.organizationId }, async () => {
    const d = await db().notificationDelivery.findUnique({
      where: { notificationId_channel: { notificationId: data.notificationId, channel: data.channel } },
      include: { notification: { select: { title: true, body: true, link: true } } },
    });
    if (!d || !d.to || !['queued', 'retrying'].includes(d.status)) return; // already settled
    const record = (status: NotificationDeliveryStatus, detail?: string, providerId?: string) => inTransaction(async (tx) => {
      await tx.notificationDelivery.update({ where: { id: d.id }, data: { status, detail: detail ?? null, attempts: { increment: 1 }, ...(providerId ? { providerId } : {}) } });
      await tx.notificationDeliveryLog.create({ data: { deliveryId: d.id, status, detail: detail ?? providerId } });
      if (status === 'sent') await recordUsage(data.channel === 'email' ? 'messages.email' : 'messages.whatsapp', d.id);
    });
    const adapter = deliveryAdapter(data.channel);
    if (!adapter.configured) {
      await record('skipped', 'not configured');
      return;
    }
    if (data.channel === 'email' && (await alertsUsedUp())) {
      await record('skipped', 'The daily mail allowance is used up');
      return;
    }
    const n = d.notification;
    try {
      const r = await adapter.send(d.to, { id: d.id, title: n.title, body: n.body ?? undefined, link: absoluteLink(n.link ?? undefined) });
      await record('sent', undefined, r.id ?? 'accepted');
    } catch (err) {
      const detail = (err instanceof Error ? err.message : String(err)).slice(0, 300);
      if (err instanceof PermanentDeliveryError || ctx.isFinal) {
        await record('failed', detail);
        return;
      }
      await record('retrying', `attempt ${ctx.attempt} of ${ctx.maxAttempts}: ${detail}`);
      throw err;
    }
  });
}, { attempts: 5, backoffMs: 30_000 });

/** Applies the org's notification rules (event → channels → recipients) to an event. */
export async function notifyByRules(msg: Message, opts: { exceptUserId?: string } = {}) {
  const cfg = await getConfig<NotificationsConfig>('notifications', 'default').catch(() => null);
  if (!cfg || cfg.status !== 'active') return 0;
  let n = 0;
  for (const rule of cfg.data.rules.filter((r) => r.enabled && r.event === msg.event)) {
    n += await deliver(rule.recipients, msg, rule.channels, opts);
  }
  return n;
}
