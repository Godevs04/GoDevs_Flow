import { useEffect, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, useAnimatedValue, View, type ViewStyle } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, RadialGradient, Stop } from 'react-native-svg';
import mark from '@/assets/brand/mark.json';
import { color, font } from './theme';

/** As wide as `imageWidth` of expo-splash-screen in app.config.ts, so that the window stays where the phone's own first picture had it. */
const SIZE = 240;
const [cx, cy] = mark.centre as [number, number];
const VIEW = `${cx - mark.width / 2} ${cy - mark.width / 2} ${mark.width} ${mark.width}`;
/** From a point of the drawing to a point of the square on the screen. */
const at = (x: number, y: number): [number, number] => [((x - cx) / mark.width + 0.5) * SIZE, ((y - cy) / mark.width + 0.5) * SIZE];
const TIP = at(463, 86);

/** The dark set of docs/release/store-images/sources/make-icons.mjs. */
const PAINT = {
  ring: { line: [320, 137, 205, 345], stops: ['#8CF5C6', '#1FCB86', '#0E9A68'] },
  win: { line: [280, 222, 224, 283], stops: ['#D9FFF0', '#A8F3D2'] },
  arrow: { line: [450, 100, 292, 262], stops: ['#FFFFFF', '#B6F8DA', '#3AD79A'] },
  body: { line: [380, 290, 240, 390], stops: ['#0FA36C', '#0B7F59'] },
  tail: { line: [440, 180, 366, 380], stops: ['#8CF5C6', '#23C887', '#0B7F59'] },
  swoosh: { line: [446, 160, 80, 370], stops: ['#EFFFB0', '#8CF76E', '#35DD72', '#B8FF8A'] },
} as const;
const WORDS = ['Run', 'Manage', 'Grow'];
/** [starts after, lasts] in milliseconds. */
const PLAN = { window: [120, 320], ring: [230, 560], under: [560, 440], swoosh: [500, 480], arrow: [760, 460], spark: [1080, 460], name: [980, 340], words: [1120, 260], end: [1850, 260] } as const;
/** Ends the opening even when the phone never reports the end of the animation. */
const LIMIT = 4000;

function Shape({ d, paint, fold }: { d: string; paint: keyof typeof PAINT; fold?: boolean }) {
  const { line: [x1, y1, x2, y2], stops } = PAINT[paint];
  return (
    <Svg width={SIZE} height={SIZE} viewBox={VIEW} style={s.layer}>
      <Defs>
        <LinearGradient id={paint} gradientUnits="userSpaceOnUse" x1={x1} y1={y1} x2={x2} y2={y2}>
          {stops.map((c, i) => <Stop key={i} offset={i / (stops.length - 1)} stopColor={c} />)}
        </LinearGradient>
      </Defs>
      <Path d={d} fill={`url(#${paint})`} />
      {fold ? <Path d={mark.fold} fill="#12B35F" fillOpacity={0.6} /> : null}
    </Svg>
  );
}

const between = (v: Animated.Value, from: number, to: number) => v.interpolate({ inputRange: [0, 1], outputRange: [from, to] });

/** Uncovers what is inside from left to right, by moving only, so that the phone can do it without the app's help. */
function Sweep({ by, children }: { by: Animated.Value; children: React.ReactNode }) {
  return (
    <Animated.View style={[s.layer, s.clip, { transform: [{ translateX: between(by, -SIZE, 0) }] }]}>
      <Animated.View style={[s.layer, { transform: [{ translateX: between(by, SIZE, 0) }] }]}>{children}</Animated.View>
    </Animated.View>
  );
}

/**
 * The opening: the window of the shop is there first, the G closes around it, the swoosh runs through and the arrow goes up.
 * The app already works behind it. A tap ends it, and a phone set to less motion shows only the finished picture for a moment.
 */
export function Opening({ still, onDrawn, onEnd }: { still: boolean; onDrawn: () => void; onEnd: () => void }) {
  const start = still ? 1 : 0;
  const windows = useAnimatedValue(start);
  const ring = useAnimatedValue(start);
  const under = useAnimatedValue(start);
  const swoosh = useAnimatedValue(start);
  const arrow = useAnimatedValue(start);
  const spark = useAnimatedValue(start);
  const name = useAnimatedValue(start);
  const words = useAnimatedValue(start);
  const end = useAnimatedValue(0);
  const [drawn, setDrawn] = useState(false);
  const [leaving, setLeaving] = useState(false);

  // Two frames after its size is known, the first picture is on the glass and the phone's own can go.
  const laidOut = () => requestAnimationFrame(() => requestAnimationFrame(() => { onDrawn(); setDrawn(true); }));

  useEffect(() => {
    if (!drawn) return;
    const step = (v: Animated.Value, [delay, duration]: readonly [number, number], easing = Easing.out(Easing.cubic)) => Animated.timing(v, { toValue: 1, delay, duration, easing, useNativeDriver: true });
    const leave = setTimeout(() => setLeaving(true), still ? 700 : PLAN.end[0]);
    const show = Animated.parallel([
      step(windows, PLAN.window, Easing.linear),
      step(ring, PLAN.ring),
      step(under, PLAN.under),
      step(swoosh, PLAN.swoosh, Easing.inOut(Easing.cubic)),
      step(arrow, PLAN.arrow, Easing.out(Easing.back(1.5))),
      step(spark, PLAN.spark),
      step(name, PLAN.name),
      step(words, [PLAN.words[0], PLAN.words[1] * 2], Easing.linear),
    ]);
    if (!still) show.start();
    return () => { clearTimeout(leave); show.stop(); };
  }, [drawn, still, windows, ring, under, swoosh, arrow, spark, name, words]);

  useEffect(() => {
    if (!leaving) return;
    const out = Animated.timing(end, { toValue: 1, duration: PLAN.end[1], easing: Easing.in(Easing.quad), useNativeDriver: true });
    out.start(({ finished }) => { if (finished) onEnd(); });
    return () => out.stop();
  }, [leaving, end, onEnd]);

  useEffect(() => {
    const limit = setTimeout(onEnd, LIMIT);
    return () => clearTimeout(limit);
  }, [onEnd]);

  const visibleSoon = (v: Animated.Value) => v.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0, 1, 1] });
  return (
    <Animated.View testID="opening" onLayout={laidOut} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[s.page, { opacity: between(end, 1, 0) }]}>
      <Pressable style={s.page} onPress={() => setLeaving(true)}>
        <Animated.View style={[StyleSheet.absoluteFill, { opacity: between(ring, 0, 1) }]}>
          <Svg width="100%" height="100%">
            <Defs>
              <RadialGradient id="glow" cx="50%" cy="50%" r="50%">
                <Stop offset="0" stopColor="#16C784" stopOpacity={0.3} />
                <Stop offset="1" stopColor="#16C784" stopOpacity={0} />
              </RadialGradient>
            </Defs>
            <Circle cx="50%" cy="50%" r="75%" fill="url(#glow)" />
          </Svg>
        </Animated.View>
        <Animated.View style={[s.mark, { transform: [{ scale: still ? 1 : between(end, 1, 1.18) }] }]}>
          <Animated.View style={[s.layer, { transformOrigin: [...at(262, 262), 0], opacity: visibleSoon(ring), transform: [{ rotate: ring.interpolate({ inputRange: [0, 1], outputRange: ['-150deg', '0deg'] }) }, { scale: between(ring, 0.7, 1) }] }]}>
            <Shape d={mark.ring} paint="ring" />
          </Animated.View>
          <Sweep by={under}><Shape d={mark.body} paint="body" /><Shape d={mark.tail} paint="tail" /></Sweep>
          {/* Under the four that move: the phone may leave one out for a moment when it starts to move. */}
          <Shape d={mark.windows.join('')} paint="win" />
          {mark.windows.map((d, i) => (
            <Animated.View key={d} style={[s.layer, { transformOrigin: [...at(i % 2 ? 267 : 236, i < 2 ? 236 : 270), 0], transform: [{ scale: windows.interpolate({ inputRange: [0, i * 0.15, i * 0.15 + 0.25, i * 0.15 + 0.5, 1.01], outputRange: [1, 1, 1.22, 1, 1] }) }] }]}>
              <Shape d={d} paint="win" />
            </Animated.View>
          ))}
          <Sweep by={swoosh}><Shape d={mark.swoosh} paint="swoosh" fold /></Sweep>
          <Animated.View style={[s.layer, { opacity: visibleSoon(arrow), transform: [{ translateX: between(arrow, -58, 0) }, { translateY: between(arrow, 44, 0) }] }]}>
            <Shape d={mark.arrow} paint="arrow" />
          </Animated.View>
          <Animated.View style={[s.spark, { opacity: spark.interpolate({ inputRange: [0, 0.01, 1], outputRange: [0, 0.8, 0] }), transform: [{ scale: between(spark, 0.2, 1) }] }]} />
        </Animated.View>
        <View style={s.words}>
          <Animated.View style={{ opacity: name, transform: [{ translateY: between(name, 14, 0) }] }}>
            <Text allowFontScaling={false} style={s.name}>GoDevs<Text style={s.flow}>Flow</Text></Text>
          </Animated.View>
          <View style={s.line}>
            {WORDS.map((w, i) => (
              <Animated.View key={w} style={[s.line, { opacity: words.interpolate({ inputRange: [0, i * 0.3 + 0.01, i * 0.3 + 0.4], outputRange: [0, 0, 1], extrapolate: 'clamp' }) }]}>
                {i ? <View style={s.dot} /> : null}
                <Text allowFontScaling={false} style={s.word}>{w}</Text>
              </Animated.View>
            ))}
          </View>
        </View>
      </Pressable>
    </Animated.View>
  );
}

const layer: ViewStyle = { position: 'absolute', left: 0, top: 0, width: SIZE, height: SIZE };
const s = StyleSheet.create({
  page: { ...StyleSheet.absoluteFill, backgroundColor: color.rail, alignItems: 'center', justifyContent: 'center' },
  mark: { width: SIZE, height: SIZE },
  layer,
  clip: { overflow: 'hidden' },
  spark: { position: 'absolute', left: TIP[0] - 36, top: TIP[1] - 36, width: 72, height: 72, borderRadius: 36, borderWidth: 2, borderColor: color.mint },
  words: { position: 'absolute', top: '50%', marginTop: 110, alignItems: 'center', gap: 6 },
  name: { fontFamily: font.semibold, fontSize: 32, lineHeight: 40, color: '#ffffff' },
  flow: { color: color.mint },
  line: { flexDirection: 'row', alignItems: 'center' },
  dot: { width: 4, height: 4, borderRadius: 2, backgroundColor: color.mint, marginHorizontal: 10 },
  word: { fontFamily: font.medium, fontSize: 15, lineHeight: 22, color: '#c9e6dc' },
});
