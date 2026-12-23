import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { api } from '@/api/client';
import { useApi, useList, useWrite, writeError } from '@/api/hooks';
import type { Page } from '@/api/types';
import { CashSheet, CloseSheet } from '@/features/sales/ShiftSheets';
import { ShiftFigures } from '@/features/sales/ShiftView';
import { result, type Shift, type ShiftDetail } from '@/features/sales/shift';
import { dateTime, money, toMinor } from '@/lib/format';
import { useSession } from '@/session/store';
import { Button, ListItem, Notice, Panel, StatusBadge, Txt } from '@/ui/base';
import { BranchPicker, NeedBranch } from '@/ui/BranchPicker';
import { TextInput } from '@/ui/inputs';
import { PagedList } from '@/ui/screen';
import { toast } from '@/ui/sheet';
import { EmptyState, ErrorState, Skeleton } from '@/ui/states';
import { color, space } from '@/ui/theme';

type Shifts = Page<Shift> & { mine: Shift | null };

/** Open, run and close a cash shift. Every figure comes from the server, as on the website. */
export default function CashShift() {
  const branchId = useSession((s) => s.branchId);
  const list = useList<Shift, Shifts>('/registers', { branchId: branchId ?? undefined });
  const mine = list.data?.pages[0]?.mine;
  return (
    <PagedList
      query={list} noun="shifts"
      header={<View style={{ gap: space.md }}>{list.isSuccess ? (mine ? <MyShift id={mine.id} /> : <OpenForm />) : null}<Txt v="heading">Shift history</Txt></View>}
      empty={<EmptyState title="No shifts yet" body="Shifts opened at this branch appear here with their cash count." />}
      render={(s) => (
        <ListItem title={`${s.register}, ${s.openedByName ?? ''}`} sub={s.status === 'open' ? 'Open' : `Counted ${money(s.finalCountedCashMinor)}`} meta={dateTime(s.openedAt)} chevron
          badge={s.status === 'open' ? <StatusBadge label="Open" tone="info" /> : <StatusBadge {...result(s.finalDifferenceMinor ?? 0)} />} onPress={() => router.push({ pathname: '/shift/[id]', params: { id: s.id } })} />
      )}
    />
  );
}

function OpenForm() {
  const branchId = useSession((s) => s.branchId);
  const [register, setRegister] = useState('Counter 1');
  const [float, setFloat] = useState('');
  const minor = float.trim() ? toMinor(float) : 0;
  const open = useWrite(() => api.post<Shift>('/registers/open', { branchId, register: register.trim(), openingFloatMinor: minor }), (s) => toast(`${s.register} is open`));
  return (
    <Panel title="Start your shift">
      <View style={{ padding: space.lg, gap: space.md }}>
        <BranchPicker />
        {open.isError ? <Notice tone="danger">{writeError(open.error)}</Notice> : null}
        {branchId ? (
          <>
            <TextInput label="Register" value={register} onChangeText={setRegister} maxLength={40} />
            <TextInput label="Opening float" prefix="₹" keyboardType="decimal-pad" value={float} onChangeText={setFloat} hint="The cash already in the drawer. Leave empty for none." error={minor === null ? 'Enter an amount such as 500 or 499.50' : undefined} />
            <Button label="Open shift" disabled={!register.trim() || minor === null} loading={open.isPending} onPress={() => open.mutate(undefined)} />
          </>
        ) : <NeedBranch what="A cash shift belongs to one branch." />}
      </View>
    </Panel>
  );
}

function MyShift({ id }: { id: string }) {
  const q = useApi<ShiftDetail>(`/registers/${id}`, undefined, { refetchInterval: 30_000 });
  const [sheet, setSheet] = useState<'in' | 'out' | 'close' | null>(null);
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <Skeleton rows={4} />;
  const { shift, expectedCashMinor, totals } = q.data;
  return (
    <View style={{ gap: space.md }}>
      <Panel title={`${shift.register} is open`}>
        <View style={{ padding: space.lg, gap: space.md }}>
          <Txt v="figure">{money(expectedCashMinor)}</Txt>
          <Txt v="small" c={color.ink3}>{`Cash that should be in the drawer. Open since ${dateTime(shift.openedAt)}, ${totals.bills} ${totals.bills === 1 ? 'bill' : 'bills'}.`}</Txt>
          <Button label="Close shift" onPress={() => setSheet('close')} />
          <View style={{ flexDirection: 'row', gap: space.md }}>
            <Button style={{ flex: 1 }} kind="secondary" label="Put cash in" onPress={() => setSheet('in')} />
            <Button style={{ flex: 1 }} kind="secondary" label="Take cash out" onPress={() => setSheet('out')} />
          </View>
        </View>
      </Panel>
      <ShiftFigures d={q.data} />
      {sheet === 'in' || sheet === 'out' ? <CashSheet shift={shift} kind={sheet} onClose={() => setSheet(null)} /> : null}
      {sheet === 'close' ? <CloseSheet shift={shift} expected={expectedCashMinor} onClose={() => setSheet(null)} onClosed={(s) => { setSheet(null); router.push({ pathname: '/shift/[id]', params: { id: s.id } }); }} /> : null}
    </View>
  );
}
