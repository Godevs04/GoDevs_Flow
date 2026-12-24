import { StyleSheet, View } from 'react-native';
import { useApi } from '@/api/hooks';
import { date, humanize } from '@/lib/format';
import { useSession } from '@/session/store';
import { Field, Notice, Panel, Txt } from '@/ui/base';
import { Screen } from '@/ui/screen';
import { ErrorState, Skeleton } from '@/ui/states';
import { color, radius, space } from '@/ui/theme';

interface Usage {
  features: { id: string; name: string; on: boolean }[];
  limits: { id: string; name: string; kind: 'limit' | 'allowance'; used: number; limit: number | null; level: 'ok' | 'near' | 'full'; atLimit: 'refuse' | 'tell' }[];
  addons: { id: string; name: string; quantity: number; endsAt: string | null }[];
}
const n = (v: number) => v.toLocaleString('en-IN');

/** What the business has and uses. For reading only: plans are not sold in the app. */
export default function Plan() {
  const sub = useSession((s) => s.session?.subscription);
  const q = useApi<Usage>('/billing/entitlements');
  if (q.isError && !q.data) return <Screen><ErrorState error={q.error} onRetry={() => void q.refetch()} /></Screen>;
  if (!q.data) return <Screen><Skeleton /></Screen>;
  const { limits, features, addons } = q.data;
  const full = limits.filter((l) => l.level === 'full' && l.atLimit === 'refuse');
  return (
    <Screen refetch={() => q.refetch()}>
      {full.length ? <Notice tone="warning">{full.map((l) => l.name).join(' and ')}: full. What you have goes on working; more cannot be added.</Notice> : null}
      {sub ? <Panel title="Plan"><View style={s.pad}><Field label="Plan" value={humanize(sub.planCode)} /><Field label={sub.status === 'trialing' ? 'Trial ends' : 'Current period ends'} value={date(sub.trialEndsAt && sub.status === 'trialing' ? sub.trialEndsAt : sub.currentPeriodEnd)} /></View></Panel> : null}
      <Panel title="What you use">
        <View style={s.list}>
          {limits.map((l) => {
            const amount = `${n(l.used)}${l.limit === null ? '' : ` of ${n(l.limit)}`}${l.id === 'storage.files_mb' ? ' MB' : ''}`;
            const share = l.limit ? Math.min(100, (l.used / l.limit) * 100) : 100;
            return (
              <View key={l.id} accessible accessibilityLabel={`${l.name}: ${amount}`} style={s.item}>
                <View style={s.row}><Txt style={s.flex}>{l.name}{l.kind === 'allowance' ? ' this month' : ''}</Txt><Txt>{amount}</Txt></View>
                {l.limit === null ? null : <View style={s.track}><View style={[s.bar, { width: `${share}%`, backgroundColor: l.level === 'ok' ? color.brand : l.level === 'near' ? color.warning : color.danger }]} /></View>}
              </View>
            );
          })}
        </View>
      </Panel>
      <Panel title="Included"><View style={s.list}>{features.filter((f) => f.on).map((f) => <Txt key={f.id}>{f.name}</Txt>)}{addons.map((a) => <Txt key={a.id}>{a.quantity > 1 ? `${a.quantity} × ` : ''}{a.name}{a.endsAt ? `, until ${date(a.endsAt)}` : ''}</Txt>)}</View></Panel>
    </Screen>
  );
}
const s = StyleSheet.create({
  pad: { paddingVertical: space.sm }, list: { padding: space.lg, gap: space.md }, item: { gap: 6 }, row: { flexDirection: 'row', gap: space.md }, flex: { flex: 1 },
  track: { height: 6, borderRadius: radius.lg, backgroundColor: color.sunken, overflow: 'hidden' }, bar: { height: 6, borderRadius: radius.lg },
});
