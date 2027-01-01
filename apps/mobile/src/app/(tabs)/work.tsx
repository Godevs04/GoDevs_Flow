import { router } from 'expo-router';
import { useState } from 'react';
import { Keyboard } from 'react-native';
import { useEntryLabel } from '@/features/home/Trade';
import { GROUPS } from '@/features/modules';
import { useCan, useSession } from '@/session/store';
import { ListItem, Panel } from '@/ui/base';
import { SearchInput } from '@/ui/inputs';
import { Screen } from '@/ui/screen';
import { EmptyState, PermissionDeniedState } from '@/ui/states';

export default function Work() {
  const can = useCan();
  const labelOf = useEntryLabel();
  const menu = useSession((s) => s.session?.navigation);
  const [q, setQ] = useState('');
  const allowed = GROUPS.map((g) => ({ ...g, entries: g.entries.filter((e) => can(e.needs) && (!e.menu || menu?.some((n) => n.path === e.menu))) })).filter((g) => g.entries.length);
  const shown = allowed.map((g) => ({ ...g, entries: g.entries.filter((e) => `${labelOf(e)} ${e.label} ${e.about}`.toLowerCase().includes(q.trim().toLowerCase())) })).filter((g) => g.entries.length);
  if (!allowed.length) return <Screen><PermissionDeniedState body="Nothing in the mobile app is open to your role yet. Ask your administrator." /></Screen>;
  return (
    <Screen>
      <SearchInput value={q} onChange={setQ} placeholder="Find a screen" />
      {shown.length ? shown.map((g) => (
        <Panel key={g.title} title={g.title}>{g.entries.map((e, i) => <ListItem key={e.label} first={!i} icon={e.icon} title={labelOf(e)} sub={e.about} chevron onPress={() => { Keyboard.dismiss(); setQ(''); router.push(e.href); }} />)}</Panel>
      )) : <EmptyState title="No screen matches" body="Try a shorter word." />}
    </Screen>
  );
}
