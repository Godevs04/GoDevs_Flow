import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { refresh } from '@/api/client';
import { useApi } from '@/api/hooks';
import { usePendingOrder } from '@/features/orders/submit';
import { usePendingReceipt } from '@/features/receiving/submit';
import { usePending } from '@/features/sales/submit';
import { appClosed, signOut, useSession } from '@/session/store';
import { Button, Notice, Txt } from '@/ui/base';
import { Screen } from '@/ui/screen';
import { toast } from '@/ui/sheet';
import { color, space } from '@/ui/theme';

interface Note { benefit: string; dataNote: string; offers: { kind: string; name?: string }[] }

/**
 * For a business whose plan has no phone app. The server refuses its data on a phone whatever this screen does.
 * No price and no way to buy here: how plans may be sold inside the app depends on each store's rules.
 */
export default function NotIncluded() {
  const org = useSession((s) => s.session?.organization.name);
  const sale = usePending((s) => s.pending);
  const receipt = usePendingReceipt((s) => s.pending);
  const order = usePendingOrder((s) => s.pending);
  const note = useApi<Note>('/plan-offers/mobile.access');
  const [busy, setBusy] = useState(false);
  const plans = note.data?.offers.flatMap((o) => (o.kind === 'plan' && o.name ? [o.name] : [])) ?? [];
  const check = async () => {
    setBusy(true);
    const r = await refresh();
    setBusy(false);
    if (r === 'unreachable') toast('Cannot reach the server. Check your connection.', 'error');
    else if (r === 'ok' && appClosed(useSession.getState().session)) toast('The plan has not changed yet');
  };
  return (
    <Screen footer={<View style={s.actions}><Button label="Check again" loading={busy} onPress={() => void check()} /><Button kind="quiet" label="Sign out" onPress={() => void signOut()} /></View>}>
      <View style={s.head}>
        <Image source={require('@/assets/brand/symbol.png')} style={s.mark} contentFit="contain" accessibilityLabel="GoDevsFlow" />
        <Txt v="title" accessibilityRole="header">The phone app is not part of your plan</Txt>
        <Txt c={color.ink2}>{org} works on the web as before, and all its records are safe.</Txt>
      </View>
      {note.data ? <Txt c={color.ink2}>{note.data.benefit}{plans.length ? ` Included in ${plans.join(' and ')}.` : ''} The owner of the business decides about the plan.</Txt> : null}
      {sale || receipt || order ? <Notice tone="warning">A {sale ? 'sale' : receipt ? 'goods receipt' : 'purchase order'} on this phone was not confirmed. Look for it on the web before you enter it again.</Notice> : null}
      <Button kind="quiet" label="Delete account" onPress={() => router.push('/delete-account')} />
    </Screen>
  );
}
const s = StyleSheet.create({ head: { gap: space.sm, marginTop: space.xxl * 2 }, mark: { width: 56, height: 56, marginBottom: space.md }, actions: { gap: space.sm } });
