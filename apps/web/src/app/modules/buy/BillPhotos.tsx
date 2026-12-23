import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileImage, ImagePlus, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { API_ORIGIN, tenantApi } from '../../../lib/api';
import { dateTime } from '../../../lib/format';
import { useCan } from '../../../lib/session';
import { Badge, Button, Dialog, ErrorState, Panel, Skeleton, toast } from '../../../ui';
import { fileSize, openLink, sendFile } from '../documents/api';
import { BILL_PHOTO, shrink } from '../documents/shrink';

interface BillPhoto { id: string; name: string; mime: string; sizeBytes: number; addedBy?: string; at: string; canRemove: boolean }

/** Photos of the supplier's bill for people without the Documents module. They go with the receipt and its permissions. */
export function BillPhotos({ receiptId }: { receiptId: string }) {
  const can = useCan();
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [removing, setRemoving] = useState<BillPhoto | null>(null);
  const path = `/purchases/${receiptId}/files`;
  const list = useQuery({ queryKey: ['bill-photos', receiptId], queryFn: () => tenantApi.get<{ items: BillPhoto[]; limits: { perReceipt: number; maxBytes: number } }>(path) });
  const done = () => qc.invalidateQueries({ queryKey: ['bill-photos', receiptId] });
  const add = useMutation({ mutationFn: async (f: File) => sendFile('POST', path, await shrink(f, BILL_PHOTO)), onSuccess: () => (toast.success('Photo added'), done()), onError: toast.error });
  const remove = useMutation({ mutationFn: (p: BillPhoto) => tenantApi.del(`${path}/${p.id}`), onSuccess: () => (toast.success('Photo removed'), setRemoving(null), done()), onError: toast.error });
  const items = list.data?.items ?? [];
  const full = !!list.data && items.length >= list.data.limits.perReceipt;
  return (
    <Panel title={<span className="flex items-center gap-1.5">Supplier&apos;s bill{!!items.length && <Badge>{items.length}</Badge>}</span>}
      actions={can('purchasing.receipt.create') && !!list.data && !full && (
        <>
          <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label="Choose a photo of the bill" onChange={(e) => { const f = e.target.files?.[0]; if (f) add.mutate(f); e.target.value = ''; }} />
          <Button size="sm" icon={<ImagePlus className="size-3.5" />} loading={add.isPending} onClick={() => input.current?.click()}>Add photo</Button>
        </>
      )}>
      {list.isLoading ? <Skeleton className="h-9" /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} />
        : !items.length ? <p className="text-[13px] text-ink-3">No photo yet. Add up to {list.data!.limits.perReceipt} photos of the bill or delivery note.</p> : (
          <ul className="-mx-1 divide-y divide-line">{items.map((p) => (
            <li key={p.id} className="flex items-center gap-2.5 px-1 py-2 text-[13px]">
              <FileImage className="size-4 shrink-0 text-ink-3" aria-hidden />
              <div className="min-w-0 flex-1"><p className="truncate font-medium">{p.name}</p><p className="truncate text-2xs text-ink-3">{[fileSize(p.sizeBytes), p.addedBy, dateTime(p.at)].filter(Boolean).join(' · ')}</p></div>
              <Button size="sm" variant="ghost" aria-label={`Download ${p.name}`} icon={<Download className="size-3.5" />} onClick={() => tenantApi.post<{ url: string }>(`${path}/${p.id}/link`, {}).then(({ url }) => openLink(API_ORIGIN + url)).catch(toast.error)} />
              {p.canRemove && <Button size="sm" variant="ghost" aria-label={`Remove ${p.name}`} icon={<Trash2 className="size-3.5" />} onClick={() => setRemoving(p)} />}
            </li>
          ))}</ul>
        )}
      {full && <p className="mt-2 text-2xs text-ink-3">A receipt holds {list.data!.limits.perReceipt} photos.</p>}
      <Dialog open={!!removing} onClose={() => setRemoving(null)} tone="danger" title="Remove this photo?"
        footer={<><Button onClick={() => setRemoving(null)}>Keep</Button><Button variant="danger" loading={remove.isPending} onClick={() => removing && remove.mutate(removing)}>Remove</Button></>}>
        <p className="text-[13px]">{removing?.name} is taken off this receipt. The file is kept for the audit trail.</p>
      </Dialog>
    </Panel>
  );
}
