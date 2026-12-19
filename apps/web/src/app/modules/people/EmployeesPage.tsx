import { customPayload, useCustomFieldDefs } from '../customize/api';
import { CustomFieldsEditor, CustomFieldsPanel, CustomListCells, CustomListHeads, useListFields } from '../customize/CustomFields';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { ArrowLeft, FileText, IdCard, LogOut, Pencil, Phone, Plus, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ApiError, tenantApi } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { date, initials, money } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import {
  Badge, Button, Checkbox, Dialog, Drawer, EmptyState, ErrorState, Field, Input, Meta, MoneyInput, PageHeader, Pager, Panel, SearchInput, Select, StatTile, Table, TableSkeleton,
  Tabs, Td, Th, Tr, toast, useDebounced,
} from '../../../ui';
import { Attachments } from '../documents/Attachments';
import { ATT, AttChip, DOW, EMP_TYPE, LEAVE_LABEL, days, todayISO, type AttStatus, type Employee } from './shared';

const STATUS_TONE = { active: 'positive', on_notice: 'warning', exited: 'neutral' } as const;
const STATUS_LABEL = { active: 'Active', on_notice: 'On notice', exited: 'Exited' } as const;

export function EmployeesPage() {
  const can = useCan();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('active,on_notice');
  const [department, setDepartment] = useState('');
  const [pageNo, setPageNo] = useState(1);
  const [editing, setEditing] = useState<Employee | 'new' | null>(null);
  const dq = useDebounced(q);
  const listFields = useListFields('employee');
  const list = useQuery({
    queryKey: ['employees', dq, status, department, pageNo],
    queryFn: () => tenantApi.get<{ items: Employee[]; total: number; limit: number; departments: string[] }>('/employees', { q: dq, status, department, page: pageNo, limit: 50 }),
    placeholderData: (p) => p,
  });
  const canPay = can('payroll.run.view');
  const payroll = list.data?.items.reduce((a, e) => a + (e.status !== 'exited' ? e.monthlyCtcMinor ?? 0 : 0), 0) ?? 0;

  return (
    <>
      <PageHeader title="Employees" description="Your team's records, statutory details and pay — pay and bank details are visible only to payroll."
        actions={can('hrm.employee.create') && <Button variant="primary" icon={<UserPlus className="size-4" />} onClick={() => setEditing('new')}>Add employee</Button>} />
      {list.data && (
        <div className="mb-4 grid gap-3 sm:grid-cols-3">
          <StatTile label={status === 'exited' ? 'Exited' : 'Headcount'} value={list.data.total.toLocaleString('en-IN')} tone="brand" icon={<IdCard className="size-4" />} sub={department || 'All departments'} />
          <StatTile label="Departments" value={list.data.departments.length} tone="accent" sub={list.data.departments.slice(0, 3).join(', ') || 'None set yet'} />
          {canPay && <StatTile label="Monthly CTC (this page)" value={money(payroll)} tone="warning" sub="Before attendance and deductions" />}
        </div>
      )}
      <Panel flush>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <SearchInput value={q} onChange={(v) => (setQ(v), setPageNo(1))} placeholder="Name, code, phone or role" />
          <Tabs value={status} onChange={(v) => (setStatus(v), setPageNo(1))} items={[{ value: 'active,on_notice', label: 'Current' }, { value: 'on_notice', label: 'On notice' }, { value: 'exited', label: 'Exited' }]} />
          <Select aria-label="Department" className="w-48" value={department} onChange={(e) => (setDepartment(e.target.value), setPageNo(1))}>
            <option value="">All departments</option>
            {list.data?.departments.map((d) => <option key={d}>{d}</option>)}
          </Select>
        </div>
        {list.isLoading ? <TableSkeleton cols={6} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data?.items.length ? (
          <EmptyState icon={<IdCard className="size-6" />} title={q ? `No one matches “${q}”` : 'No employees here yet'} body="Add people to track attendance, leave and payroll."
            action={can('hrm.employee.create') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>Add employee</Button>} />
        ) : (
          <Table>
            <thead><tr><Th>Employee</Th><Th>Role</Th><Th>Type</Th><Th>Joined</Th><Th>Status</Th>{canPay && <Th align="right">Monthly CTC</Th>}<CustomListHeads defs={listFields} /></tr></thead>
            <tbody>
              {list.data.items.map((e, i) => (
                <motion.tr key={e._id} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 15) * 0.015 }} tabIndex={0}
                  onClick={() => navigate(`/app/employees/${e._id}`)} onKeyDown={(ev) => ev.key === 'Enter' && navigate(`/app/employees/${e._id}`)}
                  className="cursor-pointer transition-colors hover:bg-brand-soft/40 focus-visible:bg-brand-soft focus-visible:outline-none">
                  <Td>
                    <span className="flex items-center gap-3">
                      <span className="money-gradient flex size-8 shrink-0 items-center justify-center rounded-full text-[11.5px] font-semibold text-white">{initials(e.name)}</span>
                      <span><span className="block font-medium">{e.name}</span><span className="block font-mono text-2xs text-ink-3">{e.code}{e.phone ? ` · ${e.phone}` : ''}</span></span>
                    </span>
                  </Td>
                  <Td>{e.designation || '—'}<span className="block text-2xs text-ink-3">{e.department}</span></Td>
                  <Td className="text-ink-2">{EMP_TYPE[e.employmentType]}</Td>
                  <Td className="whitespace-nowrap text-ink-2">{date(e.joinDate)}</Td>
                  <Td><Badge tone={STATUS_TONE[e.status]}>{STATUS_LABEL[e.status]}</Badge></Td>
                  {canPay && <Td align="right" className="font-medium">{e.monthlyCtcMinor ? money(e.monthlyCtcMinor) : <span className="text-warning">Not set</span>}</Td>}
                  <CustomListCells defs={listFields} values={e.custom} />
                </motion.tr>
              ))}
            </tbody>
          </Table>
        )}
        {list.data && <Pager page={pageNo} total={list.data.total} limit={list.data.limit} onPage={setPageNo} />}
      </Panel>
      <EmployeeDrawer employee={editing} onClose={() => setEditing(null)} departments={list.data?.departments ?? []} />
    </>
  );
}

// ---------------------------------------------------------------- editor

type Draft = Omit<Employee, '_id' | 'status' | 'documents' | 'leaveBalance'>;
const blank = (): Draft => ({ code: '', name: '', joinDate: todayISO(), employmentType: 'full_time', monthlyCtcMinor: 0, pfApplicable: true, esiApplicable: true, ptApplicable: true, tdsMonthlyMinor: 0, weeklyOff: [0], bank: {}, ids: {}, isCommissionEarner: false, commissionRate: 0 });

export function EmployeeDrawer({ employee, onClose, departments }: { employee: Employee | 'new' | null; onClose: () => void; departments: string[] }) {
  const can = useCan();
  const qc = useQueryClient();
  const branches = useTenant((s) => s.session?.branches ?? []);
  const isNew = employee === 'new';
  const seePay = can('payroll.run.view');
  const editPay = isNew ? seePay : can('payroll.structure.manage');
  const [d, setD] = useState<Draft>(blank());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const customDefs = useCustomFieldDefs('employee');
  const canLink = can('core.user.view');
  const users = useQuery({ queryKey: ['users', 'link-pick'], enabled: employee !== null && canLink, queryFn: () => tenantApi.get<{ items: { _id: string; name: string; email: string; status: string }[] }>('/users', { pageSize: 100 }) });
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const key = isNew ? 'new' : employee?._id ?? null;
  if (key !== loadedFor) {
    setLoadedFor(key);
    setErrors({});
    setD(employee && employee !== 'new' ? { ...blank(), ...employee, joinDate: employee.joinDate.slice(0, 10), dob: employee.dob?.slice(0, 10), bank: employee.bank ?? {}, ids: employee.ids ?? {} } : blank());
  }
  const set = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }));
  const save = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = {
        code: d.code || undefined, name: d.name, phone: d.phone || undefined, email: d.email ?? '', gender: d.gender || undefined, dob: d.dob || undefined, joinDate: d.joinDate,
        department: d.department || undefined, designation: d.designation || undefined, branchId: d.branchId || undefined, employmentType: d.employmentType,
        address: d.address || undefined, emergencyContact: d.emergencyContact || undefined, weeklyOff: d.weeklyOff ?? [0], isCommissionEarner: d.isCommissionEarner ?? false,
        custom: customPayload(customDefs.data, d.custom),
        noticePeriodDays: d.noticePeriodDays ?? (isNew ? undefined : null),
      };
      if (canLink) body.userId = d.userId || (isNew ? undefined : null);
      if (editPay) Object.assign(body, {
        monthlyCtcMinor: d.monthlyCtcMinor ?? 0, pfApplicable: d.pfApplicable, esiApplicable: d.esiApplicable, ptApplicable: d.ptApplicable, tdsMonthlyMinor: d.tdsMonthlyMinor ?? 0,
        bank: { accountName: d.bank?.accountName || undefined, accountNo: d.bank?.accountNo ?? '', ifsc: d.bank?.ifsc ?? '' },
        ids: { pan: d.ids?.pan ?? '', uan: d.ids?.uan || undefined, esiNo: d.ids?.esiNo || undefined }, commissionRate: d.commissionRate ?? 0,
      });
      return isNew ? tenantApi.post<Employee>('/employees', body) : tenantApi.patch<Employee>(`/employees/${(employee as Employee)._id}`, body);
    },
    onSuccess: (e) => {
      toast.success(isNew ? `${e.name} added as ${e.code}` : 'Employee updated');
      void qc.invalidateQueries({ queryKey: ['employees'] });
      void qc.invalidateQueries({ queryKey: ['employee', e._id] });
      onClose();
    },
    onError: (e) => {
      if (e instanceof ApiError && e.details?.fields) {
        // nested errors arrive as "bank.ifsc" etc.
        setErrors(Object.fromEntries(Object.entries(e.details.fields).map(([k, v]) => [k.split('.').pop()!, v])));
        toast.error(e);
      } else toast.error(e);
    },
  });
  return (
    <Drawer open={employee !== null} onClose={onClose} width={620} title={isNew ? 'Add employee' : `Edit ${d.name}`} subtitle={isNew ? 'Leave the code blank to number automatically.' : undefined}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Save</Button></>}>
      <form className="space-y-6" onSubmit={(e) => (e.preventDefault(), save.mutate())}>
        <section className="grid grid-cols-2 gap-x-4 gap-y-3.5">
          <h3 className="col-span-2 text-[12px] font-semibold tracking-[0.06em] text-ink-3 uppercase">Personal</h3>
          <Field label="Full name" error={errors.name}>{(f) => <Input {...f} data-autofocus value={d.name} onChange={(e) => set({ name: e.target.value })} />}</Field>
          <Field label="Employee code" optional error={errors.code}>{(f) => <Input {...f} className="font-mono uppercase" value={d.code} onChange={(e) => set({ code: e.target.value })} placeholder="Auto" />}</Field>
          <Field label="Phone" optional error={errors.phone}>{(f) => <Input {...f} inputMode="tel" value={d.phone ?? ''} onChange={(e) => set({ phone: e.target.value })} />}</Field>
          <Field label="Email" optional error={errors.email}>{(f) => <Input {...f} type="email" value={d.email ?? ''} onChange={(e) => set({ email: e.target.value })} />}</Field>
          <Field label="Gender" optional>{(f) => (
            <Select {...f} value={d.gender ?? ''} onChange={(e) => set({ gender: (e.target.value || undefined) as Draft['gender'] })}>
              <option value="">—</option><option value="female">Female</option><option value="male">Male</option><option value="other">Other</option>
            </Select>
          )}</Field>
          <Field label="Date of birth" optional>{(f) => <Input {...f} type="date" max={todayISO()} value={d.dob ?? ''} onChange={(e) => set({ dob: e.target.value })} />}</Field>
          <Field label="Address" optional className="col-span-2">{(f) => <Input {...f} value={d.address ?? ''} onChange={(e) => set({ address: e.target.value })} />}</Field>
          <Field label="Emergency contact" optional className="col-span-2">{(f) => <Input {...f} value={d.emergencyContact ?? ''} onChange={(e) => set({ emergencyContact: e.target.value })} placeholder="Name and phone" />}</Field>
        </section>
        <section className="grid grid-cols-2 gap-x-4 gap-y-3.5">
          <h3 className="col-span-2 text-[12px] font-semibold tracking-[0.06em] text-ink-3 uppercase">Job</h3>
          <Field label="Joining date" error={errors.joinDate}>{(f) => <Input {...f} type="date" value={d.joinDate} onChange={(e) => set({ joinDate: e.target.value })} />}</Field>
          <Field label="Employment type">{(f) => (
            <Select {...f} value={d.employmentType} onChange={(e) => set({ employmentType: e.target.value as Draft['employmentType'] })}>
              {Object.entries(EMP_TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          )}</Field>
          <Field label="Designation" optional>{(f) => <Input {...f} value={d.designation ?? ''} onChange={(e) => set({ designation: e.target.value })} placeholder="e.g. Cashier" />}</Field>
          <Field label="Department" optional>{(f) => (
            <>
              <Input {...f} list="gdf-departments" value={d.department ?? ''} onChange={(e) => set({ department: e.target.value })} placeholder="e.g. Kitchen" />
              <datalist id="gdf-departments">{departments.map((x) => <option key={x} value={x} />)}</datalist>
            </>
          )}</Field>
          {branches.length > 1 && (
            <Field label="Branch" optional>{(f) => (
              <Select {...f} value={d.branchId ?? ''} onChange={(e) => set({ branchId: e.target.value || undefined })}>
                <option value="">—</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </Select>
            )}</Field>
          )}
          <Field label="Notice period (days)" optional hint="Blank = the settlement rules' default" error={errors.noticePeriodDays}>{(f) => (
            <Input {...f} inputMode="numeric" value={d.noticePeriodDays == null ? '' : String(d.noticePeriodDays)} onChange={(e) => { const v = e.target.value.replace(/\D/g, '').slice(0, 3); set({ noticePeriodDays: v ? Number(v) : null }); }} />
          )}</Field>
          {canLink && (
            <Field label="Login" optional hint="Lets this person submit expense claims and fill in their reviews" error={errors.userId}>{(f) => (
              <Select {...f} value={d.userId ?? ''} onChange={(e) => set({ userId: e.target.value || null })}>
                <option value="">Not linked</option>
                {(users.data?.items ?? []).filter((u) => u.status === 'active' || u._id === d.userId).map((u) => <option key={u._id} value={u._id}>{u.name} · {u.email}</option>)}
              </Select>
            )}</Field>
          )}
          <div className="col-span-2">
            <p className="mb-1.5 text-[13px] font-medium text-ink-2">Weekly off</p>
            <div className="flex flex-wrap gap-1.5">
              {DOW.map((label, i) => {
                const on = d.weeklyOff?.includes(i);
                return (
                  <button type="button" key={label} aria-pressed={on} onClick={() => set({ weeklyOff: on ? (d.weeklyOff ?? []).filter((x) => x !== i) : [...(d.weeklyOff ?? []), i].slice(-3) })}
                    className={cn('h-8 rounded-full border px-3 text-[12.5px] font-medium transition', on ? 'brand-gradient border-transparent text-white' : 'border-line-strong bg-solid text-ink-2 hover:border-brand/40')}>
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        </section>
        {seePay && (
          <section className="grid grid-cols-2 gap-x-4 gap-y-3.5 rounded-panel border border-warning/20 bg-warning-soft/30 p-4">
            <h3 className="col-span-2 flex items-center justify-between text-[12px] font-semibold tracking-[0.06em] text-ink-3 uppercase">
              Pay & statutory {!editPay && <span className="normal-case tracking-normal text-warning">Read-only — needs payroll manager</span>}
            </h3>
            <Field label="Monthly CTC" error={errors.monthlyCtcMinor}>{(f) => <MoneyInput {...f} disabled={!editPay} value={d.monthlyCtcMinor} onChange={(v) => set({ monthlyCtcMinor: v ?? 0 })} />}</Field>
            <Field label="Monthly TDS" optional hint="As per the employee's declaration">{(f) => <MoneyInput {...f} disabled={!editPay} value={d.tdsMonthlyMinor} onChange={(v) => set({ tdsMonthlyMinor: v ?? 0 })} />}</Field>
            <div className="col-span-2 flex flex-wrap gap-x-6 gap-y-2">
              <Checkbox disabled={!editPay} checked={d.pfApplicable ?? true} onChange={(e) => set({ pfApplicable: e.target.checked })} label="Provident fund" />
              <Checkbox disabled={!editPay} checked={d.esiApplicable ?? true} onChange={(e) => set({ esiApplicable: e.target.checked })} label="ESI" />
              <Checkbox disabled={!editPay} checked={d.ptApplicable ?? true} onChange={(e) => set({ ptApplicable: e.target.checked })} label="Professional tax" />
            </div>
            <Field label="PAN" optional error={errors.pan}>{(f) => <Input {...f} disabled={!editPay} className="font-mono uppercase" value={d.ids?.pan ?? ''} onChange={(e) => set({ ids: { ...d.ids, pan: e.target.value } })} />}</Field>
            <Field label="UAN" optional>{(f) => <Input {...f} disabled={!editPay} className="font-mono" value={d.ids?.uan ?? ''} onChange={(e) => set({ ids: { ...d.ids, uan: e.target.value } })} />}</Field>
            <Field label="Bank account no." optional error={errors.accountNo}>{(f) => <Input {...f} disabled={!editPay} className="font-mono" inputMode="numeric" value={d.bank?.accountNo ?? ''} onChange={(e) => set({ bank: { ...d.bank, accountNo: e.target.value } })} />}</Field>
            <Field label="IFSC" optional error={errors.ifsc}>{(f) => <Input {...f} disabled={!editPay} className="font-mono uppercase" value={d.bank?.ifsc ?? ''} onChange={(e) => set({ bank: { ...d.bank, ifsc: e.target.value } })} />}</Field>
          </section>
        )}
        <div className="grid grid-cols-2 gap-x-4"><CustomFieldsEditor entity="employee" value={d.custom} onChange={(custom) => set({ custom })} errors={errors} /></div>
        <button type="submit" hidden />
      </form>
    </Drawer>
  );
}

// ---------------------------------------------------------------- profile

interface Detail {
  employee: Employee;
  attendance: { date: string; status: AttStatus; checkIn?: string; checkOut?: string }[];
  leaves: { _id: string; type: string; from: string; to: string; daysMilli: number; status: string; reason?: string }[];
}

export function EmployeeDetailPage() {
  const { id } = useParams();
  const can = useCan();
  const [editing, setEditing] = useState(false);
  const [exiting, setExiting] = useState(false);
  const [docOpen, setDocOpen] = useState(false);
  const detail = useQuery({ queryKey: ['employee', id], queryFn: () => tenantApi.get<Detail>(`/employees/${id}`) });
  if (detail.isLoading) return <Panel><TableSkeleton rows={5} /></Panel>;
  if (detail.isError) return <Panel><ErrorState error={detail.error} onRetry={() => detail.refetch()} /></Panel>;
  const { employee: e, attendance, leaves } = detail.data!;
  const counts = attendance.reduce<Record<string, number>>((a, m) => ((a[m.status] = (a[m.status] ?? 0) + 1), a), {});
  const seePay = can('payroll.run.view');
  return (
    <>
      <Link to="/app/employees" className="mb-2 inline-flex items-center gap-1 text-[13px] text-ink-3 hover:text-brand"><ArrowLeft className="size-3.5" /> Employees</Link>
      <div className="glass anim-rise relative mb-4 overflow-hidden rounded-panel p-5">
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#5146e5]/10 via-[#8b5cf6]/6 to-[#0ea5a0]/10" aria-hidden />
        <div className="relative flex flex-wrap items-center gap-4">
          <span className="brand-gradient flex size-14 items-center justify-center rounded-[16px] text-[18px] font-bold text-white shadow-[0_10px_24px_-10px_rgb(81_70_229/0.8)]">{initials(e.name)}</span>
          <div className="min-w-0 flex-1">
            <h1 className="text-[22px] leading-8 font-semibold tracking-[-0.02em]">{e.name}</h1>
            <p className="text-[13px] text-ink-3">{[e.designation, e.department, EMP_TYPE[e.employmentType]].filter(Boolean).join(' · ')} · <span className="font-mono">{e.code}</span></p>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[12.5px] text-ink-2">
              <Badge tone={STATUS_TONE[e.status]}>{STATUS_LABEL[e.status]}</Badge>
              {e.phone && <span className="inline-flex items-center gap-1"><Phone className="size-3.5 text-ink-3" />{e.phone}</span>}
              <span>Joined {date(e.joinDate)}</span>
              {e.exitDate && <span className="text-warning">Leaving {date(e.exitDate)} — {e.exitReason}</span>}
            </div>
          </div>
          <div className="flex gap-2">
            {can('hrm.employee.edit') && <Button icon={<Pencil className="size-4" />} onClick={() => setEditing(true)}>Edit</Button>}
            {can('hrm.exit.create') && e.status !== 'exited' ? (
              <Link to={`/app/exits?employee=${e._id}`} className="inline-flex h-9 items-center gap-1.5 rounded-control border border-danger/30 bg-danger-soft px-3 text-[13px] font-medium text-danger hover:bg-danger/10 focus-visible:ring-4 focus-visible:ring-danger/20 focus-visible:outline-none"><LogOut className="size-4" />Exit &amp; settlement</Link>
            ) : can('hrm.employee.delete') && e.status !== 'exited' && <Button variant="danger" icon={<LogOut className="size-4" />} onClick={() => setExiting(true)}>Exit</Button>}
          </div>
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-4">
          <Panel title={`Attendance this month · ${attendance.length} marked`}>
            {!attendance.length ? <p className="text-[13px] text-ink-3">Nothing marked this month yet. Unmarked days count as present in payroll.</p> : (
              <>
                <div className="mb-3 flex flex-wrap gap-3 text-[12.5px]">
                  {(Object.keys(ATT) as AttStatus[]).filter((s) => counts[s]).map((s) => <span key={s} className="inline-flex items-center gap-1.5"><AttChip status={s} className="size-6" /> {ATT[s].label} <b className="tabular">{counts[s]}</b></span>)}
                </div>
                <div className="flex flex-wrap gap-1">
                  {attendance.map((m) => <span key={m.date} className="flex flex-col items-center gap-0.5"><AttChip status={m.status} /><span className="text-2xs text-ink-3 tabular">{Number(m.date.slice(8))}</span></span>)}
                </div>
              </>
            )}
          </Panel>
          <Panel title="Leave history" flush>
            {!leaves.length ? <EmptyState title="No leave requests yet" /> : (
              <Table>
                <thead><tr><Th>Type</Th><Th>Dates</Th><Th align="right">Days</Th><Th>Status</Th></tr></thead>
                <tbody>{leaves.map((l) => (
                  <Tr key={l._id}><Td>{LEAVE_LABEL[l.type] ?? l.type}</Td><Td className="text-ink-2">{date(l.from)}{l.to !== l.from && ` – ${date(l.to)}`}<span className="block text-2xs text-ink-3">{l.reason}</span></Td><Td align="right">{days(l.daysMilli)}</Td>
                    <Td><Badge tone={l.status === 'approved' ? 'positive' : l.status === 'pending' ? 'warning' : 'neutral'}>{l.status}</Badge></Td></Tr>
                ))}</tbody>
              </Table>
            )}
          </Panel>
          <Panel title="Documents" actions={can('hrm.employee.edit') && <Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => setDocOpen(true)}>Record document</Button>}>
            {!e.documents?.length ? <p className="text-[13px] text-ink-3">No documents recorded. Note ID proofs, offer letters and certificates collected for this employee.</p> : (
              <ul className="divide-y divide-line">
                {e.documents.map((doc, i) => (
                  <li key={i} className="flex items-center gap-3 py-2.5">
                    <span className="flex size-8 items-center justify-center rounded-[9px] bg-info-soft text-info"><FileText className="size-4" /></span>
                    <span className="flex-1"><span className="block font-medium">{doc.name}</span><span className="block text-2xs text-ink-3">{doc.kind.replace('_', ' ')}{doc.note ? ` · ${doc.note}` : ''}</span></span>
                    <span className="text-2xs text-ink-3">{date(doc.addedAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <Attachments entityType="employee" entityId={e._id} title="Files (ID proofs, letters, certificates)" />
        </div>
        <div className="space-y-4">
          <Panel title="Leave balance">
            <div className="grid grid-cols-3 gap-2">
              {['casual', 'sick', 'earned'].map((t) => (
                <div key={t} className="rounded-[11px] border border-line bg-solid/70 p-2.5 text-center">
                  <p className="text-[20px] font-semibold tabular">{days(e.leaveBalance?.[t] ?? 0)}</p>
                  <p className="text-2xs text-ink-3">{LEAVE_LABEL[t]}</p>
                </div>
              ))}
            </div>
          </Panel>
          <Panel title="Details">
            <Meta items={[
              ['Email', e.email || '—'], ['Date of birth', e.dob ? date(e.dob) : '—'], ['Weekly off', (e.weeklyOff ?? []).map((x) => DOW[x]).join(', ') || '—'],
              ['Address', e.address || '—'], ['Emergency', e.emergencyContact || '—'],
            ]} />
          </Panel>
          <CustomFieldsPanel entity="employee" values={e.custom} />
          {seePay && (
            <Panel title="Pay & statutory">
              <Meta items={[
                ['Monthly CTC', <b key="c">{money(e.monthlyCtcMinor)}</b>], ['TDS / month', money(e.tdsMonthlyMinor)],
                ['PF · ESI · PT', [e.pfApplicable && 'PF', e.esiApplicable && 'ESI', e.ptApplicable && 'PT'].filter(Boolean).join(' · ') || 'None'],
                ['PAN', e.ids?.pan || '—'], ['UAN', e.ids?.uan || '—'], ['Bank', e.bank?.accountNo ? `${e.bank.ifsc ?? ''} ••••${e.bank.accountNo.slice(-4)}` : '—'],
              ]} />
            </Panel>
          )}
        </div>
      </div>
      <EmployeeDrawer employee={editing ? e : null} onClose={() => setEditing(false)} departments={[]} />
      <ExitDialog employee={exiting ? e : null} onClose={() => setExiting(false)} />
      <DocumentDialog open={docOpen} onClose={() => setDocOpen(false)} employeeId={e._id} />
    </>
  );
}

function ExitDialog({ employee, onClose }: { employee: Employee | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [d, setD] = useState({ exitDate: todayISO(), reason: '', notice: true });
  const m = useMutation({
    mutationFn: () => tenantApi.post<Employee>(`/employees/${employee!._id}/exit`, d),
    onSuccess: (e) => { toast.success(d.notice ? `${e.name} is now on notice` : `${e.name} marked as exited`); void qc.invalidateQueries({ queryKey: ['employee'] }); void qc.invalidateQueries({ queryKey: ['employees'] }); onClose(); },
    onError: toast.error,
  });
  return (
    <Dialog open={employee !== null} onClose={onClose} title={`Exit ${employee?.name ?? ''}`} tone="danger"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="danger" disabled={d.reason.trim().length < 3} loading={m.isPending} onClick={() => m.mutate()}>{d.notice ? 'Start notice' : 'Mark exited'}</Button></>}>
      <div className="space-y-3">
        <p>Records, attendance and payslips are kept. Payroll pays up to the last working day.</p>
        <Field label="Last working day">{(f) => <Input {...f} type="date" value={d.exitDate} onChange={(e) => setD({ ...d, exitDate: e.target.value })} />}</Field>
        <Field label="Reason">{(f) => <Input {...f} data-autofocus value={d.reason} onChange={(e) => setD({ ...d, reason: e.target.value })} placeholder="e.g. Resigned — relocating" />}</Field>
        <Checkbox checked={d.notice} onChange={(e) => setD({ ...d, notice: e.target.checked })} label="Serving notice period" description="Stays on attendance and payroll until the last day." />
      </div>
    </Dialog>
  );
}

function DocumentDialog({ open, onClose, employeeId }: { open: boolean; onClose: () => void; employeeId: string }) {
  const qc = useQueryClient();
  const [d, setD] = useState({ name: '', kind: 'id_proof', note: '' });
  const m = useMutation({
    mutationFn: () => tenantApi.post(`/employees/${employeeId}/documents`, { ...d, note: d.note || undefined }),
    onSuccess: () => { toast.success('Document recorded'); void qc.invalidateQueries({ queryKey: ['employee', employeeId] }); setD({ name: '', kind: 'id_proof', note: '' }); onClose(); },
    onError: toast.error,
  });
  return (
    <Dialog open={open} onClose={onClose} title="Record a document"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={d.name.trim().length < 2} loading={m.isPending} onClick={() => m.mutate()}>Save</Button></>}>
      <div className="space-y-3">
        <Field label="Document">{(f) => <Input {...f} data-autofocus value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder="e.g. Aadhaar copy" />}</Field>
        <Field label="Kind">{(f) => (
          <Select {...f} value={d.kind} onChange={(e) => setD({ ...d, kind: e.target.value })}>
            <option value="id_proof">ID proof</option><option value="address_proof">Address proof</option><option value="offer_letter">Offer letter</option><option value="certificate">Certificate</option><option value="other">Other</option>
          </Select>
        )}</Field>
        <Field label="Note" optional>{(f) => <Input {...f} value={d.note} onChange={(e) => setD({ ...d, note: e.target.value })} placeholder="Where the original is kept" />}</Field>
      </div>
    </Dialog>
  );
}
