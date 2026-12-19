import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building, Lock, PauseCircle, Plus, Rows3, Unlock } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { ApiError, tenantApi } from '../../../lib/api';
import { dateTime, money } from '../../../lib/format';
import { cn } from '../../../lib/cn';
import { useCan, useTenant } from '../../../lib/session';
import { Badge, Button, Dialog, Drawer, EmptyState, ErrorState, Field, Input, Meta, MoneyInput, PageHeader, Panel, Select, Skeleton, StatTile, Tabs, toast } from '../../../ui';
import { BookingDrawer } from './BookingDrawer';
import { type Project, type Unit, type UnitStatus, UNIT_STATUS, floorLabel, pct, sqft, unitLabel, useProjects } from './shared';

export function UnitsPage() {
  const can = useCan();
  const projects = useProjects();
  const [projectId, setProjectId] = useState<string | null>(null);
  const [newProject, setNewProject] = useState(false);
  const [addUnits, setAddUnits] = useState(false);
  const list = projects.data?.items ?? [];
  const project = list.find((p) => p._id === projectId) ?? list[0] ?? null;
  return (
    <>
      <PageHeader title="Unit inventory" description="Every unit by block and floor. Holds lapse on their own; a unit can be booked only once."
        actions={<>
          {can('real-estate.project.manage') && project && <Button icon={<Rows3 className="size-4" />} onClick={() => setAddUnits(true)}>Add units</Button>}
          {can('real-estate.project.manage') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setNewProject(true)}>New project</Button>}
        </>} />
      {projects.isLoading ? <Skeleton className="h-96" /> : projects.isError ? <ErrorState error={projects.error} onRetry={() => projects.refetch()} /> : !project ? (
        <Panel><EmptyState icon={<Building className="size-6" />} title="No projects yet" body="Create a project with its blocks and milestone payment plan, then add its units." action={can('real-estate.project.manage') && <Button variant="primary" onClick={() => setNewProject(true)}>New project</Button>} /></Panel>
      ) : (
        <>
          {list.length > 1 && <Tabs className="mb-3" value={project._id} onChange={setProjectId} items={list.map((p) => ({ value: p._id, label: p.name, count: p.totalUnits }))} />}
          <ProjectInventory key={project._id} project={project} />
        </>
      )}
      <ProjectDrawer open={newProject} onClose={() => setNewProject(false)} />
      {project && <AddUnitsDrawer open={addUnits} onClose={() => setAddUnits(false)} project={project} />}
    </>
  );
}

function ProjectInventory({ project }: { project: Project }) {
  const q = useQuery({ queryKey: ['re-units', project._id], queryFn: () => tenantApi.get<{ items: Unit[] }>('/re/units', { projectId: project._id }), refetchInterval: 60_000 });
  const [selected, setSelected] = useState<Unit | null>(null);
  const [typeFilter, setTypeFilter] = useState('');
  const units = useMemo(() => q.data?.items ?? [], [q.data]);
  const types = [...new Set(units.map((u) => u.type))].sort();
  const counts = units.reduce((a, u) => ((a[u.status] = (a[u.status] ?? 0) + 1), a), {} as Record<UnitStatus, number>);
  const blocks = useMemo(() => {
    const by = new Map<string, Map<number, Unit[]>>();
    for (const u of units) {
      const b = by.get(u.block) ?? new Map<number, Unit[]>();
      b.set(u.floor, [...(b.get(u.floor) ?? []), u]);
      by.set(u.block, b);
    }
    const order = [...project.blocks, ...[...by.keys()].filter((k) => !project.blocks.includes(k))];
    return order.filter((k) => by.has(k)).map((k) => ({ block: k, floors: [...by.get(k)!.entries()].sort((a, b) => b[0] - a[0]).map(([floor, us]) => ({ floor, units: us.sort((x, y) => x.number.localeCompare(y.number, undefined, { numeric: true })) })) }));
  }, [units, project.blocks]);
  const current = selected ? units.find((u) => u._id === selected._id) ?? selected : null;
  const sold = (counts.booked ?? 0) + (counts.sold ?? 0);
  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Units" value={units.length} sub={`${project.blocks.length} block${project.blocks.length === 1 ? '' : 's'} · ${project.status.replace('_', ' ')}`} />
        <StatTile label="Booked & sold" value={sold} tone="accent" sub={units.length ? `${Math.round((sold / units.length) * 100)}% of inventory` : undefined} />
        <StatTile label="Available" value={counts.available ?? 0} tone="brand" sub={`${counts.hold ?? 0} on hold · ${counts.blocked ?? 0} blocked`} />
        <StatTile label="Unsold value (base)" value={money(project.unsoldValueMinor ?? 0)} tone="neutral" sub={project.gst.mode === 'taxable' ? `GST ${pct(project.gst.rate)} on demands` : 'GST-exempt as configured'} />
      </div>
      <Panel flush title={<span>{project.name} <span className="font-normal text-ink-3">· {project.location ?? project.city ?? ''}</span></span>}
        actions={<div className="flex items-center gap-3">
          <ul className="hidden items-center gap-3 text-[12px] md:flex" aria-label="Legend">
            {(Object.keys(UNIT_STATUS) as UnitStatus[]).map((s) => <li key={s} className="flex items-center gap-1.5"><span className={cn('size-3 rounded-[3px] border', UNIT_STATUS[s].cell)} />{UNIT_STATUS[s].label} <b className="tabular">{counts[s] ?? 0}</b></li>)}
          </ul>
          {types.length > 1 && <Select aria-label="Unit type" className="w-32" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}><option value="">All types</option>{types.map((t) => <option key={t}>{t}</option>)}</Select>}
        </div>}>
        {q.isLoading ? <Skeleton className="m-4 h-72" /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !units.length ? <EmptyState title="No units yet" body="Use Add units to create a block's floors in one go." /> : (
          <div className="flex gap-6 overflow-x-auto p-4">
            {blocks.map((b) => (
              <section key={b.block} aria-label={`Block ${b.block}`} className="shrink-0">
                <h3 className="mb-2 text-[12px] font-semibold tracking-wide text-ink-3 uppercase">Block {b.block}</h3>
                <table className="border-separate border-spacing-1">
                  <tbody>
                    {b.floors.map((f) => (
                      <tr key={f.floor}>
                        <th scope="row" className="pr-2 text-right text-2xs font-medium whitespace-nowrap text-ink-3">{floorLabel(f.floor)}</th>
                        {f.units.map((u) => {
                          const dim = typeFilter && u.type !== typeFilter;
                          return (
                            <td key={u._id}>
                              <button onClick={() => setSelected(u)} aria-label={`${unitLabel(u)}, ${u.type}, ${UNIT_STATUS[u.status].label}${u.customerName ? `, ${u.customerName}` : ''}`}
                                className={cn('flex h-14 w-20 flex-col items-center justify-center rounded-[10px] border text-center transition focus-visible:ring-4 focus-visible:ring-brand/25 focus-visible:outline-none', UNIT_STATUS[u.status].cell, dim && 'opacity-25', current?._id === u._id && 'ring-2 ring-brand')}>
                                <span className="text-[13px] font-semibold">{u.number}</span>
                                <span className="text-[10.5px] opacity-80">{u.type}</span>
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            ))}
          </div>
        )}
      </Panel>
      <UnitDrawer unit={current} project={project} onClose={() => setSelected(null)} />
    </>
  );
}

function UnitDrawer({ unit, project, onClose }: { unit: Unit | null; project: Project; onClose: () => void }) {
  const qc = useQueryClient();
  const can = useCan();
  const [dialog, setDialog] = useState<'hold' | 'block' | null>(null);
  const [booking, setBooking] = useState(false);
  const [holdName, setHoldName] = useState('');
  const [hours, setHours] = useState('48');
  const [reason, setReason] = useState('');
  const done = (msg: string) => () => { toast.success(msg); void qc.invalidateQueries({ queryKey: ['re-units'] }); void qc.invalidateQueries({ queryKey: ['re-projects'] }); setDialog(null); setHoldName(''); setReason(''); };
  const fail = (e: unknown) => { toast.error(e); void qc.invalidateQueries({ queryKey: ['re-units'] }); };
  const hold = useMutation({ mutationFn: () => tenantApi.post(`/re/units/${unit!._id}/hold`, { name: holdName, hours: Number(hours) }), onSuccess: done('Unit on hold'), onError: fail });
  const release = useMutation({ mutationFn: () => tenantApi.post(`/re/units/${unit!._id}/release`), onSuccess: done('Hold released'), onError: fail });
  const block = useMutation({ mutationFn: () => tenantApi.post(`/re/units/${unit!._id}/block`, { reason }), onSuccess: done('Unit blocked'), onError: fail });
  const unblock = useMutation({ mutationFn: () => tenantApi.post(`/re/units/${unit!._id}/unblock`), onSuccess: done('Unit released for sale'), onError: fail });
  if (!unit) return null;
  const st = UNIT_STATUS[unit.status];
  const bookable = unit.status === 'available' || unit.status === 'hold';
  return (
    <>
      <Drawer open={!!unit && !booking} onClose={onClose} title={`Unit ${unitLabel(unit)}`} subtitle={`${project.name} · ${floorLabel(unit.floor)}`}
        footer={<>
          {unit.status === 'available' && can('real-estate.unit.edit') && <Button icon={<PauseCircle className="size-4" />} onClick={() => setDialog('hold')}>Hold</Button>}
          {unit.status === 'hold' && can('real-estate.unit.edit') && <Button loading={release.isPending} onClick={() => release.mutate()}>Release hold</Button>}
          {unit.status === 'available' && can('real-estate.project.manage') && <Button variant="ghost" icon={<Lock className="size-4" />} onClick={() => setDialog('block')}>Block</Button>}
          {unit.status === 'blocked' && can('real-estate.project.manage') && <Button icon={<Unlock className="size-4" />} loading={unblock.isPending} onClick={() => unblock.mutate()}>Release for sale</Button>}
          {bookable && can('real-estate.booking.create') && <Button variant="primary" onClick={() => setBooking(true)}>Book this unit</Button>}
          {unit.bookingId && can('real-estate.booking.view') && <Link to={`/app/re-bookings/${unit.bookingId}`}><Button variant="primary">Open booking {unit.bookingNumber}</Button></Link>}
        </>}>
        <div className="space-y-4">
          <Badge tone={st.tone}>{st.label}</Badge>
          <Meta items={[
            ['Type', `${unit.type}${unit.facing ? ` · ${unit.facing} facing` : ''}`],
            ['Carpet area', sqft(unit.carpetSqft)],
            ['Super built-up', sqft(unit.superSqft)],
            ['Base price', money(unit.basePriceMinor)],
            ['Rate', `${money(Math.round(unit.basePriceMinor / unit.superSqft))} / sq ft`],
            ...(unit.hold ? [['Held for', `${unit.hold.name ?? '—'} by ${unit.hold.by ?? '—'}`] as [string, string], ['Hold expires', dateTime(unit.hold.until)] as [string, string]] : []),
            ...(unit.blockedReason ? [['Blocked because', unit.blockedReason] as [string, string]] : []),
            ...(unit.customerName ? [['Buyer', unit.customerName] as [string, string], ['Booking', unit.bookingNumber ?? '—'] as [string, string]] : []),
          ]} />
          {unit.status === 'hold' && <p className="text-2xs text-ink-3">A held unit can be booked by its lead, or by anyone once the hold lapses.</p>}
        </div>
      </Drawer>
      <Dialog open={dialog === 'hold'} onClose={() => setDialog(null)} title={`Hold ${unitLabel(unit)}`}
        footer={<><Button onClick={() => setDialog(null)}>Cancel</Button><Button variant="primary" disabled={holdName.trim().length < 2} loading={hold.isPending} onClick={() => hold.mutate()}>Hold</Button></>}>
        <div className="space-y-3">
          <Field label="Held for">{(p) => <Input {...p} autoFocus value={holdName} onChange={(e) => setHoldName(e.target.value)} placeholder="Buyer's name" />}</Field>
          <Field label="For how long">{(p) => <Select {...p} value={hours} onChange={(e) => setHours(e.target.value)}>{[['24', '1 day'], ['48', '2 days'], ['72', '3 days'], ['168', '1 week']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>}</Field>
        </div>
      </Dialog>
      <Dialog open={dialog === 'block'} onClose={() => setDialog(null)} title={`Block ${unitLabel(unit)}`}
        footer={<><Button onClick={() => setDialog(null)}>Cancel</Button><Button variant="primary" disabled={reason.trim().length < 3} loading={block.isPending} onClick={() => block.mutate()}>Block</Button></>}>
        <Field label="Reason" hint="e.g. landowner share, management quota">{(p) => <Input {...p} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
      </Dialog>
      <BookingDrawer open={booking} onClose={() => (setBooking(false), onClose())} unit={unit} project={project} />
    </>
  );
}

interface MRow { key: string; label: string; share: string }

function ProjectDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const branchId = useTenant((s) => s.branchId);
  const blank = { code: '', name: '', kind: 'apartments', location: '', city: '', registrationNo: '', blocks: 'A, B', mode: 'taxable', rate: '', sac: '', status: 'under_construction' };
  const [f, setF] = useState(blank);
  const [booking, setBooking] = useState<number | null>(null);
  const [ms, setMs] = useState<MRow[]>([{ key: 'agreement', label: 'On agreement for sale', share: '20' }, { key: 'foundation', label: 'On completion of foundation', share: '20' }, { key: 'structure', label: 'On completion of structure', share: '40' }, { key: 'possession', label: 'On handing over possession', share: '20' }]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => { if (!open) setErrors({}); }, [open]);
  const shareBp = ms.map((m) => Math.round(Number(m.share || 0) * 100));
  const total = shareBp.reduce((a, x) => a + x, 0);
  const set = (k: keyof typeof blank) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const m = useMutation({
    mutationFn: () => tenantApi.post('/re/projects', {
      branchId, code: f.code, name: f.name, kind: f.kind, location: f.location || undefined, city: f.city || undefined, registrationNo: f.registrationNo || undefined, status: f.status,
      blocks: f.blocks.split(',').map((s) => s.trim()).filter(Boolean), gst: { mode: f.mode, rate: f.mode === 'taxable' ? Math.round(Number(f.rate || 0) * 100) : 0, sac: f.sac || undefined },
      defaultBookingAmountMinor: booking ?? 0, milestones: ms.map((x, i) => ({ key: x.key, label: x.label, shareRate: shareBp[i] })),
    }),
    onSuccess: () => { toast.success('Project created — now add its units'); void qc.invalidateQueries({ queryKey: ['re-projects'] }); setF(blank); onClose(); },
    onError: (e) => { if (e instanceof ApiError && e.details?.fields) setErrors(e.details.fields); toast.error(e); },
  });
  return (
    <Drawer open={open} onClose={onClose} width={640} title="New project" subtitle="The milestone plan splits each unit's agreement value (after the booking amount) into demand notes."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!f.code || !f.name || total !== 10_000 || !branchId || (f.mode === 'taxable' && !Number(f.rate))} loading={m.isPending} onClick={() => m.mutate()}>Create project</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Code" error={errors.code}>{(p) => <Input {...p} value={f.code} onChange={set('code')} placeholder="PMW" />}</Field>
        <Field label="Status">{(p) => <Select {...p} value={f.status} onChange={set('status')}><option value="launched">Launched</option><option value="under_construction">Under construction</option><option value="ready">Ready to move</option></Select>}</Field>
        <Field label="Project name" className="col-span-2" error={errors.name}>{(p) => <Input {...p} value={f.name} onChange={set('name')} />}</Field>
        <Field label="Location" optional>{(p) => <Input {...p} value={f.location} onChange={set('location')} />}</Field>
        <Field label="City" optional>{(p) => <Input {...p} value={f.city} onChange={set('city')} />}</Field>
        <Field label="Registration no." optional hint="As issued for the project, if any">{(p) => <Input {...p} value={f.registrationNo} onChange={set('registrationNo')} />}</Field>
        <Field label="Blocks / towers" hint="Comma separated" error={errors.blocks}>{(p) => <Input {...p} value={f.blocks} onChange={set('blocks')} />}</Field>
        <Field label="GST on demand notes" hint="Set by you with your tax adviser; the app does not decide it">{(p) => <Select {...p} value={f.mode} onChange={set('mode')}><option value="taxable">Taxable</option><option value="exempt">Exempt</option></Select>}</Field>
        {f.mode === 'taxable' ? <Field label="GST rate %" error={errors['gst.rate']}>{(p) => <Input {...p} inputMode="decimal" value={f.rate} onChange={set('rate')} />}</Field> : <div />}
        <Field label="Default booking amount" optional>{(p) => <MoneyInput {...p} value={booking} onChange={setBooking} />}</Field>
        <Field label="SAC" optional>{(p) => <Input {...p} value={f.sac} onChange={set('sac')} />}</Field>
        <fieldset className="col-span-2 space-y-2">
          <legend className="mb-1 text-[13px] font-medium text-ink-2">Milestone payment plan</legend>
          {ms.map((x, i) => (
            <div key={i} className="grid grid-cols-[120px_1fr_80px_auto] items-center gap-2">
              <Input aria-label="Key" value={x.key} onChange={(e) => setMs(ms.map((y, j) => (j === i ? { ...y, key: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_') } : y)))} />
              <Input aria-label="Milestone" value={x.label} onChange={(e) => setMs(ms.map((y, j) => (j === i ? { ...y, label: e.target.value } : y)))} />
              <Input aria-label="Share %" inputMode="decimal" value={x.share} onChange={(e) => setMs(ms.map((y, j) => (j === i ? { ...y, share: e.target.value } : y)))} />
              <Button size="sm" variant="ghost" onClick={() => setMs(ms.filter((_, j) => j !== i))}>Remove</Button>
            </div>
          ))}
          <div className="flex items-center justify-between">
            <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => setMs([...ms, { key: `m${ms.length + 1}`, label: '', share: '' }])}>Add milestone</Button>
            <span className={cn('text-[12.5px]', total === 10_000 ? 'text-positive' : 'text-warning')}>{pct(total)} of 100%</span>
          </div>
          {errors.milestones && <p role="alert" className="text-[12px] text-danger">{errors.milestones}</p>}
        </fieldset>
      </div>
    </Drawer>
  );
}

function AddUnitsDrawer({ open, onClose, project }: { open: boolean; onClose: () => void; project: Project }) {
  const qc = useQueryClient();
  const blank = { block: project.blocks[0] ?? '', fromFloor: '1', toFloor: '5', perFloor: '4', startNo: '1', type: '2BHK', facing: '', carpetSqft: '', superSqft: '' };
  const [f, setF] = useState(blank);
  const [rate, setRate] = useState<number | null>(null);
  const [rise, setRise] = useState<number | null>(0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: keyof typeof blank) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const n = Math.max(0, (Number(f.toFloor) - Number(f.fromFloor) + 1) * Number(f.perFloor || 0));
  const m = useMutation({
    mutationFn: () => tenantApi.post<{ created: number }>(`/re/projects/${project._id}/units`, { block: f.block, fromFloor: Number(f.fromFloor), toFloor: Number(f.toFloor), perFloor: Number(f.perFloor), startNo: Number(f.startNo || 1), type: f.type, facing: f.facing || undefined, carpetSqft: Number(f.carpetSqft), superSqft: Number(f.superSqft), ratePerSqftMinor: rate, floorRiseMinor: rise ?? 0 }),
    onSuccess: (r) => { toast.success(`${r.created} units added`); void qc.invalidateQueries({ queryKey: ['re-units'] }); void qc.invalidateQueries({ queryKey: ['re-projects'] }); setErrors({}); onClose(); },
    onError: (e) => { if (e instanceof ApiError && e.details?.fields) setErrors(e.details.fields); toast.error(e); },
  });
  return (
    <Drawer open={open} onClose={onClose} title={`Add units · ${project.name}`} subtitle="Creates a run of floors in one block. Ground floor is 0; numbers read like G01, 101, 102…"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!n || !rate || !f.carpetSqft || !f.superSqft} loading={m.isPending} onClick={() => m.mutate()}>Add {n} units</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Block" error={errors.block}>{(p) => <Select {...p} value={f.block} onChange={set('block')}>{project.blocks.map((b) => <option key={b}>{b}</option>)}</Select>}</Field>
        <Field label="Unit type">{(p) => <Input {...p} value={f.type} onChange={set('type')} />}</Field>
        <Field label="From floor" error={errors.fromFloor}>{(p) => <Input {...p} type="number" min={0} value={f.fromFloor} onChange={set('fromFloor')} />}</Field>
        <Field label="To floor" error={errors.toFloor}>{(p) => <Input {...p} type="number" min={0} value={f.toFloor} onChange={set('toFloor')} />}</Field>
        <Field label="Units per floor">{(p) => <Input {...p} type="number" min={1} value={f.perFloor} onChange={set('perFloor')} />}</Field>
        <Field label="First unit no. on each floor" hint="e.g. 3 makes 103, 104…">{(p) => <Input {...p} type="number" min={1} value={f.startNo} onChange={set('startNo')} />}</Field>
        <Field label="Carpet area (sq ft)" error={errors.carpetSqft}>{(p) => <Input {...p} type="number" min={50} value={f.carpetSqft} onChange={set('carpetSqft')} />}</Field>
        <Field label="Super built-up (sq ft)" error={errors.superSqft}>{(p) => <Input {...p} type="number" min={50} value={f.superSqft} onChange={set('superSqft')} />}</Field>
        <Field label="Rate per sq ft" error={errors.ratePerSqftMinor}>{(p) => <MoneyInput {...p} value={rate} onChange={setRate} />}</Field>
        <Field label="Floor rise per sq ft" optional>{(p) => <MoneyInput {...p} value={rise} onChange={setRise} />}</Field>
        <Field label="Facing" optional>{(p) => <Input {...p} value={f.facing} onChange={set('facing')} />}</Field>
        {rate && f.superSqft ? <p className="col-span-2 text-[12.5px] text-ink-3">Base price on floor {f.fromFloor}: {money(Number(f.superSqft) * (rate + Number(f.fromFloor) * (rise ?? 0)))} · on floor {f.toFloor}: {money(Number(f.superSqft) * (rate + Number(f.toFloor) * (rise ?? 0)))}</p> : null}
      </div>
    </Drawer>
  );
}
