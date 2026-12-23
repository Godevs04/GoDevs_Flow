import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Line, Rect } from 'react-native-svg';
import type { Dashboard } from '@/api/types';
import { date, moneyShort } from '@/lib/format';
import { Txt } from '@/ui/base';
import { color, space } from '@/ui/theme';

const H = 120;
/** Fourteen days of sales as bars. Touch or drag to read a day; today is highlighted until then. */
export function SalesChart({ days }: { days: Dashboard['days'] }) {
  const [w, setW] = useState(0);
  const [at, setAt] = useState<number | null>(null);
  const max = Math.max(...days.map((d) => d.salesMinor), 1);
  const step = w / Math.max(days.length, 1);
  const sel = at ?? days.length - 1;
  const d = days[sel];
  const pick = (x: number) => { if (step) setAt(Math.min(days.length - 1, Math.max(0, Math.floor(x / step)))); };
  if (!d) return null;
  const total = days.reduce((n, x) => n + x.salesMinor, 0);
  return (
    <View style={s.box}>
      <View style={s.read}><Txt v="label">{moneyShort(d.salesMinor)}</Txt><Txt v="small" c={color.ink3}>{date(d.date)} · {d.bills} {d.bills === 1 ? 'bill' : 'bills'}</Txt></View>
      <View
        accessible accessibilityRole="image" accessibilityLabel={`Sales for the last ${days.length} days, ${moneyShort(total)} in total`}
        onLayout={(e) => setW(e.nativeEvent.layout.width)} style={s.plot}
        onStartShouldSetResponder={() => true} onResponderGrant={(e) => pick(e.nativeEvent.locationX)} onResponderMove={(e) => pick(e.nativeEvent.locationX)}
      >
        <View pointerEvents="none">
          <Svg width={w} height={H}>
            <Line x1={0} x2={w} y1={H - 0.5} y2={H - 0.5} stroke={color.lineStrong} strokeWidth={1} />
            {w ? days.map((x, i) => {
              const h = x.salesMinor > 0 ? Math.max(3, (x.salesMinor / max) * (H - 6)) : 0;
              return <Rect key={x.date} x={i * step + step * 0.18} width={step * 0.64} y={H - h} height={h} rx={3} fill={i === sel ? color.brand : '#9fd3bb'} />;
            }) : null}
          </Svg>
        </View>
      </View>
      <View style={s.ends}><Txt v="caption" c={color.ink3}>{days[0] ? date(days[0].date) : ''}</Txt><Txt v="caption" c={color.ink3}>Today</Txt></View>
    </View>
  );
}
const s = StyleSheet.create({ box: { padding: space.lg, gap: space.sm }, read: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: space.sm }, plot: { height: H }, ends: { flexDirection: 'row', justifyContent: 'space-between' } });
