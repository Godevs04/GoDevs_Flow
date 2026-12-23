import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ExternalLink, HeartPulse, Lock, Pencil, Stethoscope, UserPlus, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ApiError, tenantApi } from '../../../lib/api';
import { date, money } from '../../../lib/format';
import { useCan } from '../../../lib/session';
import { Badge, Button, Drawer, EmptyState, ErrorState, Field, Input, Meta, PageHeader, Pager, Panel, SearchInput, Select, Skeleton, Table, TableSkeleton, Td, Th, Tr, toast, useDebounced } from '../../../ui';
import { AllergyBadge, NotEmrNote, VISIT, age, hhmm, type Patient, type Visit } from './shared';

export function PatientsPage() {
  const can = useCan();
  const [q, setQ] = useState('');
  const [pg, setPg] = useState(1);
  const [creating, setCreating] = useState(false);
  const dq = useDebounced(q);
  useEffect(() => setPg(1), [dq]);
  const list = useQuery({ queryKey: ['clinic-patients', dq, pg], queryFn: () => tenantApi.get<{ items: Patient[]; total: number; limit: number }>('/clinic/patients', { q: dq, page: pg, limit: 50 }) });
  return (
    <>
      <PageHeader title="Patients" description="Every patient registered at the clinic, with an MRN and a linked customer account for billing."
        meta={list.data && <Badge tone="brand">{list.data.total} registered</Badge>}
        actions={can('healthcare.patient.create') && <Button variant="primary" icon={<UserPlus className="size-4" />} onClick={() => setCreating(true)}>Register patient</Button>} />
      <div className="mb-3"><SearchInput value={q} onChange={setQ} placeholder="Name, phone or MRN" /></div>
      <Panel flush>
        {list.isLoading ? <TableSkeleton cols={6} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data!.items.length ? (
          <EmptyState icon={<HeartPulse className="size-6" />} title={q ? 'No patient matches' : 'No patients yet'} body={q ? 'Check the spelling, or search by phone or MRN.' : 'Register the first patient at the front desk.'} action={!q && can('healthcare.patient.create') && <Button variant="primary" onClick={() => setCreating(true)}>Register patient</Button>} />
        ) : (
          <>
            <Table>
              <thead><tr><Th>MRN</Th><Th>Patient</Th><Th>Age / sex</Th><Th>Phone</Th><Th>Allergies</Th><Th align="right">Visits</Th><Th>Last visit</Th></tr></thead>
              <tbody>
                {list.data!.items.map((p) => (
                  <Tr key={p.id}>
                    <Td className="font-mono text-2xs">{p.mrn}</Td>
                    <Td><Link to={`/app/clinic/patients/${p.id}`} className="font-medium text-brand hover:underline">{p.name}</Link></Td>
                    <Td>{[age(p.dob) != null ? `${age(p.dob)} y` : null, p.gender?.[0]?.toUpperCase()].filter(Boolean).join(' · ') || '—'}</Td>
                    <Td className="tabular">{p.phone ?? '—'}</Td>
                    <Td>{p.allergies?.length ? <span className="text-danger">{p.allergies.join(', ')}</span> : <span className="text-ink-3">None recorded</span>}</Td>
                    <Td align="right" className="tabular">{p.visitCount ?? 0}</Td>
                    <Td>{date(p.lastVisitAt)}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
            <Pager page={pg} total={list.data!.total} limit={list.data!.limit} onPage={setPg} />
          </>
        )}
      </Panel>
      <PatientDrawer open={creating} onClose={() => setCreating(false)} />
    </>
  );
}

const BLOOD = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

/** Register a new patient (or edit one). Creates the CRM customer used for billing when needed. */
export function PatientDrawer({ open, onClose, initial, onSaved, seedName }: { open: boolean; onClose: () => void; initial?: Patient; onSaved?: (p: Patient) => void; seedName?: string }) {
  const qc = useQueryClient();
  const blank = { name: '', phone: '', gender: '', dob: '', bloodGroup: '', address: '', emergencyContact: '' };
  const [f, setF] = useState(blank);
  const [allergies, setAllergies] = useState<string[]>([]);
  const [allergy, setAllergy] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!open) return;
    setErrors({});
    setAllergy('');
    if (initial) {
      setF({ name: initial.name, phone: initial.phone ?? '', gender: initial.gender ?? '', dob: initial.dob?.slice(0, 10) ?? '', bloodGroup: initial.bloodGroup ?? '', address: initial.address ?? '', emergencyContact: initial.emergencyContact ?? '' });
      setAllergies(initial.allergies ?? []);
    } else {
      setF({ ...blank, name: seedName ?? '' });
      setAllergies([]);
    }
  }, [open, initial, seedName]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = useMutation({
    mutationFn: () => {
      const body = { name: f.name, phone: f.phone || undefined, gender: f.gender || undefined, dob: f.dob || undefined, bloodGroup: f.bloodGroup || undefined, address: f.address || undefined, emergencyContact: f.emergencyContact || undefined, allergies: [...allergies, ...(allergy.trim() ? [allergy.trim()] : [])] };
      return initial ? tenantApi.patch<Patient>(`/clinic/patients/${initial.id}`, body) : tenantApi.post<Patient>('/clinic/patients', body);
    },
    onSuccess: (p) => {
      toast.success(initial ? 'Patient updated' : `Registered ${p.mrn}`);
      void qc.invalidateQueries({ queryKey: ['clinic-patients'] });
      void qc.invalidateQueries({ queryKey: ['clinic-patient'] });
      onSaved?.(p);
      onClose();
    },
    onError: (e) => { if (e instanceof ApiError && e.details?.fields) setErrors(e.details.fields); toast.error(e); },
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Drawer open={open} onClose={onClose} title={initial ? `Edit ${initial.mrn}` : 'Register patient'} subtitle={initial ? undefined : 'An MRN is issued on saving. The phone number links the patient to a customer account for bills.'}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={f.name.trim().length < 2} onClick={() => save.mutate()}>{initial ? 'Save' : 'Register'}</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Full name" className="col-span-2" error={errors.name}>{(p) => <Input {...p} autoFocus value={f.name} onChange={set('name')} />}</Field>
        <Field label="Mobile" optional error={errors.phone}>{(p) => <Input {...p} inputMode="tel" value={f.phone} onChange={set('phone')} />}</Field>
        <Field label="Sex" optional>{(p) => <Select {...p} value={f.gender} onChange={set('gender')}><option value="">—</option><option value="female">Female</option><option value="male">Male</option><option value="other">Other</option></Select>}</Field>
        <Field label="Date of birth" optional error={errors.dob}>{(p) => <Input {...p} type="date" value={f.dob} onChange={set('dob')} />}</Field>
        <Field label="Blood group" optional>{(p) => <Select {...p} value={f.bloodGroup} onChange={set('bloodGroup')}><option value="">—</option>{BLOOD.map((b) => <option key={b}>{b}</option>)}</Select>}</Field>
        <Field label="Known allergies" optional className="col-span-2" hint="Press Enter after each. Shown as an alert to everyone who handles this patient.">{(p) => (
          <div className="space-y-2">
            <Input {...p} value={allergy} placeholder="e.g. Penicillin" onChange={(e) => setAllergy(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && allergy.trim()) { e.preventDefault(); setAllergies([...new Set([...allergies, allergy.trim()])]); setAllergy(''); } }} />
            <div className="flex flex-wrap gap-1.5">{allergies.map((a) => <Badge key={a} tone="danger">{a}<button aria-label={`Remove ${a}`} onClick={() => setAllergies(allergies.filter((x) => x !== a))}><X className="size-3" /></button></Badge>)}</div>
          </div>
        )}</Field>
        <Field label="Address" optional className="col-span-2">{(p) => <Input {...p} value={f.address} onChange={set('address')} />}</Field>
        <Field label="Emergency contact" optional className="col-span-2">{(p) => <Input {...p} placeholder="Name and phone" value={f.emergencyContact} onChange={set('emergencyContact')} />}</Field>
      </div>
    </Drawer>
  );
}

interface Rec {
  id: string; visit?: { number: string; day: string }; doctorName: string; status: 'draft' | 'final'; createdAt: string; diagnosis?: string; complaints?: string;
  vitals?: { bpSystolic?: number; bpDiastolic?: number; pulse?: number; tempDeciC?: number; spo2?: number; weightGrams?: number };
  prescription: { drug: string; dose?: string; frequency?: string; duration?: string }[]; advice?: string; followUpOn?: string;
}

export function PatientProfilePage() {
  const { id } = useParams();
  const can = useCan();
  const [editing, setEditing] = useState(false);
  const [showClinical, setShowClinical] = useState(false);
  const r = useQuery({ queryKey: ['clinic-patient', id], queryFn: () => tenantApi.get<{ patient: Patient; customer?: { balanceMinor?: number }; visits: Visit[]; invoices: { id: string; number: string; totalMinor: number; balanceMinor: number; status: string }[] }>(`/clinic/patients/${id}`) });
  const clinical = useQuery({ queryKey: ['clinic-records', id], queryFn: () => tenantApi.get<{ items: Rec[] }>(`/clinic/patients/${id}/records`), enabled: showClinical });
  if (r.isLoading) return <Skeleton className="h-96 rounded-panel" />;
  if (r.isError) return <Panel><ErrorState error={r.error} onRetry={() => r.refetch()} /></Panel>;
  const { patient: p, visits, invoices } = r.data!;
  const inv = new Map(invoices.map((i) => [i.id, i]));
  return (
    <>
      <Link to="/app/clinic/patients" className="mb-2 inline-flex items-center gap-1 text-[13px] text-ink-3 hover:text-brand"><ArrowLeft className="size-3.5" />Patients</Link>
      <PageHeader title={p.name} description={`${p.mrn} · registered ${date(p.createdAt)}`}
        meta={<><AllergyBadge allergies={p.allergies} />{p.bloodGroup && <Badge tone="danger">{p.bloodGroup}</Badge>}<Badge>{visits.length} visits</Badge>{!!r.data!.customer?.balanceMinor && <Badge tone="warning">{money(r.data!.customer.balanceMinor)} due</Badge>}</>}
        actions={can('healthcare.patient.edit') && <Button icon={<Pencil className="size-4" />} onClick={() => setEditing(true)}>Edit details</Button>} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[320px_1fr]">
        <Panel title="Details">
          <Meta items={[
            ['Age / sex', [age(p.dob) != null ? `${age(p.dob)} years` : null, p.gender].filter(Boolean).join(' · ') || '—'], ['Date of birth', date(p.dob)], ['Mobile', p.phone ?? '—'],
            ['Allergies', p.allergies?.length ? <span className="text-danger">{p.allergies.join(', ')}</span> : 'None recorded'], ['Address', p.address ?? '—'], ['Emergency', p.emergencyContact ?? '—'],
          ]} />
        </Panel>
        <Panel title="Visit history" flush>
          {!visits.length ? <EmptyState title="No visits yet" body="Book an appointment or add a walk-in from Reception." /> : (
            <Table>
              <thead><tr><Th>Date</Th><Th>Visit</Th><Th>Doctor</Th><Th>Status</Th><Th>Billed for</Th><Th>Invoice</Th></tr></thead>
              <tbody>{visits.map((v) => {
                const i = v.invoiceId ? inv.get(v.invoiceId) : undefined;
                return (
                  <Tr key={v.id}>
                    <Td className="whitespace-nowrap">{date(v.day)}{v.start ? <span className="text-ink-3"> · {hhmm(v.start)}</span> : v.token ? <span className="text-ink-3"> · token {v.token}</span> : null}</Td>
                    <Td className="whitespace-nowrap font-mono text-2xs">{v.number}</Td>
                    <Td className="whitespace-nowrap">{v.doctorName}</Td>
                    <Td><Badge tone={VISIT[v.status].tone}>{VISIT[v.status].label}</Badge></Td>
                    <Td className="text-[12.5px] text-ink-2">{['Consultation', ...v.orders.map((o) => o.name)].join(', ')}</Td>
                    <Td className="whitespace-nowrap">{i ? <Link to={`/app/sales/${i.id}`} className="inline-flex items-center gap-1 text-brand hover:underline">{i.number}<ExternalLink className="size-3" /></Link> : <span className="text-ink-3">—</span>}</Td>
                  </Tr>
                );
              })}</tbody>
            </Table>
          )}
        </Panel>
      </div>
      {can('healthcare.record.view') && (
        <Panel className="mt-4" title={<span className="inline-flex items-center gap-1.5"><Stethoscope className="size-4 text-violet" />Clinical history</span>}
          actions={!showClinical && <Button size="sm" icon={<Lock className="size-3.5" />} onClick={() => setShowClinical(true)}>Open clinical history</Button>}>
          {!showClinical ? <p className="text-[13px] text-ink-3">Clinical notes are opened on request. Each opening is recorded in the audit log with your name.</p>
            : clinical.isLoading ? <Skeleton className="h-40" /> : clinical.isError ? <ErrorState error={clinical.error} onRetry={() => clinical.refetch()} /> : !clinical.data!.items.length ? <EmptyState title="No consultation records yet" /> : (
              <ol className="relative space-y-4 border-l border-line pl-5">
                {clinical.data!.items.map((c) => (
                  <li key={c.id} className="relative">
                    <span className="absolute top-1.5 -left-[25px] size-2.5 rounded-full bg-violet ring-4 ring-violet/15" aria-hidden />
                    <p className="text-[12.5px] text-ink-3">{date(c.visit?.day ?? c.createdAt)} · {c.doctorName} · {c.visit?.number}{c.status === 'draft' && <Badge tone="warning" className="ml-2">Draft</Badge>}</p>
                    <p className="font-medium">{c.diagnosis || 'No diagnosis recorded'}</p>
                    {c.complaints && <p className="text-[13px] text-ink-2">{c.complaints}</p>}
                    {c.vitals && <p className="mt-0.5 text-2xs text-ink-3 tabular">{[c.vitals.bpSystolic && `BP ${c.vitals.bpSystolic}/${c.vitals.bpDiastolic}`, c.vitals.pulse && `Pulse ${c.vitals.pulse}`, c.vitals.tempDeciC && `Temp ${(c.vitals.tempDeciC / 10).toFixed(1)}°C`, c.vitals.spo2 && `SpO₂ ${c.vitals.spo2}%`, c.vitals.weightGrams && `Wt ${(c.vitals.weightGrams / 1000).toFixed(1)} kg`].filter(Boolean).join(' · ')}</p>}
                    {!!c.prescription.length && <ul className="mt-1 text-[12.5px]">{c.prescription.map((rx, k) => <li key={k}>℞ {rx.drug} {[rx.dose, rx.frequency, rx.duration].filter(Boolean).join(' · ')}</li>)}</ul>}
                  </li>
                ))}
              </ol>
            )}
          <NotEmrNote className="mt-4" />
        </Panel>
      )}
      <PatientDrawer open={editing} onClose={() => setEditing(false)} initial={p} />
    </>
  );
}

