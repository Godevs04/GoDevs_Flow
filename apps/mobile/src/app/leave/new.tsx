import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';
import { postOnceError, useApi, usePostOnce } from '@/api/hooks';
import { humanize, isoDay, qty } from '@/lib/format';
import { useCan } from '@/session/store';
import { Button, Notice, Txt } from '@/ui/base';
import { DatePicker, SelectField, TextInput } from '@/ui/inputs';
import { Screen } from '@/ui/screen';
import { toast } from '@/ui/sheet';
import { PermissionDeniedState } from '@/ui/states';
import { color } from '@/ui/theme';
import type { LeaveData } from './index';

const TYPES = [{ value: 'casual', label: 'Casual' }, { value: 'sick', label: 'Sick' }, { value: 'earned', label: 'Earned' }, { value: 'unpaid', label: 'Unpaid' }, { value: 'comp_off', label: 'Compensatory off' }];
export default function NewLeave() {
  const can = useCan();
  const people = useApi<LeaveData>('/leave');
  const [who, setWho] = useState('');
  const [type, setType] = useState('casual');
  const [from, setFrom] = useState(isoDay());
  const [to, setTo] = useState(isoDay());
  const [half, setHalf] = useState(false);
  const [reason, setReason] = useState('');
  const body = { employeeId: who, type, from, to: half ? from : to, halfDay: half, reason: reason.trim() };
  const save = usePostOnce('/leave', () => { toast('Leave requested'); router.back(); });
  if (!can('hrm.leave.create')) return <Screen><PermissionDeniedState /></Screen>;
  const left = people.data?.balances.find((b) => b.id === who)?.leaveBalance[type];
  return (
    <Screen footer={<Button label="Send request" disabled={!who || reason.trim().length < 3 || (!half && to < from)} loading={save.isPending} onPress={() => save.mutate(body)} />}>
      {save.isError ? <Notice tone="danger">{postOnceError(save.error)}</Notice> : null}
      <SelectField label="Employee" value={who} options={(people.data?.balances ?? []).map((b) => ({ value: b.id, label: b.name, sub: b.code }))} onChange={setWho} error={people.isError ? 'The staff list did not load. Go back and try again.' : undefined} />
      <SelectField label="Type" value={type} options={TYPES} onChange={setType} hint={left !== undefined ? `${qty(left)} days of ${humanize(type).toLowerCase()} leave left` : undefined} />
      <View style={s.row}><Txt v="label" style={s.flex}>Half day</Txt><Switch accessibilityLabel="Half day" value={half} onValueChange={setHalf} trackColor={{ true: color.brand, false: color.lineStrong }} /></View>
      <DatePicker label={half ? 'Date' : 'From'} value={from} onChange={(d) => { setFrom(d); if (to < d) setTo(d); }} />
      {half ? null : <DatePicker label="To" value={to} min={from} onChange={setTo} error={to < from ? 'Must be on or after the first day' : undefined} />}
      <TextInput label="Reason" value={reason} onChangeText={setReason} maxLength={300} multiline />
    </Screen>
  );
}
const s = StyleSheet.create({ row: { flexDirection: 'row', alignItems: 'center' }, flex: { flex: 1 } });
