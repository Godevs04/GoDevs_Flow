import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { CalendarOff, CalendarPlus, Check, PartyPopper, Plus, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { ApiError, postOnce, tenantApi } from '../../../lib/api';
import { date } from '../../../lib/format';
import { useCan } from '../../../lib/session';
import { Badge, Button, Checkbox, Dialog, Drawer, EmptyState, ErrorState, Field, Input, PageHeader, Panel, Select, Table, TableSkeleton, Tabs, Td, Th, Tr, toast } from '../../../ui';
import { LEAVE_LABEL, days, todayISO } from './shared';

interface LeaveRequest { id: string; employeeId: string; employeeName: string; type: string; from: string; to: string; halfDay: boolean; daysMilli: number; reason?: string; status: 'pending' | 'approved' | 'rejected' | 'cancelled'; decidedBy?: string; decisionNote?: string; createdAt: string }
interface Balance { id: string; name: string; code: string; leaveBalance?: Record<string, number> }
interface Holiday { id: string; date: string; name: string; optional: boolean }

const STATUS_TONE = { pending: 'warning', approved: 'positive', rejected: 'danger', cancelled: 'neutral' } as const;

export function LeavePage() {
  const can = useCan();
  const qc = useQueryClient();
  const [tab, setTab] = useState<'pending' | 'approved' | 'rejected,cancelled' | 'holidays'>('pending');
  const [applying, setApplying] = useState(false);
  const [deciding, setDeciding] = useState<{ l: LeaveRequest; d: 'approve' | 'reject' | 'cancel' } | null>(null);
  const list = useQuery({ queryKey: ['leave', tab], queryFn: () => tenantApi.get<{ items: LeaveRequest[]; balances: Balance[] }>('/leave', { status: tab }), enabled: tab !== 'holidays', placeholderData: (p) => p });
  const pending = useQuery({ queryKey: ['leave', 'pending'], queryFn: () => tenantApi.get<{ items: LeaveRequest[]; balances: Balance[] }>('/leave', { status: 'pending' }) });
  const balances = pending.data?.balances ?? [];

  return (
    <>
      <PageHeader title="Leave" description="Requests, approvals and the holiday calendar. Approved leave is written to attendance; unpaid leave reduces pay."
        actions={can('hrm.leave.create') && <Button variant="primary" icon={<CalendarPlus className="size-4" />} onClick={() => setApplying(true)}>New request</Button>} />
      <div className="mb-4">
        <Tabs value={tab} onChange={setTab} items={[
          { value: 'pending', label: 'Awaiting decision', count: pending.data?.items.length },
          { value: 'approved', label: 'Approved' },
          { value: 'rejected,cancelled', label: 'Rejected & cancelled' },
          ...(can('hrm.holiday.view') ? [{ value: 'holidays' as const, label: 'Holidays' }] : []),
        ]} />
      </div>
      {tab === 'holidays' ? <Holidays /> : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
          <Panel flush>
            {list.isLoading ? <TableSkeleton cols={5} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data?.items.length ? (
              <EmptyState icon={<CalendarOff className="size-6" />} title={tab === 'pending' ? 'Nothing waiting for you' : 'No requests here'} body={tab === 'pending' ? 'New leave requests appear here for approval.' : undefined}
                action={tab === 'pending' && can('hrm.leave.create') && <Button icon={<Plus className="size-4" />} onClick={() => setApplying(true)}>Record a request</Button>} />
            ) : (
              <Table>
                <thead><tr><Th>Employee</Th><Th>Leave</Th><Th>Dates</Th><Th align="right">Days</Th><Th>Status</Th><Th align="right">Actions</Th></tr></thead>
                <tbody>
                  {list.data.items.map((l, i) => (
                    <motion.tr key={l.id} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 15) * 0.02 }}>
                      <Td className="font-medium">{l.employeeName}<span className="block max-w-[240px] truncate text-2xs font-normal text-ink-3">{l.reason}</span></Td>
                      <Td><Badge tone={l.type === 'unpaid' ? 'danger' : l.type === 'sick' ? 'info' : 'brand'}>{LEAVE_LABEL[l.type] ?? l.type}</Badge>{l.halfDay && <Badge className="ml-1">half day</Badge>}</Td>
                      <Td className="whitespace-nowrap text-ink-2">{date(l.from)}{l.to !== l.from && <> – {date(l.to)}</>}</Td>
                      <Td align="right" className="font-medium">{days(l.daysMilli)}</Td>
                      <Td><Badge tone={STATUS_TONE[l.status]}>{l.status}</Badge>{l.decidedBy && <span className="block text-2xs text-ink-3">by {l.decidedBy}{l.decisionNote ? ` — ${l.decisionNote}` : ''}</span>}</Td>
                      <Td align="right">
                        <div className="flex justify-end gap-1">
                          {l.status === 'pending' && can('hrm.leave.approve') && <Button size="sm" variant="primary" icon={<Check className="size-3.5" />} onClick={() => setDeciding({ l, d: 'approve' })}>Approve</Button>}
                          {l.status === 'pending' && can('hrm.leave.reject') && <Button size="sm" icon={<X className="size-3.5" />} onClick={() => setDeciding({ l, d: 'reject' })}>Reject</Button>}
                          {(l.status === 'pending' || (l.status === 'approved' && l.from >= todayISO())) && can('hrm.leave.create') && <Button size="sm" variant="ghost" onClick={() => setDeciding({ l, d: 'cancel' })}>Cancel</Button>}
                        </div>
                      </Td>
                    </motion.tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Panel>
          <Panel title="Balances" flush>
            {pending.isLoading ? <TableSkeleton cols={3} rows={4} /> : !balances.length ? <EmptyState title="No employees" /> : (
              <div className="max-h-[520px] overflow-y-auto">
                <Table>
                  <thead><tr><Th>Employee</Th><Th align="right">CL</Th><Th align="right">SL</Th><Th align="right">EL</Th></tr></thead>
                  <tbody>{balances.map((b) => (
                    <Tr key={b.id}><Td>{b.name}</Td>{['casual', 'sick', 'earned'].map((t) => <Td key={t} align="right" className={(b.leaveBalance?.[t] ?? 0) <= 0 ? 'text-ink-3' : 'font-medium'}>{days(b.leaveBalance?.[t] ?? 0)}</Td>)}</Tr>
                  ))}</tbody>
                </Table>
              </div>
            )}
          </Panel>
        </div>
      )}
      <ApplyDrawer open={applying} onClose={() => setApplying(false)} employees={balances} />
      <DecideDialog value={deciding} onClose={() => setDeciding(null)} onDone={() => { void qc.invalidateQueries({ queryKey: ['leave'] }); void qc.invalidateQueries({ queryKey: ['attendance'] }); void qc.invalidateQueries({ queryKey: ['employee'] }); }} />
    </>
  );
}

function ApplyDrawer({ open, onClose, employees }: { open: boolean; onClose: () => void; employees: Balance[] }) {
  const qc = useQueryClient();
  const blank = { employeeId: '', type: 'casual', from: todayISO(), to: todayISO(), halfDay: false, reason: '' };
  const [d, setD] = useState(blank);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const emp = employees.find((e) => e.id === d.employeeId);
  const save = useMutation({
    mutationFn: () => postOnce<LeaveRequest>('/leave', { ...d, to: d.halfDay ? d.from : d.to }),
    onSuccess: (l) => { toast.success(`${days(l.daysMilli)} day(s) requested for ${l.employeeName}`); void qc.invalidateQueries({ queryKey: ['leave'] }); setD(blank); setErrors({}); onClose(); },
    onError: (e) => (e instanceof ApiError && e.details?.fields ? setErrors(e.details.fields) : toast.error(e)),
  });
  return (
    <Drawer open={open} onClose={onClose} title="New leave request" width={460}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!d.employeeId} loading={save.isPending} onClick={() => save.mutate()}>Submit request</Button></>}>
      <div className="space-y-3.5">
        <Field label="Employee" error={errors.employeeId}>{(f) => (
          <Select {...f} data-autofocus value={d.employeeId} onChange={(e) => setD({ ...d, employeeId: e.target.value })}>
            <option value="">Choose…</option>{employees.map((e) => <option key={e.id} value={e.id}>{e.name} · {e.code}</option>)}
          </Select>
        )}</Field>
        <Field label="Leave type" hint={emp && d.type !== 'unpaid' && d.type !== 'comp_off' ? `Balance: ${days(emp.leaveBalance?.[d.type] ?? 0)} days` : undefined}>{(f) => (
          <Select {...f} value={d.type} onChange={(e) => setD({ ...d, type: e.target.value })}>
            {Object.entries(LEAVE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        )}</Field>
        <Checkbox checked={d.halfDay} onChange={(e) => setD({ ...d, halfDay: e.target.checked })} label="Half day" />
        <div className="grid grid-cols-2 gap-3">
          <Field label={d.halfDay ? 'Date' : 'From'} error={errors.from}>{(f) => <Input {...f} type="date" value={d.from} onChange={(e) => setD({ ...d, from: e.target.value, to: e.target.value > d.to ? e.target.value : d.to })} />}</Field>
          {!d.halfDay && <Field label="To" error={errors.to}>{(f) => <Input {...f} type="date" min={d.from} value={d.to} onChange={(e) => setD({ ...d, to: e.target.value })} />}</Field>}
        </div>
        <Field label="Reason" error={errors.reason}>{(f) => <Input {...f} value={d.reason} onChange={(e) => setD({ ...d, reason: e.target.value })} placeholder="e.g. Family function" />}</Field>
      </div>
    </Drawer>
  );
}

function DecideDialog({ value, onClose, onDone }: { value: { l: LeaveRequest; d: 'approve' | 'reject' | 'cancel' } | null; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState('');
  const m = useMutation({
    mutationFn: () => tenantApi.post<LeaveRequest>(`/leave/${value!.l.id}/${value!.d}`, { note: note || undefined }),
    onSuccess: (l) => { toast.success(`${l.employeeName}'s leave ${l.status}`); setNote(''); onDone(); onClose(); },
    onError: toast.error,
  });
  if (!value) return <Dialog open={false} onClose={onClose} title="">{null}</Dialog>;
  const { l, d } = value;
  const verb = d === 'approve' ? 'Approve' : d === 'reject' ? 'Reject' : 'Cancel';
  return (
    <Dialog open onClose={onClose} title={`${verb} ${l.employeeName}'s leave?`} tone={d === 'approve' ? undefined : 'danger'}
      footer={<><Button onClick={onClose}>Back</Button><Button variant={d === 'approve' ? 'primary' : 'danger'} loading={m.isPending} onClick={() => m.mutate()}>{verb}</Button></>}>
      <p className="mb-3">{days(l.daysMilli)} day(s) of {LEAVE_LABEL[l.type]?.toLowerCase()} leave, {date(l.from)}{l.to !== l.from ? ` to ${date(l.to)}` : ''}.
        {d === 'approve' && l.type !== 'unpaid' && ' The balance is reduced and attendance is marked as leave.'}
        {d === 'cancel' && l.status === 'approved' && ' The balance is restored and the leave days are cleared from attendance.'}</p>
      <Field label="Note" optional>{(f) => <Input {...f} data-autofocus value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
    </Dialog>
  );
}

function Holidays() {
  const can = useCan();
  const qc = useQueryClient();
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [adding, setAdding] = useState(false);
  const [d, setD] = useState({ date: '', name: '', optional: false });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const q = useQuery({ queryKey: ['holidays', year], queryFn: () => tenantApi.get<{ items: Holiday[] }>('/holidays', { year }) });
  const add = useMutation({
    mutationFn: () => tenantApi.post<Holiday>('/holidays', d),
    onSuccess: (h) => { toast.success(`${h.name} added`); void qc.invalidateQueries({ queryKey: ['holidays'] }); void qc.invalidateQueries({ queryKey: ['attendance'] }); setD({ date: '', name: '', optional: false }); setErrors({}); setAdding(false); },
    onError: (e) => (e instanceof ApiError && e.details?.fields ? setErrors(e.details.fields) : toast.error(e)),
  });
  const del = useMutation({
    mutationFn: (id: string) => tenantApi.del(`/holidays/${id}`),
    onSuccess: () => { toast.success('Holiday removed'); void qc.invalidateQueries({ queryKey: ['holidays'] }); },
    onError: toast.error,
  });
  const today = todayISO();
  return (
    <Panel flush title={<span className="flex items-center gap-2">Holiday calendar
      <Select aria-label="Year" className="h-8 w-24" value={year} onChange={(e) => setYear(e.target.value)}>{[-1, 0, 1].map((o) => { const y = String(new Date().getFullYear() + o); return <option key={y}>{y}</option>; })}</Select></span>}
      actions={can('hrm.holiday.manage') && <Button size="sm" variant="primary" icon={<Plus className="size-3.5" />} onClick={() => setAdding(true)}>Add holiday</Button>}>
      {q.isLoading ? <TableSkeleton cols={3} /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.items.length ? (
        <EmptyState icon={<PartyPopper className="size-6" />} title={`No holidays set for ${year}`} body="Holidays are pre-filled on the attendance register." action={can('hrm.holiday.manage') && <Button icon={<Plus className="size-4" />} onClick={() => setAdding(true)}>Add holiday</Button>} />
      ) : (
        <ul className="grid grid-cols-1 gap-2 p-4 sm:grid-cols-2 lg:grid-cols-3">
          {q.data.items.map((h, i) => {
            const dt = new Date(`${h.date}T12:00:00`);
            const past = h.date < today;
            return (
              <motion.li key={h.id} initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: i * 0.02 }}
                className={`flex items-center gap-3 rounded-control border border-line bg-solid/70 p-3 ${past ? 'opacity-60' : ''}`}>
                <span className="flex size-12 flex-col items-center justify-center rounded-control bg-[#f0ebff] text-violet">
                  <span className="text-[17px] leading-5 font-bold tabular">{dt.getDate()}</span>
                  <span className="text-2xs font-semibold uppercase">{dt.toLocaleDateString('en-IN', { month: 'short' })}</span>
                </span>
                <span className="flex-1"><span className="block font-medium">{h.name}</span><span className="text-2xs text-ink-3">{dt.toLocaleDateString('en-IN', { weekday: 'long' })}{h.optional ? ' · optional' : ''}</span></span>
                {can('hrm.holiday.manage') && !past && <button aria-label={`Remove ${h.name}`} onClick={() => del.mutate(h.id)} className="rounded p-1 text-ink-3 hover:bg-danger-soft hover:text-danger"><Trash2 className="size-4" /></button>}
              </motion.li>
            );
          })}
        </ul>
      )}
      <Dialog open={adding} onClose={() => setAdding(false)} title="Add holiday"
        footer={<><Button onClick={() => setAdding(false)}>Cancel</Button><Button variant="primary" disabled={!d.date || d.name.trim().length < 2} loading={add.isPending} onClick={() => add.mutate()}>Add</Button></>}>
        <div className="space-y-3">
          <Field label="Date" error={errors.date}>{(f) => <Input {...f} data-autofocus type="date" value={d.date} onChange={(e) => setD({ ...d, date: e.target.value })} />}</Field>
          <Field label="Name" error={errors.name}>{(f) => <Input {...f} value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder="e.g. Pongal" />}</Field>
          <Checkbox checked={d.optional} onChange={(e) => setD({ ...d, optional: e.target.checked })} label="Optional / restricted holiday" />
        </div>
      </Dialog>
    </Panel>
  );
}
