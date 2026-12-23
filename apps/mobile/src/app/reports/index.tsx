import { router } from 'expo-router';
import { reportsFor } from '@/features/reports';
import { useCan, useSession } from '@/session/store';
import { ListItem, Panel } from '@/ui/base';
import { Screen } from '@/ui/screen';
import { PermissionDeniedState } from '@/ui/states';

export default function Reports() {
  const can = useCan();
  const industry = useSession((s) => s.session?.organization.industry);
  const mine = reportsFor(industry, can);
  return <Screen>{mine.length ? <Panel>{mine.map((r, i) => <ListItem key={r.key} first={!i} title={r.label} sub={r.about} chevron onPress={() => router.push({ pathname: '/reports/[key]', params: { key: r.key } })} />)}</Panel> : <PermissionDeniedState />}</Screen>;
}
