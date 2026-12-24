import { Mail, Phone } from 'lucide-react-native';
import { Linking, StyleSheet, View } from 'react-native';
import { Button } from './base';
import { toast } from './sheet';
import { space } from './theme';

export const openLink = (url: string) => Linking.openURL(url).catch(() => toast('No app on this phone can open that', 'error'));
export function ContactActions({ phone, email }: { phone?: string | null; email?: string | null }) {
  if (!phone && !email) return null;
  return (
    <View style={s.row}>
      {phone ? <Button kind="secondary" icon={Phone} label="Call" style={s.flex} onPress={() => void openLink(`tel:${phone.replace(/[^\d+]/g, '')}`)} /> : null}
      {email ? <Button kind="secondary" icon={Mail} label="Email" style={s.flex} onPress={() => void openLink(`mailto:${encodeURIComponent(email)}`)} /> : null}
    </View>
  );
}
const s = StyleSheet.create({ row: { flexDirection: 'row', gap: space.md }, flex: { flex: 1 } });
