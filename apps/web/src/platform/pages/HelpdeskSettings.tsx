import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, X } from 'lucide-react';
import { useState } from 'react';
import { SUPPORT_CATEGORIES, SUPPORT_PRIORITIES, SUPPORT_STATUSES, WEEKDAYS, type SupportCategory, type SupportPriority, type SupportStatus } from '@godevsflow/shared/support';
import { ApiError, platformApi } from '../../lib/api';
import { usePlatform } from '../../lib/session';
import { BarChart, Button, Checkbox, EmptyState, ErrorState, Field, Input, Panel, Select, Skeleton, StatTile, Table, Td, Th, toast } from '../../ui';
import { HelpdeskHeader, Notice, useHelpdeskSettings, type HelpdeskSettings } from './HelpdeskPages';

const PRIORITIES = Object.keys(SUPPORT_PRIORITIES) as SupportPriority[];

export function HelpdeskSettingsPage() {
  const s = useHelpdeskSettings();
  return (
    <div>
      <HelpdeskHeader description="What customers are offered, and when. A channel that is off is not shown anywhere." />
      {s.isLoading ? <Skeleton className="h-80 w-full" /> : s.isError ? <Panel><ErrorState error={s.error} onRetry={() => s.refetch()} /></Panel> : <SettingsForm initial={s.data!} />}
    </div>
  );
}

function SettingsForm({ initial }: { initial: HelpdeskSettings }) {
  const qc = useQueryClient();
  const may = usePlatform((s) => s.user?.role === 'super_admin');
  const [f, setF] = useState(initial);
  const save = useMutation({
    mutationFn: () => {
      const { emailEnabled, ticketsEnabled, chatEnabled, phoneEnabled, supportEmail, timezone, hours, holidays, slotMinutes, slotCapacity, bookAheadDays, noticeMinutes, targets } = f;
      return platformApi.put<HelpdeskSettings>('/helpdesk/settings', { emailEnabled, ticketsEnabled, chatEnabled, phoneEnabled, supportEmail: supportEmail?.trim() ?? '', timezone, hours, holidays: holidays.filter((h) => h.date).map((h) => ({ date: h.date, name: h.name?.trim() || undefined })), slotMinutes, slotCapacity, bookAheadDays, noticeMinutes, targets });
    },
    onSuccess: (r) => { setF(r); qc.setQueryData(['p', 'helpdesk', 'settings'], r); toast.success('Saved'); },
    onError: (e) => toast.error(e),
  });
  const errors = (save.error instanceof ApiError && save.error.details?.fields) || {};
  // The server names a list entry by its place, e.g. "hours.1" or "holidays.0.date".
  const errorOf = (key: string) => Object.entries(errors).find(([k]) => k === key || k.startsWith(`${key}.`))?.[1];
  const channel = (key: 'emailEnabled' | 'ticketsEnabled' | 'chatEnabled' | 'phoneEnabled', label: string, description: string, blocked = false) => (
    <div>
      <Checkbox label={label} description={description} checked={f[key]} disabled={!may || (blocked && !f[key])} onChange={(e) => setF({ ...f, [key]: e.target.checked })} />
      {errorOf(key) && <p role="alert" className="mt-1 pl-6 text-[12.5px] text-danger">{errorOf(key)}</p>}
    </div>
  );
  const number = (key: 'slotMinutes' | 'slotCapacity' | 'bookAheadDays' | 'noticeMinutes', label: string, min: number, max: number) => (
    <Field label={label} error={errorOf(key)}>{(p) => <Input {...p} type="number" min={min} max={max} required disabled={!may} value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.valueAsNumber || 0 })} />}</Field>
  );
  return (
    <form onSubmit={(e) => (e.preventDefault(), save.mutate())} className="grid grid-cols-1 gap-4 xl:grid-cols-2">
      {!may && <div className="xl:col-span-2"><Notice>Only a super admin can change these settings.</Notice></div>}
      <Panel title="Channels">
        <div className="flex flex-col gap-4">
          {channel('ticketsEnabled', 'Requests', 'Customers write in the app at any time. Somebody has to read the inbox.')}
          {channel('chatEnabled', 'Chat', 'Only inside the support hours. Somebody has to be at the inbox during those hours.')}
          {channel('phoneEnabled', 'Booked calls', 'Customers book a time inside the support hours, and you call them.')}
          {channel('emailEnabled', 'Email', f.mailConfigured ? 'Shows the address below to customers and on the website.' : 'Not possible yet: this server cannot send mail.', !f.mailConfigured)}
          <Field label="Support mailbox" error={errorOf('supportEmail')} hint="Mail about new requests and enquiries goes here. Mail that customers send to it is read in the mailbox, not here.">{(p) => <Input {...p} type="email" disabled={!may} value={f.supportEmail ?? ''} onChange={(e) => setF({ ...f, supportEmail: e.target.value })} />}</Field>
        </div>
      </Panel>
      <Panel title="Hours for chat and calls">
        <Field label="Time zone" error={errorOf('timezone')}>{(p) => <Input {...p} disabled={!may} value={f.timezone} onChange={(e) => setF({ ...f, timezone: e.target.value })} />}</Field>
        <ul className="mt-3 flex flex-col gap-1.5">
          {WEEKDAYS.map((name, i) => {
            const day = String(i + 1);
            const h = f.hours[day];
            const set = (v?: { from: string; to: string }) => { const { [day]: _old, ...rest } = f.hours; setF({ ...f, hours: v ? { ...rest, [day]: v } : rest }); };
            return (
              <li key={day} className="flex min-h-10 flex-wrap items-center gap-2">
                <Checkbox className="w-32" label={name} checked={Boolean(h)} disabled={!may} onChange={(e) => set(e.target.checked ? { from: '', to: '' } : undefined)} />
                {h ? <><Input type="time" required aria-label={`${name} from`} className="w-32" disabled={!may} value={h.from} onChange={(e) => set({ ...h, from: e.target.value })} /><span aria-hidden>–</span><Input type="time" required aria-label={`${name} to`} className="w-32" disabled={!may} value={h.to} onChange={(e) => set({ ...h, to: e.target.value })} /></> : <span className="text-[13px] text-ink-3">Closed</span>}
                {errorOf(`hours.${day}`) && <span role="alert" className="text-[12.5px] text-danger">{errorOf(`hours.${day}`)}</span>}
              </li>
            );
          })}
        </ul>
      </Panel>
      <Panel title="Holidays">
        {f.holidays.length === 0 && <p className="mb-3 text-[13px] text-ink-3">None entered. On a holiday chat is closed and no call can be booked.</p>}
        <ul className="mb-3 flex flex-col gap-2">
          {f.holidays.map((h, i) => {
            const set = (patch: Partial<typeof h>) => setF({ ...f, holidays: f.holidays.map((x, n) => (n === i ? { ...x, ...patch } : x)) });
            return (
              <li key={i} className="flex items-center gap-2">
                <Input type="date" required aria-label="Date" className="w-40" disabled={!may} value={h.date} onChange={(e) => set({ date: e.target.value })} />
                <Input aria-label="Name" placeholder="Name" maxLength={60} disabled={!may} value={h.name ?? ''} onChange={(e) => set({ name: e.target.value })} />
                {may && <Button variant="ghost" aria-label="Remove holiday" icon={<X className="size-4" aria-hidden />} onClick={() => setF({ ...f, holidays: f.holidays.filter((_, n) => n !== i) })} />}
              </li>
            );
          })}
        </ul>
        {errorOf('holidays') && <p role="alert" className="mb-2 text-[12.5px] text-danger">{errorOf('holidays')}</p>}
        {may && <Button size="sm" icon={<Plus className="size-4" aria-hidden />} onClick={() => setF({ ...f, holidays: [...f.holidays, { date: '' }] })}>Add holiday</Button>}
      </Panel>
      <Panel title="Booked calls">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {number('slotMinutes', 'Minutes per call', 10, 120)}
          {number('slotCapacity', 'Calls at the same time', 1, 50)}
          {number('bookAheadDays', 'Days that can be booked ahead', 1, 60)}
          {number('noticeMinutes', 'Notice before a call, in minutes', 0, 10080)}
        </div>
      </Panel>
      <Panel title="Internal targets" className="xl:col-span-2">
        <p className="mb-3 text-[13px] text-ink-3">Hours within which the team wants to answer. Only the team sees them, as a mark in the inbox; customers are never told. Clock hours, nights included. Leave empty for no target.</p>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {PRIORITIES.map((k) => <Field key={k} label={SUPPORT_PRIORITIES[k]} error={errorOf(`targets.${k}`)}>{(p) => <Input {...p} type="number" min={1} max={720} disabled={!may} value={f.targets[k] ?? ''} onChange={(e) => setF({ ...f, targets: { ...f.targets, [k]: e.target.value === '' ? undefined : e.target.valueAsNumber } })} />}</Field>)}
        </div>
      </Panel>
      {may && <div className="flex justify-end xl:col-span-2"><Button type="submit" variant="primary" loading={save.isPending}>Save settings</Button></div>}
    </form>
  );
}

// ---- report ----------------------------------------------------------------------------

interface Numbers { created: number; resolved: number; answerMinutes: number | null; resolveMinutes: number | null }
interface Report { weeks: number; timezone: string; open: { status: SupportStatus; priority: SupportPriority | null; n: number }[]; byWeek: { week: string; created: number; resolved: number }[]; totals: Numbers; byCategory: (Numbers & { category: SupportCategory })[]; calls: { status: string; n: number }[]; enquiries: { status: string; n: number }[] }

const took = (m: number | null) => (m === null ? '—' : m < 60 ? `${Math.round(m)} min` : m < 2880 ? `${(m / 60).toFixed(1)} h` : `${(m / 1440).toFixed(1)} days`);
const count = (n: number) => n.toLocaleString('en-IN');
const list = (rows: { status: string; n: number }[]) => (rows.length ? rows.map((r) => `${r.n} ${r.status}`).join(', ') : 'none');

export function HelpdeskReportPage() {
  const [weeks, setWeeks] = useState('8');
  const report = useQuery({ queryKey: ['p', 'helpdesk', 'report', weeks], queryFn: () => platformApi.get<Report>('/helpdesk/report', { weeks }) });
  const r = report.data;
  const columns = [...PRIORITIES, null];
  const statuses: SupportStatus[] = ['open', 'waiting_support', 'waiting_customer'];
  const n = (s: SupportStatus, p: SupportPriority | null) => r?.open.find((o) => o.status === s && o.priority === p)?.n ?? 0;
  const week = (v: string) => new Date(`${v}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return (
    <div>
      <HelpdeskHeader description="Counted from the requests and chats themselves." actions={<Select aria-label="Period" className="w-auto" value={weeks} onChange={(e) => setWeeks(e.target.value)}><option value="4">4 weeks</option><option value="8">8 weeks</option><option value="26">26 weeks</option><option value="52">52 weeks</option></Select>} />
      {report.isLoading ? <Skeleton className="h-80 w-full" /> : report.isError ? <Panel><ErrorState error={report.error} onRetry={() => report.refetch()} /></Panel> : (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatTile label="Asked" value={count(r!.totals.created)} sub="in this period" />
            <StatTile label="Of these, resolved" value={count(r!.totals.resolved)} />
            <StatTile label="First answer" value={took(r!.totals.answerMinutes)} sub="median, nights included" />
            <StatTile label="Until resolved" value={took(r!.totals.resolveMinutes)} sub="median, nights included" />
          </div>
          <Panel flush title="Open now">
            <Table>
              <thead><tr><Th>Status</Th>{columns.map((p) => <Th key={p ?? 'none'} align="right">{p ? SUPPORT_PRIORITIES[p] : 'Not set'}</Th>)}<Th align="right">All</Th></tr></thead>
              <tbody>{statuses.map((s) => <tr key={s}><Td>{SUPPORT_STATUSES[s]}</Td>{columns.map((p) => <Td key={p ?? 'none'} align="right">{count(n(s, p))}</Td>)}<Td align="right" className="font-semibold">{count(columns.reduce((a, p) => a + n(s, p), 0))}</Td></tr>)}</tbody>
            </Table>
          </Panel>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Panel title="Asked per week"><BarChart label="Requests and chats per week" format={count} data={r!.byWeek.map((w) => ({ key: w.week, label: week(w.week), value: w.created }))} /></Panel>
            <Panel title="Resolved per week"><BarChart label="Resolved per week" format={count} data={r!.byWeek.map((w) => ({ key: w.week, label: week(w.week), value: w.resolved }))} /></Panel>
          </div>
          <Panel flush title="By category">
            {r!.byCategory.length === 0 ? <EmptyState title="Nothing in this period" /> : (
              <Table>
                <thead><tr><Th>Category</Th><Th align="right">Asked</Th><Th align="right">Resolved</Th><Th align="right">First answer</Th><Th align="right">Until resolved</Th></tr></thead>
                <tbody>{r!.byCategory.map((c) => <tr key={c.category}><Td>{SUPPORT_CATEGORIES[c.category]}</Td><Td align="right">{count(c.created)}</Td><Td align="right">{count(c.resolved)}</Td><Td align="right">{took(c.answerMinutes)}</Td><Td align="right">{took(c.resolveMinutes)}</Td></tr>)}</tbody>
              </Table>
            )}
          </Panel>
          <p className="text-[13px] text-ink-3">In the same period: calls {list(r!.calls)}; enquiries {list(r!.enquiries)}.</p>
        </div>
      )}
    </div>
  );
}
