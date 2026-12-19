import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { GraduationCap, IndianRupee, Plus, Trash2, UserPlus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { ApiError, tenantApi } from '../../../lib/api';
import { date, money } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import { Badge, Button, Drawer, EmptyState, ErrorState, Field, Input, MoneyInput, PageHeader, Pager, Panel, SearchInput, Select, Table, TableSkeleton, Tabs, Td, Th, Tr, toast, useDebounced } from '../../../ui';
import { type Batch, type Enrolment, type Student, localDay, timing, useBatches, useCourses } from './shared';

type Row = Student & { batches: string[]; balanceMinor: number; overdueMinor: number };

export function StudentsPage() {
  const can = useCan();
  const navigate = useNavigate();
  const branchId = useTenant((s) => s.branchId);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<'active' | 'completed' | 'left'>('active');
  const [batchId, setBatchId] = useState('');
  const [page, setPage] = useState(1);
  const [admitting, setAdmitting] = useState(false);
  const dq = useDebounced(q);
  const batches = useBatches({ branchId: branchId ?? undefined, status: 'upcoming,running' });
  const list = useQuery({
    queryKey: ['edu-students', branchId, dq, status, batchId, page],
    queryFn: () => tenantApi.get<{ items: Row[]; total: number; page: number; limit: number }>('/education/students', { branchId: branchId ?? undefined, q: dq, status, batchId: batchId || undefined, page, limit: 50 }),
    placeholderData: (p) => p,
  });
  const items = list.data?.items ?? [];
  return (
    <>
      <PageHeader title="Students" description="Admissions, the batches each student attends, and what their family still owes."
        actions={can('education.student.create') && <Button variant="primary" icon={<UserPlus className="size-4" />} onClick={() => setAdmitting(true)}>New admission</Button>} />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Tabs value={status} onChange={(v) => (setStatus(v), setPage(1))} items={[{ value: 'active', label: 'Studying' }, { value: 'completed', label: 'Completed' }, { value: 'left', label: 'Left' }]} />
        <SearchInput value={q} onChange={(v) => (setQ(v), setPage(1))} placeholder="Name, admission no. or phone" />
        <Select aria-label="Batch" className="w-56" value={batchId} onChange={(e) => (setBatchId(e.target.value), setPage(1))}>
          <option value="">All batches</option>
          {batches.data?.items.map((b) => <option key={b._id} value={b._id}>{b.name}</option>)}
        </Select>
      </div>
      <Panel flush>
        {list.isLoading ? <TableSkeleton rows={8} cols={6} />
          : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} />
          : !items.length ? (
            <EmptyState icon={<GraduationCap className="size-6" />} title={dq || batchId ? 'No students match' : 'No students yet'} body={dq || batchId ? 'Try another name, number or batch.' : 'Admit your first student; the fee plan and payer account are set up at admission.'}
              action={!dq && !batchId && can('education.student.create') && <Button variant="primary" onClick={() => setAdmitting(true)}>New admission</Button>} />
          ) : (
            <>
              <Table>
                <thead><tr><Th>Adm. no</Th><Th>Student</Th><Th>Batch</Th><Th>Guardian / phone</Th><Th align="right">Fee balance</Th><Th align="right">Overdue</Th></tr></thead>
                <tbody>
                  {items.map((s) => (
                    <Tr key={s._id} onClick={() => navigate(`/app/students/${s._id}`)}>
                      <Td className="font-mono text-2xs text-ink-3">{s.admissionNo}</Td>
                      <Td><span className="font-medium">{s.name}</span>{s.school && <span className="block text-2xs text-ink-3">{s.school}</span>}</Td>
                      <Td className="text-[13px]">{s.batches.join(', ') || <span className="text-ink-3">—</span>}</Td>
                      <Td className="text-[13px]">{s.guardian?.name ?? '—'}<span className="block text-2xs text-ink-3">{s.guardian?.phone ?? s.phone ?? ''}</span></Td>
                      <Td align="right">{s.balanceMinor > 0 ? money(s.balanceMinor) : <span className="text-positive">Paid up</span>}</Td>
                      <Td align="right">{s.overdueMinor > 0 ? <Badge tone="danger">{money(s.overdueMinor)}</Badge> : <span className="text-ink-3">—</span>}</Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
              <Pager page={page} total={list.data?.total ?? 0} limit={list.data?.limit ?? 50} onPage={setPage} />
            </>
          )}
      </Panel>
      <AdmissionDrawer open={admitting} onClose={() => setAdmitting(false)} batches={batches.data?.items ?? []} />
    </>
  );
}

interface CustomRow { label: string; dueDate: string; amountMinor: number | null }

/** Admission: student, guardian (who becomes the fee payer in CRM), batch and fee plan in one step. */
export function AdmissionDrawer({ open, onClose, batches }: { open: boolean; onClose: () => void; batches: Batch[] }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const branchId = useTenant((s) => s.branchId);
  const courses = useCourses();
  const blank = { name: '', gender: '', dob: '', phone: '', school: '', gName: '', gRelation: 'Father', gPhone: '', address: '' };
  const [f, setF] = useState(blank);
  const [batchId, setBatchId] = useState('');
  const [plan, setPlan] = useState<'course' | 'one_time' | 'custom'>('course');
  const [custom, setCustom] = useState<CustomRow[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const batch = batches.find((b) => b._id === batchId);
  const course = courses.data?.items.find((c) => c._id === batch?.courseId);
  const set = (k: keyof typeof blank) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const preview = useMemo(() => {
    if (!course) return [];
    if (plan === 'one_time') return [{ label: 'Full fee', due: localDay(), amountMinor: course.feeMinor }];
    if (plan === 'custom') return custom.map((c) => ({ label: c.label, due: c.dueDate, amountMinor: c.amountMinor ?? 0 }));
    return (course.plan.length ? course.plan : [{ label: 'Full fee', dueAfterDays: 0, amountMinor: course.feeMinor }]).map((p) => ({ label: p.label, due: localDay(new Date(Date.now() + p.dueAfterDays * 86_400_000)), amountMinor: p.amountMinor }));
  }, [course, plan, custom]);
  const customTotal = custom.reduce((a, c) => a + (c.amountMinor ?? 0), 0);
  const startCustom = () => {
    setPlan('custom');
    if (course && !custom.length) setCustom(preview.map((p) => ({ label: p.label, dueDate: p.due, amountMinor: p.amountMinor })));
  };
  const admit = useMutation({
    mutationFn: () => tenantApi.post<{ student: Student; enrolment: Enrolment | null }>('/education/students', {
      branchId, name: f.name, gender: f.gender || undefined, dob: f.dob || undefined, phone: f.phone, school: f.school || undefined, address: f.address || undefined,
      guardian: { name: f.gName || undefined, relation: f.gRelation || undefined, phone: f.gPhone },
      enrol: batchId ? { batchId, plan: plan === 'custom' ? { kind: 'custom', instalments: custom.map((c) => ({ label: c.label, dueDate: c.dueDate, amountMinor: c.amountMinor ?? 0 })) } : { kind: plan } } : undefined,
    }),
    onSuccess: (r) => {
      toast.success(`${r.student.name} admitted — ${r.student.admissionNo}`);
      void qc.invalidateQueries({ queryKey: ['edu-students'] });
      void qc.invalidateQueries({ queryKey: ['edu-batches'] });
      setF(blank); setBatchId(''); setPlan('course'); setCustom([]); setErrors({});
      onClose();
      void navigate(r.enrolment ? `/app/fee-counter?student=${r.student._id}` : `/app/students/${r.student._id}`);
    },
    onError: (e) => (e instanceof ApiError && e.details?.fields ? setErrors(e.details.fields as Record<string, string>) : undefined, toast.error(e)),
  });
  return (
    <Drawer open={open} onClose={onClose} width={620} title="New admission" subtitle="The guardian becomes the fee payer; fee receipts are GST invoices in their name."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!f.name || !branchId || (plan === 'custom' && customTotal !== course?.feeMinor)} loading={admit.isPending} onClick={() => admit.mutate()}>{batchId ? 'Admit & go to fee counter' : 'Admit'}</Button></>}>
      <div className="space-y-5">
        <section className="grid grid-cols-2 gap-3">
          <h3 className="col-span-2 text-[12px] font-semibold tracking-wide text-ink-3 uppercase">Student</h3>
          <Field label="Full name" error={errors.name} className="col-span-2">{(p) => <Input {...p} autoFocus value={f.name} onChange={set('name')} />}</Field>
          <Field label="Gender" optional>{(p) => <Select {...p} value={f.gender} onChange={set('gender')}><option value="">—</option><option value="female">Female</option><option value="male">Male</option><option value="other">Other</option></Select>}</Field>
          <Field label="Date of birth" optional error={errors.dob}>{(p) => <Input {...p} type="date" value={f.dob} onChange={set('dob')} />}</Field>
          <Field label="Student phone" optional error={errors.phone}>{(p) => <Input {...p} inputMode="tel" value={f.phone} onChange={set('phone')} />}</Field>
          <Field label="School / college" optional>{(p) => <Input {...p} value={f.school} onChange={set('school')} />}</Field>
        </section>
        <section className="grid grid-cols-2 gap-3">
          <h3 className="col-span-2 text-[12px] font-semibold tracking-wide text-ink-3 uppercase">Guardian & fee payer</h3>
          <Field label="Guardian name" optional hint="Leave empty if the student pays">{(p) => <Input {...p} value={f.gName} onChange={set('gName')} />}</Field>
          <Field label="Relation" optional>{(p) => <Select {...p} value={f.gRelation} onChange={set('gRelation')}>{['Father', 'Mother', 'Guardian', 'Self'].map((x) => <option key={x}>{x}</option>)}</Select>}</Field>
          <Field label="Guardian phone" error={errors['guardian.phone']} hint="A sibling's guardian phone links to the same payer account" className="col-span-2">{(p) => <Input {...p} inputMode="tel" value={f.gPhone} onChange={set('gPhone')} />}</Field>
        </section>
        <section className="space-y-3">
          <h3 className="text-[12px] font-semibold tracking-wide text-ink-3 uppercase">Batch & fee plan</h3>
          <Field label="Batch" optional hint="Seats are reserved on admission; a full batch refuses more students">
            {(p) => (
              <Select {...p} value={batchId} onChange={(e) => (setBatchId(e.target.value), setCustom([]), setPlan('course'))}>
                <option value="">Admit without a batch for now</option>
                {batches.map((b) => <option key={b._id} value={b._id} disabled={b.enrolledCount >= b.capacity}>{b.name} · {timing(b)} · {b.capacity - b.enrolledCount} seats left</option>)}
              </Select>
            )}
          </Field>
          {course && (
            <div className="rounded-[14px] border border-line bg-white/60 p-3">
              <div className="mb-2 flex items-center justify-between text-[13px]">
                <span><b className="font-semibold">{course.name}</b> · fee {money(course.feeMinor)} <span className="text-ink-3">({course.gst.mode === 'exempt' ? 'GST exempt' : `incl. GST ${course.gst.rate / 100}%`})</span></span>
              </div>
              <Tabs value={plan} onChange={(v) => (v === 'custom' ? startCustom() : setPlan(v))} items={[{ value: 'course', label: 'Course instalments' }, { value: 'one_time', label: 'One-time' }, { value: 'custom', label: 'Custom' }]} />
              {plan === 'custom' ? (
                <div className="mt-3 space-y-2">
                  {custom.map((c, i) => (
                    <div key={i} className="grid grid-cols-[1fr_150px_130px_28px] items-center gap-2">
                      <Input aria-label="Instalment" value={c.label} onChange={(e) => setCustom(custom.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
                      <Input aria-label="Due date" type="date" value={c.dueDate} onChange={(e) => setCustom(custom.map((x, j) => (j === i ? { ...x, dueDate: e.target.value } : x)))} />
                      <MoneyInput aria-label="Amount" value={c.amountMinor} onChange={(v) => setCustom(custom.map((x, j) => (j === i ? { ...x, amountMinor: v } : x)))} />
                      <button aria-label="Remove instalment" className="text-ink-3 hover:text-danger" onClick={() => setCustom(custom.filter((_, j) => j !== i))}><Trash2 className="size-4" /></button>
                    </div>
                  ))}
                  <div className="flex items-center justify-between text-[12.5px]">
                    <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => setCustom([...custom, { label: `Instalment ${custom.length + 1}`, dueDate: localDay(), amountMinor: null }])}>Add instalment</Button>
                    <span className={customTotal === course.feeMinor ? 'text-positive' : 'text-warning'}>{money(customTotal)} of {money(course.feeMinor)}</span>
                  </div>
                  {errors['plan.instalments'] && <p role="alert" className="text-[12px] text-danger">{errors['plan.instalments']}</p>}
                </div>
              ) : (
                <ul className="mt-3 divide-y divide-line text-[13px]">
                  {preview.map((p, i) => <li key={i} className="flex justify-between py-1.5"><span>{p.label}<span className="ml-2 text-2xs text-ink-3">due {date(p.due)}</span></span><span className="tabular">{money(p.amountMinor)}</span></li>)}
                </ul>
              )}
            </div>
          )}
        </section>
        <p className="flex items-center gap-1.5 text-2xs text-ink-3"><IndianRupee className="size-3" /> Concessions and scholarships are applied after admission by someone with fee-approval rights.</p>
      </div>
    </Drawer>
  );
}
