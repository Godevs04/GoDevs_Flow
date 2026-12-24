import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CalendarClock, Headset, Mail, MessageCircle, Phone, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { SUPPORT_CATEGORIES, SUPPORT_LIMITS, SUPPORT_PRIORITIES, WEEKDAYS, type SupportCategory, type SupportChannelId, type SupportPriority, type SupportStatus } from '@godevsflow/shared/support';
import { ApiError, postOnce, tenantApi } from '../../lib/api';
import { dateTime } from '../../lib/format';
import { useCan } from '../../lib/session';
import { Composer, FilePicker, pollEvery, sendFiles, textareaClass, Thread, type SupportMessage } from '../../support/thread';
import { Badge, Button, Checkbox, Dialog, Drawer, EmptyState, ErrorState, Field, Input, PageHeader, Pager, Panel, SearchInput, Select, Skeleton, TableSkeleton, Tabs, toast, useDebounced, type Tone } from '../../ui';

interface Support {
  channels: SupportChannelId[]; email: string | null; timezone: string; hours: { day: number; from: string; to: string }[]; holidays: { date: string; name?: string }[];
  openNow: boolean; opensAt: string | null; seesAll: boolean; unread: number; slotMinutes: number;
}
interface Conversation {
  id: string; number: string; channel: 'ticket' | 'chat'; subject: string; category: SupportCategory; status: SupportStatus; createdAt: string; lastMessageAt: string; createdBy: string; own: boolean; unread: boolean; canWrite: boolean;
}
interface Call { id: string; phone: string | null; topic: string; startsAt: string; endsAt: string; status: 'requested' | 'confirmed' | 'completed' | 'cancelled'; cancelReason: string | null; cancelledBy: 'user' | 'platform' | 'system' | null; askedBy: string; own: boolean }

const STATUS: Record<SupportStatus, [string, Tone]> = { open: ['Sent', 'info'], waiting_support: ['With support', 'info'], waiting_customer: ['Answered', 'brand'], resolved: ['Solved', 'positive'], closed: ['Closed', 'neutral'] };
const CALL: Record<Call['status'], [string, Tone]> = { requested: ['Asked for', 'info'], confirmed: ['Confirmed', 'positive'], completed: ['Done', 'neutral'], cancelled: ['Cancelled', 'neutral'] };
const errorsOf = (e: unknown) => (e instanceof ApiError ? e.details?.fields : undefined);

/** Times are those of support, which may be somewhere else than this browser. */
const at = (v: string, timeZone: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-IN', { timeZone, ...o }).format(new Date(v));
const DAY: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' };
const TIME: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit' };
const zone = (tz: string) => (tz === 'Asia/Kolkata' ? 'India time' : tz.replace('_', ' '));

const useSupport = () => useQuery({ queryKey: ['help'], queryFn: () => tenantApi.get<Support>('/support') });
function useRefresh() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ['help'] });
}

export function HelpPage() {
  const can = useCan();
  const navigate = useNavigate();
  const support = useSupport();
  const [open, setOpen] = useState<'ticket' | 'chat' | 'call' | null>(null);
  if (support.isLoading) return <div className="space-y-3"><Skeleton className="h-7 w-56" /><Skeleton className="h-40 w-full" /></div>;
  if (support.isError) return <Panel><ErrorState error={support.error} onRetry={() => support.refetch()} /></Panel>;
  const s = support.data!;
  const on = (c: SupportChannelId) => s.channels.includes(c);
  const hoursMatter = on('chat') || on('phone');
  return (
    <div>
      <PageHeader title="Help & support" description="Ask the GoDevsFlow team. Everything you ask and every answer stays here."
        actions={<>
          {on('phone') && <Button icon={<Phone className="size-4" aria-hidden />} onClick={() => setOpen('call')}>Book a call</Button>}
          {on('chat') && <Button icon={<MessageCircle className="size-4" aria-hidden />} onClick={() => setOpen('chat')}>Chat</Button>}
          {on('ticket') && <Button variant="primary" icon={<Plus className="size-4" aria-hidden />} onClick={() => setOpen('ticket')}>New request</Button>}
        </>} />
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Conversations support={s} />
        <div className="flex flex-col gap-4">
          <Panel title="How to reach us">
            {s.channels.length === 0 ? <p className="text-[13px] text-ink-3">Support in the app is not open yet.</p> : (
              <ul className="flex flex-col gap-3 text-[13.5px]">
                {on('ticket') && <Way icon={<Headset />} title="Request" text="Write at any time, with pictures or a PDF." />}
                {on('chat') && <Way icon={<MessageCircle />} title="Chat" text={s.openNow ? 'Open now.' : 'Closed now.'} />}
                {on('phone') && <Way icon={<Phone />} title="Call" text="Book a time and we call you." />}
                {on('email') && s.email && <Way icon={<Mail />} title="Email" text={<a href={`mailto:${s.email}`} className="font-medium break-all text-brand hover:underline">{s.email}</a>} />}
              </ul>
            )}
            {hoursMatter && (
              <div className="mt-4 border-t border-line pt-3">
                <h3 className="text-[13px] font-semibold">Hours for chat and calls <span className="font-normal text-ink-3">({zone(s.timezone)})</span></h3>
                <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[13px]">
                  {s.hours.map((h) => <div key={h.day} className="contents"><dt className="text-ink-3">{WEEKDAYS[h.day - 1]}</dt><dd className="tabular">{h.from} – {h.to}</dd></div>)}
                </dl>
                {s.holidays.length > 0 && <p className="mt-2 text-[12.5px] text-ink-3">Closed on {s.holidays.slice(0, 5).map((h) => `${at(`${h.date}T12:00:00Z`, 'UTC', { day: 'numeric', month: 'short' })}${h.name ? ` (${h.name})` : ''}`).join(', ')}.</p>}
              </div>
            )}
          </Panel>
          <Calls support={s} />
          {can('core.support.view') && <p className="px-1 text-[12.5px] text-ink-3">Support cannot see your records. If they ask to look at something, the owner can allow it for a few hours under <Link to="/app/support-access" className="font-medium text-brand hover:underline">Support access</Link>.</p>}
        </div>
      </div>
      {open === 'ticket' && <NewRequest onClose={() => setOpen(null)} onDone={(id) => void navigate(`/app/help/${id}`)} />}
      {open === 'call' && <BookCall support={s} onClose={() => setOpen(null)} />}
      {open === 'chat' && <Chat support={s} onClose={() => setOpen(null)} onTicket={() => setOpen('ticket')} />}
    </div>
  );
}

function Way({ icon, title, text }: { icon: React.ReactNode; title: string; text: React.ReactNode }) {
  return <li className="flex gap-3"><span className="mt-0.5 text-ink-3 [&>svg]:size-[18px]" aria-hidden>{icon}</span><span className="min-w-0"><span className="block font-medium">{title}</span><span className="block text-[13px] text-ink-2">{text}</span></span></li>;
}

function Conversations({ support }: { support: Support }) {
  const [state, setState] = useState<'open' | 'finished'>('open');
  const [q, setQ] = useState('');
  const [own, setOwn] = useState(false);
  const [page, setPage] = useState(1);
  const search = useDebounced(q);
  useEffect(() => setPage(1), [state, search, own]);
  const list = useQuery({
    queryKey: ['help', 'list', state, search, own, page], placeholderData: keepPreviousData, refetchInterval: 60_000,
    queryFn: () => tenantApi.get<{ items: Conversation[]; total: number }>('/support/conversations', { state, q: search, own: own ? '1' : undefined, page, limit: 20 }),
  });
  return (
    <Panel flush title={support.seesAll ? 'Requests of your business' : 'My requests'} actions={<Tabs value={state} onChange={setState} items={[{ value: 'open', label: 'Open' }, { value: 'finished', label: 'Finished' }]} />}>
      <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-2.5">
        <SearchInput value={q} onChange={setQ} placeholder="Search by subject or number" />
        {support.seesAll && <Checkbox label="Only mine" checked={own} onChange={(e) => setOwn(e.target.checked)} />}
      </div>
      {list.isLoading ? <TableSkeleton cols={3} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : list.data!.items.length === 0 ? (
        <EmptyState icon={<Headset className="size-5" />} title={search ? 'Nothing found' : state === 'open' ? 'No open requests' : 'Nothing finished yet'} />
      ) : (
        <ul className="divide-y divide-line">
          {list.data!.items.map((c) => (
            <li key={c.id}>
              <Link to={`/app/help/${c.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-sunken">
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2"><span className={c.unread ? 'truncate font-semibold' : 'truncate font-medium'}>{c.subject}</span>{c.unread && <Badge tone="brand">New answer</Badge>}</span>
                  <span className="mt-0.5 block text-[12.5px] text-ink-3">{c.number} · {c.channel === 'chat' ? 'Chat' : SUPPORT_CATEGORIES[c.category]}{c.own ? '' : ` · ${c.createdBy}`} · {dateTime(c.lastMessageAt)}</span>
                </span>
                <Badge tone={STATUS[c.status][1]}>{STATUS[c.status][0]}</Badge>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Pager page={page} total={list.data?.total ?? 0} limit={20} onPage={setPage} />
    </Panel>
  );
}

function NewRequest({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const refresh = useRefresh();
  const [f, setF] = useState({ subject: '', category: 'problem' as SupportCategory, urgency: 'normal' as SupportPriority, message: '' });
  const [files, setFiles] = useState<File[]>([]);
  const send = useMutation({
    mutationFn: async () => {
      const c = await postOnce<Conversation>('/support/conversations', { channel: 'ticket', ...f });
      if (files.length) {
        const { messages } = await tenantApi.get<{ messages: SupportMessage[] }>(`/support/conversations/${c.id}`);
        await sendFiles('tenant', c.id, messages[0]!.id, files);
      }
      return c;
    },
    onSuccess: async (c) => { toast.success(`Sent. Your number is ${c.number}.`); await refresh(); onDone(c.id); },
    onError: (e) => { if (!errorsOf(e)) toast.error(e); },
  });
  const errors = errorsOf(send.error) ?? {};
  return (
    <Drawer open onClose={onClose} title="New request" subtitle="Say what you did, what happened, and what you expected."
      footer={<><Button onClick={onClose}>Cancel</Button><Button type="submit" form="help-new" variant="primary" loading={send.isPending} disabled={f.subject.trim().length < 3 || !f.message.trim()}>Send</Button></>}>
      <form id="help-new" className="flex flex-col gap-4" onSubmit={(e) => (e.preventDefault(), send.mutate())}>
        <Field label="Subject" error={errors.subject}>{(p) => <Input {...p} data-autofocus value={f.subject} maxLength={SUPPORT_LIMITS.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} placeholder="e.g. GST report does not match" />}</Field>
        <Field label="What is it about">{(p) => <Select {...p} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value as SupportCategory })}>{Object.entries(SUPPORT_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>}</Field>
        <Field label="How urgent is it for you" hint="It helps us to sort. It is not a promise of a time.">{(p) => <Select {...p} value={f.urgency} onChange={(e) => setF({ ...f, urgency: e.target.value as SupportPriority })}>{Object.entries(SUPPORT_PRIORITIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>}</Field>
        <Field label="Message" error={errors.message} hint="Never write a password here.">{(p) => <textarea id={p.id} aria-describedby={p['aria-describedby']} aria-invalid={p.invalid || undefined} rows={7} maxLength={SUPPORT_LIMITS.message} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} className={textareaClass} />}</Field>
        <FilePicker files={files} onChange={setFiles} />
      </form>
    </Drawer>
  );
}

// ---- one conversation ------------------------------------------------------------------

function useConversation(id: string | undefined) {
  const refresh = useRefresh();
  const c = useQuery({ queryKey: ['help', 'one', id], enabled: Boolean(id), queryFn: () => tenantApi.get<Conversation & { messages: SupportMessage[] }>(`/support/conversations/${id}`), refetchInterval: (q) => pollEvery(q.state.data) });
  const unread = c.data?.unread;
  // It counts as read when it is on the screen, not when a hidden tab has loaded it.
  useEffect(() => {
    if (id && unread && document.visibilityState === 'visible') void tenantApi.post(`/support/conversations/${id}/read`).then(refresh, () => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, unread, c.dataUpdatedAt]);
  const solve = useMutation({ mutationFn: () => tenantApi.post(`/support/conversations/${id}/resolve`), onSuccess: refresh, onError: (e) => toast.error(e) });
  return { c, solve, refresh };
}

function Talk({ id, solveLabel }: { id: string; solveLabel: string }) {
  const { c, solve, refresh } = useConversation(id);
  if (c.isLoading) return <Skeleton className="h-40 w-full" />;
  if (c.isError) return <ErrorState error={c.error} onRetry={() => c.refetch()} />;
  const d = c.data!;
  const done = d.status === 'resolved' || d.status === 'closed';
  return (
    <div className="flex flex-col gap-4">
      <Thread realm="tenant" messages={d.messages} mine="customer" />
      {done && <p role="status" className="rounded-control bg-sunken px-3 py-2 text-[13px] text-ink-2">{d.canWrite ? 'This is marked as solved. Write below if it is not: that opens it again.' : `This is closed. For more help, start a new request and mention ${d.number}.`}</p>}
      {d.canWrite && <Composer realm="tenant" conversationId={id} label="Write a message" onSent={refresh} actions={!done && <Button loading={solve.isPending} onClick={() => solve.mutate()}>{solveLabel}</Button>} />}
    </div>
  );
}

export function HelpConversationPage() {
  const { id } = useParams();
  const { data: d } = useQuery({ queryKey: ['help', 'one', id], enabled: false, queryFn: () => Promise.reject(new Error('loaded by Talk')) }) as { data?: Conversation };
  return (
    <div className="mx-auto max-w-3xl">
      <Link to="/app/help" className="mb-2 inline-flex items-center gap-1 text-[13px] text-ink-3 hover:text-ink"><ArrowLeft className="size-3.5" aria-hidden /> Help & support</Link>
      <PageHeader title={d?.subject ?? 'Request'} meta={d && <><Badge tone={STATUS[d.status][1]}>{STATUS[d.status][0]}</Badge><span className="text-[13px] text-ink-3">{d.number} · {SUPPORT_CATEGORIES[d.category]} · {d.createdBy} · {dateTime(d.createdAt)}</span></>} />
      <Panel><Talk key={id} id={id!} solveLabel={d?.channel === 'chat' ? 'End chat' : 'It is solved'} /></Panel>
    </div>
  );
}

function Chat({ support, onClose, onTicket }: { support: Support; onClose: () => void; onTicket: () => void }) {
  const refresh = useRefresh();
  const running = useQuery({ queryKey: ['help', 'chat'], queryFn: () => tenantApi.get<{ items: Conversation[] }>('/support/conversations', { channel: 'chat', state: 'open', own: '1', limit: 1 }) });
  const [id, setId] = useState<string>();
  const [message, setMessage] = useState('');
  // Kept once found, so that ending the chat shows its end and not an empty box.
  const found = running.data?.items[0]?.id;
  useEffect(() => { if (found) setId((v) => v ?? found); }, [found]);
  const start = useMutation({
    mutationFn: () => postOnce<Conversation>('/support/conversations', { channel: 'chat', message }),
    onSuccess: async (c) => { setId(c.id); await refresh(); },
    onError: (e) => { const other = e instanceof ApiError ? e.details?.conversationId : undefined; if (typeof other === 'string') setId(other); else { toast.error(e); void refresh(); } },
  });
  const ticket = support.channels.includes('ticket');
  return (
    <Drawer open onClose={onClose} title="Chat with support" subtitle={support.openNow ? 'Somebody of the team answers here. You can close this and come back.' : 'Closed at the moment'} width={460}>
      {running.isLoading ? <Skeleton className="h-32 w-full" /> : id ? <Talk key={id} id={id} solveLabel="End chat" /> : support.openNow ? (
        <form className="flex flex-col gap-3" onSubmit={(e) => (e.preventDefault(), start.mutate())}>
          <Field label="How can we help?" hint="Never write a password here.">{(p) => <textarea id={p.id} aria-describedby={p['aria-describedby']} data-autofocus rows={5} maxLength={SUPPORT_LIMITS.message} value={message} onChange={(e) => setMessage(e.target.value)} className={textareaClass} />}</Field>
          <Button type="submit" variant="primary" className="self-end" loading={start.isPending} disabled={!message.trim()}>Start chat</Button>
        </form>
      ) : (
        <EmptyState icon={<MessageCircle className="size-5" />} title="Chat is closed now" body={`${support.opensAt ? `It opens ${at(support.opensAt, support.timezone, { ...DAY, ...TIME })} (${zone(support.timezone)}).` : ''}${ticket ? ' You can write a request now.' : ''}`} action={ticket && <Button variant="primary" onClick={onTicket}>Write a request</Button>} />
      )}
    </Drawer>
  );
}

// ---- calls -----------------------------------------------------------------------------

function Calls({ support }: { support: Support }) {
  const refresh = useRefresh();
  const [asked, setAsked] = useState<Call | null>(null);
  const calls = useQuery({ queryKey: ['help', 'calls'], queryFn: () => tenantApi.get<{ items: Call[] }>('/support/calls'), refetchInterval: 60_000 });
  const cancel = useMutation({ mutationFn: (id: string) => tenantApi.post(`/support/calls/${id}/cancel`), onSuccess: async () => { setAsked(null); await refresh(); toast.success('Call cancelled'); }, onError: (e) => toast.error(e) });
  const items = calls.data?.items ?? [];
  if (!items.length && !support.channels.includes('phone')) return null;
  return (
    <Panel title="Calls">
      {calls.isError ? <ErrorState error={calls.error} onRetry={() => calls.refetch()} /> : items.length === 0 ? <p className="text-[13px] text-ink-3">No calls booked.</p> : (
        <ul className="flex flex-col gap-3">
          {items.slice(0, 8).map((c) => (
            <li key={c.id} className="text-[13.5px]">
              <div className="flex items-start justify-between gap-2"><span className="font-medium">{at(c.startsAt, support.timezone, { ...DAY, ...TIME })}</span><Badge tone={CALL[c.status][1]}>{CALL[c.status][0]}</Badge></div>
              <p className="mt-0.5 text-[13px] break-words text-ink-2">{c.topic}{c.phone ? ` · ${c.phone}` : ''}{c.own ? '' : ` · ${c.askedBy}`}</p>
              {c.cancelReason && <p className="mt-0.5 text-[13px] text-ink-2">Support: {c.cancelReason}</p>}
              {(c.status === 'requested' || c.status === 'confirmed') && <Button size="sm" variant="ghost" className="-ml-3" onClick={() => setAsked(c)}>Cancel call</Button>}
            </li>
          ))}
        </ul>
      )}
      <Dialog open={Boolean(asked)} onClose={() => setAsked(null)} title="Cancel this call?" footer={<><Button onClick={() => setAsked(null)}>Keep it</Button><Button variant="danger" loading={cancel.isPending} onClick={() => asked && cancel.mutate(asked.id)}>Cancel call</Button></>}>
        {asked && `${at(asked.startsAt, support.timezone, { ...DAY, ...TIME })}: ${asked.topic}`}
      </Dialog>
    </Panel>
  );
}

function BookCall({ support, onClose }: { support: Support; onClose: () => void }) {
  const refresh = useRefresh();
  const slots = useQuery({ queryKey: ['help', 'slots'], queryFn: () => tenantApi.get<{ timezone: string; items: { startsAt: string }[] }>('/support/calls/slots'), staleTime: 0 });
  const [f, setF] = useState({ startsAt: '', phone: '', topic: '' });
  const [day, setDay] = useState('');
  const days = new Map<string, string[]>();
  for (const s of slots.data?.items ?? []) { const d = at(s.startsAt, support.timezone, DAY); days.set(d, [...(days.get(d) ?? []), s.startsAt]); }
  const shownDay = days.has(day) ? day : ([...days.keys()][0] ?? '');
  const times = days.get(shownDay) ?? [];
  const startsAt = times.includes(f.startsAt) ? f.startsAt : (times[0] ?? '');
  const book = useMutation({
    mutationFn: () => postOnce<Call>('/support/calls', { ...f, startsAt }),
    onSuccess: async () => { await refresh(); toast.success('Asked for. You see here when support confirms it.'); onClose(); },
    onError: (e) => { if (errorsOf(e)?.startsAt) void slots.refetch(); if (!errorsOf(e)) toast.error(e); },
  });
  const errors = errorsOf(book.error) ?? {};
  return (
    <Drawer open onClose={onClose} title="Book a call" subtitle={`We call you. A call takes up to ${support.slotMinutes} minutes.`}
      footer={<><Button onClick={onClose}>Close</Button><Button type="submit" form="help-call" variant="primary" loading={book.isPending} disabled={!startsAt || !f.phone.trim() || f.topic.trim().length < 3}>Ask for this time</Button></>}>
      {slots.isLoading ? <Skeleton className="h-40 w-full" /> : slots.isError ? <ErrorState error={slots.error} onRetry={() => slots.refetch()} /> : !times.length ? <EmptyState icon={<CalendarClock className="size-5" />} title="No free times at the moment" body="Look again later, or write a request." /> : (
        <form id="help-call" className="flex flex-col gap-4" onSubmit={(e) => (e.preventDefault(), book.mutate())}>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Day">{(p) => <Select {...p} data-autofocus value={shownDay} onChange={(e) => setDay(e.target.value)}>{[...days.keys()].map((d) => <option key={d}>{d}</option>)}</Select>}</Field>
            <Field label={`Time (${zone(support.timezone)})`} error={errors.startsAt}>{(p) => <Select {...p} value={startsAt} onChange={(e) => setF({ ...f, startsAt: e.target.value })}>{times.map((t) => <option key={t} value={t}>{at(t, support.timezone, TIME)}</option>)}</Select>}</Field>
          </div>
          <Field label="Phone number" error={errors.phone}>{(p) => <Input {...p} type="tel" autoComplete="tel" value={f.phone} maxLength={20} onChange={(e) => setF({ ...f, phone: e.target.value })} />}</Field>
          <Field label="What is it about" error={errors.topic}>{(p) => <Input {...p} value={f.topic} maxLength={SUPPORT_LIMITS.topic} onChange={(e) => setF({ ...f, topic: e.target.value })} />}</Field>
        </form>
      )}
    </Drawer>
  );
}
