import { useWords } from '../../pages/trade';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import { Archive, Check, FolderTree, Pencil, Plus, Undo2, X } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { ApiError, tenantApi } from '../../../lib/api';
import { countOf } from '../../../lib/format';
import { useCan } from '../../../lib/session';
import { Badge, Button, Checkbox, Dialog, EmptyState, ErrorState, Input, PageHeader, Panel, SearchInput, TableSkeleton, toast } from '../../../ui';
import type { Category } from './ProductsPage';

const HUES = ['#5146e5', '#0ea5a0', '#f59e0b', '#ec4899', '#2f6fdc', '#8b5cf6', '#10b981', '#ef4444'];

export function CategoriesPage() {
  const can = useCan();
  const qc = useQueryClient();
  const manage = can('catalog.category.manage');
  const [q, setQ] = useState('');
  const [newName, setNewName] = useState('');
  const w = useWords();
  const [newError, setNewError] = useState('');
  const [newNoReturn, setNewNoReturn] = useState(false);
  const [editing, setEditing] = useState<{ id: string; name: string; error?: string } | null>(null);
  const [archiving, setArchiving] = useState<Category | null>(null);
  const list = useQuery({ queryKey: ['categories'], queryFn: () => tenantApi.get<{ items: Category[] }>('/categories') });
  const invalidate = () => qc.invalidateQueries({ queryKey: ['categories'] });

  const create = useMutation({
    mutationFn: () => tenantApi.post<Category>('/categories', { name: newName, nonReturnable: newNoReturn }),
    onSuccess: (c) => (toast.success(`${c.name} added`), setNewName(''), setNewError(''), setNewNoReturn(false), invalidate()),
    onError: (e) => (e instanceof ApiError && e.details?.fields?.name ? setNewError(e.details.fields.name) : toast.error(e)),
  });
  const rename = useMutation({
    mutationFn: (x: { id: string; name: string }) => tenantApi.patch<Category>(`/categories/${x.id}`, { name: x.name }),
    onSuccess: () => (toast.success('Renamed'), setEditing(null), invalidate()),
    onError: (e) => (e instanceof ApiError && e.details?.fields?.name ? setEditing((x) => x && { ...x, error: e.details!.fields!.name }) : toast.error(e)),
  });
  const toggleReturn = useMutation({
    mutationFn: (c: Category) => tenantApi.patch<Category>(`/categories/${c.id}`, { nonReturnable: !c.nonReturnable }),
    onSuccess: (c) => (toast.success(c.nonReturnable ? `${c.name}: returns refused on new bills` : `${c.name}: returns allowed again`), invalidate()),
    onError: toast.error,
  });
  const archive = useMutation({
    mutationFn: (id: string) => tenantApi.del(`/categories/${id}`),
    onSuccess: () => (toast.success('Category archived'), setArchiving(null), invalidate()),
    onError: (e) => (toast.error(e), setArchiving(null)),
  });

  const items = (list.data?.items ?? []).filter((c) => c.name.toLowerCase().includes(q.trim().toLowerCase()));
  const maxCount = Math.max(1, ...items.map((c) => c.productCount ?? 0));

  return (
    <>
      <PageHeader title={w.categories} description="Group items the way your shelves, menu or departments are arranged. Reports and stock counts can be filtered by category." />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Panel flush>
          <div className="flex items-center gap-2 border-b border-line px-4 py-3">
            <SearchInput value={q} onChange={setQ} placeholder={`Find a ${w.category.toLowerCase()}`} />
            <span className="ml-auto text-[12.5px] text-ink-3">{list.data ? countOf(list.data.items.length, w.category.toLowerCase(), w.categories.toLowerCase()) : ''}</span>
          </div>
          {list.isLoading ? <TableSkeleton cols={2} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !items.length ? (
            <EmptyState icon={<FolderTree className="size-6" />} title={q ? `No category matches “${q}”` : 'No categories yet'} body={manage ? 'Create one on the right — for example Sarees, Beverages or Spare parts.' : undefined} />
          ) : (
            <ul className="divide-y divide-line">
              <AnimatePresence initial={false}>
                {items.map((c, i) => {
                  const hue = HUES[i % HUES.length];
                  const isEditing = editing?.id === c.id;
                  return (
                    <motion.li key={c.id} layout initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: -12 }} transition={{ delay: Math.min(i, 12) * 0.015 }}
                      className="group flex items-center gap-3 px-4 py-2.5 hover:bg-brand-soft/30">
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-control text-[12px] font-bold text-white " style={{ background: `linear-gradient(135deg, ${hue}, ${hue}aa)` }}>{c.name.slice(0, 2).toUpperCase()}</span>
                      {isEditing ? (
                        <form className="flex flex-1 items-center gap-2" onSubmit={(e) => (e.preventDefault(), rename.mutate({ id: c.id, name: editing.name }))}>
                          <div className="flex-1">
                            <Input autoFocus aria-label="Category name" value={editing.name} invalid={Boolean(editing.error)} onChange={(e) => setEditing({ ...editing, name: e.target.value, error: undefined })} onKeyDown={(e) => e.key === 'Escape' && setEditing(null)} />
                            {editing.error && <p className="mt-0.5 text-[12px] text-danger">{editing.error}</p>}
                          </div>
                          <Button size="sm" type="submit" variant="primary" loading={rename.isPending} icon={<Check className="size-3.5" />}>Save</Button>
                          <Button size="sm" variant="ghost" aria-label="Cancel" onClick={() => setEditing(null)} icon={<X className="size-3.5" />} />
                        </form>
                      ) : (
                        <>
                          <div className="min-w-0 flex-1">
                            <Link to={`/app/products?categoryId=${c.id}`} className="font-medium hover:text-brand">{c.name}</Link>
                            {c.nonReturnable && <Badge tone="neutral" className="ml-2">Non-returnable</Badge>}
                            <div className="mt-1 h-1 w-full max-w-[220px] overflow-hidden rounded-full bg-sunken">
                              <motion.div className="h-full rounded-full" style={{ background: hue }} initial={{ width: 0 }} animate={{ width: `${((c.productCount ?? 0) / maxCount) * 100}%` }} transition={{ duration: 0.5 }} />
                            </div>
                          </div>
                          <span className="w-20 text-right text-[12.5px] text-ink-3 tabular">{countOf(c.productCount ?? 0, 'item')}</span>
                          {manage && (
                            <span className="flex gap-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
                              <Button size="sm" variant="ghost" aria-label={c.nonReturnable ? `Allow returns for ${c.name}` : `Make ${c.name} non-returnable`} title={c.nonReturnable ? 'Allow returns' : 'Make non-returnable'} icon={<Undo2 className="size-3.5" />} loading={toggleReturn.isPending && toggleReturn.variables?.id === c.id} onClick={() => toggleReturn.mutate(c)} />
                              <Button size="sm" variant="ghost" aria-label={`Rename ${c.name}`} icon={<Pencil className="size-3.5" />} onClick={() => setEditing({ id: c.id, name: c.name })} />
                              <Button size="sm" variant="ghost" aria-label={`Archive ${c.name}`} icon={<Archive className="size-3.5" />} onClick={() => setArchiving(c)} />
                            </span>
                          )}
                        </>
                      )}
                    </motion.li>
                  );
                })}
              </AnimatePresence>
            </ul>
          )}
        </Panel>
        {manage && (
          <Panel title="New category" className="self-start">
            <form className="space-y-2" onSubmit={(e) => (e.preventDefault(), create.mutate())}>
              <Input aria-label="New category name" placeholder="e.g. Silk sarees" value={newName} invalid={Boolean(newError)} onChange={(e) => (setNewName(e.target.value), setNewError(''))} />
              {newError && <p className="text-[12px] text-danger">{newError}</p>}
              <Checkbox checked={newNoReturn} onChange={(e) => setNewNoReturn(e.target.checked)} label="Non-returnable" description="Returns of these items are refused; bills say so in the terms." />
              <Button type="submit" variant="primary" className="w-full" disabled={newName.trim().length < 2} loading={create.isPending} icon={<Plus className="size-4" />}>Add category</Button>
            </form>
            <p className="mt-3 text-[12px] leading-5 text-ink-3">Archiving is only possible once no active item uses the category, so reports never lose their grouping. A non-returnable category applies to bills raised after the change.</p>
          </Panel>
        )}
      </div>
      <Dialog open={Boolean(archiving)} onClose={() => setArchiving(null)} title={`Archive ${archiving?.name ?? ''}?`} tone="danger"
        footer={<><Button onClick={() => setArchiving(null)}>Keep</Button><Button variant="danger" loading={archive.isPending} onClick={() => archiving && archive.mutate(archiving.id)}>Archive</Button></>}>
        {archiving?.productCount ? `${countOf(archiving.productCount, 'active item')} still use this category — move them first, or the server will refuse.` : 'It will no longer appear in pickers or filters.'}
      </Dialog>
    </>
  );
}
