import { Types } from 'mongoose';
import type { NotificationsConfig, Recipient } from '@godevsflow/shared/customization';
import { pino } from 'pino';
import { config } from '../../config';
import { defineJob, enqueue } from '../../lib/jobs/queue';
import { currentTenant, runWithTenant } from '../../lib/tenant-context';
import { Role, User } from '../../models';
import { Notification } from '../../models/customization';
import { emitToUser } from '../../realtime';
import { getConfig } from './config.service';
import { absoluteLink, deliveryAdapter, PermanentDeliveryError } from './delivery.adapters';

export const logger = pino({ name: 'customization', level: config.isTest ? 'silent' : config.LOG_LEVEL });

export interface Message {
  event: string;
  title: string;
  body?: string;
  link?: string;
}

export type ChannelName = 'in_app' | 'email' | 'whatsapp';
type External = 'email' | 'whatsapp';

/** Whether each outside channel has a provider configured (shown in the notification rules editor). */
export function channelStatus() {
  return { in_app: true, email: deliveryAdapter('email').configured, whatsapp: deliveryAdapter('whatsapp').configured };
}

/** Resolves role/user recipients to active users of the current organisation. */
export async function resolveRecipients(recipients: readonly { kind: 'role' | 'user'; id: string | Types.ObjectId }[]) {
  const userIds = recipients.filter((r) => r.kind === 'user').map((r) => new Types.ObjectId(String(r.id)));
  const roleIds = recipients.filter((r) => r.kind === 'role').map((r) => new Types.ObjectId(String(r.id)));
  if (!userIds.length && !roleIds.length) return [];
  return User.find({ status: 'active', $or: [{ _id: { $in: userIds } }, { roleIds: { $in: roleIds } }] }, { name: 1, email: 1, phone: 1 }).lean();
}

export async function recipientNames(recipients: readonly Recipient[]) {
  const roles = await Role.find({ _id: { $in: recipients.filter((r) => r.kind === 'role').map((r) => r.id) } }, { name: 1 }).lean();
  const users = await User.find({ _id: { $in: recipients.filter((r) => r.kind === 'user').map((r) => r.id) } }, { name: 1 }).lean();
  const m = new Map([...roles, ...users].map((x) => [String(x._id), x.name]));
  return (r: { id: string | Types.ObjectId }) => m.get(String(r.id));
}

type DeliveryEntry = { channel: string; status: string; to?: string; detail?: string; attempts?: number; updatedAt?: Date; log?: { at: Date; status: string; detail?: string }[] };

/** The initial delivery entry for an outside channel: queued when it can be sent, otherwise an honest skip. */
function plan(channel: External, to: string | null | undefined): DeliveryEntry {
  const now = new Date();
  const skip = (detail: string) => ({ channel, status: 'skipped', to: to ?? undefined, detail, attempts: 0, updatedAt: now, log: [{ at: now, status: 'skipped', detail }] });
  if (!to) return skip(channel === 'email' ? 'no email address' : 'no mobile number on the user');
  if (!deliveryAdapter(channel).configured) return skip('not configured');
  return { channel, status: 'queued', to, attempts: 0, updatedAt: now, log: [{ at: now, status: 'queued' }] };
}

/**
 * Delivers a message to users on the given channels. In-app is immediate; email and WhatsApp are
 * queued jobs with retry/backoff whose every attempt is logged on the notification.
 * Never throws: notifications must not break business actions.
 */
export async function deliver(recipients: readonly { kind: 'role' | 'user'; id: string | Types.ObjectId }[], msg: Message, channels: readonly ChannelName[] = ['in_app'], opts: { exceptUserId?: Types.ObjectId | string } = {}) {
  try {
    const users = (await resolveRecipients(recipients)).filter((u) => String(u._id) !== String(opts.exceptUserId ?? ''));
    const orgId = currentTenant()?.organizationId;
    for (const u of users) {
      const deliveries: DeliveryEntry[] = [];
      if (channels.includes('in_app')) deliveries.push({ channel: 'in_app', status: 'delivered' });
      if (channels.includes('email')) deliveries.push(plan('email', u.email));
      if (channels.includes('whatsapp')) deliveries.push(plan('whatsapp', u.phone));
      const [n] = await Notification.create([{ userId: u._id, event: msg.event, title: msg.title.slice(0, 160), body: msg.body?.slice(0, 600), link: msg.link, deliveries, ...(channels.includes('in_app') ? {} : { readAt: new Date() }) }]);
      if (orgId && channels.includes('in_app')) emitToUser(orgId, u._id, 'notification', { _id: n!._id, title: n!.title, body: n!.body, link: n!.link, event: n!.event, createdAt: (n as unknown as { createdAt?: Date }).createdAt });
      if (orgId) {
        for (const d of deliveries.filter((x) => x.status === 'queued')) {
          await enqueue('notify.deliver', { organizationId: String(orgId), notificationId: String(n!._id), channel: d.channel });
        }
      }
    }
    return users.length;
  } catch (err) {
    logger.error({ err }, 'notification delivery failed');
    return 0;
  }
}

interface DeliverJob { organizationId: string; notificationId: string; channel: External }

/** Sends one queued email/WhatsApp delivery. Transient failures are retried with exponential backoff (5 attempts). */
defineJob<DeliverJob>('notify.deliver', async (data, ctx) => {
  await runWithTenant({ organizationId: new Types.ObjectId(data.organizationId) }, async () => {
    const _id = new Types.ObjectId(data.notificationId);
    const n = await Notification.findById(_id, { title: 1, body: 1, link: 1, deliveries: 1 }).lean();
    const d = n?.deliveries.find((x) => x.channel === data.channel);
    if (!n || !d || !d.to || !['queued', 'retrying'].includes(d.status ?? '')) return; // already settled
    const record = (status: string, detail?: string, providerId?: string) => Notification.updateOne(
      { _id },
      { $set: { 'deliveries.$[d].status': status, 'deliveries.$[d].detail': detail, 'deliveries.$[d].updatedAt': new Date(), ...(providerId ? { 'deliveries.$[d].providerId': providerId } : {}) }, $inc: { 'deliveries.$[d].attempts': 1 }, $push: { 'deliveries.$[d].log': { at: new Date(), status, detail: detail ?? providerId } } },
      { arrayFilters: [{ 'd.channel': data.channel }] },
    );
    const adapter = deliveryAdapter(data.channel);
    if (!adapter.configured) {
      await record('skipped', 'not configured');
      return;
    }
    try {
      const r = await adapter.send(d.to, { title: n.title, body: n.body ?? undefined, link: absoluteLink(n.link ?? undefined) });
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
export async function notifyByRules(msg: Message, opts: { exceptUserId?: Types.ObjectId | string } = {}) {
  const cfg = await getConfig<NotificationsConfig>('notifications', 'default').catch(() => null);
  if (!cfg || cfg.status !== 'active') return 0;
  let n = 0;
  for (const rule of cfg.data.rules.filter((r) => r.enabled && r.event === msg.event)) {
    n += await deliver(rule.recipients, msg, rule.channels, opts);
  }
  return n;
}
