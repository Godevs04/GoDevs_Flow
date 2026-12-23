import { useState } from 'react';
import { api } from '@/api/client';
import { useApi, useWrite, writeError } from '@/api/hooks';
import type { AttendanceDay } from '@/api/types';
import { humanize, isoDay } from '@/lib/format';
import { useCan } from '@/session/store';
import { Avatar, Button, ListItem, MetricSummary, Notice, Panel, StatusBadge } from '@/ui/base';
import { DatePicker, FilterChips, TextInput, TimePicker } from '@/ui/inputs';
import { QueryScreen } from '@/ui/screen';
import { BottomSheet, toast } from '@/ui/sheet';
import { EmptyState } from '@/ui/states';
import { statusBadge } from '@/ui/status';

type Row = AttendanceDay['rows'][number];
const STATUSES = ['present', 'half_day', 'absent', 'leave', 'week_off', 'holiday'] as const;
export default function Attendance() {
  const can = useCan();
  const [day, setDay] = useState(isoDay());
  const [open, setOpen] = useState<Row | null>(null);
  const q = useApi<AttendanceDay>('/attendance', { date: day }, { keep: true });
  return (
    <QueryScreen query={q}>
      {(d) => {
        const n = (st: string) => d.rows.filter((r) => r.mark?.status === st).length;
        return (
          <>
            <DatePicker label="Day" value={day} onChange={setDay} max={isoDay()} />
            {d.holiday ? <Notice>{d.holiday.name} is a holiday.</Notice> : null}
            <MetricSummary items={[{ label: 'Present', value: String(n('present') + n('half_day')) }, { label: 'Not marked', value: String(d.rows.filter((r) => !r.mark).length) }]} />
            {d.rows.length ? <Panel>{d.rows.map((r, i) => <ListItem key={r.employee.id} first={!i} lead={<Avatar name={r.employee.name} />} title={r.employee.name} sub={r.mark?.checkIn ? `${r.mark.checkIn}${r.mark.checkOut ? ` to ${r.mark.checkOut}` : ', still in'}` : r.employee.designation} badge={<StatusBadge {...(r.mark ? statusBadge(r.mark.status) : { label: 'Not marked' })} />} onPress={can('hrm.attendance.create') ? () => setOpen(r) : undefined} />)}</Panel> : <EmptyState title="No employees" />}
            {open ? <MarkSheet key={open.employee.id + d.date} row={open} day={d.date} onClose={() => setOpen(null)} /> : null}
          </>
        );
      }}
    </QueryScreen>
  );
}

function MarkSheet({ row, day, onClose }: { row: Row; day: string; onClose: () => void }) {
  const start = row.mark?.status ?? row.suggested ?? 'present';
  const [status, setStatus] = useState<(typeof STATUSES)[number]>(STATUSES.find((x) => x === start) ?? 'present');
  const [checkIn, setIn] = useState(row.mark?.checkIn ?? '');
  const [checkOut, setOut] = useState(row.mark?.checkOut ?? '');
  const [note, setNote] = useState(row.mark?.note ?? '');
  const works = status === 'present' || status === 'half_day';
  const save = useWrite(() => api.post('/attendance', { date: day, entries: [{ employeeId: row.employee.id, status, checkIn: (works && checkIn) || undefined, checkOut: (works && checkOut) || undefined, overtimeMinutes: works ? row.mark?.overtimeMinutes ?? 0 : 0, note: note.trim() || undefined }] }), () => { toast(`${row.employee.name} marked`); onClose(); });
  return (
    <BottomSheet open title={row.employee.name} onClose={onClose} footer={<Button label="Save attendance" loading={save.isPending} onPress={() => save.mutate()} />}>
      {save.isError ? <Notice tone="danger">{writeError(save.error)}</Notice> : null}
      <FilterChips label="Status" value={status} onChange={setStatus} options={STATUSES.map((value) => ({ value, label: humanize(value) }))} />
      {works ? <><TimePicker label="Check-in" value={checkIn} onChange={setIn} /><TimePicker label="Check-out" value={checkOut} onChange={setOut} /></> : null}
      <TextInput label="Note (optional)" value={note} onChangeText={setNote} maxLength={140} />
    </BottomSheet>
  );
}
