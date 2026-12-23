import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { api } from '@/api/client';
import { useApi, useWrite } from '@/api/hooks';
import type { AppNotification } from '@/api/types';
import { ago } from '@/lib/format';
import { mobileHref } from '@/lib/links';
import { errorText } from '@/session/store';
import { ListItem, Panel, TextLink, Txt } from '@/ui/base';
import { QueryScreen } from '@/ui/screen';
import { toast } from '@/ui/sheet';
import { EmptyState } from '@/ui/states';
import { color } from '@/ui/theme';

export default function Notifications() {
  const q = useApi<{ items: AppNotification[]; unread: number }>('/notifications');
  const read = useWrite((id: string) => api.post(`/notifications/${id}/read`));
  const all = useWrite(() => api.post('/notifications/read-all'));
  const open = (n: AppNotification) => {
    if (!n.readAt) read.mutate(n.id);
    const href = mobileHref(n.link);
    if (href) router.push(href);
    else if (n.link) toast('This record opens on the web.');
  };
  return (
    <QueryScreen query={q}>
      {(d) => d.items.length ? (
        <>
          <View style={s.head}><Txt c={color.ink3}>{d.unread ? `${d.unread} unread` : 'All read'}</Txt>{d.unread ? <TextLink label="Mark all as read" onPress={() => all.mutate(undefined, { onError: (e) => toast(errorText(e), 'error') })} /> : null}</View>
          <Panel>
            {d.items.map((n, i) => (
              <ListItem key={n.id} first={!i} title={n.title} sub={n.body} meta={ago(n.createdAt)} onPress={() => open(n)} label={`${n.readAt ? '' : 'Unread. '}${n.title}. ${n.body ?? ''}`} lead={<View style={[s.dot, !n.readAt && s.unread]} />} />
            ))}
          </Panel>
        </>
      ) : <EmptyState title="No notifications" body="Alerts about approvals, stock and requests will show here." />}
    </QueryScreen>
  );
}
const s = StyleSheet.create({ head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, dot: { width: 9, height: 9, borderRadius: 5 }, unread: { backgroundColor: color.brand } });
