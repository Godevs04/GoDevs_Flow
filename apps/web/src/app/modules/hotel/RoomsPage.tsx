import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BedDouble, Pencil, Plus, Receipt, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { slabsWith, gstRule } from '@godevsflow/shared/billing';
import { ApiError, tenantApi } from '../../../lib/api';
import { money } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import { Badge, Button, Dialog, EmptyState, ErrorState, Field, Input, MoneyInput, PageHeader, Panel, Select, Table, TableSkeleton, Td, Th, Tr, pct, toast } from '../../../ui';
import { ROOM_STATUS, useRoomTypes, type Room, type RoomType } from './shared';


export function RoomsPage() {
  const can = useCan();
  const branchId = useTenant((s) => s.branchId);
  const types = useRoomTypes();
  const rooms = useQuery({ queryKey: ['hotel', 'rooms', branchId], queryFn: () => tenantApi.get<{ items: Room[] }>('/hotel/rooms', { branchId: branchId ?? undefined }) });
  const [typeEdit, setTypeEdit] = useState<RoomType | 'new' | null>(null);
  const [roomEdit, setRoomEdit] = useState<Room | 'new' | null>(null);
  const tname = new Map((types.data?.items ?? []).map((t) => [t.id, t.name]));
  const manage = can('hotel.room.manage');
  return (
    <>
      <PageHeader title="Rooms & rates" description="Room types carry the tariff, occupancy and the GST rate the tariff is invoiced at. Each room belongs to one type."
        meta={types.data && <><Badge tone="brand">{types.data.items.length} room types</Badge><Badge>{rooms.data?.items.length ?? 0} rooms</Badge></>}
        actions={manage && <>
          <Button icon={<Plus className="size-4" />} disabled={!types.data?.items.length} onClick={() => setRoomEdit('new')}>Add room</Button>
          <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setTypeEdit('new')}>Add room type</Button>
        </>} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Panel flush title="Room types">
          {types.isLoading ? <TableSkeleton cols={6} /> : types.isError ? <ErrorState error={types.error} onRetry={() => types.refetch()} /> : !types.data!.items.length ? (
            <EmptyState icon={<BedDouble className="size-6" />} title="No room types yet" body="Start with your categories, e.g. Standard, Deluxe, Suite." action={manage && <Button variant="primary" onClick={() => setTypeEdit('new')}>Add room type</Button>} />
          ) : (
            <Table>
              <thead><tr><Th>Type</Th><Th align="right">Tariff / night</Th><Th align="right">GST</Th><Th align="right">Extra bed</Th><Th align="right">Sleeps</Th><Th align="right">Rooms</Th>{manage && <Th className="w-10"><span className="sr-only">Edit</span></Th>}</tr></thead>
              <tbody>{types.data!.items.map((t) => (
                <Tr key={t.id}>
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
          <p className="border-t border-line px-4 py-2 text-2xs text-ink-3">Tariffs are before GST. Room nights are taxed by the GST slab table below (by the tariff actually charged per night); the room type's rate is used only when the table is empty.</p>
        </Panel>
        <Panel flush title="Rooms">
          {rooms.isLoading ? <TableSkeleton cols={4} /> : rooms.isError ? <ErrorState error={rooms.error} onRetry={() => rooms.refetch()} /> : !rooms.data!.items.length ? (
            <EmptyState title="No rooms yet" body={types.data?.items.length ? 'Add each room with its number and floor.' : 'Add a room type first.'} action={manage && !!types.data?.items.length && <Button onClick={() => setRoomEdit('new')}>Add room</Button>} />
          ) : (
            <Table>
              <thead><tr><Th>Room</Th><Th>Type</Th><Th>Floor</Th><Th>Status</Th>{manage && <Th className="w-16"><span className="sr-only">Actions</span></Th>}</tr></thead>
              <tbody>{rooms.data!.items.map((r) => (
                <Tr key={r.id}>
                  <Td className="font-semibold">{r.number}</Td><Td>{tname.get(r.roomTypeId) ?? '—'}</Td><Td>{r.floor}</Td>
                  <Td><Badge tone={ROOM_STATUS[r.status].tone}>{ROOM_STATUS[r.status].label}</Badge></Td>
                  {manage && <Td><button aria-label={`Edit room ${r.number}`} onClick={() => setRoomEdit(r)} className="rounded p-1 text-ink-3 hover:text-brand"><Pencil className="size-3.5" /></button></Td>}
                </Tr>
              ))}</tbody>
            </Table>
          )}
        </Panel>
      </div>
      <GstSlabsPanel manage={manage} />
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
      return value ? tenantApi.patch(`/hotel/room-types/${value.id}`, body) : tenantApi.post('/hotel/room-types', { ...body, branchId, code: f.code });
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
            {slabsWith(f.taxRate === '' ? null : Number(f.taxRate)).map((r) => <option key={r} value={r}>{r / 100}%</option>)}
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
  const [f, setF] = useState({ number: value?.number ?? '', roomTypeId: value?.roomTypeId ?? types[0]?.id ?? '', floor: value?.floor ?? 'Ground' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const done = () => (qc.invalidateQueries({ queryKey: ['hotel'] }), onClose());
  const save = useMutation({
    mutationFn: () => (value ? tenantApi.patch(`/hotel/rooms/${value.id}`, { roomTypeId: f.roomTypeId, floor: f.floor }) : tenantApi.post('/hotel/rooms', { ...f, branchId })),
    onSuccess: () => (toast.success('Room saved'), done()),
    onError: (e) => { if (e instanceof ApiError && e.details?.fields) setErrors(e.details.fields as Record<string, string>); toast.error(e); },
  });
  const retire = useMutation({ mutationFn: () => tenantApi.del(`/hotel/rooms/${value!.id}`), onSuccess: () => (toast.success('Room retired'), done()), onError: toast.error });
  return (
    <Dialog open onClose={onClose} title={value ? `Room ${value.number}` : 'New room'}
      footer={<>{value && <Button variant="ghost" className="mr-auto text-danger" icon={<Trash2 className="size-4" />} loading={retire.isPending} onClick={() => retire.mutate()}>Retire</Button>}<Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={!f.number || !f.roomTypeId} onClick={() => save.mutate()}>Save</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Room number" error={errors.number}>{(p) => <Input {...p} autoFocus={!value} disabled={Boolean(value)} value={f.number} onChange={(e) => setF({ ...f, number: e.target.value })} placeholder="204" />}</Field>
        <Field label="Floor" error={errors.floor}>{(p) => <Input {...p} value={f.floor} onChange={(e) => setF({ ...f, floor: e.target.value })} placeholder="Second" />}</Field>
        <Field label="Room type" className="col-span-2" error={errors.roomTypeId}>{(p) => <Select {...p} value={f.roomTypeId} onChange={(e) => setF({ ...f, roomTypeId: e.target.value })}>{types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select>}</Field>
      </div>
    </Dialog>
  );
}

interface Slab { upToMinor: number | null; taxRate: number }

/** GST on room nights by tariff per night: a hotel setting, not law built into the product. */
function GstSlabsPanel({ manage }: { manage: boolean }) {
  const settings = useQuery({ queryKey: ['hotel', 'settings'], queryFn: () => tenantApi.get<{ gstSlabs: Slab[]; configured: boolean; updatedBy?: string }>('/hotel/settings') });
  const [editing, setEditing] = useState(false);
  return (
    <Panel className="mt-4" title={<span className="flex items-center gap-1.5"><Receipt className="size-4 text-brand" />GST slabs for room nights</span>}
      actions={manage && settings.data && <Button size="sm" icon={<Pencil className="size-3.5" />} onClick={() => setEditing(true)}>Edit slabs</Button>}>
      {settings.isLoading ? <TableSkeleton cols={2} /> : settings.isError ? <ErrorState error={settings.error} onRetry={() => void settings.refetch()} /> : (
        <>
          {!settings.data!.gstSlabs.length ? <p className="text-[13px] text-ink-3">No slab table: each room type's GST rate applies.</p> : (
            <ul className="flex flex-wrap gap-2">
              {settings.data!.gstSlabs.map((x, i, all) => (
                <li key={i} className="rounded-control border border-line bg-solid px-3 py-2 text-[13px]">
                  <span className="text-ink-3">{x.upToMinor === null ? `Above ${money(all[i - 1]?.upToMinor ?? 0)}` : `Up to ${money(x.upToMinor)}`} / night</span> <b className="ml-1">{pct(x.taxRate)}</b>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-2xs text-ink-3">
            {settings.data!.configured ? `Last set by ${settings.data!.updatedBy ?? 'an administrator'}.` : 'These are the starting slabs shipped with the product.'} GST rates and thresholds change by notification — confirm them with your tax adviser. Each night is taxed at the slab of the tariff charged that night (room plus extra beds, before GST).
          </p>
        </>
      )}
      {editing && settings.data && <SlabsDialog value={settings.data.gstSlabs} onClose={() => setEditing(false)} />}
    </Panel>
  );
}

function SlabsDialog({ value, onClose }: { value: Slab[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [rows, setRows] = useState<{ upToMinor: number | null; taxRate: string }[]>(value.length ? value.map((x) => ({ upToMinor: x.upToMinor, taxRate: String(x.taxRate) })) : [{ upToMinor: null, taxRate: String(gstRule('usual').rate) }]);
  const save = useMutation({
    mutationFn: () => tenantApi.put('/hotel/settings', { gstSlabs: rows.map((r, i) => ({ upToMinor: i === rows.length - 1 ? null : r.upToMinor, taxRate: Number(r.taxRate) })) }),
    onSuccess: () => (toast.success('GST slabs saved'), void qc.invalidateQueries({ queryKey: ['hotel', 'settings'] }), onClose()),
    onError: toast.error,
  });
  const clear = useMutation({
    mutationFn: () => tenantApi.put('/hotel/settings', { gstSlabs: [] }),
    onSuccess: () => (toast.success('Room type rates will apply'), void qc.invalidateQueries({ queryKey: ['hotel', 'settings'] }), onClose()),
    onError: toast.error,
  });
  const set = (i: number, p: Partial<(typeof rows)[number]>) => setRows(rows.map((r, k) => (k === i ? { ...r, ...p } : r)));
  return (
    <Dialog open onClose={onClose} title="GST slabs for room nights"
      footer={<><Button variant="ghost" className="mr-auto" loading={clear.isPending} onClick={() => clear.mutate()}>Use room type rates instead</Button><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Save slabs</Button></>}>
      <div className="space-y-2">
        {rows.map((r, i) => (
          <div key={i} className="grid grid-cols-[minmax(0,1fr)_120px_28px] items-end gap-2">
            {i === rows.length - 1
              ? <p className="pb-2 text-[13px] text-ink-3">{rows.length > 1 ? `Above ${money(rows[i - 1]?.upToMinor ?? 0)}` : 'Every tariff'}</p>
              : <Field label="Tariff per night up to">{(p) => <MoneyInput {...p} value={r.upToMinor} onChange={(v) => set(i, { upToMinor: v })} />}</Field>}
            <Field label="GST">{(p) => <Select {...p} value={r.taxRate} onChange={(e) => set(i, { taxRate: e.target.value })}>{slabsWith(Number(r.taxRate)).map((g) => <option key={g} value={g}>{pct(g)}</option>)}</Select>}</Field>
            {rows.length > 1 ? <button aria-label="Remove slab" className="mb-2 text-ink-3 hover:text-danger" onClick={() => setRows(rows.filter((_, k) => k !== i))}><Trash2 className="size-4" /></button> : <span />}
          </div>
        ))}
        {rows.length < 8 && <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => setRows([...rows.slice(0, -1), { upToMinor: null, taxRate: rows[rows.length - 1]!.taxRate }, rows[rows.length - 1]!])}>Add slab</Button>}
        <p className="text-2xs text-ink-3">Limits must increase from slab to slab; the last slab has no upper limit.</p>
      </div>
    </Dialog>
  );
}
