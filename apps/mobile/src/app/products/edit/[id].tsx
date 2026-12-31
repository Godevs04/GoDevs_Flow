import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import type { CustomFieldDef } from '@godevsflow/shared/customization';
import { api, ApiError } from '@/api/client';
import { useApi, useWrite, writeError } from '@/api/hooks';
import type { Product, ProductDetail } from '@/api/types';
import { useItemFields } from '@/features/items/CustomFields';
import { changesOf, formOf, readItem, type ItemForm } from '@/features/items/form';
import { ItemFields } from '@/features/items/ItemFields';
import { useCan } from '@/session/store';
import { Button, Notice } from '@/ui/base';
import { Screen } from '@/ui/screen';
import { toast } from '@/ui/sheet';
import { ErrorState, PermissionDeniedState, Skeleton } from '@/ui/states';

export default function EditItem() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const can = useCan();
  const q = useApi<ProductDetail>(`/products/${id}`);
  const fields = useItemFields();
  if (!can('catalog.product.edit')) return <Screen><PermissionDeniedState /></Screen>;
  if (q.isError) return <Screen><ErrorState error={q.error} onRetry={() => void q.refetch()} /></Screen>;
  if (!q.data || fields.isPending) return <Screen><Skeleton /></Screen>;
  return <Form key={id} product={q.data.product} defs={fields.data?.fields ?? []} />;
}

function Form({ product, defs }: { product: Product; defs: CustomFieldDef[] }) {
  const can = useCan();
  // The item as it was opened. A refresh in the background must not change what counts as an edit.
  const [was] = useState(product);
  const [f, setF] = useState(() => formOf(product));
  const [tried, setTried] = useState(false);
  const save = useWrite((b: object) => api.patch<Product>(`/products/${was.id}`, b), (p) => { toast(`${p.name} saved`); router.back(); });
  const { body, errors } = readItem(f, defs, was);
  const changed = changesOf(readItem(formOf(was), defs, was).body, body);
  const refused = save.error instanceof ApiError ? save.error.details?.fields ?? {} : {};
  const set = (p: Partial<ItemForm>) => { setF((x) => ({ ...x, ...p })); if (save.isError) save.reset(); };
  const wrong = Object.keys(errors).length > 0;
  return (
    <Screen footer={<Button label={Object.keys(changed).length ? 'Save changes' : 'Nothing changed yet'} disabled={!Object.keys(changed).length} loading={save.isPending} onPress={() => { setTried(true); if (!wrong) save.mutate(changed); }} />}>
      {save.isError ? <Notice tone="danger">{writeError(save.error)}</Notice> : tried && wrong ? <Notice tone="danger">Some details need a correction. They are marked below.</Notice> : null}
      <Notice>Bills, stock and accounts already saved stay as they are. Changes apply from now on.</Notice>
      <ItemFields f={f} set={set} errors={{ ...refused, ...(tried ? errors : {}) }} defs={defs} productId={was.id} prices={can(['catalog.price.edit', 'catalog.product.create'])} cost={was.purchasePriceMinor !== undefined}
        has={!was.variantGroupId ? undefined : was.variantGroupId === was.id ? 'sizes' : 'style'} />
    </Screen>
  );
}
