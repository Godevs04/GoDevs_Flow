import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { api } from '@/api/client';
import { useWrite, writeError } from '@/api/hooks';
import type { Transfer } from '@/api/types';
import { date, qty, toMilli } from '@/lib/format';
import { useCan } from '@/session/store';
import { Button, Field, ListItem, Notice, Panel, TextLink, Txt } from '@/ui/base';
import { TextInput } from '@/ui/inputs';
import { BottomSheet, toast } from '@/ui/sheet';
import { color, space } from '@/ui/theme';

type Step = 'approve' | 'reject' | 'dispatch' | 'receive' | 'cancel';
const DONE: Record<Step, string> = { approve: 'Agreed. Send it when it is packed', reject: 'Request refused', dispatch: 'Transfer sent', receive: 'Transfer received', cancel: 'Transfer cancelled' };
const text = (milli: number) => String(milli / 1000);
/** What was typed; empty counts as nothing and a slip of the keyboard as null. */
const amount = (t: string) => (!t.trim() || Number(t) === 0 ? 0 : toMilli(t));

/** One transfer with the next step of this person: the sending side agrees and sends, the receiving side counts and receives. */
export function TransferSheet({ t, from, to, onClose }: { t: Transfer; from: string; to: string; onClose: () => void }) {
  const can = useCan();
  const [counting, setCounting] = useState(false);
  const [refusing, setRefusing] = useState(false);
  const [note, setNote] = useState('');
  const [good, setGood] = useState(() => t.lines.map((l) => text(l.qtyMilli)));
  const [damaged, setDamaged] = useState(() => t.lines.map(() => ''));
  const side = t.mySide ?? { from: true, to: true };
  const approve = can('inventory.transfer.approve');
  const create = can('inventory.transfer.create');
  const g = good.map(amount);
  const d = damaged.map(amount);
  const each = <T,>(fn: (i: number) => T) => t.lines.map((_l, i) => fn(i));
  const bodies: Record<Step, () => object | undefined> = {
    approve: () => ({ approve: true, note: note.trim() || undefined, lines: each((index) => ({ index, qtyMilli: g[index] ?? 0 })) }),
    reject: () => ({ approve: false, note: note.trim() }),
    dispatch: () => ({ lines: each((index) => ({ index, qtyMilli: g[index] ?? 0 })).filter((l) => l.qtyMilli > 0) }),
    // Everything arrived unless somebody counted.
    receive: () => (counting ? { note: note.trim() || undefined, lines: each((index) => ({ index, receivedQtyMilli: g[index] ?? 0, damagedQtyMilli: d[index] ?? 0 })) } : undefined),
    cancel: () => undefined,
  };
  const act = useWrite((s: Step) => api.post<Transfer & { adjustments?: { number: string }[] }>(`/stock/transfers/${t.id}/${s === 'approve' || s === 'reject' ? 'decide' : s}`, bodies[s]()), (r, s) => {
    toast(r.adjustments?.length ? `Received. The difference is written off in ${r.adjustments.map((a) => a.number).join(', ')}` : DONE[s]);
    onClose();
  });
  const step: Step | null = t.status === 'requested' && approve && side.from ? 'approve' : t.status === 'approved' && create && side.from ? 'dispatch' : t.status === 'in_transit' && approve && side.to ? 'receive' : null;
  const mayCancel = t.status === 'in_transit' ? approve && side.from : (t.status === 'requested' || t.status === 'approved') && ((create && side.to) || (approve && side.from));
  const input = step === 'approve' || step === 'dispatch' || (step === 'receive' && counting);
  const wrong = (i: number) => {
    const most = t.lines[i]?.qtyMilli ?? 0;
    if (g[i] === null || d[i] === null) return 'Enter a number';
    return (g[i] ?? 0) + (step === 'receive' ? d[i] ?? 0 : 0) > most ? `At most ${qty(most)} in all` : undefined;
  };
  const bad = input && t.lines.some((_l, i) => wrong(i));
  const nothing = input && step !== 'receive' && g.every((n) => !n);
  const short = step === 'receive' && counting && !bad && t.lines.some((l, i) => (g[i] ?? 0) < l.qtyMilli);
  const go = (s: Step, label: string, kind: 'primary' | 'secondary' | 'danger' = 'primary', off = false) => <Button key={s} kind={kind} label={label} style={s0.flex} disabled={off || act.isPending} loading={act.isPending && act.variables === s} onPress={() => act.mutate(s)} />;
  const buttons: ReactNode[] = refusing ? [<Button key="b" kind="secondary" label="Back" style={s0.flex} onPress={() => { setRefusing(false); setNote(''); }} />, go('reject', 'Refuse', 'danger', note.trim().length < 3)] : [
    mayCancel ? go('cancel', t.status === 'in_transit' ? 'Cancel transfer' : 'Withdraw', 'secondary') : null,
    step === 'approve' ? <Button key="r" kind="secondary" label="Refuse" style={s0.flex} disabled={act.isPending} onPress={() => { act.reset(); setRefusing(true); }} /> : null,
    step === 'approve' ? go('approve', 'Agree', 'primary', bad || nothing) : step === 'dispatch' ? go('dispatch', 'Send', 'primary', bad || nothing) : step === 'receive' ? go('receive', 'Receive', 'primary', bad) : null,
  ].filter(Boolean);
  const set = (list: string[], i: number, v: string) => list.map((x, j) => (j === i ? v : x));
  return (
    <BottomSheet open title={t.number} onClose={onClose} footer={buttons.length ? <View style={s0.row}>{buttons}</View> : undefined}>
      {act.isError ? <Notice tone="danger">{writeError(act.error)}</Notice> : null}
      <Panel><View style={s0.pad}><Field label="From" value={from} /><Field label="To" value={to} /><Field label={t.status === 'requested' || t.status === 'approved' ? 'Asked on' : 'Sent'} value={date(t.date)} />{t.note ? <Field label="Note" value={t.note} /> : null}</View></Panel>
      {refusing ? <TextInput label="Why not" value={note} onChangeText={setNote} maxLength={300} /> : (
        <>
          {step === 'approve' ? <Txt v="small" c={color.ink3}>You may agree to less than was asked. Nothing leaves your stock until it is sent.</Txt> : step === 'dispatch' ? <Txt v="small" c={color.ink3}>{`Stock leaves ${from} now. For items with batches, the one that expires first is taken. Units with their own numbers are sent from the website.`}</Txt> : null}
          {input ? (
            <Panel title="Items"><View style={s0.form}>{t.lines.map((l, i) => {
              const units = !!l.serialNos?.length;
              return (
                <View key={i} style={s0.line}>
                  <TextInput label={l.name ?? 'Item'} hint={`${step === 'receive' ? 'Sent' : step === 'approve' ? 'Asked for' : 'Agreed'}: ${qty(l.qtyMilli)}${l.batchNo ? `, batch ${l.batchNo}` : ''}`} value={good[i]} editable={!(units && step === 'receive')} keyboardType="decimal-pad" selectTextOnFocus onChangeText={(v) => setGood(set(good, i, v))} error={wrong(i)} />
                  {step === 'receive' && !units ? <TextInput label={`Damaged: ${l.name ?? 'item'}`} placeholder="0" value={damaged[i]} keyboardType="decimal-pad" onChangeText={(v) => { setDamaged(set(damaged, i, v)); const n = amount(v); if (n !== null && (g[i] ?? 0) + n > l.qtyMilli) setGood(set(good, i, text(Math.max(0, l.qtyMilli - n)))); }} /> : null}
                </View>
              );
            })}</View></Panel>
          ) : <Panel title="Items">{t.lines.map((l, i) => <ListItem key={i} first={!i} title={l.name ?? 'Item'} sub={l.batchNo ? `Batch ${l.batchNo}` : null} meta={t.status === 'received' && l.receivedQtyMilli !== undefined && l.receivedQtyMilli < l.qtyMilli ? `${qty(l.receivedQtyMilli)} arrived good${l.damagedQtyMilli ? `, ${qty(l.damagedQtyMilli)} damaged` : ''}` : null} value={qty(l.qtyMilli)} />)}</Panel>}
          {step === 'receive' && !counting ? <TextLink label="Something is missing or damaged" onPress={() => setCounting(true)} /> : null}
          {short ? <Notice tone="warning">Less arrived in good state than was sent. The difference is written off at your location and stays visible on the transfer.</Notice> : null}
          {step === 'approve' || (step === 'receive' && counting) ? <TextInput label="Note (optional)" value={note} onChangeText={setNote} maxLength={300} /> : null}
        </>
      )}
    </BottomSheet>
  );
}
const s0 = StyleSheet.create({ row: { flexDirection: 'row', gap: space.md }, flex: { flex: 1 }, pad: { paddingVertical: space.sm }, form: { padding: space.lg, gap: space.lg }, line: { gap: space.sm } });
