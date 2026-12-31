import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { hintOf, type SetupQuestion } from '@godevsflow/shared/industry';
import { api, refresh } from '@/api/client';
import { useApi, useWrite, writeError } from '@/api/hooks';
import { useCan } from '@/session/store';
import { Button, Notice, Txt } from '@/ui/base';
import { SelectField } from '@/ui/inputs';
import { Screen } from '@/ui/screen';
import { toast } from '@/ui/sheet';
import { EmptyState, ErrorState, PermissionDeniedState, Skeleton } from '@/ui/states';
import { color, space } from '@/ui/theme';

type Answer = SetupQuestion & { value: string; locked: string | null };

/** The questions of sign-up, answered again. The server decides which are asked and what may change. */
export default function AboutBusiness() {
  const allowed = useCan()('core.organization.configure');
  const q = useApi<{ items: Answer[] }>('/setup/answers', {}, { enabled: allowed });
  const [mine, setMine] = useState<Record<string, string>>({});
  // The menu follows the modules, which come with the session.
  const save = useWrite((changes: Record<string, string>) => api.patch('/setup/answers', changes), () => { void refresh(); setMine({}); toast('Saved'); });
  if (!allowed) return <Screen><PermissionDeniedState /></Screen>;
  if (q.isError && !q.data) return <Screen><ErrorState error={q.error} onRetry={() => void q.refetch()} /></Screen>;
  if (!q.data) return <Screen><Skeleton /></Screen>;
  const { items } = q.data;
  if (!items.length) return <Screen><EmptyState title="Nothing to answer" body="There are no questions for your kind of business." /></Screen>;
  const changes = Object.fromEntries(items.map((x) => [x.key, mine[x.key] ?? x.value, x.value]).filter(([, now, was]) => now !== was));
  return (
    <Screen refetch={() => q.refetch()}>
      <View style={s.gap}>
        <Txt v="small" c={color.ink3}>What was answered at sign-up. Change it when your business changes: screens are shown or hidden, and no record is ever removed.</Txt>
        {save.isError ? <Notice tone="danger">{writeError(save.error)}</Notice> : null}
        {items.map((x) => {
          const value = mine[x.key] ?? x.value;
          if (x.locked) return <View key={x.key} accessible style={s.fixed}><Txt v="label">{x.label}</Txt><Txt>{x.options.find((o) => o.value === x.value)?.label ?? x.value}</Txt><Txt v="small" c={color.ink3}>{x.locked}</Txt></View>;
          return <SelectField key={x.key} label={x.label} value={value} options={[...x.options]} hint={hintOf(x, value)} onChange={(v) => setMine({ ...mine, [x.key]: v })} />;
        })}
        {changes.stock ? <Notice>A second stock location, "Stock room", is added to your main branch.</Notice> : null}
        <Button label="Save" disabled={!Object.keys(changes).length} loading={save.isPending} onPress={() => save.mutate(changes)} />
      </View>
    </Screen>
  );
}
const s = StyleSheet.create({ gap: { gap: space.lg }, fixed: { gap: space.xs } });
