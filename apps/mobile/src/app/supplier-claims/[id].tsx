import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { api } from '@/api/client';
import { useApi, useWrite, writeError } from '@/api/hooks';
import { CLAIM, RESULTS, resultLabel, type Claim, type ClaimStatus } from '@/features/electronics/claims';
import { date, dateTime, money, toMinor } from '@/lib/format';
import { useCan } from '@/session/store';
import { Button, Field, ListItem, Notice, Panel, StatusBadge, Txt } from '@/ui/base';
import { DatePicker, SelectField, TextInput } from '@/ui/inputs';
import { QueryScreen } from '@/ui/screen';
import { BottomSheet, toast } from '@/ui/sheet';
import { color, space } from '@/ui/theme';

const ACTION: Record<ClaimStatus, string> = { open: 'Open again', sent: 'Mark as sent', approved: 'Mark as approved', rejected: 'Mark as rejected', closed: 'Close claim' };

export default function ClaimScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const can = useCan();
  const q = useApi<Claim>(`/claims/${id}`);
  const [to, setTo] = useState<ClaimStatus | null>(null);
  return (
    <QueryScreen query={q}>
      {(c) => (
        <>
          <View style={s.head}><Txt v="title">{c.productName}</Txt><StatusBadge {...CLAIM[c.status]} /><Txt v="small" c={color.ink3}>{`${c.number}, ${c.supplierName}`}</Txt></View>
          <Panel title="Details"><View style={s.pad}>
            <Field label="Serial or IMEI" value={c.serialNo ?? '—'} /><Field label="Fault" value={c.problem} />
            {c.reference ? <Field label="Their reference" value={c.reference} /> : null}{c.expectedAt ? <Field label="Expected back" value={date(c.expectedAt)} /> : null}{c.jobNumber ? <Field label="Job card" value={c.jobNumber} /> : null}
            {c.result ? <Field label="Result" value={resultLabel(c.result) ?? c.result} strong /> : null}{c.replacementSerialNo ? <Field label="New unit" value={c.replacementSerialNo} /> : null}{c.creditMinor ? <Field label="Credit" value={money(c.creditMinor)} /> : null}
          </View></Panel>
          {can('electronics.claim.edit') ? c.next.map((n) => <Button key={n} kind={n === 'closed' ? 'secondary' : 'primary'} label={ACTION[n]} onPress={() => setTo(n)} />) : null}
          <Panel title="History">{[...c.history].reverse().map((h, i) => <ListItem key={i} first={!i} title={CLAIM[h.status].label} sub={h.note} meta={[dateTime(h.at), h.byName].filter(Boolean).join(', ')} />)}</Panel>
          {to ? <MoveSheet claim={c} to={to} onClose={() => setTo(null)} /> : null}
        </>
      )}
    </QueryScreen>
  );
}

function MoveSheet({ claim, to, onClose }: { claim: Claim; to: ClaimStatus; onClose: () => void }) {
  const [f, setF] = useState({ note: '', reference: claim.reference ?? '', expectedAt: '', result: '', serial: '', credit: '' });
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const credit = toMinor(f.credit);
  const move = useWrite(() => api.post<Claim>(`/claims/${claim.id}/status`, {
    status: to, note: f.note.trim() || undefined, ...(to === 'sent' ? { reference: f.reference.trim() || undefined, expectedAt: f.expectedAt || undefined } : {}),
    ...(to === 'closed' ? { result: f.result, replacementSerialNo: f.result === 'replaced' ? f.serial.trim() || undefined : undefined, creditMinor: f.result === 'credit' ? credit : undefined } : {}),
  }), (c) => { toast(`${c.number}: ${CLAIM[c.status].label.toLowerCase()}`); onClose(); });
  const ready = to !== 'closed' || (!!f.result && (f.result !== 'credit' || !!credit));
  return (
    <BottomSheet open title={ACTION[to]} onClose={onClose} footer={<Button label={ACTION[to]} disabled={!ready} loading={move.isPending} onPress={() => move.mutate(undefined)} />}>
      {move.isError ? <Notice tone="danger">{writeError(move.error)}</Notice> : null}
      {to === 'closed' ? <SelectField label="How it ended" value={f.result} options={RESULTS} onChange={set('result')} /> : null}
      {f.result === 'replaced' ? <TextInput label="Serial of the new unit (optional)" hint="Receive it into stock on the website" autoCapitalize="characters" value={f.serial} onChangeText={set('serial')} maxLength={40} /> : null}
      {f.result === 'credit' ? <TextInput label="Credit given" hint="For the accounts, post a return to the supplier on the website as well" prefix="₹" keyboardType="decimal-pad" value={f.credit} onChangeText={set('credit')} /> : null}
      {to === 'sent' ? <><TextInput label="Their reference (optional)" value={f.reference} onChangeText={set('reference')} maxLength={60} /><DatePicker label="Expected back (optional)" value={f.expectedAt} onChange={set('expectedAt')} /></> : null}
      <TextInput label="Note (optional)" value={f.note} onChangeText={set('note')} maxLength={300} />
    </BottomSheet>
  );
}
const s = StyleSheet.create({ head: { gap: space.sm }, pad: { paddingVertical: space.sm } });
