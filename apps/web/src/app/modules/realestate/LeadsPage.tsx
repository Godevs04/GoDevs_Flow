import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlarmClock, CalendarPlus, Home, MapPin, Phone, Plus, SquareKanban, UserRound } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { ApiError, tenantApi } from '../../../lib/api';
import { date, dateTime, money } from '../../../lib/format';
import { cn } from '../../../lib/cn';
import { useCan, useTenant } from '../../../lib/session';
import { Badge, Button, Dialog, Drawer, EmptyState, ErrorState, Field, Input, Meta, MoneyInput, PageHeader, SearchInput, Select, Skeleton, toast, useDebounced } from '../../../ui';
import { BookingDrawer } from './BookingDrawer';
import { type Lead, type LeadStage, type Partner, type Project, type Unit, SOURCE_LABEL, STAGES, unitLabel, useProjects } from './shared';

interface LeadsData { items: Lead[]; staff: { _id: string; name: string; designation?: string }[]; partners: Partner[]; sources: string[] }
const OPEN: LeadStage[] = ['new', 'contacted', 'visit_scheduled', 'visited', 'negotiation'];

export function LeadsPage() {
  const can = useCan();
  const qc = useQueryClient();
  const projects = useProjects();
  const [q, setQ] = useState('');
  const [projectId, setProjectId] = useState('');
  const [assignedTo, setAssignedTo] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [losing, setLosing] = useState<Lead | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<LeadStage | null>(null);
  const dq = useDebounced(q);
  const leads = useQuery({ queryKey: ['re-leads', dq, projectId, assignedTo], queryFn: () => tenantApi.get<LeadsData>('/re/leads', { q: dq, projectId: projectId || undefined, assignedTo: assignedTo || undefined }), placeholderData: (p) => p });
  const move = useMutation({
    mutationFn: (v: { lead: Lead; stage: LeadStage; lostReason?: string }) => tenantApi.post(`/re/leads/${v.lead._id}/stage`, { stage: v.stage, lostReason: v.lostReason }),
    onMutate: async (v) => {
      await qc.cancelQueries({ queryKey: ['re-leads'] });
      const key = ['re-leads', dq, projectId, assignedTo];
      const prev = qc.getQueryData<LeadsData>(key);
      if (prev) qc.setQueryData<LeadsData>(key, { ...prev, items: prev.items.map((l) => (l._id === v.lead._id ? { ...l, stage: v.stage } : l)) });
      return { prev, key };
    },
    onError: (e, _v, c) => { if (c?.prev) qc.setQueryData(c.key, c.prev); toast.error(e); },
    onSettled: () => qc.invalidateQueries({ queryKey: ['re-leads'] }),
  });
  const requestMove = (lead: Lead, stage: LeadStage) => {
    if (lead.stage === stage) return;
    if (stage === 'booked') { setOpen(lead._id); toast.error(new Error('Book a unit from the lead to move it to Booked')); return; }
    if (stage === 'lost') { setLosing(lead); return; }
    move.mutate({ lead, stage });
  };
  const items = leads.data?.items ?? [];
  const current = items.find((l) => l._id === open) ?? null;
  const editable = can('real-estate.lead.edit');
  return (
    <>
      <PageHeader title="Leads" description="Drag a card to move its stage, or use its stage menu. Booked is reached by booking a unit."
        actions={can('real-estate.lead.create') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>New lead</Button>} />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <SearchInput value={q} onChange={setQ} placeholder="Name, phone or requirement" />
        <Select aria-label="Project" className="w-48" value={projectId} onChange={(e) => setProjectId(e.target.value)}><option value="">All projects</option>{projects.data?.items.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}</Select>
        <Select aria-label="Salesperson" className="w-48" value={assignedTo} onChange={(e) => setAssignedTo(e.target.value)}><option value="">Everyone</option>{leads.data?.staff.map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}</Select>
        {leads.data && <span className="ml-auto text-[13px] text-ink-3">{items.filter((l) => OPEN.includes(l.stage)).length} open · {items.filter((l) => l.followUpDue).length} follow-ups due</span>}
      </div>
      {leads.isLoading ? <div className="grid grid-cols-7 gap-3">{STAGES.map((s) => <Skeleton key={s.key} className="h-96" />)}</div>
        : leads.isError ? <ErrorState error={leads.error} onRetry={() => leads.refetch()} />
        : !items.length && !dq && !projectId && !assignedTo ? <EmptyState icon={<SquareKanban className="size-6" />} title="No leads yet" body="Add walk-ins, portal enquiries and partner referrals here." />
        : (
          <div className="flex gap-3 overflow-x-auto pb-3">
            {STAGES.map((s) => {
              const col = items.filter((l) => l.stage === s.key);
              const value = col.reduce((a, l) => a + (l.budgetMinor ?? 0), 0);
              return (
                <section key={s.key} aria-label={`${s.label}: ${col.length}`}
                  onDragOver={(e) => { if (dragging && editable && s.key !== 'booked') { e.preventDefault(); setOver(s.key); } }}
                  onDragLeave={() => setOver((o) => (o === s.key ? null : o))}
                  onDrop={(e) => { e.preventDefault(); const l = items.find((x) => x._id === dragging); setOver(null); setDragging(null); if (l) requestMove(l, s.key); }}
                  className={cn('glass flex w-[250px] shrink-0 flex-col rounded-panel transition', over === s.key && 'ring-2 ring-brand/50')}>
                  <header className="flex items-center justify-between gap-2 border-b border-line px-3 py-2.5">
                    <span className="flex items-center gap-2 text-[13px] font-semibold"><Badge tone={s.tone}>{col.length}</Badge>{s.label}</span>
                    {value > 0 && <span className="text-2xs text-ink-3 tabular" title="Sum of stated budgets">{money(value)}</span>}
                  </header>
                  <ol className="flex max-h-[calc(100vh-260px)] min-h-24 flex-col gap-2 overflow-y-auto p-2">
                    {col.map((l) => (
                      <li key={l._id} draggable={editable && l.stage !== 'booked'} onDragStart={(e) => { setDragging(l._id); e.dataTransfer.effectAllowed = 'move'; }} onDragEnd={() => (setDragging(null), setOver(null))}
                        className={cn('rounded-[12px] border border-white/70 bg-solid/95 p-2.5 shadow-sm', dragging === l._id && 'opacity-50', editable && l.stage !== 'booked' && 'cursor-grab')}>
                        <button className="block w-full text-left" onClick={() => setOpen(l._id)}>
                          <span className="flex items-start justify-between gap-1"><span className="font-medium">{l.name}</span>{l.followUpDue && <AlarmClock className="size-3.5 shrink-0 text-danger" aria-label="Follow-up due" />}</span>
                          <span className="block text-2xs text-ink-3">{SOURCE_LABEL[l.source] ?? l.source}{l.assignedName ? ` · ${l.assignedName}` : ''}</span>
                          {l.requirement && <span className="mt-1 line-clamp-2 block text-[12px] text-ink-2">{l.requirement}</span>}
                          <span className="mt-1 flex items-center justify-between text-2xs text-ink-3">
                            <span>{l.budgetMinor ? money(l.budgetMinor) : ''}</span>
                            <span>{l.stage === 'lost' ? (l.lostReason ?? '') : l.nextFollowUp ? `next ${date(l.nextFollowUp)}` : ''}</span>
                          </span>
                        </button>
                        {editable && l.stage !== 'booked' && (
                          <Select aria-label={`Move ${l.name} to stage`} className="mt-2 h-7 text-[12px]" value={l.stage} onChange={(e) => requestMove(l, e.target.value as LeadStage)}>
                            {STAGES.filter((x) => x.key !== 'booked').map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
                          </Select>
                        )}
                      </li>
                    ))}
                    {!col.length && <li className="px-2 py-6 text-center text-2xs text-ink-3">{s.key === 'booked' || s.key === 'lost' ? 'Last 60 days' : 'None'}</li>}
                  </ol>
                </section>
              );
            })}
          </div>
        )}
      <LostDialog lead={losing} onClose={() => setLosing(null)} onConfirm={(reason) => { if (losing) move.mutate({ lead: losing, stage: 'lost', lostReason: reason }); setLosing(null); }} />
      <NewLeadDrawer open={creating} onClose={() => setCreating(false)} data={leads.data} projects={projects.data?.items ?? []} />
      <LeadDrawer lead={current} onClose={() => setOpen(null)} data={leads.data} projects={projects.data?.items ?? []} />
    </>
  );
}

function LostDialog({ lead, onClose, onConfirm }: { lead: Lead | null; onClose: () => void; onConfirm: (reason: string) => void }) {
  const [reason, setReason] = useState('');
  return (
    <Dialog open={!!lead} onClose={onClose} title={`Mark ${lead?.name ?? ''} as lost`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="danger" disabled={reason.trim().length < 3} onClick={() => (onConfirm(reason), setReason(''))}>Mark lost</Button></>}>
      <Field label="Why was this lead lost?">{(p) => <Input {...p} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Bought elsewhere" />}</Field>
    </Dialog>
  );
}

function NewLeadDrawer({ open, onClose, data, projects }: { open: boolean; onClose: () => void; data?: LeadsData; projects: Project[] }) {
  const qc = useQueryClient();
  const branchId = useTenant((s) => s.branchId);
  const blank = { name: '', phone: '', email: '', source: 'walk_in', channelPartnerId: '', assignedTo: '', projectId: '', requirement: '', nextFollowUp: '', note: '' };
  const [f, setF] = useState(blank);
  const [budget, setBudget] = useState<number | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: keyof typeof blank) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const m = useMutation({
    mutationFn: () => tenantApi.post('/re/leads', { branchId, name: f.name, phone: f.phone || undefined, email: f.email || undefined, source: f.source, channelPartnerId: f.channelPartnerId || undefined, assignedTo: f.assignedTo || undefined, projectId: f.projectId || undefined, requirement: f.requirement || undefined, budgetMinor: budget ?? undefined, nextFollowUp: f.nextFollowUp ? new Date(f.nextFollowUp).toISOString() : undefined, note: f.note || undefined }),
    onSuccess: () => { toast.success('Lead added'); void qc.invalidateQueries({ queryKey: ['re-leads'] }); setF(blank); setBudget(null); setErrors({}); onClose(); },
    onError: (e) => { if (e instanceof ApiError && e.details?.fields) setErrors(e.details.fields); toast.error(e); },
  });
  return (
    <Drawer open={open} onClose={onClose} title="New lead" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={f.name.trim().length < 2 || !branchId} loading={m.isPending} onClick={() => m.mutate()}>Add lead</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Name" className="col-span-2" error={errors.name}>{(p) => <Input {...p} autoFocus value={f.name} onChange={set('name')} />}</Field>
        <Field label="Phone" error={errors.phone}>{(p) => <Input {...p} inputMode="tel" value={f.phone} onChange={set('phone')} />}</Field>
        <Field label="Email" optional error={errors.email}>{(p) => <Input {...p} type="email" value={f.email} onChange={set('email')} />}</Field>
        <Field label="Source">{(p) => <Select {...p} value={f.source} onChange={set('source')}>{(data?.sources ?? Object.keys(SOURCE_LABEL)).map((s) => <option key={s} value={s}>{SOURCE_LABEL[s] ?? s}</option>)}</Select>}</Field>
        {f.source === 'channel_partner' ? <Field label="Channel partner" error={errors.channelPartnerId}>{(p) => <Select {...p} value={f.channelPartnerId} onChange={set('channelPartnerId')}><option value="">Choose</option>{data?.partners.map((x) => <option key={x._id} value={x._id}>{x.name}{x.firm ? ` · ${x.firm}` : ''}</option>)}</Select>}</Field> : <div />}
        <Field label="Project" optional>{(p) => <Select {...p} value={f.projectId} onChange={set('projectId')}><option value="">Any</option>{projects.map((x) => <option key={x._id} value={x._id}>{x.name}</option>)}</Select>}</Field>
        <Field label="Assign to" optional>{(p) => <Select {...p} value={f.assignedTo} onChange={set('assignedTo')}><option value="">Unassigned</option>{data?.staff.map((x) => <option key={x._id} value={x._id}>{x.name}</option>)}</Select>}</Field>
        <Field label="Requirement" optional className="col-span-2">{(p) => <Input {...p} value={f.requirement} onChange={set('requirement')} placeholder="e.g. 3BHK, east facing, under ₹80 lakh" />}</Field>
        <Field label="Budget" optional>{(p) => <MoneyInput {...p} value={budget} onChange={setBudget} />}</Field>
        <Field label="Next follow-up" optional>{(p) => <Input {...p} type="datetime-local" value={f.nextFollowUp} onChange={set('nextFollowUp')} />}</Field>
        <Field label="Note" optional className="col-span-2">{(p) => <Input {...p} value={f.note} onChange={set('note')} />}</Field>
      </div>
    </Drawer>
  );
}

function LeadDrawer({ lead, onClose, data, projects }: { lead: Lead | null; onClose: () => void; data?: LeadsData; projects: Project[] }) {
  const qc = useQueryClient();
  const can = useCan();
  const [visitAt, setVisitAt] = useState('');
  const [outcome, setOutcome] = useState<{ id: string; status: 'done' | 'no_show' | 'cancelled' } | null>(null);
  const [feedback, setFeedback] = useState('');
  const [bookUnit, setBookUnit] = useState<Unit | null>(null);
  const [pickProject, setPickProject] = useState('');
  const refresh = () => qc.invalidateQueries({ queryKey: ['re-leads'] });
  const schedule = useMutation({ mutationFn: () => tenantApi.post(`/re/leads/${lead!._id}/visits`, { scheduledAt: new Date(visitAt).toISOString() }), onSuccess: () => { toast.success('Site visit scheduled'); setVisitAt(''); void refresh(); }, onError: (e) => toast.error(e) });
  const record = useMutation({ mutationFn: () => tenantApi.post(`/re/leads/${lead!._id}/visits/${outcome!.id}`, { status: outcome!.status, feedback: feedback || undefined }), onSuccess: () => { toast.success('Visit recorded'); setOutcome(null); setFeedback(''); void refresh(); }, onError: (e) => toast.error(e) });
  const assign = useMutation({ mutationFn: (assignedTo: string) => tenantApi.patch(`/re/leads/${lead!._id}`, { assignedTo }), onSuccess: () => { toast.success('Reassigned'); void refresh(); }, onError: (e) => toast.error(e) });
  const projectForBooking = projects.find((p) => p._id === (pickProject || lead?.projectId)) ?? null;
  const units = useQuery({ queryKey: ['re-units', projectForBooking?._id, 'bookable'], queryFn: () => tenantApi.get<{ items: Unit[] }>('/re/units', { projectId: projectForBooking!._id, status: 'available,hold' }), enabled: !!lead && !!projectForBooking && can('real-estate.booking.create') && lead.stage !== 'booked' && lead.stage !== 'lost' });
  if (!lead) return null;
  const stage = STAGES.find((s) => s.key === lead.stage)!;
  const editable = can('real-estate.lead.edit') && lead.stage !== 'booked' && lead.stage !== 'lost';
  const bookable = (units.data?.items ?? []).filter((u) => u.status === 'available' || u.hold?.leadId === lead._id);
  return (
    <>
      <Drawer open={!bookUnit} onClose={onClose} width={560} title={lead.name} subtitle={`${SOURCE_LABEL[lead.source] ?? lead.source} · added ${date(lead.createdAt)}`}>
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2"><Badge tone={stage.tone}>{stage.label}</Badge>{lead.followUpDue && <Badge tone="danger">Follow-up due</Badge>}{lead.bookingId && <Link to={`/app/re-bookings/${lead.bookingId}`} className="text-[13px] text-brand hover:underline">Open booking</Link>}</div>
          <Meta items={[
            ['Phone', lead.phone ? <a key="p" href={`tel:${lead.phone}`} className="inline-flex items-center gap-1 text-brand"><Phone className="size-3" />{lead.phone}</a> : '—'],
            ['Email', lead.email ?? '—'],
            ['Project', projects.find((p) => p._id === lead.projectId)?.name ?? 'Any'],
            ['Requirement', lead.requirement ?? '—'],
            ['Budget', lead.budgetMinor ? money(lead.budgetMinor) : '—'],
            ['Channel partner', data?.partners.find((p) => p._id === lead.channelPartnerId)?.name ?? '—'],
            ['Next follow-up', lead.nextFollowUp ? dateTime(lead.nextFollowUp) : '—'],
            ...(lead.lostReason ? [['Lost because', lead.lostReason] as [string, string]] : []),
          ]} />
          <Field label="Salesperson">{(p) => (
            <Select {...p} disabled={!editable || assign.isPending} value={lead.assignedTo ?? ''} onChange={(e) => e.target.value && assign.mutate(e.target.value)}>
              <option value="">Unassigned</option>{data?.staff.map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}
            </Select>
          )}</Field>
          <section>
            <h3 className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold tracking-wide text-ink-3 uppercase"><MapPin className="size-3.5" />Site visits</h3>
            {lead.visits.length ? (
              <ul className="space-y-2">
                {[...lead.visits].reverse().map((v) => (
                  <li key={v._id} className="rounded-[12px] border border-line bg-white/60 p-2.5 text-[13px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium">{dateTime(v.scheduledAt)}{v.withName ? <span className="font-normal text-ink-3"> · with {v.withName}</span> : null}</span>
                      <Badge tone={v.status === 'done' ? 'positive' : v.status === 'scheduled' ? 'info' : 'neutral'}>{v.status.replace('_', ' ')}</Badge>
                    </div>
                    {v.feedback && <p className="mt-1 text-ink-2">{v.feedback}</p>}
                    {v.status === 'scheduled' && can('real-estate.lead.edit') && (
                      <div className="mt-2 flex gap-1.5">
                        <Button size="sm" onClick={() => setOutcome({ id: v._id, status: 'done' })}>Visited</Button>
                        <Button size="sm" variant="ghost" onClick={() => setOutcome({ id: v._id, status: 'no_show' })}>No-show</Button>
                        <Button size="sm" variant="ghost" onClick={() => setOutcome({ id: v._id, status: 'cancelled' })}>Cancelled</Button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            ) : <p className="text-[13px] text-ink-3">No visits yet.</p>}
            {editable && (
              <div className="mt-2 flex items-end gap-2">
                <Field label="Schedule a visit" className="flex-1">{(p) => <Input {...p} type="datetime-local" value={visitAt} onChange={(e) => setVisitAt(e.target.value)} />}</Field>
                <Button icon={<CalendarPlus className="size-4" />} disabled={!visitAt} loading={schedule.isPending} onClick={() => schedule.mutate()}>Schedule</Button>
              </div>
            )}
          </section>
          {can('real-estate.booking.create') && lead.stage !== 'booked' && lead.stage !== 'lost' && (
            <section>
              <h3 className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold tracking-wide text-ink-3 uppercase"><Home className="size-3.5" />Book a unit</h3>
              <div className="flex gap-2">
                <Select aria-label="Project to book in" className="w-44" value={projectForBooking?._id ?? ''} onChange={(e) => setPickProject(e.target.value)}><option value="">Choose project</option>{projects.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}</Select>
                <Select aria-label="Unit to book" disabled={!projectForBooking || units.isLoading} value="" onChange={(e) => setBookUnit(bookable.find((u) => u._id === e.target.value) ?? null)}>
                  <option value="">{units.isLoading ? 'Loading units…' : `${bookable.length} units open — choose`}</option>
                  {bookable.map((u) => <option key={u._id} value={u._id}>{unitLabel(u)} · {u.type} · {money(u.basePriceMinor)}{u.status === 'hold' ? ' · held for this lead' : ''}</option>)}
                </Select>
              </div>
            </section>
          )}
          <section>
            <h3 className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold tracking-wide text-ink-3 uppercase"><UserRound className="size-3.5" />History</h3>
            <ol className="space-y-1.5 text-[12.5px]">
              {[...lead.history].reverse().map((h, i) => <li key={i} className="flex gap-2"><span className="w-28 shrink-0 text-ink-3">{dateTime(h.at)}</span><span><b className="font-medium">{STAGES.find((s) => s.key === h.stage)?.label ?? h.stage}</b>{h.note ? ` — ${h.note}` : ''} <span className="text-ink-3">· {h.by}</span></span></li>)}
            </ol>
          </section>
        </div>
      </Drawer>
      <Dialog open={!!outcome} onClose={() => setOutcome(null)} title={outcome?.status === 'done' ? 'Site visit done' : outcome?.status === 'no_show' ? 'Buyer did not come' : 'Visit cancelled'}
        footer={<><Button onClick={() => setOutcome(null)}>Cancel</Button><Button variant="primary" loading={record.isPending} onClick={() => record.mutate()}>Save</Button></>}>
        <Field label="Feedback" optional>{(p) => <Input {...p} autoFocus value={feedback} onChange={(e) => setFeedback(e.target.value)} placeholder="What did they think?" />}</Field>
      </Dialog>
      <BookingDrawer open={!!bookUnit} onClose={() => setBookUnit(null)} unit={bookUnit} project={projectForBooking} lead={lead} />
    </>
  );
}
