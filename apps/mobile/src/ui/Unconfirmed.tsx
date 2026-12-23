import { StyleSheet, View } from 'react-native';
import type { StoreApi, UseBoundStore } from 'zustand';
import { useWrite } from '@/api/hooks';
import { dateTime, money } from '@/lib/format';
import type { OutboxState } from '@/lib/outbox';
import { errorText } from '@/session/store';
import { Button, Field, Notice, Panel, Txt } from './base';
import { Screen } from './screen';
import { Skeleton } from './states';
import { space } from './theme';

/** The server never answered, or the app closed mid-way. The only action is to ask again with the same key. */
export function Unconfirmed<B extends { lines: unknown[] }, R>({ use, confirm, onDone, noun, again }: { use: UseBoundStore<StoreApi<OutboxState<B>>>; confirm: () => Promise<R>; onDone: (r: R) => void; noun: string; again: string }) {
  const { pending, phase } = use();
  const check = useWrite(confirm, onDone);
  if (!pending) return null;
  const sending = phase === 'sending';
  return (
    <Screen footer={sending ? undefined : <Button label={`Check and finish this ${noun}`} loading={check.isPending} onPress={() => check.mutate()} />}>
      {sending ? <><Skeleton rows={1} /><Txt accessibilityLiveRegion="polite" style={s.center}>{`Saving the ${noun}. Keep the app open.`}</Txt></> : (
        <>
          <Notice tone="warning">{`No clear reply came back for this ${noun}, so it may or may not be saved. ${again} Checking is safe: the ${noun} is saved once, however often you check.`}</Notice>
          <Panel><View style={s.pad}><Field label="Amount" value={money(pending.totalMinor)} strong /><Field label="Items" value={String(pending.body.lines.length)} /><Field label="Sent" value={dateTime(pending.at)} /></View></Panel>
          {check.isError ? <Notice tone="danger">{errorText(check.error)}</Notice> : null}
        </>
      )}
    </Screen>
  );
}
const s = StyleSheet.create({ pad: { paddingVertical: space.sm }, center: { textAlign: 'center' } });
