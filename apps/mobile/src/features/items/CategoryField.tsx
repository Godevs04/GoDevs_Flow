import { useState } from 'react';
import { View } from 'react-native';
import { ApiError, api } from '@/api/client';
import { useApi, useWrite, writeError } from '@/api/hooks';
import type { Category } from '@/api/types';
import { useWords } from '@/features/home/Trade';
import { useCan } from '@/session/store';
import { Button, Notice, TextLink } from '@/ui/base';
import { SelectField, TextInput, type Option } from '@/ui/inputs';
import { BottomSheet } from '@/ui/sheet';
import { space } from '@/ui/theme';

/** Main categories with their subcategories below them. */
export function categoryOptions(items: Category[]): Option[] {
  const under = (id: string) => items.filter((c) => c.parentId === id);
  const known = new Set(items.map((c) => c.id));
  return items.filter((c) => !c.parentId || !known.has(c.parentId)).flatMap((c) => [{ value: c.id, label: c.name }, ...under(c.id).map((x) => ({ value: x.id, label: x.name, sub: `In ${c.name}` }))]);
}
export const useCategories = () => useApi<{ items: Category[] }>('/categories');

export function CategoryField({ value, onChange, error }: { value: string; onChange: (v: string) => void; error?: string }) {
  const w = useWords();
  const can = useCan();
  const list = useCategories();
  const [adding, setAdding] = useState(false);
  return (
    <View style={{ gap: space.sm }}>
      <SelectField label={`${w.category} (optional)`} value={value} onChange={onChange} error={list.isError ? 'The list did not load. You can set this later.' : error} options={[{ value: '', label: 'None' }, ...categoryOptions(list.data?.items ?? [])]} />
      {can('catalog.category.manage') ? <TextLink label={`Add a ${w.category.toLowerCase()}`} onPress={() => setAdding(true)} /> : null}
      {adding ? <NewCategory items={list.data?.items ?? []} noun={w.category} onClose={() => setAdding(false)} onAdded={(c) => { onChange(c.id); setAdding(false); }} /> : null}
    </View>
  );
}

function NewCategory({ items, noun, onClose, onAdded }: { items: Category[]; noun: string; onClose: () => void; onAdded: (c: Category) => void }) {
  const [name, setName] = useState('');
  const [parentId, setParent] = useState('');
  const save = useWrite(() => api.post<Category>('/categories', { name: name.trim(), ...(parentId ? { parentId } : {}) }), onAdded);
  const field = save.error instanceof ApiError ? save.error.details?.fields?.name : undefined;
  return (
    <BottomSheet open title={`New ${noun.toLowerCase()}`} onClose={onClose} footer={<Button label="Add" disabled={!name.trim()} loading={save.isPending} onPress={() => save.mutate(undefined)} />}>
      {save.isError && !field ? <Notice tone="danger">{writeError(save.error)}</Notice> : null}
      <TextInput label="Name" value={name} onChangeText={setName} maxLength={80} error={field} autoFocus />
      <SelectField label="Inside (optional)" hint="Choose one to make this a part of it" value={parentId} onChange={setParent} options={[{ value: '', label: 'Nothing, it stands by itself' }, ...items.filter((c) => !c.parentId).map((c) => ({ value: c.id, label: c.name }))]} />
    </BottomSheet>
  );
}
