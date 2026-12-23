import { StyleSheet, View } from 'react-native';
import { dateTime, humanize, money } from '@/lib/format';
import { Field, ListItem, Panel } from '@/ui/base';
import { space } from '@/ui/theme';
import type { ShiftDetail } from './shift';

/** How the expected cash is made up, and each cash entry apart from bills. */
export function ShiftFigures({ d }: { d: ShiftDetail }) {
  const other = Object.entries(d.totals.byMethod).filter(([m]) => m !== 'cash');
  return (
    <>
      <Panel title="Cash in the drawer"><View style={s.pad}>
        {d.breakdown.map((l) => <Field key={l.key} label={l.label} value={money(l.amountMinor)} />)}
        <Field strong label="Expected cash" value={money(d.expectedCashMinor)} />
      </View></Panel>
      {other.length ? <Panel title="Collected in other ways"><View style={s.pad}>{other.map(([m, v]) => <Field key={m} label={m === 'upi' ? 'UPI' : humanize(m)} value={money(v)} />)}</View></Panel> : null}
      {d.shift.cashMovements.length ? (
        <Panel title="Cash in and out, apart from bills">
          {d.shift.cashMovements.map((m, i) => <ListItem key={m.id} first={!i} title={m.reason} sub={m.label} meta={`${dateTime(m.at)}${m.by ? ` · ${m.by}` : ''}`} value={`${m.kind === 'in' ? '+' : '−'}${money(m.amountMinor)}`} />)}
        </Panel>
      ) : null}
    </>
  );
}
const s = StyleSheet.create({ pad: { paddingVertical: space.sm } });
