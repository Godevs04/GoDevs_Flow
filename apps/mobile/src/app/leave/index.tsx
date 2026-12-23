import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { api } from '@/api/client';
import { useApi, useWrite } from '@/api/hooks';
import type { Leave } from '@/api/types';
import { date, humanize, qty } from '@/lib/format';
import { errorText, useCan } from '@/session/store';
import { Button, Field, ListItem, Notice, Panel, StatusBadge } from '@/ui/base';
import { FilterChips, TextInput } from '@/ui/inputs';
import { QueryScreen } from '@/ui/screen';
import { BottomSheet, toast } from '@/ui/sheet';
import { EmptyState } from '@/ui/states';
import { statusBadge } from '@/ui/status';
import { space } from '@/ui/theme';

export interface LeaveData { items: Leave[]; balances: { id: string; name: string; code: string; leaveBalance: Record<string, number> }[] }
type Show = 'pending' | 'approved' | 'all' | 'balances';
const span = (l: Leave) => `${date(l.from)}${l.to === l.from ? '' : ` to ${date(l.to)}`} · ${qty(l.daysMilli)} ${l.daysMilli === 1000 ? 'day' : 'days'}`;
export default function LeaveScreen() {
  const can = useCan();
  const [show, setShow] = useState<Show>('pending');
  const [open, setOpen] = useState<Leave | null>(null);
  const q = useApi<LeaveData>('/leave');
  return (
    <QueryScreen query={q} footer={() => (can('hrm.leave.create') ? <Button label="Request leave" onPress={() => router.push('/leave/new')} /> : null)}>
      {(d) => {
        const items = d.items.filter((l) => show === 'all' || l.status === show);
        return (
          <>
            <FilterChips label="Show" value={show} onChange={setShow} options={[{ value: 'pending', label: 'Pending' }, { value: 'approved', label: 'Approved' }, { value: 'all', label: 'All' }, { value: 'balances', label: 'Balances' }]} />
            {show === 'balances' ? <Panel>{d.balances.map((b, i) => <ListItem key={b.id} first={!i} title={b.name} sub={Object.entries(b.leaveBalance).map(([k, v]) => `${humanize(k)} ${qty(v)}`).join(' · ') || 'No balance set'} />)}</Panel>
              : items.length ? <Panel>{items.map((l, i) => <ListItem key={l.id} first={!i} title={l.employeeName ?? 'Employee'} sub={`${humanize(l.type)} leave`} meta={span(l)} badge={<StatusBadge {...statusBadge(l.status)} />} onPress={() => setOpen(l)} />)}</Panel> : <EmptyState title={show === 'pending' ? 'No pending requests' : 'No leave requests'} />}
            <BottomSheet open={!!open} title={open?.employeeName ?? ''} onClose={() => setOpen(null)}>{open ? <Decide key={open.id} l={open} onDone={() => setOpen(null)} /> : null}</BottomSheet>
          </>
        );
      }}
    </QueryScreen>
  );
}

function Decide({ l, onDone }: { l: Leave; onDone: () => void }) {
  const can = useCan();
  const [note, setNote] = useState('');
  const act = useWrite((a: 'approve' | 'reject' | 'cancel') => api.post(`/leave/${l.id}/${a}`, note.trim() ? { note: note.trim() } : {}), (_o, a) => { toast(a === 'approve' ? 'Leave approved' : a === 'reject' ? 'Leave rejected' : 'Leave cancelled'); onDone(); });
  const pending = l.status === 'pending';
  const approve = pending && can('hrm.leave.approve');
  const reject = pending && can('hrm.leave.reject');
  const cancel = (pending || l.status === 'approved') && can('hrm.leave.create');
  return (
    <>
      <Panel><View style={s.pad}><Field label="Type" value={humanize(l.type)} /><Field label="Dates" value={span(l)} />{l.halfDay ? <Field label="Half day" value="Yes" /> : null}<Field label="Reason" value={l.reason} /><Field label="Status" value={humanize(l.status)} />{l.decidedBy ? <Field label="Decided by" value={l.decidedBy} /> : null}{l.decisionNote ? <Field label="Note" value={l.decisionNote} /> : null}</View></Panel>
      {act.isError ? <Notice tone="danger">{errorText(act.error)}</Notice> : null}
      {approve || reject ? <TextInput label="Note (optional)" value={note} onChangeText={setNote} maxLength={200} /> : null}
      {approve || reject ? <View style={s.actions}>{reject ? <Button kind="secondary" label="Reject" style={s.flex} disabled={act.isPending} onPress={() => act.mutate('reject')} /> : null}{approve ? <Button label="Approve" style={s.flex} loading={act.isPending} onPress={() => act.mutate('approve')} /> : null}</View> : null}
      {cancel ? <Button kind="quiet" label="Cancel this leave" disabled={act.isPending} onPress={() => act.mutate('cancel')} /> : null}
    </>
  );
}
const s = StyleSheet.create({ actions: { flexDirection: 'row', gap: space.md }, flex: { flex: 1 }, pad: { paddingVertical: space.sm } });
