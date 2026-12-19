import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BellRing, MessageCircle, Phone, Settings2, Wrench } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { tenantApi } from '../../../lib/api';
import { date, relative } from '../../../lib/format';
import { useCan } from '../../../lib/session';
import { Badge, Button, Dialog, EmptyState, ErrorState, Field, Input, MoneyInput, PageHeader, Panel, Select, Table, TableSkeleton, Tabs, Td, Th, Tr, toast } from '../../../ui';
import { km, Plate, useWorkshopSettings, waLink } from './shared';

interface Due {
  _id: string; registrationNo: string; make: string; model: string; customer: { name: string; phone?: string }; lastServiceAt?: string; nextServiceDate?: string; nextServiceKm?: number;
  odometerKm: number; projectedKm: number | null; kmPerDay: number | null; dueBy: 'date' | 'km' | 'date_km'; overdue: boolean; lastReminder?: { at: string; by: string; outcome: string; note?: string }; inWorkshop: boolean;
}
const OUTCOMES = [['booked', 'Booked a visit'], ['call_back', 'Call back later'], ['not_reachable', 'Not reachable'], ['declined', 'Declined'], ['serviced_elsewhere', 'Serviced elsewhere']] as const;

export function RemindersPage() {
  const can = useCan();
  const navigate = useNavigate();
  const [days, setDays] = useState<'7' | '30' | '60'>('30');
  const [logFor, setLogFor] = useState<Due | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const list = useQuery({ queryKey: ['workshop', 'reminders', days], queryFn: () => tenantApi.get<{ items: Due[] }>('/workshop/reminders', { days }) });
  const items = list.data?.items ?? [];
  return (
    <>
      <PageHeader title="Service reminders" description="Vehicles due for service by date, or by kilometres projected from each vehicle's own odometer readings. Call, log the outcome, and book the visit."
        meta={list.data && <>{items.some((i) => i.overdue) && <Badge tone="danger">{items.filter((i) => i.overdue).length} overdue</Badge>}<Badge tone="brand">{items.length} due within {days} days</Badge></>}
        actions={can('automobile.reminder.manage') && <Button icon={<Settings2 className="size-4" />} onClick={() => setSettingsOpen(true)}>Service intervals</Button>} />
      <div className="mb-3"><Tabs value={days} onChange={setDays} items={[{ value: '7', label: 'Next 7 days' }, { value: '30', label: 'Next 30 days' }, { value: '60', label: 'Next 60 days' }]} /></div>
      <Panel flush>
        {list.isLoading ? <TableSkeleton rows={8} cols={6} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !items.length ? (
          <EmptyState icon={<BellRing className="size-6" />} title="No vehicle is due" body="Vehicles appear here as their next service date or kilometres come near. Each delivered job sets the next due." />
        ) : (
          <Table>
            <thead><tr><Th>Vehicle</Th><Th>Owner</Th><Th>Due</Th><Th align="right">Odometer</Th><Th>Last service</Th><Th>Last reminder</Th><Th align="right">Actions</Th></tr></thead>
            <tbody>
              {items.map((v) => {
                const wa = waLink(v.customer.phone, `Vanakkam ${v.customer.name}, your ${v.make} ${v.model} (${v.registrationNo}) is due for service${v.nextServiceDate ? ` on ${date(v.nextServiceDate)}` : ''}. Reply to book a slot.`);
                return (
                  <Tr key={v._id}>
                    <Td className="whitespace-nowrap"><Plate reg={v.registrationNo} /><span className="ml-2 text-[12.5px]">{v.make} {v.model}</span></Td>
                    <Td>{v.customer.name}{v.customer.phone && <a href={`tel:${v.customer.phone}`} className="block text-2xs text-brand hover:underline">{v.customer.phone}</a>}</Td>
                    <Td className="whitespace-nowrap">
                      <span className={v.overdue ? 'font-semibold text-danger' : 'text-ink'}>{v.nextServiceDate ? date(v.nextServiceDate) : '—'}</span>
                      {v.nextServiceKm && <span className="block text-2xs text-ink-3">or {km(v.nextServiceKm)}{v.dueBy !== 'date' ? ' · by km' : ''}</span>}
                    </Td>
                    <Td align="right" className="whitespace-nowrap">{km(v.odometerKm)}{v.projectedKm && <span className="block text-2xs text-ink-3">≈ {km(v.projectedKm)} now ({v.kmPerDay} km/day)</span>}</Td>
                    <Td className="text-ink-2">{date(v.lastServiceAt)}</Td>
                    <Td className="text-[12.5px]">{v.lastReminder ? <><b className="font-medium">{v.lastReminder.outcome.replace('_', ' ')}</b> <span className="text-ink-3">· {relative(v.lastReminder.at)}</span></> : <span className="text-ink-3">Not contacted</span>}</Td>
                    <Td align="right">
                      <span className="inline-flex items-center gap-1.5">
                        {v.inWorkshop ? <Badge tone="violet"><Wrench className="size-3" />In workshop</Badge> : can('automobile.job.create') && <Button size="sm" onClick={() => navigate(`/app/workshop?new=${v._id}`)}>Open job</Button>}
                        {wa && <a href={wa} target="_blank" rel="noreferrer" aria-label={`WhatsApp ${v.customer.name}`} className="rounded-control p-1.5 text-positive hover:bg-positive-soft"><MessageCircle className="size-4" /></a>}
                        {can('automobile.reminder.manage') && <Button size="sm" icon={<Phone className="size-3.5" />} onClick={() => setLogFor(v)}>Log call</Button>}
                      </span>
                    </Td>
                  </Tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Panel>
      <p className="mt-2 text-[12px] text-ink-3">Kilometre projection uses the vehicle's readings over at least 20 days; vehicles with one visit are tracked by date. <Link to="/app/workshop/vehicles" className="text-brand hover:underline">Vehicle register</Link></p>
      {logFor && <LogCall due={logFor} onClose={() => setLogFor(null)} />}
      {settingsOpen && <IntervalsDialog onClose={() => setSettingsOpen(false)} />}
    </>
  );
}

function LogCall({ due, onClose }: { due: Due; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ channel: 'call', outcome: 'booked', note: '', followUpOn: '' });
  const save = useMutation({
    mutationFn: () => tenantApi.post(`/workshop/vehicles/${due._id}/reminders`, { channel: f.channel, outcome: f.outcome, note: f.note || undefined, followUpOn: f.followUpOn || undefined }),
    onSuccess: () => (toast.success('Reminder logged'), qc.invalidateQueries({ queryKey: ['workshop'] }), onClose()), onError: toast.error,
  });
  return (
    <Dialog open onClose={onClose} title={`Reminder · ${due.registrationNo}`} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Save</Button></>}>
      <div className="grid gap-3">
        <Field label="Channel">{(p) => <Select {...p} value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value })}>{['call', 'whatsapp', 'sms', 'email', 'visit'].map((c) => <option key={c}>{c}</option>)}</Select>}</Field>
        <Field label="Outcome">{(p) => <Select {...p} value={f.outcome} onChange={(e) => setF({ ...f, outcome: e.target.value })}>{OUTCOMES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>}</Field>
        <Field label="Note" optional>{(p) => <Input {...p} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="e.g. Coming Saturday 10 am" />}</Field>
        <Field label="Follow up on" optional>{(p) => <Input {...p} type="date" value={f.followUpOn} onChange={(e) => setF({ ...f, followUpOn: e.target.value })} />}</Field>
      </div>
    </Dialog>
  );
}

function IntervalsDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const s = useWorkshopSettings();
  const [f, setF] = useState<{ m: string; km: string; lm: string; lkm: string; rate: number | null } | null>(null);
  const v = f ?? (s.data ? { m: String(s.data.serviceIntervalMonths), km: String(s.data.serviceIntervalKm), lm: String(s.data.labourWarrantyMonths), lkm: String(s.data.labourWarrantyKm), rate: s.data.labourRateMinor } : null);
  const save = useMutation({
    mutationFn: () => tenantApi.put('/workshop/settings', { serviceIntervalMonths: Number(v!.m), serviceIntervalKm: Number(v!.km), labourWarrantyMonths: Number(v!.lm), labourWarrantyKm: Number(v!.lkm), labourRateMinor: v!.rate ?? 0 }),
    onSuccess: () => (toast.success('Workshop defaults saved'), qc.invalidateQueries({ queryKey: ['workshop'] }), onClose()), onError: toast.error,
  });
  const num = (k: 'm' | 'km' | 'lm' | 'lkm') => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...v!, [k]: e.target.value.replace(/\D/g, '') });
  return (
    <Dialog open onClose={onClose} title="Workshop defaults" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!v} loading={save.isPending} onClick={() => save.mutate()}>Save</Button></>}>
      {!v ? <p className="text-[13px] text-ink-3">Loading…</p> : (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Service every (months)">{(p) => <Input {...p} inputMode="numeric" value={v.m} onChange={num('m')} />}</Field>
          <Field label="or every (km)">{(p) => <Input {...p} inputMode="numeric" value={v.km} onChange={num('km')} />}</Field>
          <Field label="Labour warranty (months)">{(p) => <Input {...p} inputMode="numeric" value={v.lm} onChange={num('lm')} />}</Field>
          <Field label="Labour warranty (km)">{(p) => <Input {...p} inputMode="numeric" value={v.lkm} onChange={num('lkm')} />}</Field>
          <Field label="Default labour rate / hour" className="col-span-2">{(p) => <MoneyInput {...p} value={v.rate} onChange={(m) => setF({ ...v, rate: m })} />}</Field>
        </div>
      )}
    </Dialog>
  );
}
