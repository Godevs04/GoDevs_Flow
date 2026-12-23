import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ApiError } from '@/api/client';
import { dateTime, money } from '@/lib/format';
import { Button, ListItem, Panel, Txt } from '@/ui/base';
import { BottomSheet } from '@/ui/sheet';
import { space } from '@/ui/theme';

interface Match { id?: string; reason: string; at: string; amountMinor?: number }
/** The server asks this when two entries of one amount in a shift could be the same money, so cash never leaves the drawer twice. */
export const cashQuestion = (e: unknown) => {
  if (!(e instanceof ApiError)) return null;
  const written = e.details?.cashMatch as Match | undefined;
  const match = written ?? (e.details?.paidMatch as Match | undefined);
  return match ? { written: !!written, match } : null;
};

/** `onAnswer` sends the same entry again with the answer; `onDrop` means there is nothing more to enter. */
export function CashQuestion({ error, onAnswer, onDrop }: { error: unknown; onAnswer: (a: object) => void; onDrop: () => void }) {
  const [closed, setClosed] = useState<unknown>(null);
  const q = cashQuestion(error);
  if (!q || closed === error) return null;
  const { match, written } = q;
  return (
    <BottomSheet open title="Is this the same money?" onClose={() => setClosed(error)} footer={
      <View style={s.actions}>
        <Button kind="secondary" label="No, other money" style={s.flex} onPress={() => { setClosed(error); onAnswer({ separateCash: true }); }} />
        <Button label="Yes, the same" style={s.flex} onPress={() => { setClosed(error); if (written) onAnswer({ cashMovementId: match.id }); else onDrop(); }} />
      </View>
    }>
      <Txt>{written ? `This shift already has a cash out of ${match.amountMinor ? money(match.amountMinor) : 'this amount'}.` : 'This amount already left the drawer when it was recorded.'}</Txt>
      <Panel><ListItem first title={match.reason} sub={dateTime(match.at)} /></Panel>
      <Txt v="small">{written ? 'If it is the same money, it is matched and nothing more leaves the drawer.' : 'If it is the same money, there is nothing more to enter.'}</Txt>
    </BottomSheet>
  );
}
const s = StyleSheet.create({ actions: { flexDirection: 'row', gap: space.md }, flex: { flex: 1 } });
