import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { useApi } from '@/api/hooks';
import { CorrectSheet } from '@/features/sales/ShiftSheets';
import { ShiftFigures } from '@/features/sales/ShiftView';
import { result, type ShiftDetail } from '@/features/sales/shift';
import { dateTime, money } from '@/lib/format';
import { useCan } from '@/session/store';
import { Button, Field, ListItem, Panel, StatusBadge } from '@/ui/base';
import { QueryScreen } from '@/ui/screen';
import { space } from '@/ui/theme';

export default function ShiftScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const can = useCan();
  const [correcting, setCorrecting] = useState(false);
  const q = useApi<ShiftDetail>(`/registers/${id}`);
  return (
    <QueryScreen query={q} footer={(d) => (d.shift.status === 'closed' && can('pos.register.manage') ? <Button kind="secondary" label="Correct the count" onPress={() => setCorrecting(true)} /> : null)}>
      {(d) => (
        <>
          <Panel title={d.shift.register}><View style={{ paddingVertical: space.sm }}>
            <Field label="Cashier" value={d.shift.openedByName ?? 'Not recorded'} />
            <Field label="Opened" value={dateTime(d.shift.openedAt)} />
            {d.shift.status === 'closed' ? (
              <>
                <Field label="Closed" value={`${dateTime(d.shift.closedAt)}${d.shift.closedByName ? ` by ${d.shift.closedByName}` : ''}`} />
                <Field label="Expected" value={money(d.expectedCashMinor)} />
                <Field label="Counted at closing" value={money(d.shift.countedCashMinor)} />
                <Field label="Result at closing" value={<StatusBadge {...result(d.shift.differenceMinor ?? 0)} />} />
                {d.shift.note ? <Field label="Reason" value={d.shift.note} /> : null}
                {d.shift.corrections.length ? <Field strong label="Result after recount" value={<StatusBadge {...result(d.shift.finalDifferenceMinor ?? 0)} />} /> : null}
              </>
            ) : <Field label="Status" value={<StatusBadge label="Open" tone="info" />} />}
          </View></Panel>
          {d.shift.corrections.length ? <Panel title="Recounts">{d.shift.corrections.map((c, i) => <ListItem key={c.id} first={!i} title={c.reason} sub={`${money(c.previousCountedCashMinor)} to ${money(c.countedCashMinor)}`} meta={`${dateTime(c.at)}${c.byName ? ` · ${c.byName}` : ''}`} />)}</Panel> : null}
          <ShiftFigures d={d} />
          {correcting ? <CorrectSheet shift={d.shift} onClose={() => setCorrecting(false)} /> : null}
        </>
      )}
    </QueryScreen>
  );
}
