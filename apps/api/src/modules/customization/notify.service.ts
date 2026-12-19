import { Types } from 'mongoose';
import type { NotificationsConfig, Recipient } from '@godevsflow/shared/customization';
import { pino } from 'pino';
import { config } from '../../config';
import { currentTenant } from '../../lib/tenant-context';
import { Role, User } from '../../models';
import { Notification } from '../../models/customization';
import { emitToUser } from '../../realtime';
import { getConfig } from './config.service';

export const logger = pino({ name: 'customization', level: config.isTest ? 'silent' : config.LOG_LEVEL });

export interface Message {
  event: string;
  title: string;
  body?: string;
  link?: string;
}

export type ChannelName = 'in_app' | 'email';

/**
 * Email adapter. No SMTP transport is configured in this build, so mail is written to the log
 * (development behaviour) and recorded on the notification as `logged`. A real transport plugs in
 * here without touching callers.
 */
export interface EmailTransport {
  name: string;
  send(msg: { to: string; subject: string; text: string }): Promise<'sent' | 'logged' | 'failed'>;
}
const logTransport: EmailTransport = {
  name: 'log',
  async send(msg) {
    logger.info({ email: { to: msg.to, subject: msg.subject } }, 'email (no SMTP configured; logged only)');
    return 'logged';
  },
};
let transport: EmailTransport = logTransport;
export function setEmailTransport(t: EmailTransport | null) {
  transport = t ?? logTransport;
}

/** Resolves role/user recipients to active users of the current organisation. */
export async function resolveRecipients(recipients: readonly { kind: 'role' | 'user'; id: string | Types.ObjectId }[]) {
  const userIds = recipients.filter((r) => r.kind === 'user').map((r) => new Types.ObjectId(String(r.id)));
  const roleIds = recipients.filter((r) => r.kind === 'role').map((r) => new Types.ObjectId(String(r.id)));
  if (!userIds.length && !roleIds.length) return [];
  return User.find({ status: 'active', $or: [{ _id: { $in: userIds } }, { roleIds: { $in: roleIds } }] }, { name: 1, email: 1 }).lean();
}

export async function recipientNames(recipients: readonly Recipient[]) {
  const roles = await Role.find({ _id: { $in: recipients.filter((r) => r.kind === 'role').map((r) => r.id) } }, { name: 1 }).lean();
  const users = await User.find({ _id: { $in: recipients.filter((r) => r.kind === 'user').map((r) => r.id) } }, { name: 1 }).lean();
  const m = new Map([...roles, ...users].map((x) => [String(x._id), x.name]));
  return (r: { id: string | Types.ObjectId }) => m.get(String(r.id));
}

/** Delivers a message to users on the given channels. Never throws: notifications must not break business actions. */
export async function deliver(recipients: readonly { kind: 'role' | 'user'; id: string | Types.ObjectId }[], msg: Message, channels: readonly ChannelName[] = ['in_app'], opts: { exceptUserId?: Types.ObjectId | string } = {}) {
  try {
    const users = (await resolveRecipients(recipients)).filter((u) => String(u._id) !== String(opts.exceptUserId ?? ''));
    const orgId = currentTenant()?.organizationId;
    for (const u of users) {
      const deliveries: { channel: string; status: string; to?: string }[] = [];
      if (channels.includes('email') && u.email) {
        const status = await transport.send({ to: u.email, subject: msg.title, text: [msg.body, msg.link ? `Open: ${msg.link}` : ''].filter(Boolean).join('\n\n') }).catch(() => 'failed' as const);
        deliveries.push({ channel: 'email', status, to: u.email });
      }
      if (channels.includes('in_app')) deliveries.push({ channel: 'in_app', status: 'delivered' });
      const [n] = await Notification.create([{ userId: u._id, event: msg.event, title: msg.title.slice(0, 160), body: msg.body?.slice(0, 600), link: msg.link, deliveries, ...(channels.includes('in_app') ? {} : { readAt: new Date() }) }]);
      if (orgId && channels.includes('in_app')) emitToUser(orgId, u._id, 'notification', { _id: n!._id, title: n!.title, body: n!.body, link: n!.link, event: n!.event, createdAt: (n as unknown as { createdAt?: Date }).createdAt });
    }
    return users.length;
  } catch (err) {
    logger.error({ err }, 'notification delivery failed');
    return 0;
  }
}

/** Applies the org's notification rules (event → channels → recipients) to an event. */
export async function notifyByRules(msg: Message, opts: { exceptUserId?: Types.ObjectId | string } = {}) {
  const cfg = await getConfig<NotificationsConfig>('notifications', 'default').catch(() => null);
  if (!cfg || cfg.status !== 'active') return 0;
  let n = 0;
  for (const rule of cfg.data.rules.filter((r) => r.enabled && r.event === msg.event)) {
    n += await deliver(rule.recipients, msg, rule.channels.filter((c): c is ChannelName => c === 'in_app' || c === 'email'), opts);
  }
  return n;
}
