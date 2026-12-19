import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Container, Pencil, Plus, UserRound } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { ApiError, tenantApi } from '../../../lib/api';
import { date, money } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import { Badge, Button, Drawer, EmptyState, EntityPicker, ErrorState, Field, Input, MoneyInput, PageHeader, Panel, Select, Table, TableSkeleton, Tabs, Td, Th, Tr, toast } from '../../../ui';
import { type Driver, type FleetVehicle } from './shared';

const STATUS_TONE = { available: 'positive', on_trip: 'brand', maintenance: 'warning', inactive: 'neutral', off_duty: 'neutral' } as const;
const soon = (d?: string) => (d ? (new Date(d).getTime() - Date.now()) / 86_400_000 : null);
function Expiry({ d }: { d?: string }) {
  const n = soon(d);
  if (n == null) return <span className="text-ink-3">—</span>;
  return <span className={n < 0 ? 'font-semibold text-danger' : n < 30 ? 'font-semibold text-warning' : 'text-ink-2'}>{date(d)}</span>;
}

export function FleetPage() {
  const can = useCan();
  const [tab, setTab] = useState<'vehicles' | 'drivers'>('vehicles');
  const [vEdit, setVEdit] = useState<FleetVehicle | 'new' | null>(null);
  const [dEdit, setDEdit] = useState<Driver | 'new' | null>(null);
  // The branch's own fleet plus vehicles and drivers shared across branches.
  const branchId = useTenant((s) => s.branchId);
  const vehicles = useQuery({ queryKey: ['logistics', 'vehicles', branchId], queryFn: () => tenantApi.get<{ items: FleetVehicle[] }>('/logistics/vehicles', { branchId: branchId ?? undefined }) });
  const drivers = useQuery({ queryKey: ['logistics', 'drivers', branchId], queryFn: () => tenantApi.get<{ items: Driver[] }>('/logistics/drivers', { branchId: branchId ?? undefined }) });
  const manage = can('logistics.fleet.manage');
  const v = vehicles.data?.items ?? [];
  return (
    <>
      <PageHeader title="Fleet & drivers" description="Trucks with capacity and document expiry, and drivers linked to their employee record."
        meta={vehicles.data && <><Badge tone="positive">{v.filter((x) => x.status === 'available').length} available</Badge><Badge tone="brand">{v.filter((x) => x.status === 'on_trip').length} on trip</Badge>{!!v.filter((x) => x.status === 'maintenance').length && <Badge tone="warning">{v.filter((x) => x.status === 'maintenance').length} in maintenance</Badge>}</>}
        actions={manage && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => (tab === 'vehicles' ? setVEdit('new') : setDEdit('new'))}>{tab === 'vehicles' ? 'Add vehicle' : 'Add driver'}</Button>} />
      <div className="mb-3"><Tabs value={tab} onChange={setTab} items={[{ value: 'vehicles', label: `Vehicles${vehicles.data ? ` · ${v.length}` : ''}` }, { value: 'drivers', label: `Drivers${drivers.data ? ` · ${drivers.data.items.length}` : ''}` }]} /></div>
      <Panel flush>
        {tab === 'vehicles' ? (
          vehicles.isLoading ? <TableSkeleton rows={6} cols={7} /> : vehicles.isError ? <ErrorState error={vehicles.error} onRetry={() => vehicles.refetch()} /> : !v.length ? (
            <EmptyState icon={<Container className="size-6" />} title="No vehicles yet" body="Add your trucks with their capacity so trips can be planned against it." action={manage && <Button variant="primary" onClick={() => setVEdit('new')}>Add vehicle</Button>} />
          ) : (
            <Table>
              <thead><tr><Th>Registration</Th><Th>Type</Th><Th align="right">Capacity</Th><Th align="right">Odometer</Th><Th>Fitness</Th><Th>Insurance</Th><Th>Permit</Th><Th>Status</Th>{manage && <Th align="right"> </Th>}</tr></thead>
              <tbody>
                {v.map((x) => (
                  <Tr key={x._id}>
                    <Td><span className="font-mono font-semibold">{x.registrationNo}</span><span className="block text-2xs text-ink-3">{[x.make, x.model].filter(Boolean).join(' ')}{x.ownership !== 'own' ? ` · ${x.ownership}${x.ownerName ? ` (${x.ownerName})` : ''}` : ''}</span></Td>
                    <Td className="capitalize">{x.type}</Td>
                    <Td align="right">{x.capacityKg.toLocaleString('en-IN')} kg</Td>
                    <Td align="right">{x.odometerKm.toLocaleString('en-IN')} km</Td>
                    <Td><Expiry d={x.fitnessExpiry} /></Td><Td><Expiry d={x.insuranceExpiry} /></Td><Td><Expiry d={x.permitExpiry} /></Td>
                    <Td><Badge tone={STATUS_TONE[x.status as keyof typeof STATUS_TONE] ?? 'neutral'}>{x.status.replace('_', ' ')}</Badge>{x.currentTrip && <Link to={`/app/logistics/trips/${x.currentTrip._id}`} className="block text-2xs text-brand hover:underline">{x.currentTrip.destination}</Link>}</Td>
                    {manage && <Td align="right"><Button size="sm" variant="ghost" icon={<Pencil className="size-3.5" />} aria-label={`Edit ${x.registrationNo}`} onClick={() => setVEdit(x)} /></Td>}
                  </Tr>
                ))}
              </tbody>
            </Table>
          )
        ) : drivers.isLoading ? <TableSkeleton rows={6} cols={5} /> : drivers.isError ? <ErrorState error={drivers.error} onRetry={() => drivers.refetch()} /> : !drivers.data!.items.length ? (
          <EmptyState icon={<UserRound className="size-6" />} title="No drivers yet" body="Add drivers, ideally from their employee record so attendance and payroll line up." action={manage && <Button variant="primary" onClick={() => setDEdit('new')}>Add driver</Button>} />
        ) : (
          <Table>
            <thead><tr><Th>Driver</Th><Th>Phone</Th><Th>Licence</Th><Th>Licence valid to</Th><Th align="right">Bata / day</Th><Th>Employee</Th><Th>Status</Th>{manage && <Th align="right"> </Th>}</tr></thead>
            <tbody>
              {drivers.data!.items.map((d) => (
                <Tr key={d._id}>
                  <Td className="font-medium">{d.name}</Td>
                  <Td>{d.phone ? <a href={`tel:${d.phone}`} className="text-brand hover:underline">{d.phone}</a> : '—'}</Td>
                  <Td className="font-mono text-[12px]">{d.licenseNo ?? '—'}</Td>
                  <Td><Expiry d={d.licenseExpiry} /></Td>
                  <Td align="right">{money(d.bataPerDayMinor)}</Td>
                  <Td>{d.employeeId ? (can('hrm.employee.view') ? <Link to={`/app/employees/${d.employeeId}`} className="text-brand hover:underline">Linked</Link> : 'Linked') : <span className="text-ink-3">—</span>}</Td>
                  <Td><Badge tone={STATUS_TONE[d.status as keyof typeof STATUS_TONE] ?? 'neutral'}>{d.status.replace('_', ' ')}</Badge></Td>
                  {manage && <Td align="right"><Button size="sm" variant="ghost" icon={<Pencil className="size-3.5" />} aria-label={`Edit ${d.name}`} onClick={() => setDEdit(d)} /></Td>}
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Panel>
      {vEdit && <VehicleForm v={vEdit === 'new' ? null : vEdit} onClose={() => setVEdit(null)} />}
      {dEdit && <DriverForm d={dEdit === 'new' ? null : dEdit} onClose={() => setDEdit(null)} />}
    </>
  );
}

function VehicleForm({ v, onClose }: { v: FleetVehicle | null; onClose: () => void }) {
  const qc = useQueryClient();
  const branchId = useTenant((s) => s.branchId);
  const [f, setF] = useState({ registrationNo: v?.registrationNo ?? '', type: v?.type ?? 'truck', make: v?.make ?? '', model: v?.model ?? '', capacityKg: v ? String(v.capacityKg) : '', ownership: v?.ownership ?? 'own', ownerName: v?.ownerName ?? '', odometerKm: v ? String(v.odometerKm) : '', fitnessExpiry: v?.fitnessExpiry?.slice(0, 10) ?? '', insuranceExpiry: v?.insuranceExpiry?.slice(0, 10) ?? '', permitExpiry: v?.permitExpiry?.slice(0, 10) ?? '', status: v?.status ?? 'available' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (p: Partial<typeof f>) => setF({ ...f, ...p });
  const save = useMutation({
    mutationFn: () => {
      const body = { registrationNo: f.registrationNo, type: f.type, make: f.make || undefined, model: f.model || undefined, capacityKg: Number(f.capacityKg) || 0, ownership: f.ownership, ownerName: f.ownerName || undefined, odometerKm: f.odometerKm ? Number(f.odometerKm) : undefined, fitnessExpiry: f.fitnessExpiry || undefined, insuranceExpiry: f.insuranceExpiry || undefined, permitExpiry: f.permitExpiry || undefined, ...(v && v.status !== 'on_trip' ? { status: f.status } : {}) };
      return v ? tenantApi.patch(`/logistics/vehicles/${v._id}`, body) : tenantApi.post('/logistics/vehicles', { ...body, branchId: branchId ?? undefined });
    },
    onSuccess: () => (toast.success('Vehicle saved'), qc.invalidateQueries({ queryKey: ['logistics'] }), onClose()),
    onError: (e) => (e instanceof ApiError && e.details?.fields ? setErrors(e.details.fields) : setErrors({}), toast.error(e)),
  });
  const digits = (k: 'capacityKg' | 'odometerKm') => (e: React.ChangeEvent<HTMLInputElement>) => set({ [k]: e.target.value.replace(/\D/g, '') });
  return (
    <Drawer open onClose={onClose} width={520} title={v ? `Edit ${v.registrationNo}` : 'Add vehicle'} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Save</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Registration no." error={errors.registrationNo}>{(p) => <Input {...p} className="font-mono uppercase" value={f.registrationNo} onChange={(e) => set({ registrationNo: e.target.value })} placeholder="TN 30 AX 4410" />}</Field>
        <Field label="Type">{(p) => <Select {...p} value={f.type} onChange={(e) => set({ type: e.target.value })}>{['truck', 'trailer', 'container', 'lcv', 'tempo', 'van', 'pickup', 'other'].map((t) => <option key={t}>{t}</option>)}</Select>}</Field>
        <Field label="Make" optional>{(p) => <Input {...p} value={f.make} onChange={(e) => set({ make: e.target.value })} placeholder="Ashok Leyland" />}</Field>
        <Field label="Model" optional>{(p) => <Input {...p} value={f.model} onChange={(e) => set({ model: e.target.value })} />}</Field>
        <Field label="Payload capacity (kg)" error={errors.capacityKg}>{(p) => <Input {...p} inputMode="numeric" value={f.capacityKg} onChange={digits('capacityKg')} />}</Field>
        <Field label="Odometer (km)" optional error={errors.odometerKm}>{(p) => <Input {...p} inputMode="numeric" value={f.odometerKm} onChange={digits('odometerKm')} />}</Field>
        <Field label="Ownership">{(p) => <Select {...p} value={f.ownership} onChange={(e) => set({ ownership: e.target.value })}><option value="own">Own</option><option value="attached">Attached</option><option value="hired">Hired</option></Select>}</Field>
        {f.ownership !== 'own' ? <Field label="Owner name" optional>{(p) => <Input {...p} value={f.ownerName} onChange={(e) => set({ ownerName: e.target.value })} />}</Field> : <span />}
        <Field label="Fitness valid to" optional>{(p) => <Input {...p} type="date" value={f.fitnessExpiry} onChange={(e) => set({ fitnessExpiry: e.target.value })} />}</Field>
        <Field label="Insurance valid to" optional>{(p) => <Input {...p} type="date" value={f.insuranceExpiry} onChange={(e) => set({ insuranceExpiry: e.target.value })} />}</Field>
        <Field label="Permit valid to" optional>{(p) => <Input {...p} type="date" value={f.permitExpiry} onChange={(e) => set({ permitExpiry: e.target.value })} />}</Field>
        {v && v.status !== 'on_trip' && <Field label="Status">{(p) => <Select {...p} value={f.status} onChange={(e) => set({ status: e.target.value })}><option value="available">Available</option><option value="maintenance">In maintenance</option><option value="inactive">Inactive</option></Select>}</Field>}
      </div>
    </Drawer>
  );
}

interface Emp { _id: string; name: string; phone?: string; code?: string; designation?: string }
function DriverForm({ d, onClose }: { d: Driver | null; onClose: () => void }) {
  const qc = useQueryClient();
  const branchId = useTenant((s) => s.branchId);
  const can = useCan();
  const [emp, setEmp] = useState<Emp | null>(null);
  const [f, setF] = useState({ name: d?.name ?? '', phone: d?.phone ?? '', licenseNo: d?.licenseNo ?? '', licenseExpiry: d?.licenseExpiry?.slice(0, 10) ?? '', bata: d?.bataPerDayMinor ?? null as number | null, status: d?.status ?? 'available' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (p: Partial<typeof f>) => setF({ ...f, ...p });
  const save = useMutation({
    mutationFn: () => {
      const body = { employeeId: emp?._id, name: emp ? undefined : f.name || undefined, phone: f.phone || undefined, licenseNo: f.licenseNo || undefined, licenseExpiry: f.licenseExpiry || undefined, bataPerDayMinor: f.bata ?? 0, ...(d && d.status !== 'on_trip' ? { status: f.status } : {}) };
      return d ? tenantApi.patch(`/logistics/drivers/${d._id}`, body) : tenantApi.post('/logistics/drivers', { ...body, branchId: branchId ?? undefined });
    },
    onSuccess: () => (toast.success('Driver saved'), qc.invalidateQueries({ queryKey: ['logistics'] }), onClose()),
    onError: (e) => (e instanceof ApiError && e.details?.fields ? setErrors(e.details.fields) : setErrors({}), toast.error(e)),
  });
  return (
    <Drawer open onClose={onClose} width={480} title={d ? `Edit ${d.name}` : 'Add driver'} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Save</Button></>}>
      <div className="grid gap-3">
        {can('hrm.employee.view') && (
          <Field label="Employee" optional hint={d?.employeeId ? 'Already linked — pick another to relink' : 'Name and phone are taken from the employee record'}>
            {(p) => <EntityPicker<Emp> id={p.id} path="/employees" value={emp} onChange={setEmp} label={(e) => e.name} render={(e) => <span className="flex w-full justify-between gap-2"><span>{e.name}</span><span className="text-ink-3">{e.designation ?? e.code}</span></span>} placeholder="Search employees" />}
          </Field>
        )}
        {!emp && <Field label="Name" error={errors.name}>{(p) => <Input {...p} value={f.name} onChange={(e) => set({ name: e.target.value })} />}</Field>}
        <Field label="Phone" optional>{(p) => <Input {...p} inputMode="tel" value={f.phone} onChange={(e) => set({ phone: e.target.value })} />}</Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Licence no." optional>{(p) => <Input {...p} className="font-mono uppercase" value={f.licenseNo} onChange={(e) => set({ licenseNo: e.target.value })} />}</Field>
          <Field label="Licence valid to" optional>{(p) => <Input {...p} type="date" value={f.licenseExpiry} onChange={(e) => set({ licenseExpiry: e.target.value })} />}</Field>
        </div>
        <Field label="Bata per day">{(p) => <MoneyInput {...p} value={f.bata} onChange={(m) => set({ bata: m })} />}</Field>
        {d && d.status !== 'on_trip' && <Field label="Status">{(p) => <Select {...p} value={f.status} onChange={(e) => set({ status: e.target.value })}><option value="available">Available</option><option value="off_duty">Off duty</option><option value="inactive">Inactive</option></Select>}</Field>}
      </div>
    </Drawer>
  );
}
