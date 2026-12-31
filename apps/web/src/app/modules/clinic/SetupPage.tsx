import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FlaskConical, Plus, Settings2, Stethoscope, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { slabsWith } from '@godevsflow/shared/billing';
import { ApiError, tenantApi } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { money } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import { Badge, Button, Drawer, EmptyState, EntityPicker, ErrorState, Field, Input, MoneyInput, PageHeader, Panel, Select, Skeleton, Table, TableSkeleton, Tabs, Td, Th, Tr, pct, toast } from '../../../ui';
import { NotEmrNote, WEEKDAYS, useClinicServices, useDoctors, type Doctor } from './shared';

export function ClinicSetupPage() {
  const can = useCan();
  const [tab, setTab] = useState<'doctors' | 'services' | 'billing'>('doctors');
  return (
    <>
      <PageHeader title="Doctors & fees" description="Who consults when, for how long and for what fee; the tests and procedures you bill; and how consultations are taxed." />
      <Tabs className="mb-3" value={tab} onChange={setTab} items={[{ value: 'doctors', label: 'Doctors & schedules' }, { value: 'services', label: 'Tests & procedures' }, { value: 'billing', label: 'Billing & GST' }]} />
      {tab === 'doctors' ? <Doctors /> : tab === 'services' ? <Services canAdd={can('healthcare.settings.configure')} /> : <Billing canEdit={can('healthcare.settings.configure')} />}
      <NotEmrNote className="mt-4" />
    </>
  );
}

function Doctors() {
  const can = useCan();
  const branchId = useTenant((s) => s.branchId);
  const list = useDoctors(branchId, true);
  const [edit, setEdit] = useState<Doctor | 'new' | null>(null);
  return (
    <Panel flush title={`${list.data?.items.length ?? 0} doctors`} actions={can('healthcare.doctor.manage') && <Button size="sm" variant="primary" icon={<Plus className="size-3.5" />} onClick={() => setEdit('new')}>Add doctor</Button>}>
      {list.isLoading ? <TableSkeleton cols={6} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data!.items.length ? (
        <EmptyState icon={<Stethoscope className="size-6" />} title="No doctors yet" body="Doctors are employees (People → Employees) with a fee and a weekly schedule." action={can('healthcare.doctor.manage') && <Button variant="primary" onClick={() => setEdit('new')}>Add doctor</Button>} />
      ) : (
        <Table>
          <thead><tr><Th>Doctor</Th><Th align="right">Fee</Th><Th align="right">Follow-up</Th><Th align="right">Slot</Th><Th>Week</Th><Th /></tr></thead>
          <tbody>{list.data!.items.map((d) => (
            <Tr key={d.id}>
              <Td><p className="font-medium">{d.name}{!d.active && <Badge className="ml-2">Inactive</Badge>}</p><p className="text-2xs text-ink-3">{[d.specialty, d.qualification, d.registrationNo && `Reg. ${d.registrationNo}`].filter(Boolean).join(' · ')}</p></Td>
              <Td align="right" className="tabular">{money(d.consultationFeeMinor)}</Td>
              <Td align="right" className="tabular">{d.followUpDays && d.followUpFeeMinor != null ? `${money(d.followUpFeeMinor)} within ${d.followUpDays} d` : '—'}</Td>
              <Td align="right">{d.slotMinutes} min</Td>
              <Td><WeekStrip schedule={d.schedule} /></Td>
              <Td align="right">{can('healthcare.doctor.manage') && <Button size="sm" variant="ghost" onClick={() => setEdit(d)}>Edit</Button>}</Td>
            </Tr>
          ))}</tbody>
        </Table>
      )}
      <DoctorDrawer state={edit} onClose={() => setEdit(null)} branchId={branchId} />
    </Panel>
  );
}

function WeekStrip({ schedule }: { schedule: Doctor['schedule'] }) {
  return (
    <div className="flex gap-0.5" aria-label="Weekly schedule">
      {WEEKDAYS.map((w, i) => {
        const s = schedule.filter((x) => x.weekday === i);
        return <span key={w} title={s.map((x) => `${x.start}–${x.end}`).join(', ') || 'Off'} className={cn('flex h-6 w-8 items-center justify-center rounded-[6px] text-2xs font-semibold', s.length ? 'bg-brand-soft text-brand' : 'bg-sunken text-ink-3')}>{w.slice(0, 2)}{s.length > 1 ? `×${s.length}` : ''}</span>;
      })}
    </div>
  );
}

interface Emp { id: string; name: string; designation?: string; code?: string }
type Session = { weekday: number; start: string; end: string };

function DoctorDrawer({ state, onClose, branchId }: { state: Doctor | 'new' | null; onClose: () => void; branchId: string | null }) {
  const qc = useQueryClient();
  const can = useCan();
  const editing = state && state !== 'new' ? state : null;
  const [emp, setEmp] = useState<Emp | null>(null);
  const [f, setF] = useState({ specialty: '', qualification: '', registrationNo: '', slotMinutes: '15', followUpDays: '0', userId: '', active: true });
  const [fee, setFee] = useState<number | null>(null);
  const [fuFee, setFuFee] = useState<number | null>(null);
  const [sched, setSched] = useState<Session[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const users = useQuery({ queryKey: ['users-lite'], queryFn: () => tenantApi.get<{ items: { id: string; name: string; email: string }[] }>('/users', { pageSize: 100 }), enabled: Boolean(state) && can('core.user.view') });
  useEffect(() => {
    if (!state) return;
    setErrors({});
    if (editing) {
      setEmp({ id: editing.employeeId, name: editing.name });
      setF({ specialty: editing.specialty ?? '', qualification: editing.qualification ?? '', registrationNo: editing.registrationNo ?? '', slotMinutes: String(editing.slotMinutes), followUpDays: String(editing.followUpDays ?? 0), userId: editing.userId ?? '', active: editing.active });
      setFee(editing.consultationFeeMinor); setFuFee(editing.followUpFeeMinor ?? null); setSched(editing.schedule);
    } else {
      setEmp(null); setF({ specialty: '', qualification: '', registrationNo: '', slotMinutes: '15', followUpDays: '0', userId: '', active: true }); setFee(null); setFuFee(null);
      setSched([1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start: '09:30', end: '13:00' })));
    }
  }, [state]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = useMutation({
    mutationFn: () => {
      const body = { branchId, specialty: f.specialty || undefined, qualification: f.qualification || undefined, registrationNo: f.registrationNo || undefined, consultationFeeMinor: fee ?? 0, followUpFeeMinor: fuFee ?? undefined, followUpDays: Number(f.followUpDays) || 0, slotMinutes: Number(f.slotMinutes) || 15, schedule: sched, userId: f.userId || undefined, active: f.active };
      return editing ? tenantApi.patch(`/clinic/doctors/${editing.id}`, body) : tenantApi.post('/clinic/doctors', { ...body, employeeId: emp?.id });
    },
    onSuccess: () => { toast.success('Doctor saved'); void qc.invalidateQueries({ queryKey: ['clinic-doctors'] }); void qc.invalidateQueries({ queryKey: ['clinic-day'] }); onClose(); },
    onError: (e) => { if (e instanceof ApiError && e.details?.fields) setErrors(e.details.fields); toast.error(e); },
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const row = (i: number, patch: Partial<Session>) => setSched(sched.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  return (
    <Drawer open={Boolean(state)} onClose={onClose} width={560} title={editing ? editing.name : 'Add a doctor'} subtitle="Slots are generated from the weekly sessions; reception can only book those."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={!emp || fee == null} onClick={() => save.mutate()}>Save</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        {!editing && <Field label="Employee" className="col-span-2" hint="Add the doctor under People → Employees first." error={errors.employeeId}>{(p) => (
          <EntityPicker<Emp> id={p.id} path="/employees" value={emp} onChange={setEmp} label={(e) => e.name} render={(e) => <span className="flex-1"><span className="block font-medium">{e.name}</span><span className="block text-2xs text-ink-3">{[e.code, e.designation].filter(Boolean).join(' · ')}</span></span>} />
        )}</Field>}
        <Field label="Specialty" optional>{(p) => <Input {...p} value={f.specialty} placeholder="General medicine" onChange={set('specialty')} />}</Field>
        <Field label="Qualification" optional>{(p) => <Input {...p} value={f.qualification} placeholder="MBBS, MD" onChange={set('qualification')} />}</Field>
        <Field label="Council registration no." optional>{(p) => <Input {...p} value={f.registrationNo} onChange={set('registrationNo')} />}</Field>
        <Field label="Slot length">{(p) => <Select {...p} value={f.slotMinutes} onChange={set('slotMinutes')}>{[10, 15, 20, 30, 45, 60].map((m) => <option key={m} value={m}>{m} minutes</option>)}</Select>}</Field>
        <Field label="Consultation fee" error={errors.consultationFeeMinor}>{(p) => <MoneyInput {...p} value={fee} onChange={setFee} />}</Field>
        <Field label="Follow-up fee" optional hint="Charged for a repeat visit within the window">{(p) => <MoneyInput {...p} value={fuFee} onChange={setFuFee} />}</Field>
        <Field label="Follow-up window (days)" optional>{(p) => <Input {...p} type="number" min={0} max={60} value={f.followUpDays} onChange={set('followUpDays')} />}</Field>
        {can('core.user.view') && <Field label="Login (for “my queue”)" optional>{(p) => <Select {...p} value={f.userId} onChange={set('userId')}><option value="">—</option>{(users.data?.items ?? []).map((u) => <option key={u.id} value={u.id}>{u.name} · {u.email}</option>)}</Select>}</Field>}
        {editing && <label className="col-span-2 flex items-center gap-2 text-[13px]"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />Taking appointments</label>}
        <div className="col-span-2">
          <div className="mb-1.5 flex items-center justify-between"><p className="text-[13px] font-medium text-ink-2">Weekly sessions</p><Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => setSched([...sched, { weekday: 1, start: '17:00', end: '20:00' }])}>Add session</Button></div>
          {errors.schedule && <p role="alert" className="mb-1 text-[12px] text-danger">{errors.schedule}</p>}
          <ul className="space-y-1.5">
            {sched.map((s, i) => (
              <li key={i} className="flex items-center gap-2">
                <Select aria-label="Day" className="w-28" value={s.weekday} onChange={(e) => row(i, { weekday: Number(e.target.value) })}>{WEEKDAYS.map((w, k) => <option key={w} value={k}>{w}</option>)}</Select>
                <Input aria-label="From" type="time" step={300} className="w-32" value={s.start} onChange={(e) => row(i, { start: e.target.value })} />
                <span className="text-ink-3">to</span>
                <Input aria-label="To" type="time" step={300} className="w-32" value={s.end} onChange={(e) => row(i, { end: e.target.value })} />
                <button aria-label="Remove session" onClick={() => setSched(sched.filter((_, j) => j !== i))} className="rounded p-1 text-ink-3 hover:text-danger"><Trash2 className="size-4" /></button>
              </li>
            ))}
          </ul>
          {!sched.length && <p className="text-[12.5px] text-ink-3">No sessions: the doctor takes walk-ins only.</p>}
        </div>
      </div>
    </Drawer>
  );
}

function Services({ canAdd }: { canAdd: boolean }) {
  const qc = useQueryClient();
  const list = useClinicServices();
  const [f, setF] = useState({ name: '', type: 'lab', taxRate: '0', sac: '9993' });
  const [price, setPrice] = useState<number | null>(null);
  const add = useMutation({
    mutationFn: () => tenantApi.post('/clinic/services', { name: f.name, type: f.type, taxRate: Number(f.taxRate), sac: f.sac, priceMinor: price ?? 0 }),
    onSuccess: () => { toast.success('Added'); setF({ ...f, name: '' }); setPrice(null); void qc.invalidateQueries({ queryKey: ['clinic-services'] }); },
    onError: toast.error,
  });
  const TYPE: Record<string, string> = { lab: 'Lab test', procedure: 'Procedure', other: 'Other' };
  return (
    <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-[1fr_340px]">
      <Panel flush>
        {list.isLoading ? <TableSkeleton cols={5} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data!.items.length ? <EmptyState icon={<FlaskConical className="size-6" />} title="No tests or procedures yet" body="Add what the clinic bills besides the consultation." /> : (
          <Table>
            <thead><tr><Th>Service</Th><Th>Type</Th><Th>SAC</Th><Th align="right">GST</Th><Th align="right">Price</Th></tr></thead>
            <tbody>{list.data!.items.map((s) => <Tr key={s.id}><Td className="font-medium">{s.name}</Td><Td>{TYPE[s.attributes?.clinicType ?? ''] ?? 'Service'}</Td><Td className="tabular">{s.hsn ?? '—'}</Td><Td align="right">{pct(s.taxRate)}</Td><Td align="right" className="tabular">{money(s.salePriceMinor)}</Td></Tr>)}</tbody>
          </Table>
        )}
      </Panel>
      {canAdd && (
        <Panel title="Add a test or procedure">
          <div className="space-y-3">
            <Field label="Name">{(p) => <Input {...p} value={f.name} placeholder="Lipid profile" onChange={(e) => setF({ ...f, name: e.target.value })} />}</Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Type">{(p) => <Select {...p} value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{Object.entries(TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>}</Field>
              <Field label="Price (incl. GST)">{(p) => <MoneyInput {...p} value={price} onChange={setPrice} />}</Field>
              <Field label="GST rate">{(p) => <Select {...p} value={f.taxRate} onChange={(e) => setF({ ...f, taxRate: e.target.value })}>{slabsWith(Number(f.taxRate)).map((r) => <option key={r} value={r}>{r / 100}%</option>)}</Select>}</Field>
              <Field label="SAC">{(p) => <Input {...p} value={f.sac} inputMode="numeric" onChange={(e) => setF({ ...f, sac: e.target.value })} />}</Field>
            </div>
            <Button variant="primary" className="w-full" disabled={f.name.trim().length < 2 || price == null} loading={add.isPending} onClick={() => add.mutate()}>Add</Button>
          </div>
        </Panel>
      )}
    </div>
  );
}

function Billing({ canEdit }: { canEdit: boolean }) {
  const qc = useQueryClient();
  const r = useQuery({ queryKey: ['clinic-settings'], queryFn: () => tenantApi.get<{ settings: { consultationTaxRate: number; consultationSac: string; defaultSlotMinutes: number }; consultationProduct: { name: string } }>('/clinic/settings') });
  const [f, setF] = useState({ rate: '0', sac: '9993', slot: '15' });
  useEffect(() => { if (r.data) setF({ rate: String(r.data.settings.consultationTaxRate ?? 0), sac: r.data.settings.consultationSac ?? '9993', slot: String(r.data.settings.defaultSlotMinutes ?? 15) }); }, [r.data]);
  const save = useMutation({
    mutationFn: () => tenantApi.put('/clinic/settings', { consultationTaxRate: Number(f.rate), consultationSac: f.sac, defaultSlotMinutes: Number(f.slot) }),
    onSuccess: () => { toast.success('Saved. New bills use these settings.'); void qc.invalidateQueries({ queryKey: ['clinic-settings'] }); },
    onError: toast.error,
  });
  if (r.isLoading) return <Skeleton className="h-64 rounded-panel" />;
  if (r.isError) return <Panel><ErrorState error={r.error} onRetry={() => r.refetch()} /></Panel>;
  return (
    <Panel className="max-w-2xl" title={<span className="inline-flex items-center gap-1.5"><Settings2 className="size-4" />Consultation billing</span>}>
      <div className="mb-4 rounded-control bg-info-soft/60 p-3 text-[12.5px] text-ink-2">
        The GST treatment of consultations and clinic services depends on the service and on who provides it. Many clinics treat consultations as exempt,
        but confirm the rate and SAC with your tax adviser before you start billing. Bills issued earlier keep the rate they were issued with.
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Field label="GST on consultation">{(p) => <Select {...p} disabled={!canEdit} value={f.rate} onChange={(e) => setF({ ...f, rate: e.target.value })}>{slabsWith(Number(f.rate)).map((x) => <option key={x} value={x}>{x === 0 ? 'Nil / exempt (0%)' : `${x / 100}%`}</option>)}</Select>}</Field>
        <Field label="SAC on the invoice">{(p) => <Input {...p} disabled={!canEdit} inputMode="numeric" value={f.sac} onChange={(e) => setF({ ...f, sac: e.target.value })} />}</Field>
        <Field label="Default slot">{(p) => <Select {...p} disabled={!canEdit} value={f.slot} onChange={(e) => setF({ ...f, slot: e.target.value })}>{[10, 15, 20, 30].map((m) => <option key={m} value={m}>{m} min</option>)}</Select>}</Field>
      </div>
      <p className="mt-3 text-2xs text-ink-3">Consultations are billed on the “{r.data!.consultationProduct?.name}” service line, named after the doctor on each invoice.</p>
      {canEdit && <div className="mt-4 flex justify-end"><Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Save</Button></div>}
    </Panel>
  );
}
