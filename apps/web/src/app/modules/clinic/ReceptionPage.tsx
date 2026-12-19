import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { CalendarPlus, ChevronLeft, ChevronRight, ExternalLink, Receipt, Stethoscope, Ticket, UserPlus, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { ApiError, tenantApi } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { money } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import { Badge, Button, Dialog, Drawer, EmptyState, ErrorState, Field, Input, PageHeader, Panel, Select, Skeleton, toast } from '../../../ui';
import { PaymentsEditor, QuoteBreakup, newKey, toPayments, useBillQuote, type BillQuote, type PayRow } from '../restaurant/payments';
import { PatientDrawer } from './PatientsPage';
import { AllergyBadge, NotEmrNote, PatientPicker, VISIT, WEEKDAYS, hhmm, isoDay, useClinicServices, type Doctor, type Patient, type Visit } from './shared';

interface Lane { doctor: Doctor; sessions: { start: string; end: string }[]; slots: { start: string; end: string; visitId: string | null }[] }

export function ReceptionPage() {
  const can = useCan();
  const branchId = useTenant((s) => s.branchId);
  const [day, setDay] = useState(isoDay(new Date()));
  const [booking, setBooking] = useState<{ doctor: Doctor; start: string } | null>(null);
  const [walkIn, setWalkIn] = useState(false);
  const [registering, setRegistering] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const today = isoDay(new Date());
  const r = useQuery({ queryKey: ['clinic-day', branchId, day], queryFn: () => tenantApi.get<{ lanes: Lane[]; visits: Visit[] }>('/clinic/day', { branchId: branchId ?? undefined, day }), refetchInterval: 30_000 });
  const shift = (n: number) => { const d = new Date(`${day}T12:00:00`); d.setDate(d.getDate() + n); setDay(isoDay(d)); };
  const visits = useMemo(() => r.data?.visits ?? [], [r.data]);
  const byId = useMemo(() => new Map(visits.map((v) => [v._id, v])), [visits]);
  const count = (s: Visit['status'][]) => visits.filter((v) => s.includes(v.status)).length;
  const waiting = visits.filter((v) => v.status === 'arrived' || v.status === 'in_consultation').sort((a, b) => (a.token ?? 0) - (b.token ?? 0));
  const toBill = visits.filter((v) => !v.invoiceId && v.status === 'completed');
  const current = open ? byId.get(open) : undefined;

  return (
    <>
      <PageHeader title="Reception" description="Book doctors into free slots, issue walk-in tokens, mark arrivals and bill visits. A slot can only be booked once."
        meta={<><Badge tone="info">{count(['booked'])} booked</Badge><Badge tone="warning">{count(['arrived'])} waiting</Badge><Badge tone="violet">{count(['in_consultation'])} with doctor</Badge><Badge tone="positive">{count(['completed'])} seen</Badge></>}
        actions={<>
          {can('healthcare.patient.create') && <Button icon={<UserPlus className="size-4" />} onClick={() => setRegistering(true)}>Register patient</Button>}
          {can('healthcare.appointment.create') && day === today && <Button variant="primary" icon={<Ticket className="size-4" />} onClick={() => setWalkIn(true)}>Walk-in token</Button>}
        </>} />
      <div className="mb-3 flex items-center gap-1">
        <Button size="sm" variant="ghost" aria-label="Previous day" onClick={() => shift(-1)}><ChevronLeft className="size-4" /></Button>
        <Input aria-label="Day" type="date" className="h-8 w-40" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} />
        <Button size="sm" variant="ghost" aria-label="Next day" onClick={() => shift(1)}><ChevronRight className="size-4" /></Button>
        {day !== today && <Button size="sm" onClick={() => setDay(today)}>Today</Button>}
        <span className="ml-2 text-[13px] text-ink-3">{new Date(`${day}T12:00:00`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</span>
      </div>
      {r.isLoading ? <div className="grid gap-3 lg:grid-cols-[1fr_320px]"><Skeleton className="h-[520px] rounded-panel" /><Skeleton className="h-[520px] rounded-panel" /></div>
        : r.isError ? <Panel><ErrorState error={r.error} onRetry={() => r.refetch()} /></Panel>
        : !r.data!.lanes.length ? <Panel><EmptyState icon={<Stethoscope className="size-6" />} title="No doctors set up at this branch" body="Add doctors with their weekly schedule and fee under Doctors & fees." action={can('healthcare.doctor.manage') && <Link to="/app/clinic/setup"><Button variant="primary">Set up doctors</Button></Link>} /></Panel>
        : (
          <div className="grid items-start gap-3 lg:grid-cols-[1fr_320px]">
            <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${Math.min(r.data!.lanes.length, 3)}, minmax(0, 1fr))` }}>
              {r.data!.lanes.map((lane) => {
                const walkIns = visits.filter((v) => v.doctorId === lane.doctor._id && v.kind === 'walk_in');
                return (
                  <Panel key={lane.doctor._id} flush className="overflow-hidden">
                    <header className="border-b border-line bg-gradient-to-r from-brand-soft/70 to-transparent px-4 py-3">
                      <p className="font-semibold">{lane.doctor.name}</p>
                      <p className="text-2xs text-ink-3">{lane.doctor.specialty ?? 'Doctor'} · {money(lane.doctor.consultationFeeMinor)} · {lane.doctor.slotMinutes}-min slots</p>
                      <p className="mt-1 text-2xs text-ink-2">{lane.sessions.length ? lane.sessions.map((s) => `${s.start}–${s.end}`).join(' · ') : `Not in on ${WEEKDAYS[new Date(`${day}T12:00:00`).getDay()]}`}</p>
                    </header>
                    <div className="max-h-[560px] overflow-y-auto p-2">
                      {!lane.slots.length && <p className="px-2 py-6 text-center text-[12.5px] text-ink-3">No sessions this day.</p>}
                      <ul className="grid gap-1">
                        {lane.slots.map((s) => {
                          const v = s.visitId ? byId.get(s.visitId) : undefined;
                          const past = new Date(s.end).getTime() < Date.now();
                          if (v) return (
                            <li key={s.start}>
                              <motion.button initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} onClick={() => setOpen(v._id)}
                                className={cn('flex w-full items-center gap-2 rounded-[10px] bg-gradient-to-r px-2.5 py-1.5 text-left text-white shadow-sm transition hover:brightness-110', VISIT[v.status].cls)}>
                                <span className="w-11 shrink-0 text-2xs font-semibold tabular">{hhmm(s.start)}</span>
                                <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium">{v.patient.name}</span>
                                {v.token && <span className="rounded bg-white/25 px-1 text-2xs font-semibold">T{v.token}</span>}
                                {!!v.patient.allergies?.length && <span className="rounded bg-white/25 px-1 text-2xs font-semibold" title={`Allergic: ${v.patient.allergies.join(', ')}`}>!</span>}
                              </motion.button>
                            </li>
                          );
                          return (
                            <li key={s.start}>
                              <button disabled={past || !can('healthcare.appointment.create')} onClick={() => setBooking({ doctor: lane.doctor, start: s.start })} aria-label={`Book ${lane.doctor.name} at ${hhmm(s.start)}`}
                                className="flex w-full items-center gap-2 rounded-[10px] border border-dashed border-line-strong px-2.5 py-1.5 text-left text-[12.5px] text-ink-3 transition hover:border-brand hover:bg-brand-soft/50 hover:text-brand disabled:cursor-default disabled:opacity-40 disabled:hover:border-line-strong disabled:hover:bg-transparent disabled:hover:text-ink-3">
                                <span className="w-11 shrink-0 text-2xs font-semibold tabular">{hhmm(s.start)}</span>{past ? 'Past' : 'Free'}
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                      {!!walkIns.length && (
                        <div className="mt-2 border-t border-line pt-2">
                          <p className="px-1 pb-1 text-2xs font-semibold text-ink-3 uppercase">Walk-ins</p>
                          <ul className="grid gap-1">{walkIns.map((v) => (
                            <li key={v._id}><button onClick={() => setOpen(v._id)} className={cn('flex w-full items-center gap-2 rounded-[10px] bg-gradient-to-r px-2.5 py-1.5 text-left text-white shadow-sm hover:brightness-110', VISIT[v.status].cls)}>
                              <span className="w-11 shrink-0 text-2xs font-semibold">T{v.token}</span><span className="min-w-0 flex-1 truncate text-[12.5px] font-medium">{v.patient.name}</span>
                            </button></li>
                          ))}</ul>
                        </div>
                      )}
                    </div>
                  </Panel>
                );
              })}
            </div>
            <div className="space-y-3">
              <Panel title="Queue now" flush>
                {!waiting.length ? <p className="px-4 py-5 text-[13px] text-ink-3">Nobody waiting.</p> : (
                  <ul className="divide-y divide-line">{waiting.map((v) => (
                    <li key={v._id}><button onClick={() => setOpen(v._id)} className="flex w-full items-center gap-3 px-4 py-2 text-left hover:bg-brand-soft/40">
                      <span className={cn('flex size-8 items-center justify-center rounded-[10px] bg-gradient-to-br text-[13px] font-bold text-white', VISIT[v.status].cls)}>{v.token}</span>
                      <span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-medium">{v.patient.name}</span><span className="block text-2xs text-ink-3">{v.doctorName} · {VISIT[v.status].label}</span></span>
                    </button></li>
                  ))}</ul>
                )}
              </Panel>
              <Panel title="Ready to bill" flush>
                {!toBill.length ? <p className="px-4 py-5 text-[13px] text-ink-3">Nobody is waiting to pay.</p> : (
                  <ul className="divide-y divide-line">{toBill.map((v) => (
                    <li key={v._id}><button onClick={() => setOpen(v._id)} className="flex w-full items-center gap-3 px-4 py-2 text-left hover:bg-brand-soft/40">
                      <Receipt className="size-4 text-ink-3" /><span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-medium">{v.patient.name}</span><span className="block text-2xs text-ink-3">{v.doctorName}{v.orders.length ? ` · +${v.orders.length} services` : ''}</span></span>
                      <Badge tone={VISIT[v.status].tone}>{VISIT[v.status].label}</Badge>
                    </button></li>
                  ))}</ul>
                )}
              </Panel>
            </div>
          </div>
        )}
      <BookDialog state={booking} onClose={() => setBooking(null)} branchId={branchId} />
      <WalkInDrawer open={walkIn} onClose={() => setWalkIn(false)} branchId={branchId} doctors={(r.data?.lanes ?? []).map((l) => l.doctor)} />
      <PatientDrawer open={registering} onClose={() => setRegistering(false)} />
      {current && <VisitDialog visit={current} onClose={() => setOpen(null)} />}
    </>
  );
}

function BookDialog({ state, onClose, branchId }: { state: { doctor: Doctor; start: string } | null; onClose: () => void; branchId: string | null }) {
  const qc = useQueryClient();
  const can = useCan();
  const [patient, setPatient] = useState<Patient | null>(null);
  const [purpose, setPurpose] = useState('');
  const [registering, setRegistering] = useState<string | null>(null);
  useEffect(() => { if (state) { setPatient(null); setPurpose(''); } }, [state]);
  const book = useMutation({
    mutationFn: () => tenantApi.post<Visit>('/clinic/appointments', { branchId, patientId: patient!._id, doctorId: state!.doctor._id, start: state!.start, purpose: purpose || undefined }),
    onSuccess: (v) => { toast.success(`Booked ${v.patient.name} at ${hhmm(v.start)}`); void qc.invalidateQueries({ queryKey: ['clinic-day'] }); onClose(); },
    onError: (e) => { toast.error(e); if (e instanceof ApiError && e.code === 'CONFLICT') void qc.invalidateQueries({ queryKey: ['clinic-day'] }); },
  });
  if (!state) return null;
  return (
    <>
      <Dialog open onClose={onClose} title={`Book ${state.doctor.name} · ${hhmm(state.start)}`}
        footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon={<CalendarPlus className="size-4" />} disabled={!patient} loading={book.isPending} onClick={() => book.mutate()}>Book slot</Button></>}>
        <div className="space-y-3">
          <Field label="Patient">{(p) => <PatientPicker id={p.id} value={patient} onChange={setPatient} footer={can('healthcare.patient.create') ? (q, close) => <Button size="sm" variant="ghost" icon={<UserPlus className="size-3.5" />} onClick={() => (close(), setRegistering(q))}>Register {q ? `“${q}”` : 'a new patient'}</Button> : undefined} />}</Field>
          {patient && <AllergyBadge allergies={patient.allergies} />}
          <Field label="Reason for visit" optional hint="Front-desk note, e.g. follow-up or new complaint. Clinical details go in the doctor's record.">{(p) => <Input {...p} value={purpose} onChange={(e) => setPurpose(e.target.value)} />}</Field>
        </div>
      </Dialog>
      <PatientDrawer open={registering !== null} seedName={registering ?? undefined} onClose={() => setRegistering(null)} onSaved={setPatient} />
    </>
  );
}

function WalkInDrawer({ open, onClose, branchId, doctors }: { open: boolean; onClose: () => void; branchId: string | null; doctors: Doctor[] }) {
  const qc = useQueryClient();
  const can = useCan();
  const [patient, setPatient] = useState<Patient | null>(null);
  const [doctorId, setDoctorId] = useState('');
  const [purpose, setPurpose] = useState('');
  const [registering, setRegistering] = useState<string | null>(null);
  const [issued, setIssued] = useState<Visit | null>(null);
  useEffect(() => { if (open) { setPatient(null); setPurpose(''); setIssued(null); setDoctorId((d) => d || doctors[0]?._id || ''); } }, [open, doctors]);
  const add = useMutation({
    mutationFn: () => tenantApi.post<Visit>('/clinic/walk-ins', { branchId, patientId: patient!._id, doctorId, purpose: purpose || undefined }),
    onSuccess: (v) => { setIssued(v); void qc.invalidateQueries({ queryKey: ['clinic-day'] }); },
    onError: toast.error,
  });
  return (
    <>
      <Drawer open={open} onClose={onClose} title="Walk-in token" subtitle="The patient joins the doctor's queue now, in token order."
        footer={issued ? <Button variant="primary" onClick={onClose}>Done</Button> : <><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!patient || !doctorId} loading={add.isPending} onClick={() => add.mutate()}>Issue token</Button></>}>
        {issued ? (
          <div className="py-8 text-center">
            <p className="text-[13px] text-ink-3">{issued.doctorName}</p>
            <p className="my-2 text-[64px] leading-none font-bold tracking-tight text-brand tabular">{issued.token}</p>
            <p className="font-medium">{issued.patient.name}</p>
            <p className="text-2xs text-ink-3">{issued.patient.mrn} · {issued.number}</p>
          </div>
        ) : (
          <div className="space-y-3">
            <Field label="Patient">{(p) => <PatientPicker id={p.id} value={patient} onChange={setPatient} footer={can('healthcare.patient.create') ? (q, close) => <Button size="sm" variant="ghost" icon={<UserPlus className="size-3.5" />} onClick={() => (close(), setRegistering(q))}>Register {q ? `“${q}”` : 'a new patient'}</Button> : undefined} />}</Field>
            {patient && <AllergyBadge allergies={patient.allergies} />}
            <Field label="Doctor">{(p) => <Select {...p} value={doctorId} onChange={(e) => setDoctorId(e.target.value)}>{doctors.map((d) => <option key={d._id} value={d._id}>{d.name} · {money(d.consultationFeeMinor)}</option>)}</Select>}</Field>
            <Field label="Reason for visit" optional>{(p) => <Input {...p} value={purpose} onChange={(e) => setPurpose(e.target.value)} />}</Field>
          </div>
        )}
      </Drawer>
      <PatientDrawer open={registering !== null} seedName={registering ?? undefined} onClose={() => setRegistering(null)} onSaved={setPatient} />
    </>
  );
}

type Quote = BillQuote & { feeMinor: number; followUp: boolean; lines: { productId: string; name?: string; qtyMilli: number }[] };

function VisitDialog({ visit: v, onClose }: { visit: Visit; onClose: () => void }) {
  const can = useCan();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [billing, setBilling] = useState(false);
  const [extra, setExtra] = useState<string[]>([]);
  const [waive, setWaive] = useState(false);
  const services = useClinicServices(billing);
  const body = useMemo(() => ({ extra: extra.map((productId) => ({ productId, qtyMilli: 1000 })), waiveFee: waive }), [extra, waive]);
  const quote = useBillQuote(`/clinic/visits/${v._id}/bill`, body, billing && !v.invoiceId);
  const q = quote.data as Quote | undefined;
  const due = q?.totalMinor ?? 0;
  const [rows, setRows] = useState<PayRow[]>([{ method: 'cash', amountMinor: 0 }]);
  useEffect(() => setRows((r) => (r.length === 1 ? [{ ...r[0]!, amountMinor: due }] : r)), [due]);
  const [key] = useState(newKey);
  const [inv, setInv] = useState<{ _id: string; number: string; totalMinor: number } | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ['clinic-day'] });
  const status = useMutation({ mutationFn: (s: string) => tenantApi.post<Visit>(`/clinic/visits/${v._id}/status`, { status: s }), onSuccess: (x) => (refresh(), toast.success(x.status === 'arrived' ? `Arrived · token ${x.token}` : 'Updated'), onClose()), onError: toast.error });
  const bill = useMutation({
    mutationFn: () => { const p = toPayments(rows); return tenantApi.post<{ _id: string; number: string; totalMinor: number }>(`/clinic/visits/${v._id}/bill`, { ...body, payments: p.payments, tenderedMinor: p.tenderedMinor }, { 'idempotency-key': key }); },
    onSuccess: (r) => (setInv(r), refresh(), toast.success(`Invoice ${r.number}`)),
    onError: toast.error,
  });
  const billable = !v.invoiceId && ['arrived', 'in_consultation', 'completed'].includes(v.status) && can('pos.sale.create');
  return (
    <Dialog open onClose={onClose} wide={billing} title={`${v.patient.name} · ${v.kind === 'walk_in' ? `token ${v.token}` : hhmm(v.start)}`}
      footer={inv ? <><Link to={`/app/sales/${inv._id}`}><Button icon={<ExternalLink className="size-4" />}>Open invoice</Button></Link><Button variant="primary" onClick={onClose}>Done</Button></>
        : billing ? <><Button onClick={() => setBilling(false)}>Back</Button><Button variant="primary" disabled={!q} loading={bill.isPending} onClick={() => bill.mutate()}>Create invoice</Button></>
        : <>
          {can('healthcare.appointment.edit') && v.status === 'booked' && <>
            <Button variant="ghost" className="mr-auto text-danger" onClick={() => status.mutate('cancelled')}>Cancel booking</Button>
            <Button variant="ghost" onClick={() => status.mutate('no_show')}>No-show</Button>
            <Button loading={status.isPending} onClick={() => status.mutate('arrived')}>Mark arrived</Button>
          </>}
          {can('healthcare.appointment.edit') && v.status === 'arrived' && !v.invoiceId && <Button variant="ghost" className="mr-auto text-danger" onClick={() => status.mutate('cancelled')}>Left without consulting</Button>}
          {can('healthcare.record.edit') && ['arrived', 'in_consultation', 'completed'].includes(v.status) && <Button icon={<Stethoscope className="size-4" />} onClick={() => navigate(`/app/clinic/visits/${v._id}`)}>{v.status === 'completed' ? 'Record' : 'Consult'}</Button>}
          {billable && <Button variant="primary" icon={<Receipt className="size-4" />} onClick={() => setBilling(true)}>Bill</Button>}
          {v.invoiceId && <Link to={`/app/sales/${v.invoiceId}`}><Button icon={<ExternalLink className="size-4" />}>{v.invoiceNumber ?? 'Invoice'}</Button></Link>}
        </>}>
      {inv ? <div className="text-center"><p className="text-[13px] text-ink-3">{inv.number}</p><p className="text-[30px] font-semibold tabular">{money(inv.totalMinor)}</p></div> : (
        <div className="space-y-3 text-[13px]">
          <div className="flex flex-wrap gap-1.5"><Badge tone={VISIT[v.status].tone}>{VISIT[v.status].label}</Badge><Badge>{v.patient.mrn}</Badge><Badge>{v.doctorName}</Badge>{v.patient.phone && <Badge>{v.patient.phone}</Badge>}<AllergyBadge allergies={v.patient.allergies} /></div>
          {v.purpose && <p className="text-ink-2">Reason: {v.purpose}</p>}
          <Link to={`/app/clinic/patients/${v.patientId}`} className="inline-flex items-center gap-1 text-brand hover:underline">Patient profile & visit history<ExternalLink className="size-3" /></Link>
          {billing && (
            <>
              <ul className="divide-y divide-line rounded-[12px] bg-sunken/50">
                <li className="flex items-center justify-between px-3 py-2">
                  <span>{q?.followUp ? 'Follow-up consultation' : 'Consultation'} — {v.doctorName}</span>
                  <span className="flex items-center gap-2"><span className={cn('tabular', waive && 'line-through text-ink-3')}>{money(q?.feeMinor)}</span>
                    <label className="flex items-center gap-1 text-2xs text-ink-3"><input type="checkbox" checked={waive} onChange={(e) => setWaive(e.target.checked)} />Waive</label></span>
                </li>
                {v.orders.map((o) => <li key={o.productId} className="flex justify-between px-3 py-2"><span>{o.name} <span className="text-2xs text-ink-3">ordered by doctor</span></span></li>)}
                {extra.map((id) => { const s = services.data?.items.find((x) => x._id === id); return <li key={id} className="flex items-center justify-between px-3 py-2"><span>{s?.name}</span><span className="flex items-center gap-2 tabular">{money(s?.salePriceMinor)}<button aria-label={`Remove ${s?.name}`} onClick={() => setExtra(extra.filter((x) => x !== id))}><X className="size-3.5 text-ink-3" /></button></span></li>; })}
              </ul>
              <Field label="Add a service" optional>{(p) => (
                <Select {...p} value="" onChange={(e) => e.target.value && setExtra([...extra, e.target.value])}>
                  <option value="">Lab test or procedure…</option>
                  {(services.data?.items ?? []).filter((s) => !extra.includes(s._id) && !v.orders.some((o) => o.productId === s._id)).map((s) => <option key={s._id} value={s._id}>{s.name} · {money(s.salePriceMinor)}</option>)}
                </Select>
              )}</Field>
              <div className="rounded-[12px] bg-sunken/70 p-3">{quote.isError ? <ErrorState error={quote.error} /> : <QuoteBreakup q={q} />}</div>
              <PaymentsEditor rows={rows} onChange={setRows} dueMinor={due} />
            </>
          )}
          {can('healthcare.record.view') && <NotEmrNote />}
        </div>
      )}
    </Dialog>
  );
}
