import { StyleSheet, View } from 'react-native';
import type { FullInvoice } from '@/api/types';
import { qty, toMilli } from '@/lib/format';
import { Notice, Panel } from '@/ui/base';
import { TextInput } from '@/ui/inputs';
import { space } from '@/ui/theme';

export type Texts = Record<number, string>;
const rowsOf = (v: FullInvoice) => v.lines.map((l, index) => ({ l, index, left: l.qtyMilli - (l.returnedQtyMilli ?? 0) })).filter((r) => r.left > 0 && !r.l.nonReturnable);

/** What was typed, as quantities; `bad` marks more than can come back, or part of a serial-numbered unit. */
export const returning = (v: FullInvoice, qtys: Texts) => rowsOf(v).flatMap(({ l, index, left }) => {
  const text = qtys[index];
  if (!text || text === '0') return [];
  const milli = toMilli(text);
  return [{ index, qtyMilli: milli ?? 0, bad: !milli || milli > left || (l.serialNos.length > 0 && milli % 1000 !== 0) }];
});

export function ReturnInputs({ v, qtys, onChange, locked, title = 'Items to return' }: { v: FullInvoice; qtys: Texts; onChange: (q: Texts) => void; locked?: boolean; title?: string }) {
  const rows = rowsOf(v);
  const picked = returning(v, qtys);
  if (!rows.length) return <Notice>Nothing on this invoice can be returned.</Notice>;
  return (
    <Panel title={title}><View style={s.form}>
      {rows.map(({ l, index, left }) => <TextInput key={index} label={l.name} hint={`Up to ${qty(left, l.unit)}`} placeholder="0" keyboardType="decimal-pad" editable={!locked} value={qtys[index] ?? ''} onChangeText={(t) => onChange({ ...qtys, [index]: t })} error={picked.find((p) => p.index === index)?.bad ? `Enter a quantity up to ${qty(left, l.unit)}` : undefined} />)}
    </View></Panel>
  );
}
const s = StyleSheet.create({ form: { padding: space.lg, gap: space.lg } });
