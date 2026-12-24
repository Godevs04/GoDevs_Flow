import type { LucideIcon } from 'lucide-react-native';
import { CloudOff, Inbox, Lock, TriangleAlert } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, StyleSheet, View } from 'react-native';
import { ApiError } from '@/api/client';
import { errorText } from '@/session/store';
import { Button, Txt } from './base';
import { color, radius, space } from './theme';

type Props = { icon?: LucideIcon; title: string; body?: string; action?: { label: string; onPress: () => void } };
export function EmptyState({ icon: Icon = Inbox, title, body, action }: Props) {
  return (
    <View style={s.box}>
      <Icon size={32} color={color.ink3} />
      <Txt v="heading" style={s.center}>{title}</Txt>
      {body ? <Txt v="small" c={color.ink3} style={s.center}>{body}</Txt> : null}
      {action ? <Button kind="secondary" label={action.label} onPress={action.onPress} style={s.action} /> : null}
    </View>
  );
}

export const PermissionDeniedState = ({ body = 'Your role does not include this. Ask your administrator if you need it.' }: { body?: string }) => (
  <EmptyState icon={Lock} title="No access" body={body} />
);

/** Picks the right message for a failed load. */
export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const retry = onRetry ? { label: 'Try again', onPress: onRetry } : undefined;
  if (error instanceof ApiError) {
    if (error.code === 'PLAN_REQUIRED') return <EmptyState icon={Lock} title="Not part of your plan" body={error.message} />;
    if (error.status === 403) return <PermissionDeniedState body={error.message} />;
    if (error.status === 404) return <EmptyState title="Not found" body="It may have been removed, or it belongs to a branch you cannot see." />;
    if (error.status === 0) return <EmptyState icon={CloudOff} title={error.code === 'OFFLINE' ? 'You are offline' : 'No connection to the server'} body={error.code === 'OFFLINE' ? 'Connect to the internet to see current data.' : error.message} action={retry} />;
    return <EmptyState icon={TriangleAlert} title="This did not load" body={error.requestId ? `${error.message}\nReference: ${error.requestId.slice(0, 8)}` : error.message} action={retry} />;
  }
  return <EmptyState icon={TriangleAlert} title="This did not load" body={errorText(error)} action={retry} />;
}

export function Skeleton({ rows = 6 }: { rows?: number }) {
  const [opacity] = useState(() => new Animated.Value(1));
  useEffect(() => {
    const pulse = Animated.loop(Animated.sequence([0.45, 1].map((toValue) => Animated.timing(opacity, { toValue, duration: 800, useNativeDriver: true }))));
    let live = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((still) => { if (live && !still) pulse.start(); });
    return () => { live = false; pulse.stop(); };
  }, [opacity]);
  return (
    <Animated.View accessible accessibilityLabel="Loading" accessibilityState={{ busy: true }} style={[s.skeleton, { opacity }]}>
      {Array.from({ length: rows }, (_, i) => (
        <View key={i} style={s.line}><View style={s.wide} /><View style={s.narrow} /></View>
      ))}
    </Animated.View>
  );
}

const s = StyleSheet.create({
  box: { alignItems: 'center', paddingHorizontal: space.xl, paddingVertical: space.xxl * 1.5, gap: space.sm },
  center: { textAlign: 'center' },
  action: { marginTop: space.sm },
  skeleton: { gap: space.sm },
  line: { backgroundColor: color.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: color.line, padding: space.lg, gap: space.sm },
  wide: { height: 14, width: '62%', borderRadius: 4, backgroundColor: color.line },
  narrow: { height: 12, width: '38%', borderRadius: 4, backgroundColor: color.sunken },
});
