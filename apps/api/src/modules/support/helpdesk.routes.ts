/**
 * The team's side of customer support, inside the platform console. Every staff member can read; super admins and operators answer
 * and decide; only super admins change the settings. Lists read across tenants through withoutTenant(...), and everything written
 * for one business runs as that business. What the customer can notice is in its own audit log too, without the content.
 */
import { Router, type Request } from 'express';
import { z } from 'zod';
import { emailSchema } from '@godevsflow/shared/schemas';
import { SUPPORT_CATEGORIES, SUPPORT_LIMITS, SUPPORT_PRIORITIES, SUPPORT_STATUSES, type SupportCategory, type SupportPriority, type SupportStatus } from '@godevsflow/shared/support';
import { db, inTransaction, Prisma, rawQuery } from '../../db/client';
import { diff, platformAudit } from '../../lib/audit';
import { AppError, notFound } from '../../lib/errors';
import { idParam, parse, parsePatch } from '../../lib/http';
import { page, searchText } from '../../lib/list';
import { once } from '../../lib/once';
import { runWithTenant, withoutTenant } from '../../lib/tenant-context';
import { uuid } from '../../lib/z';
import { requirePlatformRole } from '../../middleware/auth';
import { deliver } from '../customization/notify.service';
import { rawUpload } from '../documents/upload';
import { tenantAudit, type Actor } from '../platform/billing.service';
import { mailConfigured, sendSystemMail } from '../platform/system-mail';
import { isTimezone } from './hours';
import { addFile, addHistory, assertRoomForMessage, channelsOf, fileFields, finished, freeSlots, line, lockConversation, openState, sendFile, supportSettings, takeSlot, text, type Settings } from './support.service';

export const helpdeskRouter = Router();

const answering = requirePlatformRole('super_admin', 'operator');
const staff = (req: Request) => req.platform!;
const actorOf = (req: Request): Actor => ({ kind: 'platform', id: staff(req).userId, name: 'GoDevsFlow support' });
const keyOf = (req: Request, key: string) => `${staff(req).userId}:${key}`;
const oneOf = <T extends string>(o: Record<T, string>) => z.enum(Object.keys(o) as [T, ...T[]]);
const CATEGORY = oneOf<SupportCategory>(SUPPORT_CATEGORIES);
const PRIORITY = oneOf<SupportPriority>(SUPPORT_PRIORITIES);
const STATUS = oneOf<SupportStatus>(SUPPORT_STATUSES);
const person = { select: { id: true, name: true } } as const;
const across = <T>(what: string, fn: () => Promise<T>) => withoutTenant(`helpdesk: ${what} across tenants`, fn);

// ---- settings --------------------------------------------------------------------------

const TIME = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time like 10:00');
const target = z.number().int().min(1).max(720).optional();
const settingsSchema = z.object({
  emailEnabled: z.boolean(), ticketsEnabled: z.boolean(), chatEnabled: z.boolean(), phoneEnabled: z.boolean(),
  supportEmail: z.literal('').transform(() => null).or(z.null()).or(emailSchema),
  timezone: z.string().max(60).refine(isTimezone, 'Unknown time zone'),
  hours: z.partialRecord(z.enum(['1', '2', '3', '4', '5', '6', '7']), z.object({ from: TIME, to: TIME }).refine((h) => h.from < h.to, 'The end must be after the start')),
  holidays: z.array(z.object({ date: z.iso.date('Enter a date'), name: line(1, 60).optional() })).max(100).transform((l) => [...new Map(l.map((h) => [h.date, h])).values()].sort((a, b) => a.date.localeCompare(b.date))),
  slotMinutes: z.number().int().min(10).max(120),
  slotCapacity: z.number().int().min(1).max(50),
  bookAheadDays: z.number().int().min(1).max(60),
  noticeMinutes: z.number().int().min(0).max(10_080),
  /** Hours to an answer, for the team only. Empty unless somebody decides them. */
  targets: z.object({ low: target, normal: target, high: target, urgent: target }),
});

const withState = (s: Settings) => ({ ...s, mailConfigured: mailConfigured(), available: channelsOf(s), ...openState(s) });

helpdeskRouter.get('/helpdesk/settings', async (_req, res) => {
  res.json(withState(await supportSettings()));
});

helpdeskRouter.put('/helpdesk/settings', requirePlatformRole('super_admin'), async (req, res) => {
  const input = parse(settingsSchema, req.body);
  const fields: Record<string, string> = {};
  if (input.emailEnabled && !input.supportEmail) fields.supportEmail = 'Enter the address of the support mailbox first';
  if (input.emailEnabled && !mailConfigured()) fields.emailEnabled = 'This server cannot send mail yet, so email cannot be switched on';
  const staffed = Object.keys(input.hours).length > 0;
  if (input.chatEnabled && !staffed) fields.chatEnabled = 'Enter the support hours first';
  if (input.phoneEnabled && !staffed) fields.phoneEnabled = 'Enter the support hours first';
  if (Object.keys(fields).length) throw new AppError('VALIDATION_FAILED', 'Some fields need attention', { fields });
  const before = await supportSettings();
  await db().supportSettings.upsert({ where: { key: 'default' }, create: input, update: input });
  const after = await supportSettings();
  await platformAudit(req, { action: 'support.settings_updated', entity: 'supportSettings', summary: 'Customer support settings changed', changes: diff({ ...before }, { ...after }, Object.keys(settingsSchema.shape)) });
  res.json(withState(after));
});

/** Who can be given a request: those who may answer. */
const answerers = () => db().platformUser.findMany({ where: { status: 'active', role: { in: ['super_admin', 'operator'] } }, select: { id: true, name: true }, orderBy: { name: 'asc' } });
helpdeskRouter.get('/helpdesk/staff', async (_req, res) => {
  res.json({ items: await answerers() });
});
async function assertAnswerer(id: string | null | undefined) {
  if (id && !(await answerers()).some((u) => u.id === id)) throw new AppError('VALIDATION_FAILED', 'Choose somebody who can answer', { fields: { assigneeId: 'Not possible' } });
}

// ---- conversations ---------------------------------------------------------------------

const about = { organization: { select: { id: true, name: true, slug: true } }, createdBy: { select: { id: true, name: true, email: true, status: true } }, assignee: person } as const satisfies Prisma.SupportConversationInclude;
type Conversation = Prisma.SupportConversationGetPayload<{ include: typeof about }>;

function forStaff({ idempotencyKey: _key, ...c }: Conversation, s: Settings, now = Date.now()) {
  const hours = c.priority ? s.targets[c.priority] : undefined;
  return { ...c, unread: !c.staffReadAt || c.lastMessageAt > c.staffReadAt, late: Boolean(hours && c.waitingSince && now - c.waitingSince.getTime() > hours * 3_600_000) };
}

const assigneeFilter = z.union([z.enum(['me', 'none']), uuid]).optional();
const whose = (req: Request, a: z.infer<typeof assigneeFilter>) => (a ? { assigneeId: a === 'me' ? staff(req).userId : a === 'none' ? null : a } : {});
const listSchema = z.object({
  channel: z.enum(['ticket', 'chat']).optional(), status: z.union([STATUS, z.enum(['unfinished'])]).optional(), priority: z.union([PRIORITY, z.enum(['none'])]).optional(), category: CATEGORY.optional(),
  assignee: assigneeFilter, organizationId: uuid.optional(), sort: z.enum(['waiting', 'newest']).default('waiting'),
});

helpdeskRouter.get('/helpdesk/conversations', async (req, res) => {
  const q = parse(listSchema, req.query);
  const { limit, page: p, skip, take } = page(req, 100);
  const has = { contains: searchText(req), mode: 'insensitive' as const };
  const where: Prisma.SupportConversationWhereInput = {
    ...(q.channel ? { channel: q.channel } : {}), ...(q.category ? { category: q.category } : {}), ...(q.organizationId ? { organizationId: q.organizationId } : {}),
    ...(q.status ? { status: q.status === 'unfinished' ? { notIn: ['resolved', 'closed'] } : q.status } : {}),
    ...(q.priority ? { priority: q.priority === 'none' ? null : q.priority } : {}), ...whose(req, q.assignee),
    ...(has.contains ? { OR: [{ number: has }, { subject: has }, { organization: { name: has } }, { createdBy: { name: has } }, { createdBy: { email: has } }] } : {}),
  };
  const s = await supportSettings();
  const [items, total] = await across('inbox', () => Promise.all([
    db().supportConversation.findMany({ where, include: about, orderBy: q.sort === 'waiting' ? [{ waitingSince: { sort: 'asc', nulls: 'last' } }, { lastMessageAt: 'desc' }] : [{ lastMessageAt: 'desc' }], skip, take }),
    db().supportConversation.count({ where }),
  ]));
  res.json({ items: items.map((c) => forStaff(c, s)), total, page: p, limit });
});

/** The business a conversation belongs to; everything after this runs as that business. */
async function ownerOf(id: string) {
  const c = await across('which business a conversation belongs to', () => db().supportConversation.findUnique({ where: { id }, select: { organizationId: true } }));
  if (!c) throw notFound('Conversation');
  return c.organizationId;
}

const messageFields = { id: true, userId: true, body: true, at: true, user: { select: { name: true } }, staff: { select: { name: true } }, files: { select: fileFields, orderBy: { at: 'asc' } } } satisfies Prisma.SupportMessageSelect;
type MessageRow = Prisma.SupportMessageGetPayload<{ select: typeof messageFields }>;
const shown = ({ user, staff: by, userId, ...m }: MessageRow) => ({ ...m, from: userId ? 'customer' : 'support', name: (user ?? by)!.name });

const historyFields = { id: true, kind: true, body: true, from: true, to: true, at: true, staff: { select: { name: true } } } satisfies Prisma.SupportInternalEntrySelect;

helpdeskRouter.get('/helpdesk/conversations/:id', async (req, res) => {
  const id = idParam(req, 'id', 'Conversation');
  const s = await supportSettings();
  const found = await across('one conversation', async () => {
    const c = await db().supportConversation.findUnique({ where: { id }, include: about });
    if (!c) throw notFound('Conversation');
    const [messages, internal] = await Promise.all([
      db().supportMessage.findMany({ where: { conversationId: id }, select: messageFields, orderBy: [{ at: 'asc' }, { id: 'asc' }] }),
      db().supportInternalEntry.findMany({ where: { conversationId: id }, select: historyFields, orderBy: [{ at: 'asc' }, { id: 'asc' }] }),
    ]);
    return { ...forStaff(c, s), messages: messages.map(shown), internal };
  });
  // The page asks again every few seconds: one line in the log an hour is enough to show who read it.
  const entry = { action: 'support.conversation_opened', entity: 'supportConversation', entityId: id, organizationId: found.organizationId };
  if (!(await db().platformAuditLog.findFirst({ where: { ...entry, actorId: staff(req).userId, at: { gt: new Date(Date.now() - 3_600_000) } }, select: { id: true } }))) await platformAudit(req, { ...entry, summary: `${found.number} opened` });
  res.json(found);
});

helpdeskRouter.post('/helpdesk/conversations/:id/read', answering, async (req, res) => {
  const id = idParam(req, 'id', 'Conversation');
  await runWithTenant({ organizationId: await ownerOf(id) }, () => db().supportConversation.updateMany({ where: { id }, data: { staffReadAt: new Date() } }));
  res.status(204).end();
});

/**
 * Tells the customer about an answer: in the app, and by mail unless a mail is still unread or the person is in the chat right now.
 * Returns what happened with the mail, so that the console can say it.
 */
async function tellCustomer(id: string): Promise<'sent' | 'not_needed' | 'not_configured' | 'no_address'> {
  const c = await db().supportConversation.findUniqueOrThrow({ where: { id }, include: { createdBy: { select: { id: true, email: true, status: true } }, messages: { where: { userId: { not: null } }, orderBy: { at: 'desc' }, take: 1, select: { at: true, user: { select: { id: true, email: true, status: true } } } } } });
  const last = c.messages[0];
  const people = [...new Map([c.createdBy, last?.user].filter((u) => u?.status === 'active').map((u) => [u!.id, u!])).values()];
  const link = `/app/help/${id}`;
  await deliver(people.map((u) => ({ kind: 'user' as const, id: u.id })), { event: 'support.answered', title: `Support answered ${c.number}`, link });
  if (!people.length) return 'no_address';
  if (!mailConfigured()) return 'not_configured';
  const read = c.customerReadAt?.getTime() ?? 0;
  if (c.customerNotifiedAt && c.customerNotifiedAt.getTime() > read) return 'not_needed';
  if (c.channel === 'chat' && Date.now() - Math.max(read, last?.at.getTime() ?? 0) < 300_000) return 'not_needed';
  for (const u of people) sendSystemMail(u.email, { title: `GoDevsFlow support answered ${c.number}`, body: `There is an answer to your request ${c.number}. Sign in to read it. Please do not reply to this message.`, link });
  await db().supportConversation.update({ where: { id }, data: { customerNotifiedAt: new Date() } });
  return 'sent';
}

helpdeskRouter.post('/helpdesk/conversations/:id/messages', answering, async (req, res) => {
  const input = parse(z.object({ body: text(1, SUPPORT_LIMITS.message), status: z.enum(['waiting_customer', 'resolved']).default('waiting_customer') }), req.body);
  const id = idParam(req, 'id', 'Conversation');
  const organizationId = await ownerOf(id);
  const staffId = staff(req).userId;
  await runWithTenant({ organizationId }, async () => {
    const { row, replayed } = await once<MessageRow>(req,
      (key) => db().supportMessage.findFirst({ where: { idempotencyKey: keyOf(req, key), conversationId: id }, select: messageFields }),
      async (key) => {
        await lockConversation(id);
        const c = await db().supportConversation.findUniqueOrThrow({ where: { id } });
        if (c.status === 'closed') throw new AppError('INVALID_STATE', 'This conversation is closed. Open it again to answer.');
        await assertRoomForMessage(id);
        const now = new Date();
        const m = await db().supportMessage.create({ data: { conversationId: id, staffId, body: input.body, at: now, idempotencyKey: key && keyOf(req, key) }, select: messageFields });
        await db().supportConversation.update({ where: { id }, data: { status: input.status, waitingSince: null, lastMessageAt: now, lastStaffAt: now, staffReadAt: now, firstAnsweredAt: c.firstAnsweredAt ?? now, resolvedAt: input.status === 'resolved' ? (c.resolvedAt ?? now) : null } });
        if (c.status !== input.status) await addHistory([{ conversationId: id, kind: 'status', staffId, from: c.status, to: input.status }]);
        await tenantAudit(organizationId, actorOf(req), { action: 'support.answered', entity: 'supportConversation', entityId: id, summary: `GoDevsFlow support answered ${c.number}` });
        await platformAudit(req, { action: 'support.answered', entity: 'supportConversation', entityId: id, organizationId, summary: `${c.number} answered` });
        return m;
      });
    res.status(replayed ? 200 : 201).json({ ...shown(row), mail: replayed ? 'not_needed' : await tellCustomer(id) });
  });
});

helpdeskRouter.post('/helpdesk/conversations/:id/messages/:messageId/files', answering, rawUpload, async (req, res) => {
  const id = idParam(req, 'id', 'Conversation');
  const organizationId = await ownerOf(id);
  const f = await runWithTenant({ organizationId }, () => addFile(req, id, idParam(req, 'messageId', 'Message'), { staffId: staff(req).userId }));
  await platformAudit(req, { action: 'support.file_sent', entity: 'supportFile', entityId: f.id, organizationId, summary: 'File sent to a customer' });
  res.status(201).json(f);
});

helpdeskRouter.get('/helpdesk/files/:id', async (req, res) => {
  const f = await across('one file of a conversation', () => db().supportFile.findUnique({ where: { id: idParam(req, 'id', 'File') }, include: { message: { select: { conversation: { select: { number: true } } } } } }));
  if (!f) throw notFound('File');
  await platformAudit(req, { action: 'support.file_opened', entity: 'supportFile', entityId: f.id, organizationId: f.organizationId, summary: `File of ${f.message.conversation.number} opened` });
  await sendFile(res, f);
});

/** Notes are for the team only. The row is read back through withoutTenant(...), because a business's session cannot read this table. */
async function addNote(req: Request, organizationId: string, on: { conversationId: string } | { callId: string }) {
  const { body } = parse(z.object({ body: text(1, SUPPORT_LIMITS.message) }), req.body);
  const { row, replayed } = await across('an internal note', () => once(req,
    (key) => db().supportInternalEntry.findFirst({ where: { organizationId, idempotencyKey: keyOf(req, key) }, select: historyFields }),
    (key) => db().supportInternalEntry.create({ data: { organizationId, ...on, kind: 'note', body, staffId: staff(req).userId, idempotencyKey: key && keyOf(req, key) }, select: historyFields })));
  if (!replayed) await platformAudit(req, { action: 'support.note_added', entity: 'conversationId' in on ? 'supportConversation' : 'supportCall', entityId: Object.values(on)[0], organizationId, summary: 'Internal note added' });
  return { status: replayed ? 200 : 201, row };
}

helpdeskRouter.post('/helpdesk/conversations/:id/notes', answering, async (req, res) => {
  const id = idParam(req, 'id', 'Conversation');
  const { status, row } = await addNote(req, await ownerOf(id), { conversationId: id });
  res.status(status).json(row);
});

const changeSchema = z.object({ status: STATUS.exclude(['open']), priority: PRIORITY.nullable(), category: CATEGORY, assigneeId: uuid.nullable() }).partial();

helpdeskRouter.patch('/helpdesk/conversations/:id', answering, async (req, res) => {
  const input = parsePatch(changeSchema, req.body);
  await assertAnswerer(input.assigneeId);
  const id = idParam(req, 'id', 'Conversation');
  const organizationId = await ownerOf(id);
  const names = new Map((await db().platformUser.findMany({ select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const c = await runWithTenant({ organizationId }, () => inTransaction(async (tx) => {
    await lockConversation(id);
    const before = await tx.supportConversation.findUniqueOrThrow({ where: { id } });
    const now = new Date();
    const status = input.status ?? before.status;
    const after = await tx.supportConversation.update({
      where: { id },
      data: {
        ...input,
        ...(status !== before.status ? {
          waitingSince: status === 'waiting_support' ? (before.waitingSince ?? now) : null,
          resolvedAt: finished(status) ? (before.resolvedAt ?? now) : null,
          ...(finished(before.status) && !finished(status) ? { reopenedCount: { increment: 1 } } : {}),
        } : {}),
      },
      include: about,
    });
    const changes = diff({ ...before }, { ...after }, ['status', 'priority', 'category', 'assigneeId']) as Record<string, { from: string | null; to: string | null }>;
    const name = (k: string, v: string | null) => (k === 'assigneeId' && v ? (names.get(v) ?? v) : v);
    await addHistory(Object.entries(changes).map(([k, v]) => ({ conversationId: id, kind: k === 'assigneeId' ? 'assignee' as const : k as 'status' | 'priority' | 'category', staffId: staff(req).userId, from: name(k, v.from), to: name(k, v.to) })));
    if (Object.keys(changes).length) await platformAudit(req, { action: 'support.conversation_changed', entity: 'supportConversation', entityId: id, organizationId, summary: `${before.number}: ${Object.keys(changes).map((k) => (k === 'assigneeId' ? 'assignee' : k)).join(', ')} changed`, changes });
    // Priority and who works on it stay with the team; the state is what the customer sees.
    if (changes.status) await tenantAudit(organizationId, actorOf(req), { action: 'support.status_changed', entity: 'supportConversation', entityId: id, summary: `${before.number}: ${SUPPORT_STATUSES[status].toLowerCase()}` });
    return after;
  }));
  res.json(forStaff(c, await supportSettings()));
});

// ---- calls -----------------------------------------------------------------------------

const callAbout = { organization: { select: { id: true, name: true } }, user: { select: { id: true, name: true, email: true, status: true } }, assignee: person } as const satisfies Prisma.SupportCallInclude;
const callForStaff = ({ idempotencyKey: _key, ...c }: Prisma.SupportCallGetPayload<{ include: typeof callAbout }>) => c;
const CALL_STATUS = z.enum(['requested', 'confirmed', 'completed', 'cancelled']);

helpdeskRouter.get('/helpdesk/calls', async (req, res) => {
  const q = parse(z.object({ status: z.union([CALL_STATUS, z.enum(['planned'])]).optional(), assignee: assigneeFilter }), req.query);
  const { limit, page: p, skip, take } = page(req, 100);
  const planned = q.status === 'planned';
  const where: Prisma.SupportCallWhereInput = { ...(q.status ? { status: planned ? { in: ['requested', 'confirmed'] } : (q.status as z.infer<typeof CALL_STATUS>) } : {}), ...whose(req, q.assignee) };
  const [items, total] = await across('calls', () => Promise.all([
    db().supportCall.findMany({ where, include: callAbout, orderBy: { startsAt: planned ? 'asc' : 'desc' }, skip, take }), db().supportCall.count({ where }),
  ]));
  res.json({ items: items.map(callForStaff), total, page: p, limit });
});

async function loadCall(id: string) {
  const c = await across('one call', () => db().supportCall.findUnique({ where: { id }, include: callAbout }));
  if (!c) throw notFound('Call');
  return c;
}

helpdeskRouter.get('/helpdesk/calls/:id', async (req, res) => {
  const c = await loadCall(idParam(req, 'id', 'Call'));
  const internal = await across('history of one call', () => db().supportInternalEntry.findMany({ where: { callId: c.id }, select: historyFields, orderBy: [{ at: 'asc' }, { id: 'asc' }] }));
  res.json({ ...callForStaff(c), internal });
});

/** Free times to move this call to. The notice customers have to give does not bind the team. */
helpdeskRouter.get('/helpdesk/calls/:id/slots', answering, async (req, res) => {
  const { id } = await loadCall(idParam(req, 'id', 'Call'));
  const s = await supportSettings();
  res.json({ timezone: s.timezone, items: await across('free times', () => freeSlots(s, { notice: 0, except: id })) });
});

helpdeskRouter.post('/helpdesk/calls/:id/notes', answering, async (req, res) => {
  const c = await loadCall(idParam(req, 'id', 'Call'));
  const { status, row } = await addNote(req, c.organizationId, { callId: c.id });
  res.status(status).json(row);
});

const callChange = z.object({
  status: z.enum(['confirmed', 'completed', 'cancelled']), startsAt: z.coerce.date(), assigneeId: uuid.nullable(),
  /** Shown to the customer when a call is cancelled. */
  reason: line(3, 300),
}).partial();

/** Confirm, move (which confirms the new time), complete, cancel or hand over. */
helpdeskRouter.patch('/helpdesk/calls/:id', answering, async (req, res) => {
  const input = parsePatch(callChange, req.body);
  await assertAnswerer(input.assigneeId);
  if (input.startsAt && input.status && input.status !== 'confirmed') throw new AppError('VALIDATION_FAILED', 'A call that is moved is still planned', { fields: { status: 'Not together with a new time' } });
  if (input.status === 'cancelled' && !input.reason) throw new AppError('VALIDATION_FAILED', 'Some fields need attention', { fields: { reason: 'Tell the customer why' } });
  const { id, organizationId } = await loadCall(idParam(req, 'id', 'Call'));
  const s = await supportSettings();
  const staffId = staff(req).userId;
  const { before, after } = await across('one call; times are shared by all businesses', () => inTransaction(async (tx) => {
    const slot = input.startsAt ? await takeSlot(s, input.startsAt, { notice: 0, except: id }) : null;
    await rawQuery(Prisma.sql`SELECT id FROM support_calls WHERE id = ${id}::uuid FOR UPDATE`);
    const before = await tx.supportCall.findUniqueOrThrow({ where: { id } });
    if ((input.status || slot) && !['requested', 'confirmed'].includes(before.status)) throw new AppError('INVALID_STATE', `This call is already ${before.status}`);
    const status = input.status ?? (slot ? 'confirmed' as const : before.status);
    const after = await tx.supportCall.update({
      where: { id },
      data: {
        ...slot, status, ...(input.assigneeId !== undefined ? { assigneeId: input.assigneeId } : {}),
        ...(input.status === 'cancelled' ? { cancelledBy: 'platform' as const, cancelReason: input.reason } : {}),
        ...(input.status === 'completed' ? { completedAt: new Date() } : {}),
      },
      include: callAbout,
    });
    const entry = { organizationId, callId: id, staffId };
    await tx.supportInternalEntry.createMany({ data: [
      ...(status !== before.status ? [{ ...entry, kind: 'status' as const, from: before.status, to: status }] : []),
      ...(slot && +slot.startsAt !== +before.startsAt ? [{ ...entry, kind: 'time' as const, from: before.startsAt.toISOString(), to: slot.startsAt.toISOString() }] : []),
      ...(after.assigneeId !== before.assigneeId ? [{ ...entry, kind: 'assignee' as const, to: after.assignee?.name ?? null }] : []),
    ] });
    return { before, after };
  }));
  const changes = diff({ ...before }, { ...after }, ['status', 'startsAt', 'assigneeId']);
  let mail = false;
  if (Object.keys(changes).length) {
    await platformAudit(req, { action: 'support.call_changed', entity: 'supportCall', entityId: id, organizationId, summary: `Call ${Object.keys(changes).map((k) => (k === 'startsAt' ? 'time' : k === 'assigneeId' ? 'assignee' : k)).join(', ')} changed`, changes });
    if (changes.status || changes.startsAt) mail = await tellAboutCall(req, after, Boolean(changes.startsAt), s);
  }
  res.json({ ...callForStaff(after), mail });
});

async function tellAboutCall(req: Request, c: Prisma.SupportCallGetPayload<{ include: typeof callAbout }>, moved: boolean, s: Settings) {
  const when = c.startsAt.toLocaleString('en-IN', { timeZone: s.timezone, weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });
  const what = c.status === 'cancelled' ? 'was cancelled' : c.status === 'completed' ? 'is completed' : moved ? 'has a new time' : 'is confirmed';
  return runWithTenant({ organizationId: c.organizationId }, async () => {
    await tenantAudit(c.organizationId, actorOf(req), { action: 'support.call_changed', entity: 'supportCall', entityId: c.id, summary: `Call with GoDevsFlow support ${what}` });
    if (c.status === 'completed' || c.user.status !== 'active') return false;
    await deliver([{ kind: 'user', id: c.user.id }], { event: 'support.call', title: `Your call with support ${what}`, body: c.status === 'cancelled' ? undefined : when, link: '/app/help' });
    return sendSystemMail(c.user.email, { title: `Your call with GoDevsFlow support ${what}`, body: c.status === 'cancelled' ? 'Sign in to see the reason or to book another time.' : `Time: ${when} (${s.timezone}).`, link: '/app/help' });
  });
}

// ---- enquiries from the website --------------------------------------------------------

const enquiryAbout = { assignee: person, notes: { include: { staff: { select: { name: true } } }, orderBy: { at: 'asc' } } } as const satisfies Prisma.SupportEnquiryInclude;
const ENQUIRY_STATUS = z.enum(['new', 'contacted', 'closed']);

helpdeskRouter.get('/helpdesk/enquiries', async (req, res) => {
  const q = parse(z.object({ status: ENQUIRY_STATUS.optional(), kind: z.enum(['enterprise', 'general']).optional(), assignee: assigneeFilter }), req.query);
  const { limit, page: p, skip, take } = page(req, 100);
  const has = { contains: searchText(req), mode: 'insensitive' as const };
  const where: Prisma.SupportEnquiryWhereInput = { ...(q.status ? { status: q.status } : {}), ...(q.kind ? { kind: q.kind } : {}), ...whose(req, q.assignee), ...(has.contains ? { OR: [{ reference: has }, { name: has }, { business: has }, { email: has }] } : {}) };
  const [items, total] = await Promise.all([
    db().supportEnquiry.findMany({ where, include: { assignee: person }, orderBy: { createdAt: 'desc' }, skip, take }), db().supportEnquiry.count({ where }),
  ]);
  res.json({ items, total, page: p, limit });
});

async function loadEnquiry(id: string) {
  const e = await db().supportEnquiry.findUnique({ where: { id }, include: enquiryAbout });
  if (!e) throw notFound('Enquiry');
  return e;
}

helpdeskRouter.get('/helpdesk/enquiries/:id', async (req, res) => {
  res.json(await loadEnquiry(idParam(req, 'id', 'Enquiry')));
});

helpdeskRouter.patch('/helpdesk/enquiries/:id', answering, async (req, res) => {
  const input = parsePatch(z.object({ status: ENQUIRY_STATUS, assigneeId: uuid.nullable() }).partial(), req.body);
  await assertAnswerer(input.assigneeId);
  const before = await loadEnquiry(idParam(req, 'id', 'Enquiry'));
  const after = await db().supportEnquiry.update({ where: { id: before.id }, data: input, include: enquiryAbout });
  const changes = diff(before, after, ['status', 'assigneeId']);
  if (Object.keys(changes).length) await platformAudit(req, { action: 'support.enquiry_changed', entity: 'supportEnquiry', entityId: before.id, summary: `${before.reference} changed`, changes });
  res.json(after);
});

helpdeskRouter.post('/helpdesk/enquiries/:id/notes', answering, async (req, res) => {
  const { body } = parse(z.object({ body: text(1, SUPPORT_LIMITS.message) }), req.body);
  const e = await loadEnquiry(idParam(req, 'id', 'Enquiry'));
  await db().supportEnquiryNote.create({ data: { enquiryId: e.id, staffId: staff(req).userId, body } });
  await platformAudit(req, { action: 'support.enquiry_note_added', entity: 'supportEnquiry', entityId: e.id, summary: `Note added to ${e.reference}` });
  res.status(201).json(await loadEnquiry(e.id));
});

// ---- report ----------------------------------------------------------------------------

/** Counted from the conversations themselves. Times are clock hours, nights and holidays included. */
helpdeskRouter.get('/helpdesk/report', async (req, res) => {
  const { weeks } = parse(z.object({ weeks: z.coerce.number().int().min(1).max(52).default(8) }), req.query);
  const { timezone: tz } = await supportSettings();
  const first = Prisma.sql`(date_trunc('week', now() AT TIME ZONE ${tz}) - make_interval(weeks => ${weeks - 1}::int))`;
  const since = Prisma.sql`(${first} AT TIME ZONE ${tz})`;
  const medians = Prisma.sql`count(*)::int AS created, count("resolvedAt")::int AS resolved,
    (percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM "firstAnsweredAt" - "createdAt") / 60))::float AS "answerMinutes",
    (percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM "resolvedAt" - "createdAt") / 60))::float AS "resolveMinutes"`;
  const [open, byWeek, totals, byCategory, calls, enquiries] = await across('support report', () => Promise.all([
    rawQuery<{ status: string; priority: string | null; n: number }>(Prisma.sql`SELECT status::text, priority::text, count(*)::int AS n FROM support_conversations WHERE status NOT IN ('resolved', 'closed') GROUP BY 1, 2`),
    rawQuery<{ week: string; created: number; resolved: number }>(Prisma.sql`
      SELECT to_char(w, 'YYYY-MM-DD') AS week,
             (SELECT count(*)::int FROM support_conversations WHERE date_trunc('week', "createdAt" AT TIME ZONE ${tz}) = w) AS created,
             (SELECT count(*)::int FROM support_conversations WHERE date_trunc('week', "resolvedAt" AT TIME ZONE ${tz}) = w) AS resolved
        FROM generate_series(${first}, date_trunc('week', now() AT TIME ZONE ${tz}), interval '1 week') AS w ORDER BY w`),
    rawQuery<object>(Prisma.sql`SELECT ${medians} FROM support_conversations WHERE "createdAt" >= ${since}`),
    rawQuery<object>(Prisma.sql`SELECT category::text, ${medians} FROM support_conversations WHERE "createdAt" >= ${since} GROUP BY 1 ORDER BY created DESC, 1`),
    rawQuery<object>(Prisma.sql`SELECT status::text, count(*)::int AS n FROM support_calls WHERE "startsAt" >= ${since} GROUP BY 1`),
    rawQuery<object>(Prisma.sql`SELECT status::text, count(*)::int AS n FROM support_enquiries WHERE "createdAt" >= ${since} GROUP BY 1`),
  ]));
  res.json({ weeks, timezone: tz, open, byWeek, totals: totals[0], byCategory, calls, enquiries });
});
