/**
 * Customer support: what the settings allow, and the parts that customers and staff share. "Support access" (staff looking
 * into a business with its consent) is something else: modules/platform/support-access.ts.
 */
import type { Request, Response } from 'express';
import { z } from 'zod';
import { SUPPORT_FILE_TYPES, SUPPORT_LIMITS, type SupportChannelId, type SupportPriority } from '@godevsflow/shared/support';
import { db, inTransaction, Prisma, rawQuery } from '../../db/client';
import { AppError, conflict, notFound } from '../../lib/errors';
import { requireTenant } from '../../lib/tenant-context';
import { downloadTurn, sendStream, setDownloadHeaders } from '../documents/download';
import { discard, newStorageKey, sha256, storage } from '../documents/storage';
import { fileFromRequest } from '../documents/upload';
import { staffMail } from '../platform/mail-templates';
import { mailConfigured, sendSystemMail } from '../platform/system-mail';
import { isOpen, opensAt, possibleSlots, type CallRules, type Hours } from './hours';

// ---- what people type ------------------------------------------------------------------

/** Text without control characters, which neither the database nor a mail header may get. Line breaks stay. */
// eslint-disable-next-line no-control-regex
const clean = (v: string) => v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim();
export const text = (min: number, max: number) => z.string().max(max * 2).transform(clean).pipe(z.string().min(min, min > 1 ? `At least ${min} characters` : 'Required').max(max, `At most ${max} characters`));
/** The same on one line. */
export const line = (min: number, max: number) => z.string().max(max * 2).transform((v) => clean(v).replace(/\s+/g, ' ')).pipe(z.string().min(min, min > 1 ? `At least ${min} characters` : 'Required').max(max, `At most ${max} characters`));
export const phoneNumber = z.string().trim().max(30).transform((v) => v.replace(/[\s().-]/g, '')).pipe(z.string().regex(/^\+?\d{8,15}$/, 'Enter a phone number, with the country code if it is not Indian'));

// ---- settings --------------------------------------------------------------------------

export interface Settings extends CallRules {
  emailEnabled: boolean; ticketsEnabled: boolean; chatEnabled: boolean; phoneEnabled: boolean;
  supportEmail: string | null; slotCapacity: number; targets: Partial<Record<SupportPriority, number>>;
}

const OFF: Settings = {
  emailEnabled: false, ticketsEnabled: false, chatEnabled: false, phoneEnabled: false, supportEmail: null, timezone: 'Asia/Kolkata', hours: {}, holidays: [],
  slotMinutes: 30, slotCapacity: 1, bookAheadDays: 14, noticeMinutes: 120, targets: {},
};

/** Everything is off until a super admin has saved settings. */
export async function supportSettings(): Promise<Settings> {
  const s = await db().supportSettings.findUnique({ where: { key: 'default' }, omit: { id: true, key: true, createdAt: true, updatedAt: true } });
  return s ? { ...s, hours: s.hours as unknown as Hours, holidays: s.holidays as unknown as Settings['holidays'], targets: s.targets as Settings['targets'] } : OFF;
}

/** What may be offered now. A channel that is switched on but cannot work is not in the list. */
export function channelsOf(s: Settings): SupportChannelId[] {
  const staffed = Object.keys(s.hours).length > 0;
  return [
    ...(s.emailEnabled && s.supportEmail && mailConfigured() ? ['email' as const] : []),
    ...(s.ticketsEnabled ? ['ticket' as const] : []),
    ...(s.chatEnabled && staffed ? ['chat' as const] : []),
    ...(s.phoneEnabled && staffed ? ['phone' as const] : []),
  ];
}

/** For customers and the website: only what is on. Response targets are never part of it. */
export function publicSupport(s: Settings, now = new Date()) {
  const channels = channelsOf(s);
  const today = now.toISOString().slice(0, 10);
  return {
    channels,
    email: channels.includes('email') ? s.supportEmail : null,
    timezone: s.timezone,
    hours: channels.length ? Object.entries(s.hours).map(([day, h]) => ({ day: Number(day), ...h })).sort((a, b) => a.day - b.day) : [],
    holidays: channels.length ? s.holidays.filter((h) => h.date >= today) : [],
  };
}

export const openState = (s: Settings, now = new Date()) => ({ openNow: isOpen(s, now), opensAt: isOpen(s, now) ? null : opensAt(s, now) });

/** Tells the support mailbox that something new is in the console. Nothing a customer typed goes into the mail. */
export function mailSupport(s: Settings, title: string, body: string, link: string) {
  return s.supportEmail ? sendSystemMail(s.supportEmail, staffMail(title, body, link)) : false;
}

// ---- conversations ---------------------------------------------------------------------

/** Numbers run across all businesses, so that a number read out on the phone is enough to find the conversation. */
export async function nextTicketNumber() {
  const [row] = await rawQuery<{ value: number }>(Prisma.sql`
    INSERT INTO platform_sequences (key, value) VALUES ('SUP', 1) ON CONFLICT (key) DO UPDATE SET value = platform_sequences.value + 1 RETURNING value`);
  return `SUP-${String(row!.value).padStart(6, '0')}`;
}

export const finished = (status: string) => status === 'resolved' || status === 'closed';
/** A closed conversation is final. A resolved one opens again by writing in it, for a while. */
export const canWrite = (c: { status: string; resolvedAt: Date | null }, now = Date.now()) =>
  c.status !== 'closed' && !(c.status === 'resolved' && c.resolvedAt && now - c.resolvedAt.getTime() > SUPPORT_LIMITS.reopenDays * 86_400_000);

/** Holds a conversation until the transaction ends, so that two writers do not overwrite each other's status. Runs as the tenant. */
export async function lockConversation(id: string) {
  await rawQuery(Prisma.sql`SELECT id FROM support_conversations WHERE id = ${id}::uuid AND "organizationId" = ${requireTenant().organizationId}::uuid FOR UPDATE`);
}

type Entry = Pick<Prisma.SupportInternalEntryCreateManyInput, 'conversationId' | 'callId' | 'kind' | 'staffId' | 'from' | 'to' | 'body'>;
/** Adds to the team's history. `createMany`, because a tenant's session may write a line but not read it back. */
export async function addHistory(entries: Entry[]) {
  if (entries.length) await db().supportInternalEntry.createMany({ data: entries });
}

export async function assertRoomForMessage(conversationId: string) {
  if ((await db().supportMessage.count({ where: { conversationId } })) >= SUPPORT_LIMITS.messagesPerConversation) throw new AppError('LIMIT_REACHED', 'This conversation is full. Start a new one and mention its number.', { kind: 'messages' });
}

// ---- files -----------------------------------------------------------------------------

const MB = 1024 * 1024;
export const fileFields = { id: true, name: true, mime: true, sizeBytes: true } as const;

/** Adds a picture or PDF to a message its author has just sent. The same file sent again is the same file. Runs as the tenant. */
export async function addFile(req: Request, conversationId: string, messageId: string, author: { userId: string } | { staffId: string }) {
  const file = fileFromRequest(req);
  if (!(SUPPORT_FILE_TYPES as readonly string[]).includes(file.mime)) throw new AppError('VALIDATION_FAILED', 'Choose a picture (JPEG, PNG, WebP) or a PDF');
  if (file.data.length > SUPPORT_LIMITS.fileBytes) throw new AppError('VALIDATION_FAILED', `A file can be at most ${SUPPORT_LIMITS.fileBytes / MB} MB`);
  const org = requireTenant().organizationId;
  const hash = sha256(file.data);
  /** The same file if it is already there; refuses what may not be added. */
  const check = async () => {
    const m = await db().supportMessage.findFirst({ where: { id: messageId, conversationId, ...author }, include: { files: { select: { ...fileFields, sha256: true } } } });
    if (!m) throw notFound('Message');
    const same = m.files.find((f) => f.sha256 === hash);
    if (same) return { id: same.id, name: same.name, mime: same.mime, sizeBytes: same.sizeBytes };
    if (Date.now() - m.at.getTime() > 3_600_000) throw new AppError('INVALID_STATE', 'Files can be added within an hour of the message. Send a new message for this one.');
    if (m.files.length >= SUPPORT_LIMITS.filesPerMessage) throw new AppError('LIMIT_REACHED', `A message can have ${SUPPORT_LIMITS.filesPerMessage} files`, { kind: 'supportFiles', limit: SUPPORT_LIMITS.filesPerMessage });
    const used = (await db().supportFile.aggregate({ _sum: { sizeBytes: true } }))._sum.sizeBytes ?? 0;
    if (used + file.data.length > SUPPORT_LIMITS.fileBytesPerBusiness) throw new AppError('LIMIT_REACHED', 'There is no more room for files sent to support. The message itself was sent.', { kind: 'supportFiles' });
  };
  const there = await check();
  if (there) return there;
  // Before the transaction: a slow bucket must not keep a database connection, and with it everybody else, waiting.
  const key = newStorageKey(org);
  await storage().put(key, file.data);
  let kept = false;
  try {
    const r = await inTransaction(async (tx) => {
      // One file at a time for each business, so that several sent together cannot pass a limit.
      await rawQuery(Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`support-files:${org}`}, 0))::text`);
      const same = await check();
      if (same) return { file: same, added: false };
      const saved = await tx.supportFile.create({ data: { messageId, storageKey: key, name: file.name, mime: file.mime, sizeBytes: file.data.length, sha256: hash }, select: fileFields });
      return { file: saved, added: true };
    });
    // Only once it is committed.
    kept = r.added;
    return r.file;
  } finally {
    if (!kept) await discard(key);
  }
}

export async function sendFile(res: Response, f: { storageKey: string; name: string; mime: string; sizeBytes: number }) {
  await downloadTurn(res.req as Request, res);
  const file = await storage().open(f.storageKey);
  setDownloadHeaders(res, f);
  await sendStream(res, file);
}

// ---- calls -----------------------------------------------------------------------------

const BUSY = { status: { in: ['requested', 'confirmed'] } } satisfies Prisma.SupportCallWhereInput;

/** Times with room left. Counts the calls of every business, so it must run through withoutTenant(...). */
export async function freeSlots(s: Settings, o: { notice?: number; except?: string } = {}) {
  const slots = possibleSlots(s, new Date(), o.notice);
  if (!slots.length) return [];
  const taken = await db().supportCall.findMany({ where: { ...BUSY, ...(o.except ? { id: { not: o.except } } : {}), startsAt: { lt: slots.at(-1)!.endsAt }, endsAt: { gt: slots[0]!.startsAt } }, select: { startsAt: true, endsAt: true } });
  return slots.filter((x) => taken.filter((t) => t.startsAt < x.endsAt && t.endsAt > x.startsAt).length < s.slotCapacity);
}

/** Checks a time and keeps it until the transaction ends: bookings are made one after another. Run through withoutTenant(...). */
export async function takeSlot(s: Settings, startsAt: Date, o: { notice?: number; except?: string } = {}) {
  await rawQuery(Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended('support-calls', 0))::text`);
  const slot = (await freeSlots(s, o)).find((x) => x.startsAt.getTime() === startsAt.getTime());
  if (!slot) throw conflict('This time is not free any more. Choose another.', { fields: { startsAt: 'Not free any more' } });
  return slot;
}
