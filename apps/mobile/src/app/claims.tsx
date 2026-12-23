import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { api } from '@/api/client';
import { useApi, useWrite } from '@/api/hooks';
import type { Claim } from '@/api/types';
import { date, humanize, money } from '@/lib/format';
import { errorText, useCan, useSession } from '@/session/store';
import { Button, Field, ListItem, Notice, Panel, StatusBadge } from '@/ui/base';
import { FilterChips, TextInput } from '@/ui/inputs';
import { QueryScreen } from '@/ui/screen';
import { BottomSheet, toast } from '@/ui/sheet';
import { EmptyState } from '@/ui/states';
import { statusBadge } from '@/ui/status';
import { space } from '@/ui/theme';

export default function Claims() {
  const [show, setShow] = useState<'submitted' | 'all'>('submitted');
  const [open, setOpen] = useState<Claim | null>(null);
  const q = useApi<{ items: Claim[] }>('/reimbursements');
  return (
    <QueryScreen query={q}>
      {(d) => {
        const items = d.items.filter((c) => show === 'all' || c.status === show);
        return (
          <>
            <FilterChips label="Show" value={show} onChange={setShow} options={[{ value: 'submitted', label: 'Waiting' }, { value: 'all', label: 'All' }]} />
            {items.length ? <Panel>{items.map((c, i) => <ListItem key={c.id} first={!i} title={c.employeeName ?? 'Employee'} sub={c.description} meta={`${humanize(c.category)} · ${date(c.expenseDate)}`} value={money(c.amountMinor)} badge={<StatusBadge {...statusBadge(c.status)} />} onPress={() => setOpen(c)} />)}</Panel> : <EmptyState title={show === 'submitted' ? 'No claims waiting' : 'No claims'} body="Claims are submitted with their bills on the web." />}
            <BottomSheet open={!!open} title={open?.number ?? ''} onClose={() => setOpen(null)}>{open ? <Decide key={open.id} c={open} onDone={() => setOpen(null)} /> : null}</BottomSheet>
          </>
        );
      }}
    </QueryScreen>
  );
}
function Decide({ c, onDone }: { c: Claim; onDone: () => void }) {
  const can = useCan();
  const [note, setNote] = useState('');
  const payroll = useSession((x) => !!x.session?.activeModules.includes('payroll'));
  const files = useSession((x) => !!x.session?.activeModules.includes('documents'));
  const [payout, setPayout] = useState<'payroll' | 'direct'>(payroll ? 'payroll' : 'direct');
  const act = useWrite((a: 'approve' | 'reject') => api.post(`/reimbursements/${c.id}/${a}`, { note: note.trim() || undefined, ...(a === 'approve' ? { payout } : {}) }), (_o, a) => { toast(a === 'approve' ? 'Claim approved' : 'Claim rejected'); onDone(); });
  const approve = c.status === 'submitted' && can('hrm.reimbursement.approve');
  const reject = c.status === 'submitted' && can('hrm.reimbursement.reject');
  return (
    <>
      <Panel><View style={s.pad}><Field label="Employee" value={c.employeeName ?? '—'} /><Field label="For" value={c.description} /><Field label="Date" value={date(c.expenseDate)} /><Field label="Amount" value={money(c.amountMinor)} strong />{c.approvedMinor !== null ? <Field label="Approved" value={money(c.approvedMinor)} /> : null}<Field label="Bills attached" value={String(c.bills)} />{c.decidedByName ? <Field label="Decided by" value={c.decidedByName} /> : null}{c.decisionNote ? <Field label="Note" value={c.decisionNote} /> : null}</View></Panel>
      {act.isError ? <Notice tone="danger">{errorText(act.error)}</Notice> : null}
      {approve && payroll ? <FilterChips label="Pay through" value={payout} onChange={setPayout} options={[{ value: 'payroll', label: 'Pay with salary' }, { value: 'direct', label: 'Pay directly' }]} /> : null}
      {approve || reject ? <><TextInput label="Note" hint={files ? 'Needed to reject.' : 'Needed to reject, and to confirm that you checked the paper bill.'} value={note} onChangeText={setNote} maxLength={300} /><View style={s.actions}>{reject ? <Button kind="secondary" label="Reject" style={s.flex} disabled={act.isPending || note.trim().length < 3} onPress={() => act.mutate('reject')} /> : null}{approve ? <Button label="Approve in full" style={s.flex} loading={act.isPending} onPress={() => act.mutate('approve')} /> : null}</View></> : null}
    </>
  );
}
const s = StyleSheet.create({ actions: { flexDirection: 'row', gap: space.md }, flex: { flex: 1 }, pad: { paddingVertical: space.sm } });
