import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, ImagePlus, Package, Star, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { API_ORIGIN, tenantApi } from '../../../lib/api';
import { useCan } from '../../../lib/session';
import { Button, Dialog, Panel, toast } from '../../../ui';
import { sendFile } from '../documents/api';
import { shrink } from '../documents/shrink';

export function ItemThumb({ url, className = 'size-9' }: { url?: string | null; className?: string }) {
  return url
    ? <img src={API_ORIGIN + url} alt="" loading="lazy" decoding="async" className={`${className} shrink-0 rounded-control border border-line bg-white object-cover`} />
    : <span className={`${className} grid shrink-0 place-items-center rounded-control bg-sunken text-ink-3`}><Package className="size-4" aria-hidden /></span>;
}

export interface Photo { id: string; url: string; first: boolean }
const MAX = 8;
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];
interface Chosen { key: number; file: File; error?: string }

/** Up to eight photos of an item or a design. The first one is shown in lists, at the counter and in the phone app. */
export function PhotoPanel({ id, name, photos }: { id: string; name: string; photos: Photo[] }) {
  const can = useCan()('catalog.product.edit');
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [shown, setShown] = useState<string | null>(null);
  const [chosen, setChosen] = useState<Chosen[]>([]);
  const done = () => Promise.all([qc.invalidateQueries({ queryKey: ['product', id] }), qc.invalidateQueries({ queryKey: ['products'] })]);
  const order = useMutation({ mutationFn: (ids: string[]) => tenantApi.put(`/products/${id}/photos/order`, { ids }), onSuccess: done, onError: toast.error });
  const remove = useMutation({ mutationFn: (photo: string) => tenantApi.del(`/products/${id}/photos/${photo}`), onSuccess: () => (setShown(null), toast.success('Photo removed'), done()), onError: toast.error });
  const at = Math.max(0, photos.findIndex((p) => p.id === shown));
  const now = photos[at];
  const room = MAX - photos.length;
  const move = (to: number) => { const ids = photos.map((p) => p.id); const [x] = ids.splice(at, 1); ids.splice(to, 0, x!); setShown(x!); order.mutate(ids); };
  const pick = (files: FileList | null) => {
    const all = [...(files ?? [])];
    const fit = all.filter((f) => TYPES.includes(f.type));
    if (fit.length < all.length) toast.error('Only JPEG, PNG and WebP pictures can be used.');
    if (fit.length > room) toast.error(`An item has up to ${MAX} photos. ${room === 1 ? 'One more fits' : `${room} more fit`}.`);
    setChosen(fit.slice(0, room).map((file) => ({ key: Math.random(), file })));
  };
  if (!photos.length && !can) return null;
  return (
    <Panel title={photos.length > 1 ? `Photos (${photos.length})` : 'Photo'}>
      {now
        ? <img src={API_ORIGIN + now.url} alt={photos.length > 1 ? `${name}, photo ${at + 1} of ${photos.length}` : name} className="aspect-square w-full rounded-control border border-line bg-white object-contain" />
        : <p className="text-[13px] text-ink-3">No photo yet. It helps people pick the right item.</p>}
      {photos.length > 1 && <ul className="mt-2 flex flex-wrap gap-2">{photos.map((p, i) => (
        <li key={p.id}><button type="button" aria-label={`Show photo ${i + 1}`} aria-pressed={i === at} onClick={() => setShown(p.id)} className={`block rounded-control outline-offset-2 ${i === at ? 'ring-2 ring-brand' : ''}`}><ItemThumb url={p.url} className="size-12" /></button></li>
      ))}</ul>}
      {can && (
        <div className="mt-3 flex flex-wrap gap-2">
          <input ref={input} type="file" multiple accept={TYPES.join(',')} className="sr-only" aria-label="Choose photos" onChange={(e) => { pick(e.target.files); e.target.value = ''; }} />
          {room > 0 && <Button size="sm" icon={<ImagePlus className="size-3.5" />} onClick={() => input.current?.click()}>Add photos</Button>}
          {photos.length > 1 && <>
            <Button size="sm" variant="ghost" aria-label="Move photo forward" icon={<ArrowLeft className="size-3.5" />} disabled={at === 0 || order.isPending} onClick={() => move(at - 1)} />
            <Button size="sm" variant="ghost" aria-label="Move photo back" icon={<ArrowRight className="size-3.5" />} disabled={at === photos.length - 1 || order.isPending} onClick={() => move(at + 1)} />
            {at > 0 && <Button size="sm" variant="ghost" icon={<Star className="size-3.5" />} disabled={order.isPending} onClick={() => move(0)}>Make main photo</Button>}
          </>}
          {now && <Button size="sm" variant="ghost" icon={<Trash2 className="size-3.5" />} loading={remove.isPending} disabled={order.isPending} onClick={() => remove.mutate(now.id)}>Remove photo</Button>}
        </div>
      )}
      {!!chosen.length && <SendPhotos id={id} chosen={chosen} onChange={setChosen} onSaved={done} />}
    </Panel>
  );
}

/** Holds the address of the picture exactly as long as it is on screen. */
function Preview({ file }: { file: File }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => { const u = URL.createObjectURL(file); setUrl(u); return () => URL.revokeObjectURL(u); }, [file]);
  return <img src={url} alt={file.name} className="aspect-square w-full rounded-control border border-line bg-white object-contain" />;
}

/** The chosen pictures are looked at first. They are sent one after the other, and what fails stays here to be tried again. */
function SendPhotos({ id, chosen, onChange, onSaved }: { id: string; chosen: Chosen[]; onChange: (c: Chosen[]) => void; onSaved: () => Promise<unknown> }) {
  const send = useMutation({
    mutationFn: async () => {
      const left: Chosen[] = [];
      for (const c of chosen) {
        try { await sendFile('POST', `/products/${id}/photos`, await shrink(c.file)); }
        catch (e) { left.push({ ...c, error: (e as Error).message }); }
      }
      return left;
    },
    onSuccess: async (left) => {
      const sent = chosen.length - left.length;
      if (sent) { toast.success(sent === 1 ? 'Photo saved' : `${sent} photos saved`); await onSaved(); }
      onChange(left);
    },
  });
  const close = () => { if (!send.isPending) onChange([]); };
  return (
    <Dialog open onClose={close} title={chosen.length === 1 ? 'Save this photo?' : `Save ${chosen.length} photos?`} footer={<><Button disabled={send.isPending} onClick={close}>Cancel</Button><Button variant="primary" loading={send.isPending} onClick={() => send.mutate()}>{chosen.length === 1 ? 'Save photo' : 'Save photos'}</Button></>}>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">{chosen.map((c) => (
        <li key={c.key}>
          <Preview file={c.file} />
          {c.error && <p role="alert" className="mt-1 text-[12px] text-danger">{c.error}</p>}
          <Button size="sm" variant="ghost" className="mt-1" disabled={send.isPending} aria-label={`Leave out ${c.file.name}`} onClick={() => onChange(chosen.filter((x) => x !== c))}>Leave out</Button>
        </li>
      ))}</ul>
    </Dialog>
  );
}
