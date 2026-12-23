import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ApiError } from '@/api/client';
import { dateTime, money } from '@/lib/format';
import { Button, ListItem, Panel, Txt } from '@/ui/base';
import { TextInput } from '@/ui/inputs';
import { BottomSheet } from '@/ui/sheet';
import { space } from '@/ui/theme';

export interface LookAlike { id: string; why: 'same_bill' | 'same_goods' | 'same_order'; hidden?: true; number?: string; date?: string; supplierInvoiceNo?: string | null; totalMinor?: number; by?: string }
export interface SeparateFrom { receiptIds: string[]; reason: string }
const WHY = { same_bill: 'Same bill number', same_goods: 'Same items and counts', same_order: 'Same order, within a day' };

/** The server found receipts that look like these goods and saved nothing. */
export const lookAlikes = (e: unknown) => (e instanceof ApiError && e.code === 'POSSIBLE_DUPLICATE' ? ((e.details?.duplicates as LookAlike[] | undefined) ?? null) : null);

/** `onSeparate` sends the same receipt again, naming the receipts it is separate from and why. `named` are those already answered for. */
export function SameDelivery({ error, named, onSeparate }: { error: unknown; named: string[]; onSeparate: (s: SeparateFrom) => void }) {
  const [closed, setClosed] = useState<unknown>(null);
  const [reason, setReason] = useState('');
  const found = lookAlikes(error);
  if (!found || closed === error) return null;
  const close = () => setClosed(error);
  const said = reason.trim();
  return (
    <BottomSheet open title="Is this the same delivery?" onClose={close} footer={
      <View style={s.actions}>
        <Button label="Yes, don't save it" onPress={close} />
        <Button kind="secondary" label="No, another delivery" disabled={said.length < 3} onPress={() => { close(); onSeparate({ receiptIds: [...new Set([...named, ...found.map((x) => x.id)])], reason: said }); }} />
      </View>
    }>
      <Txt>{found.length === 1 ? 'A receipt that looks like these goods is already saved.' : 'Receipts that look like these goods are already saved.'} Nothing has been saved now.</Txt>
      <Panel>{found.map((x, i) => (x.hidden
        ? <ListItem key={x.id} first={!i} title="A receipt in a branch you cannot open" sub={WHY[x.why]} />
        : <ListItem key={x.id} first={!i} title={x.number ?? 'Receipt'} sub={[x.date && dateTime(x.date), x.by && `by ${x.by}`].filter(Boolean).join(' · ')} meta={[WHY[x.why], x.supplierInvoiceNo && `bill ${x.supplierInvoiceNo}`].filter(Boolean).join(' · ')} value={money(x.totalMinor ?? 0)} chevron onPress={() => { close(); router.push({ pathname: '/purchases/[id]', params: { id: x.id } }); }} />))}</Panel>
      <TextInput label="If these are other goods, how do you know?" hint="Kept in the audit log" value={reason} onChangeText={setReason} maxLength={300} placeholder="Second van for the same bill" />
    </BottomSheet>
  );
}
const s = StyleSheet.create({ actions: { gap: space.md } });
