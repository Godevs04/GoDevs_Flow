import { Image } from 'expo-image';
import { ChevronLeft, ChevronRight, ImagePlus } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { api } from '@/api/client';
import { useWrite, writeError } from '@/api/hooks';
import type { Product } from '@/api/types';
import { API_ORIGIN } from '@/lib/env';
import { asUpload, type Photo } from '@/lib/photo';
import { errorText, useCan } from '@/session/store';
import { Button, IconButton, Notice, Panel, Txt } from '@/ui/base';
import { PhotoSheet } from '@/ui/PhotoSheet';
import { BottomSheet, toast } from '@/ui/sheet';
import { color, radius, space } from '@/ui/theme';

const MAX = 8;
/** Up to eight photos of an item or a design. The first one is shown in lists and at the counter. */
export function ItemPhoto({ product: p }: { product: Product }) {
  const edit = useCan()('catalog.product.edit') && p.status !== 'archived';
  const [asking, setAsking] = useState(false);
  const [chosen, setChosen] = useState<Photo[]>([]);
  const [shown, setShown] = useState<string | null>(null);
  const photos = p.photos ?? (p.imageUrl ? [{ id: '', url: p.imageUrl, first: true }] : []);
  const at = Math.max(0, photos.findIndex((x) => x.id === shown));
  const now = photos[at];
  const order = useWrite((ids: string[]) => api.put(`/products/${p.id}/photos/order`, { ids }));
  const remove = useWrite((photo: string) => api.del(`/products/${p.id}/photos/${photo}`), () => { setShown(null); toast('Photo removed'); });
  const move = (to: number) => { if (!now) return; const ids = photos.map((x) => x.id).filter((x) => x !== now.id); ids.splice(to, 0, now.id); setShown(now.id); order.mutate(ids); };
  if (!now && !edit) return null;
  const error = order.error ?? remove.error;
  const busy = order.isPending || remove.isPending;
  return (
    <View style={s.gap}>
      {now ? <Panel><Image source={{ uri: API_ORIGIN + now.url }} style={s.photo} contentFit="contain" transition={120} accessible accessibilityLabel={photos.length > 1 ? `Photo ${at + 1} of ${photos.length} of ${p.name}` : `Photo of ${p.name}`} /></Panel> : null}
      {photos.length > 1 ? <View style={s.wrap}>{photos.map((x, i) => (
        <Pressable key={x.id} accessibilityRole="button" accessibilityLabel={`Show photo ${i + 1}`} accessibilityState={{ selected: i === at }} onPress={() => setShown(x.id)} style={[s.small, i === at && s.on]}><Image source={{ uri: API_ORIGIN + x.url }} style={s.fill} contentFit="cover" /></Pressable>
      ))}</View> : null}
      {error ? <Notice tone="danger">{writeError(error)}</Notice> : null}
      {edit ? (
        <>
          {photos.length > 1 ? <View style={s.row}>
            <IconButton icon={ChevronLeft} label="Move photo forward" disabled={busy || at === 0} onPress={() => move(at - 1)} /><IconButton icon={ChevronRight} label="Move photo back" disabled={busy || at === photos.length - 1} onPress={() => move(at + 1)} />
            {at > 0 ? <Button kind="quiet" style={s.flex} label="Make main photo" disabled={busy} onPress={() => move(0)} /> : null}
          </View> : null}
          <View style={s.row}>
            {photos.length < MAX ? <Button kind="secondary" icon={ImagePlus} style={s.flex} label={now ? 'Add photos' : 'Add photo'} disabled={busy} onPress={() => setAsking(true)} /> : null}
            {now?.id ? <Button kind="quiet" label="Remove photo" loading={remove.isPending} disabled={busy} onPress={() => remove.mutate(now.id)} /> : null}
          </View>
        </>
      ) : null}
      <PhotoSheet open={asking} title={`Photo of ${p.name}`} name="item" many={MAX - photos.length} onClose={() => setAsking(false)} onPhotos={setChosen} />
      {chosen.length ? <SendPhotos id={p.id} chosen={chosen} onChange={setChosen} /> : null}
    </View>
  );
}

/** The pictures are looked at first. They are sent one after the other; what fails stays here to be tried again. */
function SendPhotos({ id, chosen, onChange }: { id: string; chosen: Photo[]; onChange: (p: Photo[]) => void }) {
  const [problem, setProblem] = useState('');
  const send = useWrite(async (all: Photo[]) => {
    const left: Photo[] = [];
    let why = '';
    for (const x of all) {
      try { await api.upload('POST', `/products/${id}/photos`, await asUpload(x)); } catch (e) { left.push(x); why = errorText(e); }
    }
    return { left, why, sent: all.length - left.length };
  }, ({ left, why, sent }) => { if (sent) toast(sent === 1 ? 'Photo saved' : `${sent} photos saved`); setProblem(why); onChange(left); });
  return (
    <BottomSheet open title={chosen.length === 1 ? 'Save this photo?' : `Save ${chosen.length} photos?`} onClose={() => { if (!send.isPending) onChange([]); }} footer={<Button label={chosen.length === 1 ? 'Save photo' : 'Save photos'} loading={send.isPending} onPress={() => send.mutate(chosen)} />}>
      {problem ? <Notice tone="danger">{`Not all photos were saved. ${problem}`}</Notice> : null}
      <View style={s.wrap}>{chosen.map((x, i) => (
        <View key={`${i}${x.uri}`} style={s.pick}><Image source={{ uri: x.uri }} style={s.square} contentFit="cover" accessible accessibilityLabel={`Chosen photo ${i + 1}`} /><Button kind="quiet" label="Leave out" disabled={send.isPending} onPress={() => onChange(chosen.filter((y) => y !== x))} /></View>
      ))}</View>
      <Txt v="small" c={color.ink3}>The first photo of the item is shown in lists and at the counter.</Txt>
    </BottomSheet>
  );
}
const s = StyleSheet.create({
  gap: { gap: space.md }, photo: { width: '100%', height: 220, backgroundColor: color.surface }, row: { flexDirection: 'row', gap: space.md, alignItems: 'center' }, flex: { flex: 1 }, wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  small: { width: 56, height: 56, borderRadius: radius.md, borderWidth: 2, borderColor: color.line, overflow: 'hidden' }, on: { borderColor: color.brand }, fill: { flex: 1 }, pick: { width: '47%' }, square: { width: '100%', aspectRatio: 1, borderRadius: radius.md, backgroundColor: color.surface },
});
