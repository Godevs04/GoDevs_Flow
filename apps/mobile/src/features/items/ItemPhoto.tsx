import { Image } from 'expo-image';
import { ImagePlus } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { api } from '@/api/client';
import { useWrite, writeError } from '@/api/hooks';
import type { Product } from '@/api/types';
import { API_ORIGIN } from '@/lib/env';
import { asUpload, type Photo } from '@/lib/photo';
import { useCan } from '@/session/store';
import { Button, Notice, Panel } from '@/ui/base';
import { PhotoSheet } from '@/ui/PhotoSheet';
import { toast } from '@/ui/sheet';
import { color, space } from '@/ui/theme';

export function ItemPhoto({ product: p }: { product: Product }) {
  const edit = useCan()('catalog.product.edit') && p.status !== 'archived';
  const [asking, setAsking] = useState(false);
  const put = useWrite(async (x: Photo) => api.upload('PUT', `/products/${p.id}/photo`, await asUpload(x)), () => toast('Photo saved'));
  const remove = useWrite(() => api.del(`/products/${p.id}/photo`), () => toast('Photo removed'));
  if (!p.imageUrl && !edit) return null;
  const error = put.error ?? remove.error;
  return (
    <View style={s.gap}>
      {p.imageUrl ? <Panel><Image source={{ uri: API_ORIGIN + p.imageUrl }} style={s.photo} contentFit="contain" transition={120} accessible accessibilityLabel={`Photo of ${p.name}`} /></Panel> : null}
      {error ? <Notice tone="danger">{writeError(error)}</Notice> : null}
      {edit ? (
        <View style={s.row}>
          <Button kind="secondary" icon={ImagePlus} style={s.flex} label={p.imageUrl ? 'Replace photo' : 'Add photo'} loading={put.isPending} disabled={remove.isPending} onPress={() => setAsking(true)} />
          {p.imageUrl ? <Button kind="quiet" label="Remove photo" loading={remove.isPending} disabled={put.isPending} onPress={() => remove.mutate(undefined)} /> : null}
        </View>
      ) : null}
      <PhotoSheet open={asking} title={`Photo of ${p.name}`} name="item" onClose={() => setAsking(false)} onPhoto={(x) => put.mutate(x)} />
    </View>
  );
}
const s = StyleSheet.create({ gap: { gap: space.md }, photo: { width: '100%', height: 220, backgroundColor: color.surface }, row: { flexDirection: 'row', gap: space.md }, flex: { flex: 1 } });
