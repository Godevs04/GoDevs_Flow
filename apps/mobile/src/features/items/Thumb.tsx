import { Image } from 'expo-image';
import { Package } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import { API_ORIGIN } from '@/lib/env';
import { color, radius } from '@/ui/theme';

/** `url` is the link the server gave, or a picture on the phone that is not sent yet. Its name is always beside it, so it is not read out. */
export function Thumb({ url, size = 44 }: { url?: string | null; size?: number }) {
  const box = [s.box, { width: size, height: size }];
  return url
    ? <Image source={{ uri: url.startsWith('/') ? API_ORIGIN + url : url }} style={box} contentFit="cover" transition={120} recyclingKey={url} accessible={false} />
    : <View style={box}><Package size={size * 0.45} color={color.ink3} /></View>;
}
const s = StyleSheet.create({ box: { borderRadius: radius.md, backgroundColor: color.sunken, borderWidth: StyleSheet.hairlineWidth, borderColor: color.line, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' } });
