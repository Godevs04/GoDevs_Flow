import { router, Stack, useLocalSearchParams } from 'expo-router';
import { ImagePlus } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { api, ApiError } from '@/api/client';
import { postOnceError, usePostOnce } from '@/api/hooks';
import type { Product } from '@/api/types';
import { useItemFields } from '@/features/items/CustomFields';
import { detailForm } from '@/features/items/details';
import { blankItem, readItem, type ItemForm } from '@/features/items/form';
import { ItemFields } from '@/features/items/ItemFields';
import { Thumb } from '@/features/items/Thumb';
import { useWords } from '@/features/home/Trade';
import { asUpload, type Photo } from '@/lib/photo';
import { useCan, useSession } from '@/session/store';
import { Button, Notice, TextLink } from '@/ui/base';
import { PhotoSheet } from '@/ui/PhotoSheet';
import { Screen } from '@/ui/screen';
import { toast } from '@/ui/sheet';
import { PermissionDeniedState } from '@/ui/states';
import { space } from '@/ui/theme';

export default function NewItem() {
  const { barcode } = useLocalSearchParams<{ barcode?: string }>();
  const can = useCan();
  const industry = useSession((s) => s.session?.organization.industry);
  const w = useWords();
  const [start, setStart] = useState(() => ({ n: 0, form: blankItem(industry, barcode ? { barcode } : {}) }));
  if (!can('catalog.product.create')) return <Screen><PermissionDeniedState /></Screen>;
  // What usually stays the same from one item to the next is kept.
  const next = ({ categoryId, brand, taxRate, priceIncludesTax, unit, tracking, trackInventory, kind, hsn, details }: ItemForm) => setStart((s) => ({ n: s.n + 1, form: blankItem(industry, { categoryId, brand, taxRate, priceIncludesTax, unit, tracking, trackInventory, kind, hsn, details: { ...detailForm(null), ...(details.gstByPrice ? { gstByPrice: true } : {}) } }) }));
  return <><Stack.Screen options={{ title: `New ${w.item.toLowerCase()}` }} /><Form key={start.n} start={start.form} onNext={next} /></>;
}

function Form({ start, onNext }: { start: ItemForm; onNext: (f: ItemForm) => void }) {
  const can = useCan();
  const fields = useItemFields();
  const defs = fields.data?.fields ?? [];
  const [f, setF] = useState(start);
  const [tried, setTried] = useState(false);
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [asking, setAsking] = useState(false);
  const [sending, setSending] = useState(false);
  const save = usePostOnce<Product>('/products');
  const { body, errors } = readItem(f, defs);
  const refused = save.error instanceof ApiError ? save.error.details?.fields ?? {} : {};
  const shown = { ...refused, ...(tried ? errors : {}) };
  const set = (p: Partial<ItemForm>) => { setF((x) => ({ ...x, ...p })); if (save.isError) save.reset(); };

  const submit = async (more: boolean) => {
    setTried(true);
    if (Object.keys(errors).length || sending) return;
    setSending(true);
    try {
      const p = await save.mutateAsync(body);
      let lost = false;
      if (photo) lost = await asUpload(photo).then((x) => api.upload('PUT', `/products/${p.id}/photo`, x)).then(() => false, () => true);
      if (lost) toast(`${p.name} is saved, but its photo was not. Add the photo from the item.`, 'error');
      else toast(`${p.name} added`);
      if (more && !lost) onNext(f);
      else router.replace({ pathname: '/products/[id]', params: { id: p.id } });
    } catch {
      /* shown by the form */
    } finally {
      setSending(false);
    }
  };
  const wrong = tried && Object.keys(errors).length > 0;
  return (
    <Screen footer={<View style={s.actions}><Button kind="secondary" label="Save and add another" style={s.flex} disabled={sending} onPress={() => void submit(true)} /><Button label="Save" style={s.flex} loading={sending} onPress={() => void submit(false)} /></View>}>
      {save.isError ? <Notice tone="danger">{postOnceError(save.error)}</Notice> : wrong ? <Notice tone="danger">Some details need a correction. They are marked below.</Notice> : null}
      {can('catalog.product.edit') ? (
        <View style={s.photo}>
          <Thumb url={photo?.uri} size={84} />
          <View style={s.flex}><Button kind="secondary" icon={ImagePlus} label={photo ? 'Change photo' : 'Add photo'} onPress={() => setAsking(true)} /></View>
          {photo ? <TextLink label="Remove" onPress={() => setPhoto(null)} /> : null}
        </View>
      ) : null}
      <ItemFields f={f} set={set} errors={shown} defs={defs} prices cost />
      <PhotoSheet open={asking} title="Photo of the item" name="item" onClose={() => setAsking(false)} onPhoto={setPhoto} />
    </Screen>
  );
}
const s = StyleSheet.create({ actions: { flexDirection: 'row', gap: space.md }, flex: { flex: 1 }, photo: { flexDirection: 'row', alignItems: 'center', gap: space.lg } });
