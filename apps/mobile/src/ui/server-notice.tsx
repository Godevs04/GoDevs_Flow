import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useServer } from '@/api/wake';
import { Txt } from './base';
import { useSides } from './sides';
import { color, radius, space } from './theme';

export const STARTING = 'The server is starting. After a quiet time this can take about a minute.';

/** Says why nothing happens yet while a server that was idle starts. When it does not, each screen offers its own "Try again". */
export function ServerNotice() {
  const starting = useServer((s) => s.state === 'starting');
  const { top } = useSafeAreaInsets();
  const sides = useSides(space.lg);
  if (!starting) return null;
  return (
    <View pointerEvents="none" style={[s.wrap, { top: top + space.sm, ...sides }]}>
      <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={s.box}><Txt v="small" c={color.info} style={s.text}>{STARTING}</Txt></View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { position: 'absolute', alignItems: 'center' },
  box: { backgroundColor: color.infoSoft, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: color.lineStrong, paddingHorizontal: space.lg, paddingVertical: space.md, maxWidth: 560 },
  text: { textAlign: 'center' },
});
