import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, FlaskConical, Lock, Pill, Plus, Save, Stethoscope, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ApiError, tenantApi } from '../../../lib/api';
import { dateTime } from '../../../lib/format';
import { useCan } from '../../../lib/session';
import { Badge, Button, Dialog, EmptyState, ErrorState, Field, Input, PageHeader, Panel, ProductPicker, Select, Skeleton, toast } from '../../../ui';
import { AllergyBadge, NotEmrNote, VISIT, hhmm, useClinicServices, type Visit } from './shared';

interface Rx { productId?: string | null; drug: string; dose?: string; frequency?: string; duration?: string; instructions?: string }
interface Vitals { bpSystolic?: number | null; bpDiastolic?: number | null; pulse?: number | null; respRate?: number | null; spo2?: number | null; tempDeciC?: number | null; weightGrams?: number | null; heightCm?: number | null }
interface Record_ {
  id: string; status: 'draft' | 'final'; vitals?: Vitals; complaints?: string; history?: string; examination?: string; diagnosis?: string; notes?: string; advice?: string; followUpOn?: string | null;
  prescription: Rx[]; finalisedAt?: string; finalisedBy?: string; addenda: { at: string; by: string; text: string }[]; doctorName?: string; updatedByName?: string;
}

const TEXT = ['complaints', 'history', 'examination', 'diagnosis', 'notes', 'advice'] as const;
const LABEL: Record<(typeof TEXT)[number], string> = { complaints: 'Presenting complaints', history: 'History', examination: 'Examination findings', diagnosis: 'Diagnosis / impression', notes: 'Clinical notes', advice: 'Advice to patient' };
const FREQ = ['1-0-0', '0-0-1', '1-0-1', '1-1-1', '0-1-0', 'SOS', 'Once a week'];

/** vitals form state is text so a half-typed number is not lost */
type VText = Record<'bpSystolic' | 'bpDiastolic' | 'pulse' | 'respRate' | 'spo2' | 'temp' | 'weight' | 'heightCm', string>;
const toText = (v?: Vitals): VText => ({
  bpSystolic: v?.bpSystolic?.toString() ?? '', bpDiastolic: v?.bpDiastolic?.toString() ?? '', pulse: v?.pulse?.toString() ?? '', respRate: v?.respRate?.toString() ?? '', spo2: v?.spo2?.toString() ?? '',
  temp: v?.tempDeciC ? (v.tempDeciC / 10).toFixed(1) : '', weight: v?.weightGrams ? (v.weightGrams / 1000).toString() : '', heightCm: v?.heightCm?.toString() ?? '',
});
const int = (s: string) => (s.trim() === '' || isNaN(Number(s)) ? null : Math.round(Number(s)));
const fromText = (t: VText): Vitals => ({
  bpSystolic: int(t.bpSystolic), bpDiastolic: int(t.bpDiastolic), pulse: int(t.pulse), respRate: int(t.respRate), spo2: int(t.spo2),
  tempDeciC: t.temp.trim() ? Math.round(Number(t.temp) * 10) : null, weightGrams: t.weight.trim() ? Math.round(Number(t.weight) * 1000) : null, heightCm: int(t.heightCm),
});

export function ConsultationPage() {
  const { id } = useParams();
  const can = useCan();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const r = useQuery({ queryKey: ['clinic-record', id], queryFn: () => tenantApi.get<{ visit: Visit; record: Record_ | null }>(`/clinic/visits/${id}/record`), refetchOnWindowFocus: false });
  const services = useClinicServices();
  const [vitals, setVitals] = useState<VText>(toText());
  const [text, setText] = useState<Record<(typeof TEXT)[number], string>>({ complaints: '', history: '', examination: '', diagnosis: '', notes: '', advice: '' });
  const [rx, setRx] = useState<Rx[]>([]);
  const [orders, setOrders] = useState<string[]>([]);
  const [followUp, setFollowUp] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState(false);
  const [addendum, setAddendum] = useState('');
  const [loadedFor, setLoadedFor] = useState('');
  useEffect(() => {
    const rec = r.data?.record;
    const key = `${r.data?.visit.id}:${rec?.id ?? 'none'}`;
    if (!r.data || loadedFor === key) return;
    setLoadedFor(key);
    setVitals(toText(rec?.vitals));
    setText({ complaints: rec?.complaints ?? '', history: rec?.history ?? '', examination: rec?.examination ?? '', diagnosis: rec?.diagnosis ?? '', notes: rec?.notes ?? '', advice: rec?.advice ?? '' });
    setRx(rec?.prescription ?? []);
    setOrders(r.data.visit.orders.map((o) => o.productId));
    setFollowUp(rec?.followUpOn ?? '');
  }, [r.data, loadedFor]);

  const start = useMutation({ mutationFn: () => tenantApi.post(`/clinic/visits/${id}/consult`), onSuccess: () => { setLoadedFor(''); void qc.invalidateQueries({ queryKey: ['clinic-record', id] }); }, onError: toast.error });
  const save = useMutation({
    mutationFn: (finalise: boolean) => tenantApi.put<{ visit: Visit; record: Record_ }>(`/clinic/visits/${id}/record`, {
      vitals: fromText(vitals), ...Object.fromEntries(TEXT.map((k) => [k, text[k] || undefined])), followUpOn: followUp || null,
      prescription: rx.filter((x) => x.drug.trim()).map((x) => ({ ...x, productId: x.productId || undefined, dose: x.dose || undefined, frequency: x.frequency || undefined, duration: x.duration || undefined, instructions: x.instructions || undefined })),
      orders: orders.map((productId) => ({ productId, qtyMilli: 1000 })), finalise,
    }),
    onSuccess: (out, finalise) => {
      setErrors({});
      qc.setQueryData(['clinic-record', id], out);
      void qc.invalidateQueries({ queryKey: ['clinic-queue'] });
      toast.success(finalise ? 'Consultation completed' : 'Saved');
      if (finalise) { setConfirm(false); void navigate('/app/clinic/queue'); }
    },
    onError: (e) => { if (e instanceof ApiError && e.details?.fields) setErrors(e.details.fields); toast.error(e); setConfirm(false); },
  });
  const addNote = useMutation({ mutationFn: () => tenantApi.post(`/clinic/visits/${id}/record/addenda`, { text: addendum }), onSuccess: () => { setAddendum(''); setLoadedFor(''); void qc.invalidateQueries({ queryKey: ['clinic-record', id] }); toast.success('Addendum added'); }, onError: toast.error });

  if (r.isLoading) return <Skeleton className="h-[600px] rounded-panel" />;
  if (r.isError) return <Panel><ErrorState error={r.error} onRetry={() => r.refetch()} /></Panel>;
  const { visit: v, record: rec } = r.data!;
  const editable = v.status === 'in_consultation' && rec?.status === 'draft' && can('healthcare.record.edit');
  const final = rec?.status === 'final';
  const setV = (k: keyof VText) => (e: React.ChangeEvent<HTMLInputElement>) => setVitals({ ...vitals, [k]: e.target.value });
  const vital = (k: keyof VText, label: string, unit: string, inputMode: 'numeric' | 'decimal' = 'numeric') => (
    <Field label={label} error={errors[`vitals.${k === 'temp' ? 'tempDeciC' : k === 'weight' ? 'weightGrams' : k}`]}>{(p) => (
      <div className="relative"><Input {...p} inputMode={inputMode} disabled={!editable} value={vitals[k]} onChange={setV(k)} className="pr-10 tabular" /><span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-2xs text-ink-3">{unit}</span></div>
    )}</Field>
  );

  return (
    <>
      <Link to="/app/clinic/queue" className="mb-2 inline-flex items-center gap-1 text-[13px] text-ink-3 hover:text-brand"><ArrowLeft className="size-3.5" />Doctor's queue</Link>
      <PageHeader title={v.patient.name} description={`${v.patient.mrn} · ${v.number} · ${v.doctorName} · ${v.kind === 'walk_in' ? `token ${v.token}` : `appointment ${hhmm(v.start)}`}`}
        meta={<><Badge tone={VISIT[v.status].tone}>{VISIT[v.status].label}</Badge><AllergyBadge allergies={v.patient.allergies} />{v.purpose && <Badge>Reason: {v.purpose}</Badge>}{final && <Badge tone="positive"><Lock className="size-3" />Final · {rec?.finalisedBy}</Badge>}</>}
        actions={editable ? <>
          <Button icon={<Save className="size-4" />} loading={save.isPending && save.variables === false} onClick={() => save.mutate(false)}>Save draft</Button>
          <Button variant="primary" icon={<CheckCircle2 className="size-4" />} onClick={() => setConfirm(true)}>Complete consultation</Button>
        </> : v.status === 'arrived' && can('healthcare.record.edit') ? <Button variant="primary" icon={<Stethoscope className="size-4" />} loading={start.isPending} onClick={() => start.mutate()}>Start consultation</Button> : undefined} />
      {!rec ? (
        <Panel><EmptyState icon={<Stethoscope className="size-6" />} title={v.status === 'booked' ? 'The patient has not arrived yet' : v.status === 'arrived' ? 'Start the consultation to open the record' : 'No consultation record for this visit'} body={v.status === 'booked' ? 'Reception marks arrival; the patient then joins your queue.' : undefined} /></Panel>
      ) : (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[1fr_340px]">
          <div className="space-y-4">
            <Panel title="Vitals">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {vital('bpSystolic', 'BP systolic', 'mmHg')}{vital('bpDiastolic', 'BP diastolic', 'mmHg')}{vital('pulse', 'Pulse', '/min')}{vital('spo2', 'SpO₂', '%')}
                {vital('temp', 'Temperature', '°C', 'decimal')}{vital('respRate', 'Resp. rate', '/min')}{vital('weight', 'Weight', 'kg', 'decimal')}{vital('heightCm', 'Height', 'cm')}
              </div>
            </Panel>
            <Panel title="Assessment">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {TEXT.map((k) => (
                  <Field key={k} label={LABEL[k]} optional={k !== 'diagnosis'} error={errors[k]} className={k === 'notes' ? 'md:col-span-2' : ''}>{(p) => (
                    <textarea id={p.id} aria-describedby={p["aria-describedby"]} disabled={!editable} rows={k === 'notes' ? 4 : 3} value={text[k]} onChange={(e) => setText({ ...text, [k]: e.target.value })}
                      className="w-full rounded-control border border-line-strong bg-solid/90 px-3 py-2 text-[13.5px] focus:border-brand focus:ring-4 focus:ring-brand/15 focus:outline-none disabled:bg-sunken disabled:text-ink-2" />
                  )}</Field>
                ))}
              </div>
            </Panel>
            <Panel title={<span className="inline-flex items-center gap-1.5"><Pill className="size-4 text-accent" />Prescription</span>}
              actions={editable && <Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => setRx([...rx, { drug: '', frequency: '1-0-1' }])}>Add medicine</Button>}>
              {!rx.length ? <p className="text-[13px] text-ink-3">No medicines prescribed.</p> : (
                <div className="space-y-2">
                  {rx.map((x, i) => (
                    <div key={i} className="grid grid-cols-12 items-end gap-2 rounded-control bg-sunken/50 p-2">
                      <Field label={`Medicine ${i + 1}`} className="col-span-12 md:col-span-4" error={errors[`prescription.${i}.drug`]}>{(p) => editable ? (
                        <div className="space-y-1">
                          <Input {...p} value={x.drug} placeholder="Name and strength" onChange={(e) => setRx(rx.map((y, j) => (j === i ? { ...y, drug: e.target.value, productId: null } : y)))} />
                          <ProductPicker kinds="medicine,standard" value={null} placeholder="…or pick from the catalogue" onChange={(prod) => prod && setRx(rx.map((y, j) => (j === i ? { ...y, drug: prod.name, productId: prod.id } : y)))} />
                        </div>
                      ) : <p className="py-1.5 text-[13px] font-medium">{x.drug}{x.productId && <Badge tone="accent" className="ml-1">In stock list</Badge>}</p>}</Field>
                      <Field label="Dose" className="col-span-4 md:col-span-2">{(p) => <Input {...p} disabled={!editable} value={x.dose ?? ''} placeholder="1 tab" onChange={(e) => setRx(rx.map((y, j) => (j === i ? { ...y, dose: e.target.value } : y)))} />}</Field>
                      <Field label="Frequency" className="col-span-4 md:col-span-2">{(p) => <Select {...p} disabled={!editable} value={x.frequency ?? ''} onChange={(e) => setRx(rx.map((y, j) => (j === i ? { ...y, frequency: e.target.value } : y)))}><option value="">—</option>{FREQ.map((f) => <option key={f}>{f}</option>)}</Select>}</Field>
                      <Field label="Duration" className="col-span-4 md:col-span-2">{(p) => <Input {...p} disabled={!editable} value={x.duration ?? ''} placeholder="5 days" onChange={(e) => setRx(rx.map((y, j) => (j === i ? { ...y, duration: e.target.value } : y)))} />}</Field>
                      <div className="col-span-12 flex items-end gap-2 md:col-span-2">
                        <Field label="Instructions" className="flex-1">{(p) => <Input {...p} disabled={!editable} value={x.instructions ?? ''} placeholder="After food" onChange={(e) => setRx(rx.map((y, j) => (j === i ? { ...y, instructions: e.target.value } : y)))} />}</Field>
                        {editable && <button aria-label={`Remove medicine ${i + 1}`} onClick={() => setRx(rx.filter((_, j) => j !== i))} className="mb-2 rounded p-1 text-ink-3 hover:text-danger"><Trash2 className="size-4" /></button>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Panel>
          </div>
          <div className="space-y-4">
            <Panel title={<span className="inline-flex items-center gap-1.5"><FlaskConical className="size-4 text-info" />Tests & procedures</span>}>
              <p className="mb-2 text-2xs text-ink-3">Ordered items go to reception for billing on this visit. Only their names are shared.</p>
              <ul className="mb-2 space-y-1">
                {orders.map((oid) => { const s = services.data?.items.find((x) => x.id === oid); return (
                  <li key={oid} className="flex items-center justify-between rounded-control bg-sunken/60 px-2.5 py-1.5 text-[13px]">{s?.name ?? v.orders.find((o) => o.productId === oid)?.name}{editable && <button aria-label="Remove" onClick={() => setOrders(orders.filter((x) => x !== oid))}><Trash2 className="size-3.5 text-ink-3 hover:text-danger" /></button>}</li>
                ); })}
                {!orders.length && <li className="text-[13px] text-ink-3">None ordered.</li>}
              </ul>
              {editable && <Select aria-label="Order a test or procedure" value="" onChange={(e) => e.target.value && setOrders([...orders, e.target.value])}>
                <option value="">Order a test or procedure…</option>
                {(services.data?.items ?? []).filter((s) => !orders.includes(s.id)).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>}
            </Panel>
            <Panel title="Follow-up">
              <Field label="Review on" optional>{(p) => <Input {...p} type="date" disabled={!editable} value={followUp} onChange={(e) => setFollowUp(e.target.value)} />}</Field>
            </Panel>
            {final && (
              <Panel title="Addenda">
                <p className="mb-2 text-2xs text-ink-3">Finalised on {dateTime(rec.finalisedAt)}. The record is not edited after that; add a dated note instead.</p>
                <ul className="mb-3 space-y-2">{rec.addenda.map((a, i) => <li key={i} className="rounded-control bg-sunken/60 p-2 text-[13px]"><p>{a.text}</p><p className="mt-0.5 text-2xs text-ink-3">{a.by} · {dateTime(a.at)}</p></li>)}</ul>
                {can('healthcare.record.edit') && <div className="flex gap-2"><Input aria-label="Addendum" value={addendum} placeholder="e.g. Lab report reviewed — normal" onChange={(e) => setAddendum(e.target.value)} /><Button disabled={addendum.trim().length < 3} loading={addNote.isPending} onClick={() => addNote.mutate()}>Add</Button></div>}
              </Panel>
            )}
            <NotEmrNote />
          </div>
        </div>
      )}
      <Dialog open={confirm} onClose={() => setConfirm(false)} title="Complete this consultation?"
        footer={<><Button onClick={() => setConfirm(false)}>Keep editing</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate(true)}>Complete</Button></>}>
        <p className="text-[13px]">The record becomes final and the patient leaves your queue. Later corrections are added as dated addenda. {orders.length ? `${orders.length} ordered item(s) go to reception for billing.` : ''}</p>
      </Dialog>
    </>
  );
}
