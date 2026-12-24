import { router } from 'expo-router';
import { Headset } from 'lucide-react-native';
import { ListItem, Panel, StatusBadge } from '@/ui/base';
import { useSupport } from './support';

/** For everyone who is signed in: no permission and no module is asked for. */
export function HelpEntry() {
  const unread = useSupport().data?.unread;
  return <Panel><ListItem first icon={Headset} title="Help & support" sub="Ask the GoDevsFlow team" badge={unread ? <StatusBadge label={unread === 1 ? 'New answer' : `${unread} new answers`} tone="positive" /> : undefined} chevron onPress={() => router.push('/help')} /></Panel>;
}
