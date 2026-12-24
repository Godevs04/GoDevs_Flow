import { WEEKDAYS, type SupportChannelId } from '@godevsflow/shared/support';
import { router } from 'expo-router';
import { Clock, Mail, MessageCircle, Phone, Plus } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useDebounced, useList } from '@/api/hooks';
import { Calls } from '@/features/support/Calls';
import { holiday, kindOf, momentAt, STATUS, useLive, useSupport, zone, type Conversation, type Support } from '@/features/support/support';
import { SITE } from '@/lib/env';
import { dateTime } from '@/lib/format';
import { Button, Field, ListItem, Notice, Panel, StatusBadge, TextLink, Txt } from '@/ui/base';
import { openLink } from '@/ui/contact';
import { FilterChips, SearchInput } from '@/ui/inputs';
import { PagedList, Screen } from '@/ui/screen';
import { BottomSheet } from '@/ui/sheet';
import { EmptyState, ErrorState, Skeleton } from '@/ui/states';
import { color, space } from '@/ui/theme';

export default function Help() {
  const q = useSupport();
  if (!q.data) return <Screen>{q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : <Skeleton />}</Screen>;
  return <Requests support={q.data} />;
}

type Tab = 'open' | 'finished';
function Requests({ support }: { support: Support }) {
  const [state, setState] = useState<Tab>('open');
  const [q, setQ] = useState('');
  const [own, setOwn] = useState(false);
  const search = useDebounced(q.trim());
  const list = useList<Conversation>('/support/conversations', { state, q: search, own: own ? '1' : undefined });
  useLive(list, 60_000);
  return (
    <PagedList query={list} noun="requests"
      header={<>
        <Ways support={support} />
        <Calls support={support} />
        <View style={s.head}><Txt v="heading" accessibilityRole="header" style={s.flex}>{support.seesAll && !own ? 'Requests of your business' : 'My requests'}</Txt>{support.seesAll ? <TextLink label={own ? 'Show all' : 'Only mine'} onPress={() => setOwn(!own)} /> : null}</View>
        <SearchInput value={q} onChange={setQ} placeholder="Search by subject or number" />
        <FilterChips label="State" value={state} onChange={setState} options={[{ value: 'open', label: 'Open' }, { value: 'finished', label: 'Finished' }]} />
      </>}
      empty={<EmptyState title={search ? 'Nothing found' : state === 'open' ? 'No open requests' : 'Nothing finished yet'} />}
      render={(c) => (
        <ListItem title={c.subject} sub={`${c.number} · ${kindOf(c)}`} meta={[c.own ? null : c.createdBy, dateTime(c.lastMessageAt)].filter(Boolean).join(' · ')}
          badge={c.unread ? <StatusBadge label="New answer" tone="positive" /> : <StatusBadge {...STATUS[c.status]} />} chevron onPress={() => router.push({ pathname: '/help/[id]', params: { id: c.id } })} />
      )} />
  );
}

/** Only what the server says is on. */
function Ways({ support: s }: { support: Support }) {
  const [hours, setHours] = useState(false);
  const on = (c: SupportChannelId) => s.channels.includes(c);
  if (!s.channels.length) return <Notice action={<Button kind="secondary" label="Open the contact page" onPress={() => void openLink(`${SITE}/contact`)} />}>Support in the app is not open yet. You can write to us on our website.</Notice>;
  const ways = [
    on('ticket') && { icon: Plus, title: 'New request', sub: 'Write at any time, with pictures or a PDF.', onPress: () => router.push('/help/new') },
    on('chat') && { icon: MessageCircle, title: 'Chat', sub: s.openNow ? 'Open now.' : `Closed now.${s.opensAt ? ` Opens ${momentAt(s.opensAt, s.timezone)}.` : ''}`, onPress: () => router.push('/help/chat') },
    on('phone') && { icon: Phone, title: 'Book a call', sub: 'Choose a time and we call you.', onPress: () => router.push('/help/call') },
    on('email') && s.email && { icon: Mail, title: 'Email', sub: s.email, onPress: () => void openLink(`mailto:${s.email}`) },
    (on('chat') || on('phone')) && { icon: Clock, title: 'Hours for chat and calls', sub: zone(s.timezone), onPress: () => setHours(true) },
  ].filter((w) => !!w);
  return (
    <Panel>
      {ways.map((w, i) => <ListItem key={w.title} first={!i} chevron {...w} />)}
      <BottomSheet open={hours} title="Hours for chat and calls" onClose={() => setHours(false)}>
        <View>{s.hours.map((h) => <Field key={h.day} label={WEEKDAYS[h.day - 1] ?? ''} value={`${h.from} – ${h.to}`} />)}</View>
        {s.holidays.length ? <Txt v="small" c={color.ink3}>{`Closed on ${s.holidays.slice(0, 5).map(holiday).join(', ')}.`}</Txt> : null}
        <Txt v="small" c={color.ink3}>{`Times are ${zone(s.timezone)}.`}</Txt>
      </BottomSheet>
    </Panel>
  );
}
const s = StyleSheet.create({ head: { flexDirection: 'row', alignItems: 'center', gap: space.md }, flex: { flex: 1 } });
