import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Car, ExternalLink, Pencil, Plus, ShieldCheck, Wrench } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { ApiError, tenantApi } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { date, dateTime, money } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import { Badge, Button, Drawer, EmptyState, ErrorState, Field, Input, Meta, PageHeader, Pager, Panel, PartyPicker, SearchInput, Select, Table, TableSkeleton, Td, Th, Tr, qty, toast, useDebounced, type PartyLite } from '../../../ui';
import { ESTIMATE, FUELS, km, Plate, STATUS_LABEL, type PartLine, type LabourLine, type Vehicle, type Warranty } from './shared';

interface HistoryJob {
  id: string; number: string; status: string; createdAt: string; odometerKm?: number; complaints?: { text: string }[]; complaint?: string; diagnosis?: string; parts: PartLine[]; labour: LabourLine[];
  estimateMinor: number; invoiceId?: string; invoiceNumber?: string; technicians?: { name: string }[]; estimate?: { status: string }; insurance?: { claimNo?: string; insurer?: string };
}
interface VehicleView { vehicle: Vehicle; jobs: HistoryJob[]; warranties: Warranty[]; reminders: { id: string; at: string; by: string; channel: string; outcome: string; note?: string }[] }

export function dueTone(v: Pick<Vehicle, 'nextServiceDate'>) {
  if (!v.nextServiceDate) return 'text-ink-3';
  const d = (new Date(v.nextServiceDate).getTime() - Date.now()) / 86_400_000;
  return d < 0 ? 'font-semibold text-danger' : d < 15 ? 'font-semibold text-warning' : 'text-ink-2';
}

export function VehiclesPage() {
  const can = useCan();
  const [q, setQ] = useState('');
  const [pageNo, setPage] = useState(1);
  const dq = useDebounced(q);
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Vehicle | 'new' | null>(null);
  // Vehicles registered at this branch, plus older ones registered without a branch.
  const branchId = useTenant((s) => s.branchId);
  const list = useQuery({ queryKey: ['workshop', 'vehicles', branchId, dq, pageNo], queryFn: () => tenantApi.get<{ items: Vehicle[]; total: number; limit: number }>('/workshop/vehicles', { q: dq, page: pageNo, limit: 50, branchId: branchId ?? undefined }) });
  useEffect(() => setPage(1), [dq]);
  return (
    <>
      <PageHeader title="Vehicles" description="The vehicle register: owner, VIN and engine number, odometer and the complete service history of every vehicle."
        meta={list.data && <Badge tone="brand">{list.data.total} vehicles</Badge>}
        actions={can('automobile.vehicle.create') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>Add vehicle</Button>} />
      <Panel flush>
        <div className="border-b border-line p-3"><SearchInput value={q} onChange={setQ} placeholder="Registration no., make, model, owner, phone, VIN" className="max-w-md" /></div>
        {list.isLoading ? <TableSkeleton rows={8} cols={7} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data!.items.length ? (
          <EmptyState icon={<Car className="size-6" />} title={dq ? 'No vehicle matches' : 'No vehicles yet'} body={dq ? 'Try the registration number without spaces.' : 'Add a vehicle when it first comes in; its history builds up with every job.'}
            action={!dq && can('automobile.vehicle.create') && <Button variant="primary" onClick={() => setEditing('new')}>Add vehicle</Button>} />
        ) : (
          <>
            <Table>
              <thead><tr><Th>Registration</Th><Th>Vehicle</Th><Th>Owner</Th><Th align="right">Odometer</Th><Th>Last service</Th><Th>Next due</Th><Th align="right">Visits</Th><Th>Now</Th></tr></thead>
              <tbody>
                {list.data!.items.map((v) => (
                  <Tr key={v.id} onClick={() => setOpenId(v.id)}>
                    <Td><Plate reg={v.registrationNo} /></Td>
                    <Td><span className="font-medium">{v.make} {v.model}</span> <span className="text-ink-3">{[v.variant, v.fuel, v.year].filter(Boolean).join(' · ')}</span></Td>
                    <Td>{v.customer.name}<span className="block text-2xs text-ink-3">{v.customer.phone}</span></Td>
                    <Td align="right" className="whitespace-nowrap">{km(v.odometerKm)}</Td>
                    <Td className="whitespace-nowrap text-ink-2">{date(v.lastServiceAt)}</Td>
                    <Td className={cn('whitespace-nowrap', dueTone(v))}>{v.nextServiceDate ? date(v.nextServiceDate) : '—'}{v.nextServiceKm ? <span className="block text-2xs font-normal text-ink-3">or {km(v.nextServiceKm)}</span> : null}</Td>
                    <Td align="right">{v.visits ?? 0}</Td>
                    <Td>{v.openJob ? <Badge tone="violet"><Wrench className="size-3" />{STATUS_LABEL[v.openJob.status]}</Badge> : <span className="text-ink-3">—</span>}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
            <div className="p-3"><Pager page={pageNo} total={list.data!.total} limit={list.data!.limit} onPage={setPage} /></div>
          </>
        )}
      </Panel>
      <VehicleDrawer id={openId} onClose={() => setOpenId(null)} onEdit={(v) => setEditing(v)} />
      {editing && <VehicleForm vehicle={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={(v) => (setEditing(null), setOpenId(v.id))} />}
    </>
  );
}

function VehicleDrawer({ id, onClose, onEdit }: { id: string | null; onClose: () => void; onEdit: (v: Vehicle) => void }) {
  const can = useCan();
  const navigate = useNavigate();
  const res = useQuery({ queryKey: ['workshop', 'vehicle', id], queryFn: () => tenantApi.get<VehicleView>(`/workshop/vehicles/${id}`), enabled: Boolean(id) });
  const d = res.data;
  const v = d?.vehicle;
  return (
    <Drawer open={Boolean(id)} onClose={onClose} width={720} title={v ? `${v.make} ${v.model}${v.variant ? ` ${v.variant}` : ''}` : 'Vehicle'} subtitle={v ? `${v.customer.name}${v.customer.phone ? ` · ${v.customer.phone}` : ''}` : undefined}
      footer={v && <>
        {can('automobile.vehicle.edit') && <Button icon={<Pencil className="size-4" />} onClick={() => onEdit(v)}>Edit</Button>}
        {can('automobile.job.create') && (v.openJob
          ? <Link to={`/app/workshop/jobs/${v.openJob.id}`}><Button variant="primary" icon={<Wrench className="size-4" />}>Open job {v.openJob.number}</Button></Link>
          : <Button variant="primary" icon={<Wrench className="size-4" />} onClick={() => navigate(`/app/workshop?new=${v.id}`)}>New job card</Button>)}
      </>}>
      {res.isLoading ? <TableSkeleton rows={6} cols={2} /> : res.isError ? <ErrorState error={res.error} onRetry={() => res.refetch()} /> : d && v && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-start gap-4">
            <Plate reg={v.registrationNo} className="px-3 py-1 text-[16px]" />
            <Meta items={[
              ['VIN / chassis', <span className="font-mono text-[12px]">{v.vin ?? '—'}</span>], ['Engine no.', <span className="font-mono text-[12px]">{v.engineNo ?? '—'}</span>],
              ['Fuel · year', [v.fuel, v.year, v.colour].filter(Boolean).join(' · ') || '—'], ['Odometer', `${km(v.odometerKm)}${v.odometerAt ? ` (${date(v.odometerAt)})` : ''}`],
              ['Next service', <span className={dueTone(v)}>{v.nextServiceDate ? date(v.nextServiceDate) : '—'}{v.nextServiceKm ? ` or ${km(v.nextServiceKm)}` : ''}</span>],
              ['Insurance', v.insurer ? `${v.insurer}${v.insuranceExpiry ? `, to ${date(v.insuranceExpiry)}` : ''}` : '—'],
            ]} />
          </div>
          {!!d.warranties.length && (
            <section className="rounded-control bg-positive-soft/60 p-3">
              <h3 className="mb-1 flex items-center gap-1.5 text-[13px] font-semibold text-positive"><ShieldCheck className="size-4" />Warranty running</h3>
              <ul className="grid grid-cols-1 gap-1 text-[12.5px] sm:grid-cols-2">{d.warranties.map((w, i) => <li key={i}>{w.item} <span className="text-ink-3">· {[w.until ? `to ${date(w.until)}` : '', w.untilKm ? km(w.untilKm) : ''].filter(Boolean).join(' / ')} · {w.jobNumber}</span></li>)}</ul>
            </section>
          )}
          <section>
            <h3 className="mb-2 text-[13px] font-semibold">Service history <span className="font-normal text-ink-3">· {d.jobs.length} visit{d.jobs.length === 1 ? '' : 's'}</span></h3>
            {!d.jobs.length ? <p className="text-[12.5px] text-ink-3">No visits yet.</p> : (
              <ol className="relative space-y-3 border-l border-line pl-4">
                {d.jobs.map((j) => (
                  <li key={j.id} className="relative">
                    <span className={cn('absolute top-1.5 -left-[21px] size-2.5 rounded-full ring-4 ring-white', j.status === 'delivered' ? 'bg-positive' : j.status === 'cancelled' ? 'bg-ink-3' : 'bg-violet')} />
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <Link to={`/app/workshop/jobs/${j.id}`} className="text-[13px] font-semibold hover:text-brand">{date(j.createdAt)} · <span className="font-mono text-[12px]">{j.number}</span></Link>
                      <span className="flex items-center gap-1.5 text-[12px] text-ink-3">{km(j.odometerKm)}<Badge tone={j.status === 'delivered' ? 'positive' : 'neutral'}>{STATUS_LABEL[j.status]}</Badge>{j.estimate && j.status !== 'delivered' && <Badge tone={ESTIMATE[j.estimate.status]?.tone}>{ESTIMATE[j.estimate.status]?.label}</Badge>}</span>
                    </div>
                    <p className="text-[12.5px] text-ink-2">{j.complaints?.map((c) => c.text).join(' · ') || j.complaint}</p>
                    {j.diagnosis && <p className="text-[12px] text-ink-3">Found: {j.diagnosis}</p>}
                    {(!!j.parts.length || !!j.labour.length) && (
                      <ul className="mt-1 grid grid-cols-1 gap-x-4 text-[12px] text-ink-2 sm:grid-cols-2">
                        {j.parts.map((p, i) => <li key={`p${i}`}>• {p.name} × {qty(p.qtyMilli)}{p.warrantyCovered ? ' (warranty)' : ''}</li>)}
                        {j.labour.map((l, i) => <li key={`l${i}`}>• {l.name} · {qty(l.hoursMilli)} h{l.technician ? ` · ${l.technician}` : ''}</li>)}
                      </ul>
                    )}
                    <p className="mt-0.5 flex items-center gap-2 text-[12px]">
                      <span className="tabular text-ink-3">Estimate {money(j.estimateMinor)}</span>
                      {j.invoiceId && <Link to={`/app/sales/${j.invoiceId}`} className="inline-flex items-center gap-0.5 font-medium text-brand hover:underline">{j.invoiceNumber}<ExternalLink className="size-3" /></Link>}
                      {j.insurance?.claimNo && <Badge tone="info">Claim {j.insurance.claimNo}</Badge>}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </section>
          {!!d.reminders.length && (
            <section>
              <h3 className="mb-1 text-[13px] font-semibold">Reminder calls</h3>
              <ul className="space-y-1 text-[12.5px]">{d.reminders.map((r) => <li key={r.id}>{dateTime(r.at)} · {r.channel} · <b className="font-medium">{r.outcome.replace('_', ' ')}</b> <span className="text-ink-3">· {r.by}{r.note ? ` · ${r.note}` : ''}</span></li>)}</ul>
            </section>
          )}
        </div>
      )}
    </Drawer>
  );
}

function VehicleForm({ vehicle, onClose, onSaved }: { vehicle: Vehicle | null; onClose: () => void; onSaved: (v: Vehicle) => void }) {
  const branchId = useTenant((s) => s.branchId);
  const qc = useQueryClient();
  const [owner, setOwner] = useState<PartyLite | null>(vehicle ? { id: vehicle.customerId, name: vehicle.customer.name, phone: vehicle.customer.phone } : null);
  const [f, setF] = useState({
    registrationNo: vehicle?.registrationNo ?? '', make: vehicle?.make ?? '', model: vehicle?.model ?? '', variant: vehicle?.variant ?? '', fuel: vehicle?.fuel ?? 'petrol', year: vehicle?.year ? String(vehicle.year) : '',
    colour: vehicle?.colour ?? '', vin: vehicle?.vin ?? '', engineNo: vehicle?.engineNo ?? '', odometerKm: vehicle ? String(vehicle.odometerKm) : '', insurer: vehicle?.insurer ?? '', insuranceExpiry: vehicle?.insuranceExpiry?.slice(0, 10) ?? '',
    name: '', phone: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (p: Partial<typeof f>) => setF({ ...f, ...p });
  const save = useMutation({
    mutationFn: () => {
      const body = {
        registrationNo: f.registrationNo, make: f.make, model: f.model, variant: f.variant || undefined, fuel: f.fuel || undefined, year: f.year ? Number(f.year) : undefined, colour: f.colour || undefined,
        vin: f.vin || undefined, engineNo: f.engineNo || undefined, odometerKm: f.odometerKm ? Number(f.odometerKm.replace(/\D/g, '')) : undefined, insurer: f.insurer || undefined, insuranceExpiry: f.insuranceExpiry || undefined,
        customerId: owner?.id, customer: owner ? undefined : { name: f.name || undefined, phone: f.phone || undefined },
      };
      return vehicle ? tenantApi.patch<Vehicle>(`/workshop/vehicles/${vehicle.id}`, body) : tenantApi.post<Vehicle>('/workshop/vehicles', { ...body, branchId: branchId ?? undefined });
    },
    onSuccess: (v) => (toast.success(`${v.registrationNo} saved`), qc.invalidateQueries({ queryKey: ['workshop'] }), onSaved(v)),
    onError: (e) => (e instanceof ApiError && e.details?.fields ? setErrors(e.details.fields) : setErrors({}), toast.error(e)),
  });
  return (
    <Drawer open onClose={onClose} width={560} title={vehicle ? `Edit ${vehicle.registrationNo}` : 'Add vehicle'} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Save vehicle</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Registration no." error={errors.registrationNo}>{(p) => <Input {...p} className="font-mono uppercase" value={f.registrationNo} onChange={(e) => set({ registrationNo: e.target.value })} placeholder="TN 39 AK 4521" />}</Field>
        <Field label="Fuel">{(p) => <Select {...p} value={f.fuel} onChange={(e) => set({ fuel: e.target.value })}>{FUELS.map((x) => <option key={x}>{x}</option>)}</Select>}</Field>
        <Field label="Make" error={errors.make}>{(p) => <Input {...p} value={f.make} onChange={(e) => set({ make: e.target.value })} placeholder="Maruti Suzuki" />}</Field>
        <Field label="Model" error={errors.model}>{(p) => <Input {...p} value={f.model} onChange={(e) => set({ model: e.target.value })} placeholder="Swift" />}</Field>
        <Field label="Variant" optional>{(p) => <Input {...p} value={f.variant} onChange={(e) => set({ variant: e.target.value })} placeholder="VXi" />}</Field>
        <Field label="Year" optional error={errors.year}>{(p) => <Input {...p} inputMode="numeric" value={f.year} onChange={(e) => set({ year: e.target.value.replace(/\D/g, '').slice(0, 4) })} />}</Field>
        <Field label="VIN / chassis no." optional>{(p) => <Input {...p} className="font-mono uppercase" value={f.vin} onChange={(e) => set({ vin: e.target.value })} />}</Field>
        <Field label="Engine no." optional>{(p) => <Input {...p} className="font-mono uppercase" value={f.engineNo} onChange={(e) => set({ engineNo: e.target.value })} />}</Field>
        <Field label="Odometer (km)" optional error={errors.odometerKm}>{(p) => <Input {...p} inputMode="numeric" value={f.odometerKm} onChange={(e) => set({ odometerKm: e.target.value })} />}</Field>
        <Field label="Colour" optional>{(p) => <Input {...p} value={f.colour} onChange={(e) => set({ colour: e.target.value })} />}</Field>
        <Field label="Insurer" optional>{(p) => <Input {...p} value={f.insurer} onChange={(e) => set({ insurer: e.target.value })} />}</Field>
        <Field label="Insurance valid to" optional>{(p) => <Input {...p} type="date" value={f.insuranceExpiry} onChange={(e) => set({ insuranceExpiry: e.target.value })} />}</Field>
        <Field label="Owner" className="col-span-2" hint="Or type a new owner's name and phone below" error={errors.customer}>{(p) => <PartyPicker kind="customers" id={p.id} value={owner} onChange={setOwner} />}</Field>
        {!owner && <>
          <Field label="Owner name">{(p) => <Input {...p} value={f.name} onChange={(e) => set({ name: e.target.value })} />}</Field>
          <Field label="Owner phone" optional>{(p) => <Input {...p} inputMode="tel" value={f.phone} onChange={(e) => set({ phone: e.target.value })} />}</Field>
        </>}
      </div>
    </Drawer>
  );
}
