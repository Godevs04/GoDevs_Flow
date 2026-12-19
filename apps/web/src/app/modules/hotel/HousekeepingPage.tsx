import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { BedDouble, CheckCircle2, LogIn, LogOut, SprayCan, UserRound, Wrench } from 'lucide-react';
import { useMemo, useState } from 'react';
import { tenantApi } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { relative } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import { Badge, Button, Dialog, EmptyState, ErrorState, Field, Input, PageHeader, Panel, Select, Skeleton, toast } from '../../../ui';
import { fmtDay, ROOM_STATUS, type Room, type RoomStatus } from './shared';

interface HkRoom extends Room { typeName?: string; typeCode?: string; guest?: { name: string; checkOut: string; departing: boolean }; arrivalToday?: string }
interface Board { today: string; rooms: HkRoom[]; staff: { _id: string; name: string; designation?: string; department?: string }[]; log: { _id: string; roomNumber: string; from?: string; to?: string; action: string; assigneeName?: string; note?: string; by?: string; at: string }[] }

const FILTERS: { id: 'all' | RoomStatus | 'mine'; label: string }[] = [{ id: 'all', label: 'All rooms' }, { id: 'vacant_dirty', label: 'Dirty' }, { id: 'vacant_clean', label: 'Clean' }, { id: 'occupied', label: 'Occupied' }, { id: 'out_of_order', label: 'Out of order' }];

export function HousekeepingPage() {
  const branchId = useTenant((s) => s.branchId);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['id']>('all');
  const [staff, setStaff] = useState('');
  const [open, setOpen] = useState<HkRoom | null>(null);
  const board = useQuery({ queryKey: ['hotel', 'housekeeping', branchId], queryFn: () => tenantApi.get<Board>('/hotel/housekeeping', { branchId: branchId ?? undefined }), refetchInterval: 30_000 });
  const b = board.data;
  const counts = useMemo(() => Object.fromEntries((Object.keys(ROOM_STATUS) as RoomStatus[]).map((k) => [k, b?.rooms.filter((r) => r.status === k).length ?? 0])), [b]);
  const rooms = (b?.rooms ?? []).filter((r) => (filter === 'all' || r.status === filter) && (!staff || r.hk?.assigneeId === staff));
  const floors = [...new Set(rooms.map((r) => r.floor))];
  const priority = (r: HkRoom) => r.status === 'vacant_dirty' && r.arrivalToday;
  return (
    <>
      <PageHeader title="Housekeeping" description="Rooms turn dirty when guests check out. Assign them, then mark them clean so the front desk can sell them."
        meta={b && (Object.keys(ROOM_STATUS) as RoomStatus[]).map((k) => <Badge key={k} tone={ROOM_STATUS[k].tone}>{ROOM_STATUS[k].label} {counts[k]}</Badge>)} />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter rooms">
          {FILTERS.map((f) => <button key={f.id} role="tab" aria-selected={filter === f.id} onClick={() => setFilter(f.id)} className={cn('rounded-full border px-3 py-1 text-[12.5px] font-medium transition', filter === f.id ? 'border-brand bg-brand-soft text-brand' : 'border-line-strong text-ink-2 hover:border-brand/40')}>{f.label}{f.id !== 'all' && f.id !== 'mine' ? ` · ${counts[f.id] ?? 0}` : ''}</button>)}
        </div>
        <Select aria-label="Housekeeper" className="h-8 w-52" value={staff} onChange={(e) => setStaff(e.target.value)}>
          <option value="">Everyone</option>
          {b?.staff.map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}
        </Select>
      </div>
      {board.isLoading ? <div className="grid grid-cols-3 gap-3 md:grid-cols-6">{Array.from({ length: 12 }).map((_, i) => <Skeleton key={i} className="h-28 rounded-panel" />)}</div>
        : board.isError ? <Panel><ErrorState error={board.error} onRetry={() => board.refetch()} /></Panel>
        : !b!.rooms.length ? <Panel><EmptyState icon={<BedDouble className="size-6" />} title="No rooms yet" body="Rooms appear here once they are added under Rooms & rates." /></Panel>
        : (
          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
            <div className="space-y-4">
              {!rooms.length && <Panel><EmptyState icon={<CheckCircle2 className="size-6" />} title="Nothing here" body={filter === 'vacant_dirty' ? 'Every vacant room is clean.' : 'No rooms match this filter.'} /></Panel>}
              {floors.map((fl) => (
                <section key={fl} aria-label={`Floor ${fl}`}>
                  <h2 className="mb-2 text-[12px] font-semibold tracking-wide text-ink-3 uppercase">{fl}</h2>
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 2xl:grid-cols-6">
                    {rooms.filter((r) => r.floor === fl).map((r, i) => {
                      const s = ROOM_STATUS[r.status];
                      return (
                        <motion.button key={r._id} layout initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 16) * 0.015 }} whileHover={{ y: -2 }}
                          onClick={() => setOpen(r)} aria-label={`Room ${r.number}, ${s.label}`}
                          className={cn('glass relative flex min-h-[112px] flex-col rounded-[14px] border-2 bg-gradient-to-br p-3 text-left', s.tile, priority(r) && 'ring-2 ring-danger/60')}>
                          <div className="flex items-start justify-between">
                            <span className="text-[19px] font-semibold tracking-tight">{r.number}</span>
                            <span className="text-2xs font-semibold text-ink-3">{r.typeCode}</span>
                          </div>
                          <span className="flex items-center gap-1.5 text-[11.5px] font-medium text-ink-2"><span className={cn('size-1.5 rounded-full', s.dot)} />{s.label}</span>
                          <div className="mt-auto space-y-0.5 text-[11px]">
                            {r.guest && <p className="flex items-center gap-1 truncate text-ink-2">{r.guest.departing ? <LogOut className="size-3 text-violet-600" /> : <BedDouble className="size-3" />}{r.guest.name}{r.guest.departing ? ' · leaving' : ` · till ${fmtDay(r.guest.checkOut)}`}</p>}
                            {r.arrivalToday && <p className="flex items-center gap-1 truncate font-medium text-sky-700"><LogIn className="size-3" />Arrival: {r.arrivalToday}</p>}
                            {r.hk?.assigneeName && <p className="flex items-center gap-1 truncate text-ink-3"><UserRound className="size-3" />{r.hk.assigneeName}</p>}
                            {r.status === 'out_of_order' && r.hk?.note && <p className="truncate text-danger">{r.hk.note}</p>}
                          </div>
                        </motion.button>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
            <aside>
              <Panel title="Today's activity" flush>
                {!b!.log.length ? <p className="px-4 py-5 text-[13px] text-ink-3">No room changes yet today.</p> : (
                  <ol className="max-h-[560px] divide-y divide-line overflow-y-auto text-[12.5px]">
                    {b!.log.map((l) => (
                      <li key={l._id} className="px-4 py-2">
                        <p><b>Room {l.roomNumber}</b> {l.action === 'assign' ? <>assigned to {l.assigneeName}</> : <>{(l.from ?? '').replace(/_/g, ' ')} → <span className="font-medium">{(l.to ?? '').replace(/_/g, ' ')}</span></>}</p>
                        <p className="text-2xs text-ink-3">{relative(l.at)}{l.by ? ` · ${l.by}` : ''}{l.note ? ` · ${l.note}` : ''}</p>
                      </li>
                    ))}
                  </ol>
                )}
              </Panel>
            </aside>
          </div>
        )}
      {open && <RoomDialog room={open} staff={b?.staff ?? []} onClose={() => setOpen(null)} />}
    </>
  );
}

function RoomDialog({ room, staff, onClose }: { room: HkRoom; staff: Board['staff']; onClose: () => void }) {
  const qc = useQueryClient();
  const can = useCan();
  const [assignee, setAssignee] = useState(room.hk?.assigneeId ?? '');
  const [note, setNote] = useState('');
  const refresh = () => qc.invalidateQueries({ queryKey: ['hotel'] });
  const status = useMutation({
    mutationFn: (s: RoomStatus) => tenantApi.post(`/hotel/rooms/${room._id}/status`, { status: s, note: note || undefined }),
    onSuccess: (_, s) => (toast.success(`Room ${room.number}: ${ROOM_STATUS[s].label}`), refresh(), onClose()),
    onError: toast.error,
  });
  const assign = useMutation({
    mutationFn: () => tenantApi.post(`/hotel/rooms/${room._id}/assign`, { employeeId: assignee || null }),
    onSuccess: () => (toast.success(assignee ? 'Assigned' : 'Unassigned'), refresh(), onClose()),
    onError: toast.error,
  });
  const s = ROOM_STATUS[room.status];
  const manage = can('hotel.housekeeping.manage');
  const edit = can('hotel.housekeeping.edit');
  return (
    <Dialog open onClose={onClose} title={`Room ${room.number} · ${room.typeName ?? ''}`} footer={<Button onClick={onClose}>Close</Button>}>
      <div className="space-y-3">
        <div className="flex flex-wrap gap-1.5"><Badge tone={s.tone}>{s.label}</Badge>{room.hk?.since && <Badge>since {relative(room.hk.since)}</Badge>}{room.arrivalToday && <Badge tone="info">Arrival today: {room.arrivalToday}</Badge>}</div>
        {room.status === 'occupied' && <p className="text-[13px] text-ink-3">Occupied by {room.guest?.name}. The room turns dirty automatically on check-out.</p>}
        {manage && room.status !== 'occupied' && (
          <div className="flex items-end gap-2">
            <Field label="Housekeeper" className="flex-1">{(p) => <Select {...p} value={assignee} onChange={(e) => setAssignee(e.target.value)}><option value="">Unassigned</option>{staff.map((x) => <option key={x._id} value={x._id}>{x.name}{x.designation ? ` · ${x.designation}` : ''}</option>)}</Select>}</Field>
            <Button loading={assign.isPending} disabled={assignee === (room.hk?.assigneeId ?? '')} onClick={() => assign.mutate()}>Assign</Button>
          </div>
        )}
        {(edit || manage) && room.status !== 'occupied' && (
          <>
            {(room.status === 'vacant_clean' || room.status === 'vacant_dirty') && manage && <Field label="Note" optional hint="Required when taking the room out of order">{(p) => <Input {...p} value={note} onChange={(e) => setNote(e.target.value)} placeholder="AC not cooling, plumbing…" />}</Field>}
            <div className="flex flex-wrap gap-2">
              {room.status === 'vacant_dirty' && edit && <Button variant="primary" icon={<SprayCan className="size-4" />} loading={status.isPending} onClick={() => status.mutate('vacant_clean')}>Mark clean</Button>}
              {room.status === 'vacant_clean' && edit && <Button icon={<SprayCan className="size-4" />} loading={status.isPending} onClick={() => status.mutate('vacant_dirty')}>Needs cleaning</Button>}
              {room.status !== 'out_of_order' && manage && <Button variant="danger" icon={<Wrench className="size-4" />} disabled={note.trim().length < 3} loading={status.isPending} onClick={() => status.mutate('out_of_order')}>Out of order</Button>}
              {room.status === 'out_of_order' && manage && <Button variant="primary" loading={status.isPending} onClick={() => status.mutate('vacant_dirty')}>Back in service (to clean)</Button>}
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}
