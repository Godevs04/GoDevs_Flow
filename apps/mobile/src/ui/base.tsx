import type { LucideIcon } from 'lucide-react-native';
import { ChevronRight } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type TextProps, type TextStyle, type ViewStyle } from 'react-native';
import { color, font, radius, space, TOUCH, toneColors, type, type Tone } from './theme';

type Variant = keyof typeof type;
export function Txt({ v = 'body', c = color.ink, style, ...p }: TextProps & { v?: Variant; c?: string; style?: StyleProp<TextStyle> }) {
  // Text grows with the phone's setting; the cap keeps rows with amounts from collapsing.
  return <Text maxFontSizeMultiplier={2} {...p} style={[type[v], { color: c }, style]} />;
}

type ButtonProps = {
  label: string;
  onPress: () => void;
  kind?: 'primary' | 'secondary' | 'danger' | 'quiet';
  icon?: LucideIcon;
  loading?: boolean;
  disabled?: boolean;
  hint?: string;
  style?: StyleProp<ViewStyle>;
};
export function Button({ label, onPress, kind = 'primary', icon: Icon, loading, disabled, hint, style }: ButtonProps) {
  const off = !!(disabled || loading);
  const solid = kind === 'primary' || kind === 'danger';
  const fg = off && !loading ? color.ink3 : solid ? '#ffffff' : kind === 'quiet' ? color.brand : color.ink;
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint}
      accessibilityState={{ disabled: off, busy: !!loading }} disabled={off} onPress={onPress}
      style={({ pressed }) => [
        s.button, s[kind], pressed && (kind === 'primary' ? s.primaryPressed : s.pressed), off && !loading && s.off, style,
      ]}
    >
      {loading ? <ActivityIndicator color={fg} /> : Icon ? <Icon size={19} color={fg} /> : null}
      <Txt v="label" c={fg} style={s.buttonText}>{label}</Txt>
    </Pressable>
  );
}

export function IconButton({ icon: Icon, label, onPress, tint = color.ink, disabled, badge }: { icon: LucideIcon; label: string; onPress: () => void; tint?: string; disabled?: boolean; badge?: number }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={badge ? `${label}, ${badge}` : label} accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress} style={({ pressed }) => [s.iconButton, pressed && s.pressed]}>
      <Icon size={22} color={disabled ? color.lineStrong : tint} />
      {badge ? <View style={s.badge}><Text style={s.badgeText} maxFontSizeMultiplier={1.2}>{badge > 99 ? '99+' : badge}</Text></View> : null}
    </Pressable>
  );
}

export function StatusBadge({ label, tone = 'neutral' }: { label: string; tone?: Tone }) {
  const t = toneColors[tone];
  return <View style={[s.status, { backgroundColor: t.bg }]}><Txt v="caption" c={t.fg}>{label}</Txt></View>;
}

export function Notice({ tone = 'info', children, action }: { tone?: Tone; children: ReactNode; action?: ReactNode }) {
  const t = toneColors[tone];
  return (
    <View accessibilityRole={tone === 'danger' ? 'alert' : undefined} style={[s.notice, { backgroundColor: t.bg }]}>
      <Txt v="small" c={t.fg}>{children}</Txt>
      {action}
    </View>
  );
}

export function Avatar({ name, size = 40 }: { name: string; size?: number }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w.charAt(0).toUpperCase()).join('');
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[s.avatar, { width: size, height: size }]}>
      <Text accessible={false} accessibilityElementsHidden aria-hidden allowFontScaling={false} style={{ fontFamily: font.semibold, fontSize: size * 0.38, color: color.brand }}>{initials}</Text>
    </View>
  );
}

/** A white panel. `title` names the group; rows inside draw their own dividers. */
export function Panel({ title, action, children, style }: { title?: string; action?: ReactNode; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={style}>
      {title ? <View style={s.panelHead}><Txt v="heading" accessibilityRole="header" style={s.flex}>{title}</Txt>{action}</View> : null}
      <View style={s.panel}>{children}</View>
    </View>
  );
}

export function TextLink({ label, onPress }: { label: string; onPress: () => void }) {
  return <Pressable accessibilityRole="link" onPress={onPress} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}><Txt v="label" c={color.brand}>{label}</Txt></Pressable>;
}

type RowProps = { title: string; sub?: string | null; meta?: string | null; value?: string; valueTone?: string; badge?: ReactNode; icon?: LucideIcon; lead?: ReactNode; onPress?: () => void; chevron?: boolean; first?: boolean; label?: string };
/** The list row used across the app: name and context on the left, figure and status on the right. */
export function ListItem({ title, sub, meta, value, valueTone = color.ink, badge, icon: Icon, lead, onPress, chevron, first, label }: RowProps) {
  const body = (
    <>
      {lead ?? (Icon ? <View style={s.rowIcon}><Icon size={20} color={color.brand} /></View> : null)}
      <View style={s.flex}>
        <Txt v="label" numberOfLines={2}>{title}</Txt>
        {sub ? <Txt v="small" c={color.ink3} numberOfLines={2}>{sub}</Txt> : null}
        {meta ? <Txt v="small" c={color.ink3} numberOfLines={1}>{meta}</Txt> : null}
      </View>
      {value || badge ? <View style={s.rowEnd}>{value ? <Txt v="label" c={valueTone} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={s.num}>{value}</Txt> : null}{badge}</View> : null}
      {chevron ? <ChevronRight size={18} color={color.ink3} /> : null}
    </>
  );
  const box = [s.row, !first && s.divider];
  return onPress ? (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [...box, pressed && s.pressed]}>{body}</Pressable>
  ) : <View accessible style={box}>{body}</View>;
}

export function Field({ label, value, strong }: { label: string; value: ReactNode; strong?: boolean }) {
  return (
    <View accessible style={s.field}>
      <Txt v={strong ? 'label' : 'small'} c={strong ? color.ink : color.ink3} style={s.fieldLabel}>{label}</Txt>
      {typeof value === 'string' ? <Txt v={strong ? 'heading' : 'small'} selectable style={s.fieldValue}>{value}</Txt> : value}
    </View>
  );
}

export function MetricSummary({ items }: { items: { label: string; value: string; note?: string; tone?: Tone }[] }) {
  return (
    <View style={s.metrics}>
      {items.map((m) => (
        <View key={m.label} accessible style={s.metric}>
          <Txt v="small" c={color.ink3}>{m.label}</Txt>
          <Txt v="heading" adjustsFontSizeToFit numberOfLines={1} style={s.num}>{m.value}</Txt>
          {m.note ? <Txt v="caption" c={toneColors[m.tone ?? 'neutral'].fg}>{m.note}</Txt> : null}
        </View>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  button: { minHeight: TOUCH, borderRadius: radius.md, paddingHorizontal: space.lg, paddingVertical: space.sm, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm, borderWidth: 1, borderColor: 'transparent' },
  buttonText: { textAlign: 'center', flexShrink: 1 },
  primary: { backgroundColor: color.brand },
  primaryPressed: { backgroundColor: color.brandPressed },
  secondary: { backgroundColor: color.surface, borderColor: color.lineStrong },
  danger: { backgroundColor: color.danger },
  quiet: { backgroundColor: 'transparent' },
  pressed: { opacity: 0.65 },
  off: { backgroundColor: color.sunken, borderColor: color.line },
  iconButton: { width: TOUCH, height: TOUCH, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: 5, right: 3, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, backgroundColor: color.danger, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontFamily: font.semibold, fontSize: 11, color: '#ffffff' },
  status: { alignSelf: 'flex-start', borderRadius: radius.sm, paddingHorizontal: space.sm, paddingVertical: 2 },
  notice: { borderRadius: radius.md, padding: space.md, gap: space.sm },
  avatar: { borderRadius: radius.pill, backgroundColor: color.brandSoft, alignItems: 'center', justifyContent: 'center' },
  panelHead: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginBottom: space.sm },
  panel: { backgroundColor: color.surface, borderWidth: 1, borderColor: color.line, borderRadius: radius.lg, overflow: 'hidden' },
  row: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md, backgroundColor: color.surface },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.lineStrong },
  rowIcon: { width: 40, height: 40, borderRadius: radius.md, backgroundColor: color.brandSoft, alignItems: 'center', justifyContent: 'center' },
  rowEnd: { alignItems: 'flex-end', gap: 3, maxWidth: '50%' },
  num: { fontVariant: ['tabular-nums'] },
  field: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: space.lg, paddingHorizontal: space.lg, paddingVertical: space.sm },
  fieldLabel: { flexShrink: 0, maxWidth: '50%' },
  fieldValue: { flexShrink: 1, textAlign: 'right', fontVariant: ['tabular-nums'] },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', backgroundColor: color.surface, borderWidth: 1, borderColor: color.line, borderRadius: radius.lg, paddingVertical: space.sm },
  metric: { flexGrow: 1, flexBasis: '45%', paddingHorizontal: space.lg, paddingVertical: space.sm, gap: 2 },
});
