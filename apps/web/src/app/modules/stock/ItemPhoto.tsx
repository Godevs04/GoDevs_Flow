import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ImagePlus, Package, Trash2 } from 'lucide-react';
import { useRef } from 'react';
import { API_ORIGIN, tenantApi } from '../../../lib/api';
import { useCan } from '../../../lib/session';
import { Button, Panel, toast } from '../../../ui';
import { sendFile } from '../documents/api';
import { shrink } from '../documents/shrink';

export function ItemThumb({ url, className = 'size-9' }: { url?: string | null; className?: string }) {
  return url
    ? <img src={API_ORIGIN + url} alt="" loading="lazy" decoding="async" className={`${className} shrink-0 rounded-control border border-line bg-white object-cover`} />
    : <span className={`${className} grid shrink-0 place-items-center rounded-control bg-sunken text-ink-3`}><Package className="size-4" aria-hidden /></span>;
}

export function PhotoPanel({ id, name, url }: { id: string; name: string; url?: string | null }) {
  const can = useCan()('catalog.product.edit');
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const done = () => Promise.all([qc.invalidateQueries({ queryKey: ['product', id] }), qc.invalidateQueries({ queryKey: ['products'] })]);
  const put = useMutation({ mutationFn: async (f: File) => sendFile('PUT', `/products/${id}/photo`, await shrink(f)), onSuccess: () => (toast.success('Photo saved'), done()), onError: toast.error });
  const remove = useMutation({ mutationFn: () => tenantApi.del(`/products/${id}/photo`), onSuccess: () => (toast.success('Photo removed'), done()), onError: toast.error });
  if (!url && !can) return null;
  return (
    <Panel title="Photo">
      {url
        ? <img src={API_ORIGIN + url} alt={name} className="aspect-square w-full rounded-control border border-line bg-white object-contain" />
        : <p className="text-[13px] text-ink-3">No photo yet. It helps people pick the right item.</p>}
      {can && (
        <div className="mt-3 flex flex-wrap gap-2">
          <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label="Choose a photo" onChange={(e) => { const f = e.target.files?.[0]; if (f) put.mutate(f); e.target.value = ''; }} />
          <Button size="sm" icon={<ImagePlus className="size-3.5" />} loading={put.isPending} onClick={() => input.current?.click()}>{url ? 'Replace photo' : 'Add photo'}</Button>
          {url && <Button size="sm" variant="ghost" icon={<Trash2 className="size-3.5" />} loading={remove.isPending} disabled={put.isPending} onClick={() => remove.mutate()}>Remove photo</Button>}
        </div>
      )}
    </Panel>
  );
}
