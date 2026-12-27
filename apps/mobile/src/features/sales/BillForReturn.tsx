import { router } from 'expo-router';
import { ScanLine } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useApi } from '@/api/hooks';
import { dateTime, money } from '@/lib/format';
import { errorText, useCan, useSession } from '@/session/store';
import { Button, IconButton, ListItem, Notice, Panel } from '@/ui/base';
import { TextInput } from '@/ui/inputs';
import { Scanner } from '@/ui/Scanner';
import { BottomSheet } from '@/ui/sheet';
import { color, space } from '@/ui/theme';
import { anyLeft, type ReturnBill } from './returning';

/** Goods are handed in with a bill that this branch may not have sold. Only that one bill is shown, found by its full number. */
export function BillForReturn({ onClose }: { onClose: () => void }) {
  const can = useCan();
  const branchId = useSession((s) => s.branchId);
  const [text, setText] = useState('');
  const [number, setNumber] = useState('');
  const [scan, setScan] = useState(false);
  const q = useApi<ReturnBill>('/sales/for-return', { number, branchId }, { enabled: !!number });
  const v = number && text.trim() === number ? q.data : undefined;
  const open = !!v && anyLeft(v);
  const go = (pathname: '/sales/return/[id]' | '/sales/exchange/[id]') => { if (v) { onClose(); router.push({ pathname, params: { id: v.id, number: v.number } }); } };
  const find = () => (text.trim() === number ? void q.refetch() : setNumber(text.trim()));
  return (
    <BottomSheet open title="Return or exchange" onClose={onClose} footer={open ? (
      <View style={s.row}><Button kind="secondary" label="Return" style={s.flex} onPress={() => go('/sales/return/[id]')} />{can('pos.sale.create') ? <Button label="Exchange" style={s.flex} onPress={() => go('/sales/exchange/[id]')} /> : null}</View>
    ) : <Button label="Find the bill" disabled={!text.trim()} loading={!!number && q.isFetching} onPress={find} />}>
      <TextInput label="Bill number" hint="Scan it, or type it as printed on the bill" value={text} onChangeText={setText} autoCapitalize="characters" autoCorrect={false} maxLength={40} returnKeyType="search" onSubmitEditing={() => text.trim() && find()} error={number && q.isError && !q.isFetching ? errorText(q.error) : undefined} end={<IconButton icon={ScanLine} label="Scan the bill" tint={color.brand} onPress={() => setScan(true)} />} />
      {v ? <Panel><ListItem first title={v.number} sub={[v.date ? dateTime(v.date) : '', v.customer?.name].filter(Boolean).join(', ')} meta={v.lines.map((l) => l.name).join(', ')} value={money(v.totalMinor)} /></Panel> : null}
      {v && branchId && v.branchId !== branchId ? <Notice>Sold at another branch. The goods come into the stock of this branch.</Notice> : null}
      {v && !open ? <Notice tone="warning">Nothing on this bill can come back any more.</Notice> : null}
      <Scanner open={scan} title="Scan the bill" onClose={() => setScan(false)} onCode={(c) => { setScan(false); setText(c.trim()); setNumber(c.trim()); return Promise.resolve(null); }} />
    </BottomSheet>
  );
}
const s = StyleSheet.create({ row: { flexDirection: 'row', gap: space.md }, flex: { flex: 1 } });
