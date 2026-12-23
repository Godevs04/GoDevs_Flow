import { StyleSheet, Switch, View } from 'react-native';
import { Txt } from './base';
import { color, space, TOUCH } from './theme';

export function Toggle({ label, hint, value, onChange, disabled }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <View style={s.row}>
      <View style={s.text}><Txt v="label">{label}</Txt>{hint ? <Txt v="small" c={color.ink3}>{hint}</Txt> : null}</View>
      <Switch accessibilityLabel={label} accessibilityHint={hint} value={value} onValueChange={onChange} disabled={disabled} trackColor={{ true: color.brand, false: color.lineStrong }} />
    </View>
  );
}
const s = StyleSheet.create({ row: { minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: space.md }, text: { flex: 1 } });
