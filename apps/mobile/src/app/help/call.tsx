import { SUPPORT_LIMITS } from '@godevsflow/shared/support';
import { router } from 'expo-router';
import { CalendarClock } from 'lucide-react-native';
import { useState } from 'react';
import { useApi, usePostOnce } from '@/api/hooks';
import { dayAt, formErrors, timeAt, useLive, useSupport, zone, type Call } from '@/features/support/support';
import { Button, Notice, Txt } from '@/ui/base';
import { SelectField, TextInput } from '@/ui/inputs';
import { Screen } from '@/ui/screen';
import { toast } from '@/ui/sheet';
import { EmptyState, ErrorState, Skeleton } from '@/ui/states';
import { color } from '@/ui/theme';

export default function BookCall() {
  const support = useSupport().data;
  const slots = useApi<{ timezone: string; items: { startsAt: string }[] }>('/support/calls/slots');
  useLive(slots);
  const [f, setF] = useState({ startsAt: '', phone: '', topic: '' });
  const [chosenDay, setDay] = useState('');
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const book = usePostOnce<Call>('/support/calls', () => { toast('Asked for. You see in the list when support confirms it.'); router.back(); });
  if (!slots.data) return <Screen>{slots.isError ? <ErrorState error={slots.error} onRetry={() => void slots.refetch()} /> : <Skeleton rows={3} />}</Screen>;
  const { timezone: tz, items } = slots.data;
  if (!items.length) return <Screen refetch={slots.refetch}><EmptyState icon={CalendarClock} title="No free times at the moment" body={support?.channels.includes('ticket') ? 'Look again later, or write a request.' : 'Look again later.'} /></Screen>;
  const days = [...new Set(items.map((x) => dayAt(x.startsAt, tz)))];
  const day = days.includes(chosenDay) ? chosenDay : days[0] ?? '';
  const times = items.filter((x) => dayAt(x.startsAt, tz) === day);
  // A time that somebody else took meanwhile is no longer chosen. The person picks another; the app does not.
  const startsAt = times.some((x) => x.startsAt === f.startsAt) ? f.startsAt : '';
  const { fields, other } = formErrors(book.error, ['startsAt', 'phone', 'topic']);
  return (
    <Screen footer={<Button label="Ask for this time" loading={book.isPending} disabled={!startsAt || !f.phone.trim() || f.topic.trim().length < 3} onPress={() => book.mutate({ ...f, startsAt })} />}>
      {other ? <Notice tone="danger">{other}</Notice> : null}
      <Txt c={color.ink2}>{`We call you.${support ? ` A call takes up to ${support.slotMinutes} minutes.` : ''}`}</Txt>
      <TextInput label="Phone number" value={f.phone} onChangeText={set('phone')} maxLength={20} keyboardType="phone-pad" autoComplete="tel" textContentType="telephoneNumber" error={fields.phone} />
      <TextInput label="What is it about" value={f.topic} onChangeText={set('topic')} maxLength={SUPPORT_LIMITS.topic} error={fields.topic} />
      <SelectField label="Day" value={day} options={days.map((d) => ({ value: d, label: d }))} onChange={setDay} />
      <SelectField label="Time" hint={zone(tz)} value={startsAt} options={times.map((x) => ({ value: x.startsAt, label: timeAt(x.startsAt, tz) }))} onChange={set('startsAt')} placeholder="Choose a time" error={startsAt ? undefined : fields.startsAt} />
    </Screen>
  );
}
