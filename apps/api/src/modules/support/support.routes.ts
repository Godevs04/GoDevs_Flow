/**
 * Help & support for the people of a business. Any signed-in person may ask and sees their own requests; who holds
 * `core.support.manage` (owner and administrators) sees those of the whole business. No route here asks for a paid module, so
 * support also works after the trial or the subscription has ended.
 */
import { Router, type Request } from 'express';
import { z } from 'zod';
import { can } from '@godevsflow/shared/permissions';
import { SUPPORT_CATEGORIES, SUPPORT_LIMITS, SUPPORT_PRIORITIES, type SupportCategory, type SupportChannelId, type SupportPriority } from '@godevsflow/shared/support';
import { db, inTransaction, Prisma, rawQuery } from '../../db/client';
import { audit } from '../../lib/audit';
import { AppError, conflict, notFound } from '../../lib/errors';
import { idParam, parse } from '../../lib/http';
import { page, searchWords } from '../../lib/list';
import { once } from '../../lib/once';
import { withoutTenant } from '../../lib/tenant-context';
import { rawUpload } from '../documents/upload';
import {
  addFile, addHistory, assertRoomForMessage, canWrite, channelsOf, fileFields, finished, freeSlots, line, lockConversation, mailSupport, nextTicketNumber, openState, phoneNumber, publicSupport, sendFile, supportSettings, takeSlot, text,
  type Settings,
} from './support.service';

export const supportRouter = Router();

const CATEGORY = z.enum(Object.keys(SUPPORT_CATEGORIES) as [SupportCategory, ...SupportCategory[]]);
const URGENCY = z.enum(Object.keys(SUPPORT_PRIORITIES) as [SupportPriority, ...SupportPriority[]]);
const me = (req: Request) => req.auth!.userId;
const seesAll = (req: Request) => can(req.auth!, 'core.support.manage');
const visible = (req: Request) => (seesAll(req) ? {} : { createdById: me(req) });
/** Keys are kept per person: nobody gets another person's record by sending the same one. */
const mine = (req: Request, key: string) => `${me(req)}:${key}`;

function assertOn(s: Settings, channel: SupportChannelId, name: string) {
  if (!channelsOf(s).includes(channel)) throw new AppError('INVALID_STATE', `${name} is not available`, { channel });
}

// Named one by one: what the team decides or notes (priority, who works on it) is never selected here.
const fields = {
  id: true, number: true, channel: true, subject: true, category: true, urgency: true, status: true, resolvedAt: true, createdAt: true, lastMessageAt: true, lastStaffAt: true, customerReadAt: true, createdById: true,
  createdBy: { select: { name: true } },
} satisfies Prisma.SupportConversationSelect;
type Row = Prisma.SupportConversationGetPayload<{ select: typeof fields }>;

function forCustomer(req: Request, c: Row) {
  const { createdBy, createdById, customerReadAt, lastStaffAt, ...rest } = c;
  const own = createdById === me(req);
  return { ...rest, createdBy: createdBy.name, own, unread: own && Boolean(lastStaffAt && (!customerReadAt || lastStaffAt > customerReadAt)), canWrite: canWrite(c) };
}

async function load(req: Request) {
  const c = await db().supportConversation.findFirst({ where: { id: idParam(req, 'id', 'Conversation'), ...visible(req) }, select: fields });
  if (!c) throw notFound('Conversation');
  return c;
}

/** What is on, when, and what is new for this person. */
supportRouter.get('/support', async (req, res) => {
  const s = await supportSettings();
  const [n] = await rawQuery<{ n: number }>(Prisma.sql`
    SELECT count(*)::int AS n FROM support_conversations
     WHERE "organizationId" = ${req.auth!.organizationId}::uuid AND "createdById" = ${me(req)}::uuid AND "lastStaffAt" > coalesce("customerReadAt", "createdAt")`);
  res.json({ ...publicSupport(s), ...openState(s), seesAll: seesAll(req), unread: n!.n, slotMinutes: s.slotMinutes });
});

supportRouter.get('/support/conversations', async (req, res) => {
  const q = parse(z.object({ state: z.enum(['open', 'finished']).optional(), channel: z.enum(['ticket', 'chat']).optional(), own: z.enum(['1']).optional() }), req.query);
  const { limit, page: p, skip, take } = page(req, 100);
  const where: Prisma.SupportConversationWhereInput = {
    AND: [
      visible(req), searchWords(req, ['subject', 'number']),
      q.own ? { createdById: me(req) } : {},
      q.channel ? { channel: q.channel } : {},
      q.state ? { status: q.state === 'open' ? { notIn: ['resolved', 'closed'] } : { in: ['resolved', 'closed'] } } : {},
    ],
  };
  const [items, total] = await Promise.all([
    db().supportConversation.findMany({ where, select: fields, orderBy: [{ lastMessageAt: 'desc' }, { id: 'desc' }], skip, take }),
    db().supportConversation.count({ where }),
  ]);
  res.json({ items: items.map((c) => forCustomer(req, c)), total, page: p, limit });
});

const startSchema = z.object({
  channel: z.enum(['ticket', 'chat']),
  /** A chat needs none: its first words are used. */
  subject: line(3, SUPPORT_LIMITS.subject).optional(),
  category: CATEGORY.default('other'),
  urgency: URGENCY.default('normal'),
  message: text(1, SUPPORT_LIMITS.message),
});

supportRouter.post('/support/conversations', async (req, res) => {
  const input = parse(startSchema, req.body);
  if (input.channel === 'ticket' && !input.subject) throw new AppError('VALIDATION_FAILED', 'Some fields need attention', { fields: { subject: 'Say in a few words what it is about' } });
  const s = await supportSettings();
  const { row, replayed } = await once<Row>(req,
    (key) => db().supportConversation.findFirst({ where: { idempotencyKey: mine(req, key) }, select: fields }),
    async (key) => {
      assertOn(s, input.channel, input.channel === 'chat' ? 'Chat' : 'Writing a ticket');
      const { openNow, opensAt } = openState(s);
      if (input.channel === 'chat' && !openNow) throw new AppError('INVALID_STATE', 'Chat is closed at the moment', { channel: 'chat', opensAt, ticket: channelsOf(s).includes('ticket') });
      // One at a time for each person, so that the two limits below hold.
      await rawQuery(Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`support:${me(req)}`}, 0))::text`);
      const open = await db().supportConversation.findMany({ where: { createdById: me(req), status: { notIn: ['resolved', 'closed'] } }, select: { id: true, channel: true } });
      const chat = open.find((c) => c.channel === 'chat');
      if (input.channel === 'chat' && chat) throw conflict('You already have a chat open', { conversationId: chat.id });
      if (open.length >= SUPPORT_LIMITS.unfinishedPerPerson) throw new AppError('LIMIT_REACHED', 'You have many open requests. Write in one of them, or mark those that are solved.', { kind: 'conversations', limit: SUPPORT_LIMITS.unfinishedPerPerson });
      const now = new Date();
      return db().supportConversation.create({
        data: {
          number: await nextTicketNumber(), channel: input.channel, subject: input.subject ?? input.message.replace(/\s+/g, ' ').slice(0, 80), category: input.category, urgency: input.urgency,
          createdById: me(req), waitingSince: now, lastMessageAt: now, customerReadAt: now, idempotencyKey: key && mine(req, key),
          messages: { create: [{ userId: me(req), body: input.message }] },
        },
        select: fields,
      });
    });
  if (!replayed) {
    await audit(req, { action: 'support.requested', entity: 'supportConversation', entityId: row.id, summary: `${row.number} sent to GoDevsFlow support` });
    mailSupport(s, `New ${row.channel === 'chat' ? 'chat' : 'support ticket'} ${row.number}`, `${SUPPORT_CATEGORIES[row.category]}. Urgency given by the customer: ${SUPPORT_PRIORITIES[row.urgency]}.`, `/platform-admin/helpdesk/${row.id}`);
  }
  res.status(replayed ? 200 : 201).json(forCustomer(req, row));
});

const messageFields = { id: true, userId: true, body: true, at: true, user: { select: { name: true } }, files: { select: fileFields, orderBy: { at: 'asc' } } } satisfies Prisma.SupportMessageSelect;
type MessageRow = Prisma.SupportMessageGetPayload<{ select: typeof messageFields }>;
/** Customers see that support answered, not which member of the team. */
const shown = (req: Request, m: MessageRow) => ({
  id: m.id, from: m.userId ? 'customer' : 'support', own: m.userId === me(req), name: m.user?.name ?? 'GoDevsFlow support', body: m.body, at: m.at, files: m.files,
});

supportRouter.get('/support/conversations/:id', async (req, res) => {
  const c = await load(req);
  const messages = await db().supportMessage.findMany({ where: { conversationId: c.id }, select: messageFields, orderBy: [{ at: 'asc' }, { id: 'asc' }] });
  res.json({ ...forCustomer(req, c), messages: messages.map((m) => shown(req, m)) });
});

/** Writing to a conversation that waits for the customer, or was resolved, puts it back with the team. */
supportRouter.post('/support/conversations/:id/messages', async (req, res) => {
  const { body } = parse(z.object({ body: text(1, SUPPORT_LIMITS.message) }), req.body);
  const { id, number, status: was } = await load(req);
  const { row, replayed } = await once<MessageRow>(req,
    (key) => db().supportMessage.findFirst({ where: { idempotencyKey: mine(req, key), conversationId: id }, select: messageFields }),
    async (key) => {
      await lockConversation(id);
      const c = await db().supportConversation.findUniqueOrThrow({ where: { id } });
      if (!canWrite(c)) throw new AppError('INVALID_STATE', `${c.number} is closed. Start a new request and mention this number.`);
      await assertRoomForMessage(id);
      const now = new Date();
      const m = await db().supportMessage.create({ data: { conversationId: id, userId: me(req), body, at: now, idempotencyKey: key && mine(req, key) }, select: messageFields });
      const status = c.status === 'open' ? 'open' : 'waiting_support';
      await db().supportConversation.update({ where: { id }, data: { status, waitingSince: c.waitingSince ?? now, lastMessageAt: now, customerReadAt: now, resolvedAt: null, ...(finished(c.status) ? { reopenedCount: { increment: 1 } } : {}) } });
      if (status !== c.status) await addHistory([{ conversationId: id, kind: 'status', from: c.status, to: status }]);
      return m;
    });
  // Only the first message after an answer: until the team answers again, it already waits in the inbox.
  if (!replayed && (was === 'waiting_customer' || finished(was))) mailSupport(await supportSettings(), `New message in ${number}`, 'The customer wrote again. Read it in the console.', `/platform-admin/helpdesk/${id}`);
  res.status(replayed ? 200 : 201).json(shown(req, row));
});

/** The person whose request it is has seen the answers. Others of the business looking at it change nothing. */
supportRouter.post('/support/conversations/:id/read', async (req, res) => {
  const { id } = await load(req);
  await db().supportConversation.updateMany({ where: { id, createdById: me(req) }, data: { customerReadAt: new Date() } });
  res.status(204).end();
});

/** The customer says it is solved, or ends the chat. */
supportRouter.post('/support/conversations/:id/resolve', async (req, res) => {
  const { id } = await load(req);
  await inTransaction(async (tx) => {
    await lockConversation(id);
    const c = await tx.supportConversation.findUniqueOrThrow({ where: { id } });
    if (finished(c.status)) return;
    await tx.supportConversation.update({ where: { id }, data: { status: 'resolved', resolvedAt: new Date(), waitingSince: null } });
    await addHistory([{ conversationId: id, kind: 'status', from: c.status, to: 'resolved' }]);
  });
  res.json(forCustomer(req, await load(req)));
});

/** The file is the request body, like every other upload. */
supportRouter.post('/support/conversations/:id/messages/:messageId/files', rawUpload, async (req, res) => {
  const { id } = await load(req);
  res.status(201).json(await addFile(req, id, idParam(req, 'messageId', 'Message'), { userId: me(req) }));
});

supportRouter.get('/support/files/:id', async (req, res) => {
  const f = await db().supportFile.findFirst({ where: { id: idParam(req, 'id', 'File'), message: { conversation: visible(req) } } });
  if (!f) throw notFound('File');
  await sendFile(res, f);
});

// ---- calls -----------------------------------------------------------------------------

const callFields = { id: true, phone: true, topic: true, startsAt: true, endsAt: true, status: true, cancelReason: true, cancelledBy: true, createdAt: true, userId: true, user: { select: { name: true } } } satisfies Prisma.SupportCallSelect;
type CallRow = Prisma.SupportCallGetPayload<{ select: typeof callFields }>;
const callForCustomer = (req: Request, { user, userId, ...c }: CallRow) => ({ ...c, askedBy: user.name, own: userId === me(req) });
const visibleCalls = (req: Request) => (seesAll(req) ? {} : { userId: me(req) });

supportRouter.get('/support/calls', async (req, res) => {
  const items = await db().supportCall.findMany({ where: visibleCalls(req), select: callFields, orderBy: { startsAt: 'desc' }, take: 50 });
  res.json({ items: items.map((c) => callForCustomer(req, c)) });
});

supportRouter.get('/support/calls/slots', async (_req, res) => {
  const s = await supportSettings();
  assertOn(s, 'phone', 'Booking a call');
  const items = await withoutTenant('support: a time is shared by all businesses, so the calls of all are counted', () => freeSlots(s));
  res.json({ timezone: s.timezone, items });
});

const callSchema = z.object({ phone: phoneNumber, topic: line(3, SUPPORT_LIMITS.topic), startsAt: z.coerce.date() });

supportRouter.post('/support/calls', async (req, res) => {
  const input = parse(callSchema, req.body);
  const organizationId = req.auth!.organizationId;
  const s = await supportSettings();
  // Across tenants because of the times others have taken; every other statement below names this business itself.
  const { row, replayed } = await withoutTenant('support: books a time that no other business has taken', () => once<CallRow>(req,
    (key) => db().supportCall.findFirst({ where: { idempotencyKey: mine(req, key), organizationId }, select: callFields }),
    async (key) => {
      assertOn(s, 'phone', 'Booking a call');
      const slot = await takeSlot(s, input.startsAt);
      const planned = await db().supportCall.count({ where: { organizationId, status: { in: ['requested', 'confirmed'] }, endsAt: { gt: new Date() } } });
      if (planned >= SUPPORT_LIMITS.callsPerBusiness) throw new AppError('LIMIT_REACHED', `Your business already has ${planned} calls planned. Cancel one to book another.`, { kind: 'calls', limit: SUPPORT_LIMITS.callsPerBusiness });
      return db().supportCall.create({ data: { organizationId, userId: me(req), phone: input.phone, topic: input.topic, ...slot, idempotencyKey: key && mine(req, key) }, select: callFields });
    }));
  if (!replayed) {
    await audit(req, { action: 'support.call_requested', entity: 'supportCall', entityId: row.id, summary: 'Call with GoDevsFlow support requested' });
    mailSupport(s, 'New call request', 'A customer asked for a call. Confirm it in the console.', '/platform-admin/helpdesk/calls');
  }
  res.status(replayed ? 200 : 201).json(callForCustomer(req, row));
});

supportRouter.post('/support/calls/:id/cancel', async (req, res) => {
  const id = idParam(req, 'id', 'Call');
  const before = await db().supportCall.findFirst({ where: { id, ...visibleCalls(req) }, select: { status: true } });
  if (!before) throw notFound('Call');
  await inTransaction(async (tx) => {
    const r = await tx.supportCall.updateMany({ where: { id, status: { in: ['requested', 'confirmed'] } }, data: { status: 'cancelled', cancelledBy: 'user' } });
    if (!r.count) throw new AppError('INVALID_STATE', 'This call has already taken place or was cancelled');
    await addHistory([{ callId: id, kind: 'status', from: before.status, to: 'cancelled' }]);
  });
  await audit(req, { action: 'support.call_cancelled', entity: 'supportCall', entityId: id, summary: 'Call with GoDevsFlow support cancelled' });
  mailSupport(await supportSettings(), 'A call was cancelled', 'The customer cancelled a planned call. Its time is free again.', '/platform-admin/helpdesk/calls');
  res.json(callForCustomer(req, await db().supportCall.findUniqueOrThrow({ where: { id }, select: callFields })));
});
