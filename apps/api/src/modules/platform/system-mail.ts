import type { SystemMailStatus } from '../../generated/prisma/client';
import { config } from '../../config';
import { db, inTransaction, Prisma, rawQuery } from '../../db/client';
import { afterCommit } from '../../lib/after-commit';
import { newId } from '../../lib/ids';
import { keyedHash } from '../../lib/secret-box';
import { defineJob, enqueue, jobsLogger } from '../../lib/jobs/queue';
import { currentTenant, withoutTenant } from '../../lib/tenant-context';
import { absoluteLink, deliveryAdapter, failureKind, PermanentDeliveryError, type OutgoingMessage } from '../customization/delivery.adapters';
import { LOOKS, type SystemMail } from './mail-templates';

/**
 * The one way GoDevsFlow itself sends mail to a person: confirming an address, a new password, a payment, an answer from
 * support. (Alerts a business sets up for its own staff go through notify.service, with the same mail service.)
 *
 * Sent after the transaction has committed, so a mail that fails never undoes a payment, and none is sent for something
 * that was rolled back. What became of each one is kept in `system_mails`, without its address or text.
 */
export const mailConfigured = () => deliveryAdapter('email').configured;

const DAY = 86_400_000;
const KEEP_DAYS = 90;
/** Longer than all tries of one job take. What still waits then was lost with a server that stopped. */
const LOST_MS = 60 * 60_000;
/** Tries in all for one event, over several jobs. */
const MAX_TRIES = 15;
/** A day, to one address that nobody has confirmed: a stranger may have typed it in, again and again. */
const PER_UNCONFIRMED_ADDRESS = 10;
/** A day, about one business to our own team. The console shows everything; the mail is only a hint. */
const HINTS_PER_BUSINESS = 30;
/** Failures within an hour that are worth waking somebody for. */
const ALARM_FROM = 3;

interface MailJob extends OutgoingMessage { id: string; to: string }

/** Queues one message. Returns false, and sends nothing, when this server has no mail account: say so, never pretend. */
export function sendSystemMail(to: string, { template, dedupeKey, organizationId, userId, unconfirmed = false, ...msg }: SystemMail): boolean {
  if (!mailConfigured()) return false;
  const about = { organizationId: organizationId ?? currentTenant()?.organizationId ?? null, userId: userId ?? null };
  afterCommit(async () => {
    // As the platform: the allowances count over all businesses.
    const id = await withoutTenant('system mail: record and allowances', () => record({ template, dedupeKey: dedupeKey ?? null, unconfirmed, addressHash: keyedHash(to.trim().toLowerCase(), 'mail-address'), ...about }));
    if (id) await enqueue<MailJob>('system.mail', { ...LOOKS[template], ...msg, id, to, link: absoluteLink(msg.link) });
  });
  return true;
}

interface Claim { template: string; dedupeKey: string | null; unconfirmed: boolean; addressHash: string; organizationId: string | null; userId: string | null }

/** Mails that people outside can cause without limit must not flood a mailbox, nor use up what payments and sign-in need. */
async function heldBack(m: Claim) {
  const went = { status: { in: ['queued', 'sent'] satisfies SystemMailStatus[] }, createdAt: { gte: new Date(Date.now() - DAY) } };
  if (m.unconfirmed) {
    if ((await db().systemMail.count({ where: { ...went, unconfirmed: true, addressHash: m.addressHash } })) >= PER_UNCONFIRMED_ADDRESS) return true;
    if (config.MAIL_DAILY_LIMIT && (await db().systemMail.count({ where: { ...went, unconfirmed: true } })) >= Math.ceil(config.MAIL_DAILY_LIMIT / 3)) return true;
  }
  return m.template === 'staff_notice' && (await db().systemMail.count({ where: { ...went, template: m.template, organizationId: m.organizationId } })) >= HINTS_PER_BUSINESS;
}

/** Mails with an allowance are counted and recorded one after another: many requests at once must not all see the last free place. */
const record = (m: Claim) => (!m.unconfirmed && m.template !== 'staff_notice' ? claim(m) : inTransaction(async () => {
  await rawQuery(Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended('system-mail-allowance', 0))::text`);
  return claim(m);
}));

/** The record to send under. Null: this event was told already, is being told now, or cannot be told. */
async function claim(data: Claim): Promise<string | null> {
  const id = newId();
  if (await heldBack(data)) {
    // Without the name of the event, so that it can still be told on another day.
    await db().systemMail.create({ data: { id, ...data, dedupeKey: null, status: 'refused', failure: 'held_back' } });
    jobsLogger.warn({ mail: id, template: data.template }, 'mail held back: too many of its kind today');
    return null;
  }
  const { count } = await db().systemMail.createMany({ data: [{ id, ...data }], skipDuplicates: true });
  if (count) return id;
  const before = await db().systemMail.findUnique({ where: { dedupeKey: data.dedupeKey! }, select: { id: true } });
  if (!before) return null;
  // One that failed for a passing reason is taken up again, by one caller only.
  const again = await db().systemMail.updateMany({ where: { id: before.id, status: 'failed', attempts: { lt: MAX_TRIES } }, data: { status: 'queued' } });
  return again.count ? before.id : null;
}

/** A record that cannot be written must not send a mail twice or lose it. */
async function note(id: string, data: { status?: SystemMailStatus; failure?: string | null; detail?: string | null; providerId?: string; sentAt?: Date }) {
  await db().systemMail.updateMany({ where: { id }, data: { ...data, service: deliveryAdapter('email').name, attempts: { increment: 1 } } })
    .catch((err: unknown) => jobsLogger.error({ err, mail: id }, 'mail record not written'));
}

defineJob<MailJob>('system.mail', async ({ to, ...msg }, ctx) => {
  const row = await db().systemMail.findUnique({ where: { id: msg.id }, select: { status: true, template: true, failure: true } });
  // A queue may hand out a job twice. One given up as lost may still come, when the queue was only slow.
  if (row && row.status !== 'queued' && row.failure !== 'lost') return;
  let sent: { id?: string } | undefined;
  try {
    sent = await deliveryAdapter('email').send(to, msg);
  } catch (err) {
    const failure = failureKind(err);
    const hopeless = failure === 'address' || failure === 'refused';
    const last = ctx.isFinal || err instanceof PermanentDeliveryError;
    // Our own errors name no address. Anything else might, or might hold a link that opens an account.
    const detail = failure === 'unknown' ? null : (err as Error).message.slice(0, 200);
    await note(msg.id, { failure, detail, ...(last ? { status: hopeless ? 'refused' : 'failed' } : {}) });
    // Without the cause: the queue logs what is thrown.
    // eslint-disable-next-line preserve-caught-error
    if (!last) throw new Error(`mail not sent yet (${failure})`);
    jobsLogger[hopeless ? 'warn' : 'error']({ mail: msg.id, template: row?.template, failure, detail, attempt: ctx.attempt }, 'mail not sent');
    return;
  }
  // Outside the try: once the mail is out, nothing that goes wrong here may send it again.
  await note(msg.id, { status: 'sent', failure: null, detail: null, providerId: sent?.id?.slice(0, 200), sentAt: new Date() });
  // The text can hold a link that opens an account, so nothing of it stays behind in the queue.
}, { attempts: 5, backoffMs: 15_000, removeOnComplete: true, removeOnFail: true });

/** Every hour: closes what a stopped server left behind, raises an alarm when mail keeps failing, and forgets old records. */
export async function watchSystemMail(now = new Date()) {
  const lost = await db().systemMail.updateMany({ where: { status: 'queued', updatedAt: { lt: new Date(now.getTime() - LOST_MS) } }, data: { status: 'failed', failure: 'lost' } });
  const failing = await db().systemMail.groupBy({ by: ['failure'], where: { status: 'failed', updatedAt: { gte: new Date(now.getTime() - 60 * 60_000) } }, _count: true });
  const count = failing.reduce((n, f) => n + f._count, 0);
  if (count >= ALARM_FROM) jobsLogger.error({ alarm: 'mail_failing', count, failures: Object.fromEntries(failing.map((f) => [f.failure ?? 'unknown', f._count])) }, 'several emails could not be sent in the last hour');
  const old = await db().systemMail.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - KEEP_DAYS * DAY) } } });
  return { lost: lost.count, failing: count, removed: old.count };
}

/** Emails handed to the mail service in the last 24 hours: our own, and the alerts of all businesses. */
export async function mailsLastDay(now = new Date()) {
  const since = new Date(now.getTime() - DAY);
  const [own, alerts] = await Promise.all([
    db().systemMail.count({ where: { status: 'sent', sentAt: { gte: since } } }),
    withoutTenant('mail allowance: count alerts across tenants', () => db().notificationDelivery.count({ where: { channel: 'email', status: 'sent', updatedAt: { gte: since } } })),
  ]);
  return { own, alerts };
}

/** For the console: is mail set up, does it go out, and what failed. */
export async function mailReport(now = new Date()) {
  const since = new Date(now.getTime() - 7 * DAY);
  const [day, week, latest] = await Promise.all([
    mailsLastDay(now),
    db().systemMail.groupBy({ by: ['status'], where: { createdAt: { gte: since } }, _count: true }),
    db().systemMail.findMany({
      where: { createdAt: { gte: since } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 50,
      select: { id: true, template: true, organizationId: true, status: true, attempts: true, failure: true, detail: true, createdAt: true, sentAt: true },
    }),
  ]);
  const a = deliveryAdapter('email');
  const of = (s: SystemMailStatus) => week.find((w) => w.status === s)?._count ?? 0;
  return {
    configured: a.configured, service: a.name, dailyLimit: config.MAIL_DAILY_LIMIT ?? null, lastDay: day,
    week: { sent: of('sent'), queued: of('queued'), failed: of('failed'), refused: of('refused') }, latest,
  };
}
