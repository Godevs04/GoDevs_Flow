/** Help & support: what the server tells, and how the phone keeps it fresh. Words and limits come from shared/support. */
import { SUPPORT_CATEGORIES, type SupportCategory, type SupportChannelId, type SupportStatus } from '@godevsflow/shared/support';
import { useQueryClient } from '@tanstack/react-query';
import { useIsFocused } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { ApiError } from '@/api/client';
import { postOnceError, useApi } from '@/api/hooks';
import type { Tone } from '@/ui/theme';

export interface Support {
  channels: SupportChannelId[]; email: string | null; timezone: string; hours: { day: number; from: string; to: string }[]; holidays: { date: string; name?: string }[];
  openNow: boolean; opensAt: string | null; seesAll: boolean; unread: number; slotMinutes: number;
}
export interface Conversation {
  id: string; number: string; channel: 'ticket' | 'chat'; subject: string; category: SupportCategory; status: SupportStatus; createdAt: string; lastMessageAt: string; createdBy: string; own: boolean; unread: boolean; canWrite: boolean;
}
export interface SupportFile { id: string; name: string; mime: string; sizeBytes: number }
export interface SupportMessage { id: string; from: 'customer' | 'support'; name: string; body: string; at: string; files: SupportFile[] }
export type ConversationDetail = Conversation & { messages: SupportMessage[] };
export interface Call { id: string; phone: string | null; topic: string; startsAt: string; endsAt: string; status: 'requested' | 'confirmed' | 'completed' | 'cancelled'; cancelReason: string | null; askedBy: string; own: boolean }

type Badge = { label: string; tone: Tone };
export const STATUS: Record<SupportStatus, Badge> = {
  open: { label: 'Sent', tone: 'info' }, waiting_support: { label: 'With support', tone: 'info' }, waiting_customer: { label: 'Answered', tone: 'positive' }, resolved: { label: 'Solved', tone: 'positive' }, closed: { label: 'Closed', tone: 'neutral' },
};
export const CALL: Record<Call['status'], Badge> = {
  requested: { label: 'Asked for', tone: 'info' }, confirmed: { label: 'Confirmed', tone: 'positive' }, completed: { label: 'Done', tone: 'neutral' }, cancelled: { label: 'Cancelled', tone: 'neutral' },
};
export const kindOf = (c: Conversation) => (c.channel === 'chat' ? 'Chat' : SUPPORT_CATEGORIES[c.category]);
export const isDone = (c: { status: string }) => c.status === 'resolved' || c.status === 'closed';

/** Times are those of support, which may be somewhere else than this phone. */
const at = (v: string, timeZone: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-IN', { timeZone, ...o }).format(new Date(v));
const DAY: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' };
const TIME: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit' };
export const dayAt = (v: string, tz: string) => at(v, tz, DAY);
export const timeAt = (v: string, tz: string) => at(v, tz, TIME);
export const momentAt = (v: string, tz: string) => at(v, tz, { ...DAY, ...TIME });
export const holiday = (h: Support['holidays'][number]) => `${at(`${h.date}T12:00:00Z`, 'UTC', { day: 'numeric', month: 'short' })}${h.name ? ` (${h.name})` : ''}`;
export const zone = (tz: string) => (tz === 'Asia/Kolkata' ? 'India time' : tz.replace('_', ' '));

/** Server messages that belong to an input, and what is left to say above the form. */
export function formErrors(e: unknown, names: string[]) {
  const fields = (e instanceof ApiError ? e.details?.fields : undefined) ?? {};
  return { fields, other: e && !names.some((n) => fields[n]) ? postOnceError(e) : null };
}

/** This screen is on top and the app is open. */
function useInFront() {
  const focused = useIsFocused();
  const [open, setOpen] = useState(AppState.currentState !== 'background');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => setOpen(st === 'active'));
    return () => sub.remove();
  }, []);
  return focused && open;
}

/** Loads again on coming to the front, and every so often while there. Behind another screen or app nothing is asked. */
export function useLive({ refetch }: { refetch: (o: { cancelRefetch: boolean }) => Promise<unknown> }, every?: number | false) {
  const front = useInFront();
  useEffect(() => { if (front) void refetch({ cancelRefetch: false }); }, [front, refetch]);
  useEffect(() => {
    if (!front || !every) return;
    const t = setInterval(() => void refetch({ cancelRefetch: false }), every);
    return () => clearInterval(t);
  }, [front, every, refetch]);
  return front;
}
/** A chat is looked at every few seconds, a request now and then. */
export const pollEvery = (c?: Conversation) => (!c || isDone(c) ? false : c.channel === 'chat' ? 5000 : 30_000);

export function useSupport() {
  const q = useApi<Support>('/support');
  useLive(q, 60_000);
  return q;
}

export function useRefresh() {
  const qc = useQueryClient();
  return useCallback(() => qc.invalidateQueries({ predicate: (q) => String(q.queryKey[3]).startsWith('/support') }), [qc]);
}
