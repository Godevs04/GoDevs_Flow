import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BedDouble, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { ApiError, tenantApi } from '../../../lib/api';
import { money } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import { Badge, Button, Dialog, EmptyState, ErrorState, Field, Input, MoneyInput, PageHeader, Panel, Select, Table, TableSkeleton, Td, Th, Tr, pct, toast } from '../../../ui';
import { ROOM_STATUS, useRoomTypes, type Room, type RoomType } from './shared';

const GST_CHOICES = [0, 500, 1200, 1800, 2800];

export function RoomsPage() {
  const can = useCan();
  const branchId = useTenant((s) => s.branchId);
  const types = useRoomTypes();
  const rooms = useQuery({ queryKey: ['hotel', 'rooms', branchId], queryFn: () => tenantApi.get<{ items: Room[] }>('/hotel/rooms', { branchId: branchId ?? undefined }) });
  const [typeEdit, setTypeEdit] = useState<RoomType | 'new' | null>(null);
  const [roomEdit, setRoomEdit] = useState<Room | 'new' | null>(null);
  const tname = new Map((types.data?.items ?? []).map((t) => [t._id, t.name]));
  const manage = can('hotel.room.manage');
  return (
    <>
      <PageHeader title="Rooms & rates" description="Room types carry the tariff, occupancy and the GST rate the tariff is invoiced at. Each room belongs to one type."
        meta={types.data && <><Badge tone="brand">{types.data.items.length} room types</Badge><Badge>{rooms.data?.items.length ?? 0} rooms</Badge></>}
        actions={manage && <>
          <Button icon={<Plus className="size-4" />} disabled={!types.data?.items.length} onClick={() => setRoomEdit('new')}>Add room</Button>
          <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setTypeEdit('new')}>Add room type</Button>
        </>} />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Panel flush title="Room types">
          {types.isLoading ? <TableSkeleton cols={6} /> : types.isError ? <ErrorState error={types.error} onRetry={() => types.refetch()} /> : !types.data!.items.length ? (
            <EmptyState icon={<BedDouble className="size-6" />} title="No room types yet" body="Start with your categories, e.g. Standard, Deluxe, Suite." action={manage && <Button variant="primary" onClick={() => setTypeEdit('new')}>Add room type</Button>} />
          ) : (
            <Table>
              <thead><tr><Th>Type</Th><Th align="right">Tariff / night</Th><Th align="right">GST</Th><Th align="right">Extra bed</Th><Th align="right">Sleeps</Th><Th align="right">Rooms</Th>{manage && <Th className="w-10"><span className="sr-only">Edit</span></Th>}</tr></thead>
              <tbody>{types.data!.items.map((t) => (
                <Tr key={t._id}>
                  <Td><span className="font-medium">{t.name}</span> <span className="font-mono text-2xs text-ink-3">{t.code}</span>{t.description && <span className="block text-2xs text-ink-3">{t.description}</span>}</Td>
                  <Td align="right" className="font-medium">{money(t.rateMinor)}</Td>
                  <Td align="right">{pct(t.taxRate)} <span className="block text-2xs text-ink-3">SAC {t.sac ?? '—'}</span></Td>
                  <Td align="right">{t.maxExtraBeds ? money(t.extraBedRateMinor) : '—'}</Td>
                  <Td align="right">{t.maxOccupancy}{t.maxExtraBeds ? ` + ${t.maxExtraBeds}` : ''}</Td>
                  <Td align="right">{t.rooms}</Td>
                  {manage && <Td><button aria-label={`Edit ${t.name}`} onClick={() => setTypeEdit(t)} className="rounded p-1 text-ink-3 hover:text-brand"><Pencil className="size-3.5" /></button></Td>}
                </Tr>
              ))}</tbody>
            </Table>
          )}
          <p className="border-t border-line px-4 py-2 text-2xs text-ink-3">Tariffs are before GST. The GST rate on accommodation depends on the tariff; set the rate that applies to you, and confirm with your tax adviser when tariffs change.</p>
        </Panel>
        <Panel flush title="Rooms">
          {rooms.isLoading ? <TableSkeleton cols={4} /> : rooms.isError ? <ErrorState error={rooms.error} onRetry={() => rooms.refetch()} /> : !rooms.data!.items.length ? (
            <EmptyState title="No rooms yet" body={types.data?.items.length ? 'Add each room with its number and floor.' : 'Add a room type first.'} action={manage && !!types.data?.items.length && <Button onClick={() => setRoomEdit('new')}>Add room</Button>} />
          ) : (
            <Table>
              <thead><tr><Th>Room</Th><Th>Type</Th><Th>Floor</Th><Th>Status</Th>{manage && <Th className="w-16"><span className="sr-only">Actions</span></Th>}</tr></thead>
              <tbody>{rooms.data!.items.map((r) => (
                <Tr key={r._id}>
                  <Td className="font-semibold">{r.number}</Td><Td>{tname.get(r.roomTypeId) ?? '—'}</Td><Td>{r.floor}</Td>
                  <Td><Badge tone={ROOM_STATUS[r.status].tone}>{ROOM_STATUS[r.status].label}</Badge></Td>
                  {manage && <Td><button aria-label={`Edit room ${r.number}`} onClick={() => setRoomEdit(r)} className="rounded p-1 text-ink-3 hover:text-brand"><Pencil className="size-3.5" /></button></Td>}
                </Tr>
              ))}</tbody>
            </Table>
          )}
        </Panel>
      </div>
      {typeEdit && <TypeDialog value={typeEdit === 'new' ? null : typeEdit} onClose={() => setTypeEdit(null)} />}
      {roomEdit && <RoomDialog value={roomEdit === 'new' ? null : roomEdit} types={types.data?.items ?? []} onClose={() => setRoomEdit(null)} />}
    </>
  );
}

function TypeDialog({ value, onClose }: { value: RoomType | null; onClose: () => void }) {
  const qc = useQueryClient();
  const branchId = useTenant((s) => s.branchId);
  const [f, setF] = useState({ name: value?.name ?? '', code: value?.code ?? '', rateMinor: value?.rateMinor ?? null as number | null, extraBedRateMinor: value?.extraBedRateMinor ?? 0 as number | null, maxOccupancy: value?.maxOccupancy ?? 2, maxExtraBeds: value?.maxExtraBeds ?? 1, taxRate: value ? String(value.taxRate) : '', sac: value?.sac ?? '996311', description: value?.description ?? '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: () => {
      const body = { name: f.name, rateMinor: f.rateMinor, extraBedRateMinor: f.extraBedRateMinor ?? 0, maxOccupancy: f.maxOccupancy, maxExtraBeds: f.maxExtraBeds, taxRate: f.taxRate === '' ? undefined : Number(f.taxRate), sac: f.sac, description: f.description || undefined };
      return value ? tenantApi.patch(`/hotel/room-types/${value._id}`, body) : tenantApi.post('/hotel/room-types', { ...body, branchId, code: f.code });
    },
    onSuccess: () => (toast.success('Room type saved'), qc.invalidateQueries({ queryKey: ['hotel'] }), onClose()),
    onError: (e) => { if (e instanceof ApiError && e.details?.fields) setErrors(e.details.fields as Record<string, string>); toast.error(e); },
  });
  return (
    <Dialog open onClose={onClose} wide title={value ? `Edit ${value.name}` : 'New room type'}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={!f.name || !f.rateMinor || f.taxRate === ''} onClick={() => save.mutate()}>Save</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Name" error={errors.name}>{(p) => <Input {...p} autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Deluxe" />}</Field>
        <Field label="Code" error={errors.code} hint={value ? 'Cannot change' : '2–10 letters'}>{(p) => <Input {...p} disabled={Boolean(value)} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} placeholder="DLX" />}</Field>
        <Field label="Tariff per night (before GST)" error={errors.rateMinor}>{(p) => <MoneyInput {...p} value={f.rateMinor} onChange={(v) => setF({ ...f, rateMinor: v })} />}</Field>
        <Field label="GST rate on tariff" error={errors.taxRate} hint="Choose the rate that applies to this tariff">{(p) => (
          <Select {...p} value={f.taxRate} onChange={(e) => setF({ ...f, taxRate: e.target.value })}>
            <option value="">Choose…</option>
            {GST_CHOICES.map((r) => <option key={r} value={r}>{r / 100}%</option>)}
          </Select>
        )}</Field>
        <Field label="SAC" error={errors.sac}>{(p) => <Input {...p} value={f.sac} onChange={(e) => setF({ ...f, sac: e.target.value })} inputMode="numeric" />}</Field>
        <Field label="Sleeps (adults + children)">{(p) => <Input {...p} type="number" min={1} max={12} value={f.maxOccupancy} onChange={(e) => setF({ ...f, maxOccupancy: Math.max(1, Number(e.target.value) || 1) })} />}</Field>
        <Field label="Extra beds allowed">{(p) => <Input {...p} type="number" min={0} max={4} value={f.maxExtraBeds} onChange={(e) => setF({ ...f, maxExtraBeds: Math.max(0, Number(e.target.value) || 0) })} />}</Field>
        <Field label="Extra bed per night (before GST)">{(p) => <MoneyInput {...p} value={f.extraBedRateMinor} onChange={(v) => setF({ ...f, extraBedRateMinor: v })} />}</Field>
        <Field label="Description" optional className="col-span-2">{(p) => <Input {...p} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="Queen bed, valley view, balcony" />}</Field>
      </div>
    </Dialog>
  );
}

function RoomDialog({ value, types, onClose }: { value: Room | null; types: RoomType[]; onClose: () => void }) {
  const qc = useQueryClient();
  const branchId = useTenant((s) => s.branchId);
  const [f, setF] = useState({ number: value?.number ?? '', roomTypeId: value?.roomTypeId ?? types[0]?._id ?? '', floor: value?.floor ?? 'Ground' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const done = () => (qc.invalidateQueries({ queryKey: ['hotel'] }), onClose());
  const save = useMutation({
    mutationFn: () => (value ? tenantApi.patch(`/hotel/rooms/${value._id}`, { roomTypeId: f.roomTypeId, floor: f.floor }) : tenantApi.post('/hotel/rooms', { ...f, branchId })),
    onSuccess: () => (toast.success('Room saved'), done()),
    onError: (e) => { if (e instanceof ApiError && e.details?.fields) setErrors(e.details.fields as Record<string, string>); toast.error(e); },
  });
  const retire = useMutation({ mutationFn: () => tenantApi.del(`/hotel/rooms/${value!._id}`), onSuccess: () => (toast.success('Room retired'), done()), onError: toast.error });
  return (
    <Dialog open onClose={onClose} title={value ? `Room ${value.number}` : 'New room'}
      footer={<>{value && <Button variant="ghost" className="mr-auto text-danger" icon={<Trash2 className="size-4" />} loading={retire.isPending} onClick={() => retire.mutate()}>Retire</Button>}<Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={!f.number || !f.roomTypeId} onClick={() => save.mutate()}>Save</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Room number" error={errors.number}>{(p) => <Input {...p} autoFocus={!value} disabled={Boolean(value)} value={f.number} onChange={(e) => setF({ ...f, number: e.target.value })} placeholder="204" />}</Field>
        <Field label="Floor" error={errors.floor}>{(p) => <Input {...p} value={f.floor} onChange={(e) => setF({ ...f, floor: e.target.value })} placeholder="Second" />}</Field>
        <Field label="Room type" className="col-span-2" error={errors.roomTypeId}>{(p) => <Select {...p} value={f.roomTypeId} onChange={(e) => setF({ ...f, roomTypeId: e.target.value })}>{types.map((t) => <option key={t._id} value={t._id}>{t.name}</option>)}</Select>}</Field>
      </div>
    </Dialog>
  );
}
