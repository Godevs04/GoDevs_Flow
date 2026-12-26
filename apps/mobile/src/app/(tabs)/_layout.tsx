import { Tabs } from 'expo-router/js-tabs';
import { Bell, CircleUser, ClipboardCheck, House, LayoutGrid } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApi } from '@/api/hooks';
import type { ApprovalPage, AppNotification } from '@/api/types';
import { useCan } from '@/session/store';
import { color, font } from '@/ui/theme';

export default function TabsLayout() {
  const can = useCan();
  // By itself the tab bar leaves the larger side inset free at both ends, which cuts "Approvals" on a folded iPhone Duo.
  const { left, right } = useSafeAreaInsets();
  const canApprove = can('core.approval.view');
  const canNotify = can('core.notification.view');
  const approvals = useApi<ApprovalPage>('/approvals', { box: 'mine', limit: 50 }, { enabled: canApprove, refetchInterval: 120_000 });
  const notes = useApi<{ items: AppNotification[]; unread: number }>('/notifications', undefined, { enabled: canNotify, refetchInterval: 120_000 });
  const waiting = (approvals.data?.counts.mine ?? 0) + (approvals.data?.counts.tasks ?? 0);
  return (
    <Tabs screenOptions={{
      headerTitleStyle: { fontFamily: font.semibold, color: color.ink }, headerStyle: { backgroundColor: color.surface }, headerTitleAlign: 'left',
      tabBarActiveTintColor: color.brand, tabBarInactiveTintColor: color.ink3, tabBarLabelStyle: { fontFamily: font.medium, fontSize: 12 },
      tabBarStyle: { paddingLeft: left, paddingRight: right, backgroundColor: color.surface, borderTopColor: color.line }, tabBarBadgeStyle: { backgroundColor: color.danger, fontFamily: font.semibold, fontSize: 11 }, sceneStyle: { backgroundColor: color.canvas },
    }}>
      <Tabs.Screen name="index" options={{ title: 'Home', tabBarIcon: (p) => <House {...p} /> }} />
      <Tabs.Screen name="work" options={{ title: 'Work', tabBarIcon: (p) => <LayoutGrid {...p} /> }} />
      <Tabs.Screen name="approvals" options={{ title: 'Approvals', href: canApprove ? undefined : null, tabBarBadge: waiting || undefined, tabBarIcon: (p) => <ClipboardCheck {...p} /> }} />
      <Tabs.Screen name="notifications" options={{ title: 'Notifications', href: canNotify ? undefined : null, tabBarLabel: 'Alerts', tabBarBadge: notes.data?.unread || undefined, tabBarIcon: (p) => <Bell {...p} /> }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile', tabBarIcon: (p) => <CircleUser {...p} /> }} />
    </Tabs>
  );
}
