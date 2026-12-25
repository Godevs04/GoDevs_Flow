import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { restore, signOut, unlock, useSession } from '@/session/store';
import { Button, Txt } from '@/ui/base';
import { useSidePadding } from '@/ui/sides';
import { color, space } from '@/ui/theme';

/** Shown while the app is locked, or when a saved session could not be checked because the server was unreachable. */
export default function Unlock() {
  const status = useSession((s) => s.status);
  const [busy, setBusy] = useState(false);
  const sides = useSidePadding(space.xl);
  const open = async () => {
    setBusy(true);
    await (status === 'locked' ? unlock() : restore()).catch(() => undefined);
    setBusy(false);
  };
  useEffect(() => {
    if (status === 'locked') void unlock();
  }, [status]);
  const locked = status === 'locked';
  return (
    <View style={[s.page, sides]}>
      <Image source={require('@/assets/brand/symbol.png')} style={s.mark} contentFit="contain" accessibilityLabel="GoDevsFlow" />
      <Txt v="title" accessibilityRole="header" style={s.center}>{locked ? 'GoDevsFlow is locked' : status === 'restoring' ? 'Opening your business' : 'Cannot reach the server'}</Txt>
      <Txt c={color.ink3} style={s.center}>{locked ? 'Unlock with Face ID, your fingerprint or the phone passcode.' : status === 'restoring' ? 'One moment.' : 'You are still signed in. Check your connection and try again.'}</Txt>
      <View style={s.actions}>
        <Button label={locked ? 'Unlock' : 'Try again'} loading={busy || status === 'restoring'} onPress={() => void open()} />
        <Button kind="quiet" label="Sign out" onPress={() => void signOut()} />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.surface, alignItems: 'center', justifyContent: 'center', paddingVertical: space.xl, gap: space.md },
  mark: { width: 72, height: 72, marginBottom: space.md },
  center: { textAlign: 'center' },
  actions: { alignSelf: 'stretch', maxWidth: 440, width: '100%', marginTop: space.lg, gap: space.sm, marginHorizontal: 'auto' },
});
