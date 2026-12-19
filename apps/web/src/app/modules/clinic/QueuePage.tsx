import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronLeft, ChevronRight, Clock, Stethoscope, UserCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { tenantApi } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { useCan, useTenant } from '../../../lib/session';
import { Badge, Button, EmptyState, ErrorState, Input, PageHeader, Panel, Select, Skeleton, minutesSince, toast, useNow } from '../../../ui';
import { AllergyBadge, NotEmrNote, VISIT, hhmm, isoDay, useDoctors, type Visit } from './shared';

/** The doctor's day: who is with them, the token queue, upcoming appointments and who has been seen. */
export function QueuePage() {
  const can = useCan();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const branchId = useTenant((s) => s.branchId);
  const me = useTenant((s) => s.session?.user.id);
  const doctors = useDoctors(branchId);
  const [doctorId, setDoctorId] = useState('');
  const [day, setDay] = useState(isoDay(new Date()));
  const now = useNow(30_000);
  useEffect(() => {
    const list = doctors.data?.items ?? [];
    if (!doctorId && list.length) setDoctorId((list.find((d) => d.userId === me) ?? list[0]!)._id);
  }, [doctors.data, doctorId, me]);
  const visits = useQuery({ queryKey: ['clinic-queue', doctorId, day], queryFn: () => tenantApi.get<{ items: Visit[] }>('/clinic/visits', { doctorId, day }), enabled: Boolean(doctorId), refetchInterval: 20_000 });
  const start = useMutation({
    mutationFn: (id: string) => tenantApi.post(`/clinic/visits/${id}/consult`),
    onSuccess: (_r, id) => { void qc.invalidateQueries({ queryKey: ['clinic-queue'] }); void navigate(`/app/clinic/visits/${id}`); },
    onError: toast.error,
  });
  const items = visits.data?.items ?? [];
  const withDoctor = items.filter((v) => v.status === 'in_consultation');
  const waiting = items.filter((v) => v.status === 'arrived').sort((a, b) => (a.token ?? 0) - (b.token ?? 0));
  const upcoming = items.filter((v) => v.status === 'booked').sort((a, b) => +new Date(a.start ?? 0) - +new Date(b.start ?? 0));
  const seen = items.filter((v) => v.status === 'completed');
  const today = isoDay(new Date());
  const shift = (n: number) => { const d = new Date(`${day}T12:00:00`); d.setDate(d.getDate() + n); setDay(isoDay(d)); };
  const doctor = doctors.data?.items.find((d) => d._id === doctorId);

  return (
    <>
      <PageHeader title="Doctor's queue" description="Patients in token order. Calling the next patient opens their consultation record."
        meta={<><Badge tone="warning">{waiting.length} waiting</Badge><Badge tone="info">{upcoming.length} still to come</Badge><Badge tone="positive">{seen.length} seen</Badge></>}
        actions={doctors.data && doctors.data.items.length > 1 && (
          <Select aria-label="Doctor" className="w-56" value={doctorId} onChange={(e) => setDoctorId(e.target.value)}>{doctors.data.items.map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}</Select>
        )} />
      <div className="mb-3 flex items-center gap-1">
        <Button size="sm" variant="ghost" aria-label="Previous day" onClick={() => shift(-1)}><ChevronLeft className="size-4" /></Button>
        <Input aria-label="Day" type="date" className="h-8 w-40" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} />
        <Button size="sm" variant="ghost" aria-label="Next day" onClick={() => shift(1)}><ChevronRight className="size-4" /></Button>
        {day !== today && <Button size="sm" onClick={() => setDay(today)}>Today</Button>}
        {doctor && <span className="ml-2 text-[13px] text-ink-3">{doctor.name} · {doctor.specialty}</span>}
      </div>
      {doctors.isLoading || (doctorId && visits.isLoading) ? <Skeleton className="h-96 rounded-panel" />
        : doctors.isError ? <Panel><ErrorState error={doctors.error} onRetry={() => doctors.refetch()} /></Panel>
        : !doctors.data!.items.length ? <Panel><EmptyState icon={<Stethoscope className="size-6" />} title="No doctors at this branch" body="Doctors are set up under Doctors & fees." /></Panel>
        : visits.isError ? <Panel><ErrorState error={visits.error} onRetry={() => visits.refetch()} /></Panel>
        : (
          <div className="grid items-start gap-3 lg:grid-cols-[1.3fr_1fr]">
            <div className="space-y-3">
              {withDoctor.map((v) => (
                <Panel key={v._id} className="border-violet/30">
                  <div className="flex items-center gap-4">
                    <span className="flex size-14 items-center justify-center rounded-[16px] bg-gradient-to-br from-violet-500 to-fuchsia-500 text-[24px] font-bold text-white shadow-md">{v.token ?? '—'}</span>
                    <div className="min-w-0 flex-1">
                      <p className="text-2xs font-semibold text-violet uppercase">With you now · {minutesSince(v.consultStartedAt ?? v.arrivedAt ?? new Date(now), now)} min</p>
                      <p className="truncate text-[17px] font-semibold">{v.patient.name}</p>
                      <div className="mt-1 flex flex-wrap gap-1.5"><Badge>{v.patient.mrn}</Badge><AllergyBadge allergies={v.patient.allergies} /></div>
                    </div>
                    <Link to={`/app/clinic/visits/${v._id}`}><Button variant="primary" icon={<Stethoscope className="size-4" />}>Continue</Button></Link>
                  </div>
                </Panel>
              ))}
              <Panel title={`Waiting · ${waiting.length}`} flush>
                {!waiting.length ? <EmptyState icon={<UserCheck className="size-6" />} title="Nobody waiting" body={upcoming.length ? `Next appointment at ${hhmm(upcoming[0]!.start)}.` : 'Reception adds patients when they arrive.'} /> : (
                  <ul className="divide-y divide-line">
                    <AnimatePresence initial={false}>
                      {waiting.map((v, i) => (
                        <motion.li key={v._id} layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className={cn('flex items-center gap-3 px-4 py-3', i === 0 && 'bg-gradient-to-r from-amber-400/15 to-transparent')}>
                          <span className={cn('flex size-11 items-center justify-center rounded-[12px] text-[18px] font-bold tabular', i === 0 ? 'bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow' : 'bg-sunken text-ink-2')}>{v.token}</span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-medium">{v.patient.name} <span className="text-2xs font-normal text-ink-3">{v.patient.mrn}</span></p>
                            <p className="flex items-center gap-1 text-2xs text-ink-3"><Clock className="size-3" />waiting {minutesSince(v.arrivedAt ?? new Date(now), now)} min · {v.kind === 'walk_in' ? 'walk-in' : `appt ${hhmm(v.start)}`}{v.purpose ? ` · ${v.purpose}` : ''}</p>
                            <AllergyBadge allergies={v.patient.allergies} />
                          </div>
                          {can('healthcare.record.edit') && <Button variant={i === 0 ? 'primary' : 'secondary'} size="sm" loading={start.isPending && start.variables === v._id} onClick={() => start.mutate(v._id)}>{i === 0 ? 'Call in' : 'Call'}</Button>}
                        </motion.li>
                      ))}
                    </AnimatePresence>
                  </ul>
                )}
              </Panel>
            </div>
            <div className="space-y-3">
              <Panel title="Appointments still to come" flush>
                {!upcoming.length ? <p className="px-4 py-4 text-[13px] text-ink-3">None.</p> : (
                  <ul className="divide-y divide-line">{upcoming.map((v) => (
                    <li key={v._id} className="flex items-center gap-3 px-4 py-2 text-[13px]"><span className="w-12 font-semibold tabular text-ink-2">{hhmm(v.start)}</span><span className="min-w-0 flex-1 truncate">{v.patient.name}</span><Badge tone="info">Not arrived</Badge></li>
                  ))}</ul>
                )}
              </Panel>
              <Panel title="Seen" flush>
                {!seen.length ? <p className="px-4 py-4 text-[13px] text-ink-3">No consultations finished yet.</p> : (
                  <ul className="divide-y divide-line">{seen.map((v) => (
                    <li key={v._id}><Link to={`/app/clinic/visits/${v._id}`} className="flex items-center gap-3 px-4 py-2 text-[13px] hover:bg-brand-soft/40"><span className="w-12 text-ink-3 tabular">{hhmm(v.completedAt)}</span><span className="min-w-0 flex-1 truncate">{v.patient.name}</span><Badge tone={VISIT.completed.tone}>{v.invoiceId ? 'Billed' : 'To bill'}</Badge></Link></li>
                  ))}</ul>
                )}
              </Panel>
              <NotEmrNote />
            </div>
          </div>
        )}
    </>
  );
}
