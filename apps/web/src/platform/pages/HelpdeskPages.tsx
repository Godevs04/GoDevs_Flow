import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Headset, Inbox, Phone } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { SUPPORT_CATEGORIES, SUPPORT_LIMITS, SUPPORT_PRIORITIES, SUPPORT_STATUSES, type SupportCategory, type SupportPriority, type SupportStatus } from '@godevsflow/shared/support';
import { ApiError, platformApi, postOnce } from '../../lib/api';
import { dateTime } from '../../lib/format';
import { usePlatform } from '../../lib/session';
import { Composer, pollEvery, textareaClass, Thread, type SupportMessage } from '../../support/thread';
import {
  Badge, Button, Checkbox, Drawer, EmptyState, ErrorState, Field, Input, Meta, PageHeader, Pager, Panel, SearchInput, Select, Skeleton, Table, TableSkeleton, Td, Th, toast, Tr, useDebounced, type Tone,
} from '../../ui';

export interface HelpdeskSettings {
  emailEnabled: boolean; ticketsEnabled: boolean; chatEnabled: boolean; phoneEnabled: boolean; supportEmail: string | null; timezone: string; hours: Record<string, { from: string; to: string }>;
  holidays: { date: string; name?: string }[]; slotMinutes: number; slotCapacity: number; bookAheadDays: number; noticeMinutes: number; targets: Partial<Record<SupportPriority, number>>; mailConfigured: boolean; available: string[]; openNow: boolean;
}
interface Person { id: string; name: string }
interface Customer extends Person { email: string; status: string }
interface Entry { id: string; kind: 'note' | 'status' | 'priority' | 'category' | 'assignee' | 'time'; body: string | null; from: string | null; to: string | null; at: string; staff: { name: string } | null }
interface Row {
  id: string; number: string; channel: 'ticket' | 'chat'; subject: string; category: SupportCategory; urgency: SupportPriority; priority: SupportPriority | null; status: SupportStatus; assigneeId: string | null; assignee: Person | null;
  organization: Person; createdBy: Customer; createdAt: string; lastMessageAt: string; waitingSince: string | null; firstAnsweredAt: string | null; resolvedAt: string | null; unread: boolean; late: boolean;
}
type Detail = Row & { messages: SupportMessage[]; internal: Entry[] };
interface CallRow { id: string; phone: string | null; topic: string; startsAt: string; endsAt: string; status: 'requested' | 'confirmed' | 'completed' | 'cancelled'; cancelledBy: 'user' | 'platform' | 'system' | null; cancelReason: string | null; organization: Person; user: Customer; assigneeId: string | null; assignee: Person | null; internal?: Entry[] }
interface Enquiry { id: string; reference: string; kind: 'enterprise' | 'general'; name: string; business: string | null; email: string; phone: string | null; message: string; status: 'new' | 'contacted' | 'closed'; assigneeId: string | null; assignee: Person | null; createdAt: string; notes?: { id: string; body: string; at: string; staff: { name: string } | null }[] }

export const STATUS_TONE: Record<SupportStatus, Tone> = { open: 'info', waiting_support: 'warning', waiting_customer: 'neutral', resolved: 'positive', closed: 'neutral' };
const PRIORITY_TONE: Record<SupportPriority, Tone> = { low: 'neutral', normal: 'neutral', high: 'warning', urgent: 'danger' };
const CALL_STATUS = { requested: 'Asked for', confirmed: 'Confirmed', completed: 'Completed', cancelled: 'Cancelled' } as const;
const CALL_TONE: Record<CallRow['status'], Tone> = { requested: 'warning', confirmed: 'info', completed: 'positive', cancelled: 'neutral' };
const ENQUIRY_STATUS = { new: 'New', contacted: 'Contacted', closed: 'Closed' } as const;
const ENQUIRY_TONE: Record<Enquiry['status'], Tone> = { new: 'warning', contacted: 'info', closed: 'neutral' };
const ENQUIRY_KIND = { enterprise: 'Enterprise', general: 'General' } as const;

/** Read-only staff see everything here and cannot answer; the server refuses it as well. */
const useMayAnswer = () => usePlatform((s) => s.user?.role !== 'support');
export const useHelpdeskSettings = () => useQuery({ queryKey: ['p', 'helpdesk', 'settings'], queryFn: () => platformApi.get<HelpdeskSettings>('/helpdesk/settings') });
const useStaff = () => useQuery({ queryKey: ['p', 'helpdesk', 'staff'], queryFn: () => platformApi.get<{ items: Person[] }>('/helpdesk/staff'), staleTime: 300_000 });
function useRefresh() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ['p', 'helpdesk'] });
}
const slotTime = (v: string, timeZone: string) => new Intl.DateTimeFormat('en-IN', { timeZone, weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(v));
const options = (o: Record<string, string>) => Object.entries(o).map(([k, v]) => <option key={k} value={k}>{v}</option>);
export function waited(since: string, now = Date.now()) {
  const m = Math.max(0, Math.floor((now - new Date(since).getTime()) / 60_000));
  return m < 60 ? `${m} min` : m < 2880 ? `${Math.floor(m / 60)} h` : `${Math.floor(m / 1440)} days`;
}

const SECTIONS = [['/platform-admin/helpdesk', 'Inbox'], ['/platform-admin/helpdesk/calls', 'Calls'], ['/platform-admin/helpdesk/enquiries', 'Enquiries'], ['/platform-admin/helpdesk/report', 'Report'], ['/platform-admin/helpdesk/settings', 'Settings']] as const;
export function HelpdeskHeader({ description, actions }: { description: string; actions?: ReactNode }) {
  const s = useHelpdeskSettings().data;
  return (
    <>
      <PageHeader title="Customer support" description={description} actions={actions} />
      <nav aria-label="Customer support" className="mb-4 flex gap-1 overflow-x-auto border-b border-line">
        {SECTIONS.map(([to, label]) => <NavLink key={to} to={to} end className={({ isActive }) => `flex h-10 shrink-0 items-center border-b-2 px-3 text-[13.5px] font-medium ${isActive ? 'border-brand text-brand-strong' : 'border-transparent text-ink-2 hover:text-ink'}`}>{label}</NavLink>)}
      </nav>
      {s && !s.mailConfigured && <Notice>This server cannot send mail yet. Customers see answers in the app, but get no mail about them, and the team gets no mail about new requests and enquiries: look here regularly.</Notice>}
      {s?.mailConfigured && !s.supportEmail && <Notice>No support mailbox is entered under Settings, so the team gets no mail about new requests and enquiries: look here regularly.</Notice>}
      {s && s.available.length === 0 && <Notice>All support channels are switched off, so customers cannot ask for help in the app.</Notice>}
    </>
  );
}
export const Notice = ({ children }: { children: ReactNode }) => <p role="status" className="mb-4 rounded-control bg-warning-soft px-3 py-2 text-[13px] text-warning">{children}</p>;

function AssigneeFilter({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const staff = useStaff();
  return <Select aria-label="Assigned to" className="w-auto" value={value} onChange={(e) => onChange(e.target.value)}><option value="">Anyone</option><option value="me">Mine</option><option value="none">Unassigned</option>{staff.data?.items.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>;
}
function AssigneeSelect({ value, disabled, onChange }: { value: string | null; disabled?: boolean; onChange: (v: string | null) => void }) {
  const staff = useStaff();
  return <Field label="Assigned to">{(p) => <Select id={p.id} disabled={disabled} value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}><option value="">Nobody</option>{staff.data?.items.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>}</Field>;
}

// ---- inbox -----------------------------------------------------------------------------

export function HelpdeskInboxPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  // In the address, so that Back from a conversation returns to the same list.
  const f = { status: 'unfinished', sort: 'waiting', channel: '', priority: '', assignee: '', category: '', page: '1', ...Object.fromEntries(params) } as Record<'status' | 'sort' | 'channel' | 'priority' | 'assignee' | 'category' | 'page' | 'q', string>;
  const set = (patch: Record<string, string>) => setParams({ ...Object.fromEntries(params), page: '1', ...patch }, { replace: true });
  const [q, setQ] = useState(f.q ?? '');
  const search = useDebounced(q);
  useEffect(() => { if (search !== (params.get('q') ?? '')) set({ q: search }); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [search]);
  const query = { ...f, status: f.status === 'all' ? '' : f.status, limit: 25 };
  const list = useQuery({ queryKey: ['p', 'helpdesk', 'inbox', query], queryFn: () => platformApi.get<{ items: Row[]; total: number }>('/helpdesk/conversations', query), placeholderData: keepPreviousData, refetchInterval: 15_000 });
  return (
    <div>
      <HelpdeskHeader description="Requests and chats of all customers." />
      <Panel flush>
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          <SearchInput value={q} onChange={setQ} placeholder="Number, subject, business or person" />
          <Select aria-label="Status" className="w-auto" value={f.status} onChange={(e) => set({ status: e.target.value })}><option value="unfinished">Not finished</option><option value="all">All</option>{options(SUPPORT_STATUSES)}</Select>
          <Select aria-label="Channel" className="w-auto" value={f.channel} onChange={(e) => set({ channel: e.target.value })}><option value="">Requests and chats</option><option value="ticket">Requests</option><option value="chat">Chats</option></Select>
          <Select aria-label="Priority" className="w-auto" value={f.priority} onChange={(e) => set({ priority: e.target.value })}><option value="">Any priority</option>{options(SUPPORT_PRIORITIES)}<option value="none">Not set</option></Select>
          <Select aria-label="Category" className="w-auto" value={f.category} onChange={(e) => set({ category: e.target.value })}><option value="">All categories</option>{options(SUPPORT_CATEGORIES)}</Select>
          <AssigneeFilter value={f.assignee} onChange={(assignee) => set({ assignee })} />
          <Select aria-label="Order" className="w-auto" value={f.sort} onChange={(e) => set({ sort: e.target.value })}><option value="waiting">Waiting longest</option><option value="newest">Newest message</option></Select>
        </div>
        {list.isLoading ? <TableSkeleton cols={6} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : list.data!.items.length === 0 ? <EmptyState icon={<Inbox className="size-5" />} title="Nothing here" body="No request matches these filters." /> : (
          <Table>
            <thead><tr><Th>Request</Th><Th>Customer</Th><Th>Status</Th><Th>Priority</Th><Th>Assigned to</Th><Th>Waiting</Th></tr></thead>
            <tbody>
              {list.data!.items.map((c) => (
                <Tr key={c.id} onClick={() => navigate(`/platform-admin/helpdesk/${c.id}`)}>
                  <Td className="max-w-[360px]"><Link to={`/platform-admin/helpdesk/${c.id}`} onClick={(e) => e.stopPropagation()} className={c.unread ? 'block truncate font-semibold hover:underline' : 'block truncate font-medium hover:underline'}>{c.subject}</Link><span className="block text-[12px] text-ink-3">{c.number} · {c.channel === 'chat' ? 'Chat' : SUPPORT_CATEGORIES[c.category]}{c.unread ? ' · new message' : ''}</span></Td>
                  <Td>{c.organization.name}<span className="block text-[12px] text-ink-3">{c.createdBy.name}</span></Td>
                  <Td><Badge tone={STATUS_TONE[c.status]}>{SUPPORT_STATUSES[c.status]}</Badge></Td>
                  <Td>{c.priority ? <Badge tone={PRIORITY_TONE[c.priority]}>{SUPPORT_PRIORITIES[c.priority]}</Badge> : <span className="text-[12.5px] text-ink-3">Not set</span>}</Td>
                  <Td className="text-ink-2">{c.assignee?.name ?? '—'}</Td>
                  <Td className="whitespace-nowrap tabular">{c.waitingSince ? waited(c.waitingSince) : '—'}{c.late && <Badge tone="danger" className="ml-2">Over target</Badge>}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
        <Pager page={Number(f.page)} total={list.data?.total ?? 0} limit={25} onPage={(p) => set({ page: String(p) })} />
      </Panel>
    </div>
  );
}

const MAIL = { sent: 'Sent. The customer gets a mail about it.', not_needed: 'Sent.', not_configured: 'Sent. No mail went out: this server cannot send mail yet.', no_address: 'Sent, but the person who asked is no longer a user of this business.' } as const;

export function HelpdeskConversationPage() {
  const { id } = useParams();
  const refresh = useRefresh();
  const may = useMayAnswer();
  const [resolve, setResolve] = useState(false);
  const c = useQuery({ queryKey: ['p', 'helpdesk', 'one', id], queryFn: () => platformApi.get<Detail>(`/helpdesk/conversations/${id}`), refetchInterval: (q) => pollEvery(q.state.data) });
  const change = useMutation({ mutationFn: (body: Partial<Pick<Row, 'status' | 'priority' | 'category' | 'assigneeId'>>) => platformApi.patch(`/helpdesk/conversations/${id}`, body), onSuccess: refresh, onError: (e) => toast.error(e) });
  const unread = c.data?.unread;
  useEffect(() => {
    if (may && unread && document.visibilityState === 'visible') void platformApi.post(`/helpdesk/conversations/${id}/read`).then(refresh, () => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, may, unread, c.dataUpdatedAt]);
  const back = <Link to="/platform-admin/helpdesk" className="mb-2 inline-flex items-center gap-1 text-[13px] text-ink-3 hover:text-ink"><ArrowLeft className="size-3.5" aria-hidden /> Inbox</Link>;
  if (c.isLoading) return <div>{back}<Skeleton className="h-60 w-full" /></div>;
  if (c.isError) return <div>{back}<Panel><ErrorState error={c.error} onRetry={() => c.refetch()} /></Panel></div>;
  const d = c.data!;
  return (
    <div>
      {back}
      <PageHeader title={d.subject} meta={<><Badge tone={STATUS_TONE[d.status]}>{SUPPORT_STATUSES[d.status]}</Badge>{d.late && <Badge tone="danger">Over target</Badge>}<span className="text-[13px] text-ink-3">{d.number} · {d.channel === 'chat' ? 'Chat' : 'Request'} · {dateTime(d.createdAt)}</span></>} />
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Panel title="Conversation">
          <Thread realm="platform" messages={d.messages} mine="support" />
          <div className="mt-4 border-t border-line pt-4">
            {!may ? <p className="text-[13px] text-ink-3">Your role can read this and cannot answer.</p> : d.status === 'closed' ? <p className="text-[13px] text-ink-3">This is closed. Set the status to “Waiting for support” to open it again.</p> : (
              <Composer realm="platform" conversationId={id!} label="Answer to the customer" extra={{ status: resolve ? 'resolved' : 'waiting_customer' }} onSent={(m) => { setResolve(false); toast.success(MAIL[(m.mail ?? 'not_needed') as keyof typeof MAIL]); return refresh(); }}
                actions={<Checkbox label="Mark as resolved" checked={resolve} onChange={(e) => setResolve(e.target.checked)} />} />
            )}
          </div>
        </Panel>
        <div className="flex flex-col gap-4">
          <Panel title="Handling">
            <div className="flex flex-col gap-3">
              <Field label="Status">{(p) => <Select id={p.id} disabled={!may || change.isPending} value={d.status} onChange={(e) => change.mutate({ status: e.target.value as SupportStatus })}>{Object.entries(SUPPORT_STATUSES).filter(([k]) => k !== 'open' || d.status === 'open').map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>}</Field>
              <Field label="Priority" hint={`The customer says: ${SUPPORT_PRIORITIES[d.urgency].toLowerCase()}. They do not see what you set.`}>{(p) => <Select id={p.id} aria-describedby={p['aria-describedby']} disabled={!may || change.isPending} value={d.priority ?? ''} onChange={(e) => change.mutate({ priority: (e.target.value || null) as SupportPriority | null })}><option value="">Not set</option>{options(SUPPORT_PRIORITIES)}</Select>}</Field>
              <Field label="Category">{(p) => <Select id={p.id} disabled={!may || change.isPending} value={d.category} onChange={(e) => change.mutate({ category: e.target.value as SupportCategory })}>{options(SUPPORT_CATEGORIES)}</Select>}</Field>
              <AssigneeSelect value={d.assigneeId} disabled={!may || change.isPending} onChange={(assigneeId) => change.mutate({ assigneeId })} />
            </div>
          </Panel>
          <Panel title="Customer">
            <Meta items={[['Business', <Link key="o" to={`/platform-admin/tenants/${d.organization.id}`} className="font-medium text-brand hover:underline">{d.organization.name}</Link>], ['Person', d.createdBy.name], ['Email', <span key="e" className="break-all">{d.createdBy.email}</span>]]} />
          </Panel>
          <Internal path={`/helpdesk/conversations/${id}/notes`} entries={d.internal} may={may} />
        </div>
      </div>
    </div>
  );
}

const WORD: Record<string, string> = { ...SUPPORT_CATEGORIES, ...SUPPORT_PRIORITIES, ...SUPPORT_STATUSES, ...CALL_STATUS };
const KIND = { note: 'Note', status: 'Status', priority: 'Priority', category: 'Category', assignee: 'Assigned to', time: 'Time' } as const;

/** Notes and history: never sent to the customer. */
function Internal({ path, entries, may, timezone }: { path: string; entries: Entry[]; may: boolean; timezone?: string }) {
  const refresh = useRefresh();
  const [body, setBody] = useState('');
  const add = useMutation({ mutationFn: () => postOnce(path, { body }, 'platform'), onSuccess: () => { setBody(''); return refresh(); }, onError: (e) => toast.error(e) });
  const value = (e: Entry, v: string | null) => (v === null ? 'none' : e.kind === 'time' ? (timezone ? slotTime(v, timezone) : dateTime(v)) : e.kind === 'assignee' ? v : (WORD[v] ?? v));
  return (
    <Panel title="Internal notes and history">
      {may && (
        <form className="mb-4 flex flex-col gap-2" onSubmit={(e) => (e.preventDefault(), add.mutate())}>
          <textarea aria-label="Internal note" placeholder="Note for the team. The customer never sees it." rows={3} maxLength={SUPPORT_LIMITS.message} value={body} onChange={(e) => setBody(e.target.value)} className={textareaClass} />
          <Button type="submit" size="sm" className="self-end" loading={add.isPending} disabled={!body.trim()}>Add note</Button>
        </form>
      )}
      {entries.length === 0 ? <p className="text-[13px] text-ink-3">Nothing yet.</p> : (
        <ol className="flex flex-col gap-3">
          {[...entries].reverse().map((e) => (
            <li key={e.id} className="text-[13px]">
              <p className="text-[12px] text-ink-3">{e.staff?.name ?? 'Customer'} · {dateTime(e.at)}</p>
              {e.kind === 'note' ? <p className="mt-0.5 rounded-control bg-warning-soft px-2.5 py-1.5 break-words whitespace-pre-wrap">{e.body}</p> : <p className="mt-0.5 text-ink-2">{KIND[e.kind]}: {value(e, e.from)} → {value(e, e.to)}</p>}
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}

// ---- calls -----------------------------------------------------------------------------

export function HelpdeskCallsPage() {
  const [status, setStatus] = useState('planned');
  const [assignee, setAssignee] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const tz = useHelpdeskSettings().data?.timezone ?? 'Asia/Kolkata';
  const query = { status, assignee, page, limit: 25 };
  const list = useQuery({ queryKey: ['p', 'helpdesk', 'calls', query], queryFn: () => platformApi.get<{ items: CallRow[]; total: number }>('/helpdesk/calls', query), placeholderData: keepPreviousData, refetchInterval: 60_000 });
  return (
    <div>
      <HelpdeskHeader description={`Calls that customers asked for. Times are ${tz.replace('_', ' ')}.`} />
      <Panel flush>
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          <Select aria-label="Status" className="w-auto" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="planned">Planned</option><option value="">All</option>{options(CALL_STATUS)}</Select>
          <AssigneeFilter value={assignee} onChange={(v) => { setAssignee(v); setPage(1); }} />
        </div>
        {list.isLoading ? <TableSkeleton cols={5} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : list.data!.items.length === 0 ? <EmptyState icon={<Phone className="size-5" />} title="No calls here" /> : (
          <Table>
            <thead><tr><Th>Time</Th><Th>Customer</Th><Th>Topic</Th><Th>Assigned to</Th><Th>Status</Th></tr></thead>
            <tbody>
              {list.data!.items.map((c) => (
                <Tr key={c.id} onClick={() => setOpen(c.id)}>
                  <Td className="whitespace-nowrap"><button type="button" onClick={(e) => { e.stopPropagation(); setOpen(c.id); }} className="font-medium hover:underline">{slotTime(c.startsAt, tz)}</button></Td>
                  <Td>{c.organization.name}<span className="block text-[12px] text-ink-3">{c.user.name}</span></Td>
                  <Td className="max-w-[320px] truncate text-ink-2">{c.topic}</Td>
                  <Td className="text-ink-2">{c.assignee?.name ?? '—'}</Td>
                  <Td><Badge tone={CALL_TONE[c.status]}>{CALL_STATUS[c.status]}</Badge></Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
        <Pager page={page} total={list.data?.total ?? 0} limit={25} onPage={setPage} />
      </Panel>
      {open && <CallDrawer id={open} timezone={tz} onClose={() => setOpen(null)} />}
    </div>
  );
}

function CallDrawer({ id, timezone, onClose }: { id: string; timezone: string; onClose: () => void }) {
  const refresh = useRefresh();
  const may = useMayAnswer();
  const [mode, setMode] = useState<'move' | 'cancel' | null>(null);
  const [to, setTo] = useState('');
  const [reason, setReason] = useState('');
  const call = useQuery({ queryKey: ['p', 'helpdesk', 'call', id], queryFn: () => platformApi.get<CallRow>(`/helpdesk/calls/${id}`) });
  const slots = useQuery({ queryKey: ['p', 'helpdesk', 'slots', id], enabled: mode === 'move', staleTime: 0, queryFn: () => platformApi.get<{ items: { startsAt: string }[] }>(`/helpdesk/calls/${id}/slots`) });
  const change = useMutation({
    mutationFn: (body: object) => platformApi.patch<CallRow & { mail: boolean }>(`/helpdesk/calls/${id}`, body),
    onSuccess: async (r, body) => { setMode(null); await refresh(); toast.success('assigneeId' in body || r.status === 'completed' ? 'Saved' : r.mail ? 'Saved. The customer gets a mail about it.' : 'Saved. The customer sees it in the app; no mail went out.'); },
    onError: (e) => { toast.error(e); if (mode === 'move') void slots.refetch(); },
  });
  const c = call.data;
  const planned = c?.status === 'requested' || c?.status === 'confirmed';
  return (
    <Drawer open onClose={onClose} title={c ? slotTime(c.startsAt, timezone) : 'Call'} subtitle={c?.topic} width={480}>
      {call.isLoading ? <Skeleton className="h-40 w-full" /> : call.isError ? <ErrorState error={call.error} onRetry={() => call.refetch()} /> : (
        <div className="flex flex-col gap-4">
          <Meta items={[['Status', <Badge key="s" tone={CALL_TONE[c!.status]}>{CALL_STATUS[c!.status]}</Badge>], ['Phone', c!.phone ? <a key="p" href={`tel:${c!.phone.replace(/[^\d+]/g, '')}`} className="font-medium text-brand hover:underline">{c!.phone}</a> : 'Removed'], ['Business', <Link key="o" to={`/platform-admin/tenants/${c!.organization.id}`} className="font-medium text-brand hover:underline">{c!.organization.name}</Link>], ['Person', c!.user.name], ...(c!.status === 'cancelled' ? [['Cancelled by', c!.cancelledBy === 'user' ? 'The customer' : c!.cancelledBy === 'platform' ? 'The team' : 'The system'] as [string, ReactNode], ['Reason', c!.cancelReason ?? '—'] as [string, ReactNode]] : [])]} />
          {may && planned && (
            <div className="flex flex-wrap gap-2">
              {c!.status === 'requested' && <Button variant="primary" loading={change.isPending} onClick={() => change.mutate({ status: 'confirmed' })}>Confirm</Button>}
              <Button disabled={change.isPending} onClick={() => change.mutate({ status: 'completed' })}>Call is done</Button>
              <Button aria-expanded={mode === 'move'} onClick={() => setMode(mode === 'move' ? null : 'move')}>Move</Button>
              <Button aria-expanded={mode === 'cancel'} onClick={() => setMode(mode === 'cancel' ? null : 'cancel')}>Cancel call</Button>
            </div>
          )}
          {mode === 'move' && (slots.isLoading ? <Skeleton className="h-10 w-full" /> : slots.isError ? <ErrorState error={slots.error} /> : !slots.data!.items.length ? <p className="text-[13px] text-ink-3">No free time.</p> : (
            <form className="flex flex-col gap-2" onSubmit={(e) => (e.preventDefault(), change.mutate({ startsAt: to || slots.data!.items[0]!.startsAt }))}>
              <Field label="New time" hint="This also confirms the call.">{(p) => <Select {...p} value={to} onChange={(e) => setTo(e.target.value)}>{slots.data!.items.map((s, i) => <option key={s.startsAt} value={i ? s.startsAt : ''}>{slotTime(s.startsAt, timezone)}</option>)}</Select>}</Field>
              <Button type="submit" variant="primary" className="self-end" loading={change.isPending}>Move call</Button>
            </form>
          ))}
          {mode === 'cancel' && (
            <form className="flex flex-col gap-2" onSubmit={(e) => (e.preventDefault(), change.mutate({ status: 'cancelled', reason }))}>
              <Field label="Reason" hint="The customer reads this in the app.">{(p) => <Input {...p} value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />}</Field>
              <Button type="submit" variant="danger" className="self-end" loading={change.isPending} disabled={reason.trim().length < 3}>Cancel call</Button>
            </form>
          )}
          <AssigneeSelect value={c!.assigneeId} disabled={!may || change.isPending} onChange={(assigneeId) => change.mutate({ assigneeId })} />
          <Internal path={`/helpdesk/calls/${id}/notes`} entries={c!.internal ?? []} may={may} timezone={timezone} />
        </div>
      )}
    </Drawer>
  );
}

// ---- enquiries -------------------------------------------------------------------------

export function HelpdeskEnquiriesPage() {
  const [params, setParams] = useSearchParams();
  const [f, setF] = useState({ status: '', kind: '', assignee: '', page: 1 });
  const [q, setQ] = useState('');
  const search = useDebounced(q);
  useEffect(() => setF((v) => ({ ...v, page: 1 })), [search]);
  const query = { ...f, q: search, limit: 25 };
  const list = useQuery({ queryKey: ['p', 'helpdesk', 'enquiries', query], queryFn: () => platformApi.get<{ items: Enquiry[]; total: number }>('/helpdesk/enquiries', query), placeholderData: keepPreviousData, refetchInterval: 60_000 });
  const open = params.get('open');
  return (
    <div>
      <HelpdeskHeader description="Messages from the form on the website, from people who are not signed in." />
      <Panel flush>
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          <SearchInput value={q} onChange={setQ} placeholder="Reference, name, business or email" />
          <Select aria-label="Status" className="w-auto" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value, page: 1 })}><option value="">Any status</option>{options(ENQUIRY_STATUS)}</Select>
          <Select aria-label="Kind" className="w-auto" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value, page: 1 })}><option value="">All kinds</option>{options(ENQUIRY_KIND)}</Select>
          <AssigneeFilter value={f.assignee} onChange={(assignee) => setF({ ...f, assignee, page: 1 })} />
        </div>
        {list.isLoading ? <TableSkeleton cols={5} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : list.data!.items.length === 0 ? <EmptyState icon={<Headset className="size-5" />} title="No enquiries here" /> : (
          <Table>
            <thead><tr><Th>From</Th><Th>Kind</Th><Th>Message</Th><Th>Assigned to</Th><Th>Status</Th><Th>Sent</Th></tr></thead>
            <tbody>
              {list.data!.items.map((e) => (
                <Tr key={e.id} onClick={() => setParams({ open: e.id })}>
                  <Td><button type="button" onClick={(ev) => { ev.stopPropagation(); setParams({ open: e.id }); }} className="text-left font-medium hover:underline">{e.name}</button><span className="block text-[12px] text-ink-3">{e.business ?? e.reference}</span></Td>
                  <Td>{ENQUIRY_KIND[e.kind]}</Td>
                  <Td className="max-w-[320px] truncate text-ink-2">{e.message}</Td>
                  <Td className="text-ink-2">{e.assignee?.name ?? '—'}</Td>
                  <Td><Badge tone={ENQUIRY_TONE[e.status]}>{ENQUIRY_STATUS[e.status]}</Badge></Td>
                  <Td className="whitespace-nowrap tabular">{dateTime(e.createdAt)}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
        <Pager page={f.page} total={list.data?.total ?? 0} limit={25} onPage={(page) => setF({ ...f, page })} />
      </Panel>
      {open && <EnquiryDrawer key={open} id={open} onClose={() => setParams({})} />}
    </div>
  );
}

function EnquiryDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const refresh = useRefresh();
  const may = useMayAnswer();
  const [note, setNote] = useState('');
  const e = useQuery({ queryKey: ['p', 'helpdesk', 'enquiry', id], queryFn: () => platformApi.get<Enquiry>(`/helpdesk/enquiries/${id}`), retry: (n, err) => n < 2 && !(err instanceof ApiError) });
  const change = useMutation({ mutationFn: (body: object) => platformApi.patch(`/helpdesk/enquiries/${id}`, body), onSuccess: refresh, onError: (err) => toast.error(err) });
  const add = useMutation({ mutationFn: () => platformApi.post(`/helpdesk/enquiries/${id}/notes`, { body: note }), onSuccess: () => { setNote(''); return refresh(); }, onError: (err) => toast.error(err) });
  const d = e.data;
  return (
    <Drawer open onClose={onClose} title={d?.name ?? 'Enquiry'} subtitle={d && `${d.reference} · ${ENQUIRY_KIND[d.kind]} · ${dateTime(d.createdAt)}`} width={480}>
      {e.isLoading ? <Skeleton className="h-40 w-full" /> : e.isError ? <ErrorState error={e.error} onRetry={() => e.refetch()} /> : (
        <div className="flex flex-col gap-4">
          <Meta items={[['Business', d!.business ?? '—'], ['Email', <a key="m" href={`mailto:${d!.email}`} className="font-medium break-all text-brand hover:underline">{d!.email}</a>], ['Phone', d!.phone ? <a key="p" href={`tel:${d!.phone.replace(/[^\d+]/g, '')}`} className="font-medium text-brand hover:underline">{d!.phone}</a> : '—']]} />
          <p className="rounded-panel border border-line bg-sunken px-3.5 py-2.5 text-[14px] break-words whitespace-pre-wrap">{d!.message}</p>
          <p className="text-[12.5px] text-ink-3">Nobody has checked that this person is who they say. Answer by mail or phone, then set the status.</p>
          <Field label="Status">{(p) => <Select id={p.id} disabled={!may || change.isPending} value={d!.status} onChange={(ev) => change.mutate({ status: ev.target.value })}>{options(ENQUIRY_STATUS)}</Select>}</Field>
          <AssigneeSelect value={d!.assigneeId} disabled={!may || change.isPending} onChange={(assigneeId) => change.mutate({ assigneeId })} />
          <div>
            <h3 className="mb-2 text-[13px] font-semibold">Notes</h3>
            <ul className="mb-3 flex flex-col gap-2">{d!.notes?.map((n) => <li key={n.id} className="text-[13px]"><p className="text-[12px] text-ink-3">{n.staff?.name ?? '—'} · {dateTime(n.at)}</p><p className="break-words whitespace-pre-wrap">{n.body}</p></li>)}</ul>
            {may && (
              <form className="flex flex-col gap-2" onSubmit={(ev) => (ev.preventDefault(), add.mutate())}>
                <textarea aria-label="Note" placeholder="What was agreed" rows={3} maxLength={SUPPORT_LIMITS.message} value={note} onChange={(ev) => setNote(ev.target.value)} className={textareaClass} />
                <Button type="submit" size="sm" className="self-end" loading={add.isPending} disabled={!note.trim()}>Add note</Button>
              </form>
            )}
          </div>
        </div>
      )}
    </Drawer>
  );
}
