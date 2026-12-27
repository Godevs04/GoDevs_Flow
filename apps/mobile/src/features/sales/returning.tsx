import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useApi } from '@/api/hooks';
import type { FullInvoice } from '@/api/types';
import { qty, toMilli } from '@/lib/format';
import { useSession } from '@/session/store';
import { Notice, Panel, Txt } from '@/ui/base';
import { FilterChips, TextInput } from '@/ui/inputs';
import { color, space } from '@/ui/theme';

export type Texts = Record<number, string>;
export type Condition = 'saleable' | 'quarantine' | 'damaged';
export type States = Record<number, Condition>;
const STATES: { value: Condition; label: string }[] = [{ value: 'saleable', label: 'Fit for sale' }, { value: 'quarantine', label: 'To be checked' }, { value: 'damaged', label: 'Damaged' }];
/** What of a bill can come back. A bill of another branch is known by these parts only. */
export type ReturnBill = Pick<FullInvoice, 'id' | 'number' | 'branchId' | 'customerId' | 'balanceMinor' | 'totalMinor' | 'lines'> & { payments?: FullInvoice['payments']; date?: string; status?: string; customer?: { name?: string } | null };
const rowsOf = (v: ReturnBill) => v.lines.map((l, index) => ({ l, index, left: l.qtyMilli - (l.returnedQtyMilli ?? 0) })).filter((r) => r.left > 0 && !r.l.nonReturnable);
export const anyLeft = (v: ReturnBill) => v.status !== 'void' && rowsOf(v).length > 0;

/**
 * The bill goods come back on. A bill found by its number may belong to another branch: then the goods come
 * into the stock of the branch the person is in, which is told to the server as `atBranchId`.
 */
export function useReturnBill(id: string, number?: string) {
  const branchId = useSession((s) => s.branchId);
  const own = useApi<{ invoice: FullInvoice }>(`/sales/${id}`, undefined, { enabled: !number });
  const found = useApi<ReturnBill>('/sales/for-return', { number, branchId }, { enabled: !!number });
  const bill: ReturnBill | undefined = number ? found.data : own.data?.invoice;
  const at = number && bill && branchId && bill.branchId !== branchId ? branchId : undefined;
  return { bill, atBranchId: at, query: number ? found : own };
}

/** What was typed, as quantities; `bad` marks more than can come back, or part of a serial-numbered unit. */
export const returning = (v: ReturnBill, qtys: Texts) => rowsOf(v).flatMap(({ l, index, left }) => {
  const text = qtys[index];
  if (!text || text === '0') return [];
  const milli = toMilli(text);
  return [{ index, qtyMilli: milli ?? 0, bad: !milli || milli > left || (l.serialNos.length > 0 && milli % 1000 !== 0) }];
});
/** The lines to send. With `each`, every item has its own state; it is fit for sale unless somebody has to look first. */
export function returnedLines(v: ReturnBill, qtys: Texts, states: States, { each, inspect }: { each: boolean; inspect: boolean }) {
  const lines = returning(v, qtys).map(({ index, qtyMilli }) => {
    const condition = states[index] ?? (inspect ? undefined : 'saleable');
    return { index, qtyMilli, ...(each && condition ? { condition } : {}) };
  });
  return { lines, looked: !inspect || lines.every((l) => 'condition' in l) };
}

interface Props { v: ReturnBill; qtys: Texts; onChange: (q: Texts) => void; locked?: boolean; title?: string; states: States; onState: (s: States) => void; each: boolean; inspect: boolean; children?: (index: number) => ReactNode }
export function ReturnInputs({ v, qtys, onChange, locked, title = 'Items to return', states, onState, each, inspect, children }: Props) {
  const rows = rowsOf(v);
  const picked = returning(v, qtys);
  if (!rows.length) return <Notice>Nothing on this invoice can be returned.</Notice>;
  return (
    <Panel title={title}><View style={s.form}>
      {rows.map(({ l, index, left }) => {
        const mine = picked.find((p) => p.index === index);
        const state = states[index] ?? (inspect ? undefined : 'saleable');
        return (
          <View key={index} style={s.line}>
            <TextInput label={l.name} hint={`Up to ${qty(left, l.unit)}`} placeholder="0" keyboardType="decimal-pad" editable={!locked} value={qtys[index] ?? ''} onChangeText={(t) => onChange({ ...qtys, [index]: t })} error={mine?.bad ? `Enter a quantity up to ${qty(left, l.unit)}` : undefined} />
            {mine && each ? (
              <>
                {state ? null : <Txt v="small" c={color.warning}>Look at it first, then say what state it is in.</Txt>}
                <FilterChips label={`State of ${l.name}`} value={(state ?? '') as Condition} options={STATES} onChange={(c) => !locked && onState({ ...states, [index]: c })} />
              </>
            ) : null}
            {mine && !locked ? children?.(index) : null}
          </View>
        );
      })}
    </View></Panel>
  );
}

/** Free text, with the usual reasons of the business to pick from. */
export function ReasonInput({ value, onChange, reasons, locked }: { value: string; onChange: (v: string) => void; reasons: string[]; locked?: boolean }) {
  const [typing, setTyping] = useState(false);
  return (
    <View style={s.line}>
      <TextInput label="Reason" value={value} onChangeText={onChange} editable={!locked} maxLength={300} onFocus={() => setTyping(true)} onBlur={() => setTyping(false)} />
      {reasons.length && !locked && !(typing && value) ? <FilterChips label="Usual reasons" value={value} options={reasons.map((r) => ({ value: r, label: r }))} onChange={onChange} /> : null}
    </View>
  );
}
const s = StyleSheet.create({ form: { padding: space.lg, gap: space.lg }, line: { gap: space.sm } });
