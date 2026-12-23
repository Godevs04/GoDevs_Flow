import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileImage, FileSpreadsheet, FileText, History, Paperclip, Trash2, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { tenantApi } from '../../../lib/api';
import { dateTime } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import { Badge, Button, Dialog, ErrorState, Panel, Skeleton, toast } from '../../../ui';
import { ACCEPT, MAX_MB, downloadDoc, fileSize, uploadFile, sendFile, type StoredDoc } from './api';
import { BILL_PHOTO, shrink } from './shrink';

export function FileIcon({ mime, className = 'size-4' }: { mime?: string; className?: string }) {
  if (mime?.startsWith('image/')) return <FileImage className={className} aria-hidden />;
  if (mime?.includes('sheet') || mime === 'text/csv') return <FileSpreadsheet className={className} aria-hidden />;
  return <FileText className={className} aria-hidden />;
}

/**
 * Attachments of one record. Renders nothing when the Documents module is off; the API enforces
 * that the user can see both documents and the parent record.
 */
/** `photosTo`: where someone who may not add documents can still add a photo to this record. */
export function Attachments({ entityType, entityId, title = 'Attachments', photosTo }: { entityType: string; entityId: string; title?: string; photosTo?: string }) {
  const can = useCan();
  const photoOnly = !can('documents.document.create') && !!photosTo;
  const active = useTenant((s) => s.session?.activeModules ?? []);
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const versionInput = useRef<HTMLInputElement>(null);
  const [versionFor, setVersionFor] = useState<StoredDoc | null>(null);
  const [deleting, setDeleting] = useState<StoredDoc | null>(null);
  const [history, setHistory] = useState<StoredDoc | null>(null);
  const key = ['documents', 'entity', entityType, entityId];
  const enabled = active.includes('documents') && can('documents.document.view');
  const list = useQuery({ queryKey: key, enabled, queryFn: () => tenantApi.get<{ items: StoredDoc[] }>('/documents', { entityType, entityId, limit: 100 }) });
  const done = () => qc.invalidateQueries({ queryKey: ['documents'] });
  const upload = useMutation({
    mutationFn: async (f: File) => (photoOnly ? void (await sendFile('POST', photosTo!, await shrink(f, BILL_PHOTO))) : void (await uploadFile('/documents', f, { entityType, entityId }))),
    onSuccess: (_, f) => (toast.success(`${f.name} attached`), done()),
    onError: toast.error,
  });
  const newVersion = useMutation({
    mutationFn: ({ doc, f }: { doc: StoredDoc; f: File }) => uploadFile(`/documents/${doc.id}/versions`, f),
    onSuccess: (d) => (toast.success(`${d.title}: version ${d.currentVersion} uploaded`), done()),
    onError: toast.error,
  });
  const remove = useMutation({
    mutationFn: (d: StoredDoc) => tenantApi.del(`/documents/${d.id}`),
    onSuccess: () => (toast.success('Document deleted'), setDeleting(null), done()),
    onError: toast.error,
  });
  if (!active.includes('documents')) return null;
  if (!can('documents.document.view')) {
    return <Panel title={title}><p className="text-[13px] text-ink-3">Your role cannot view documents.</p></Panel>;
  }
  const items = list.data?.items ?? [];
  return (
    <Panel title={<span className="flex items-center gap-1.5"><Paperclip className="size-4 text-ink-3" />{title}{!!items.length && <Badge>{items.length}</Badge>}</span>}
      actions={(can('documents.document.create') || photoOnly) && (
        <>
          <input ref={input} type="file" accept={photoOnly ? 'image/jpeg,image/png,image/webp' : ACCEPT} className="sr-only" aria-label={photoOnly ? 'Choose a photo of the bill' : 'Choose a file to attach'} onChange={(e) => { const f = e.target.files?.[0]; if (f) upload.mutate(f); e.target.value = ''; }} />
          <Button size="sm" icon={<Upload className="size-3.5" />} loading={upload.isPending} onClick={() => input.current?.click()}>{photoOnly ? 'Add photo' : 'Attach file'}</Button>
        </>
      )}>
      <input ref={versionInput} type="file" accept={ACCEPT} className="sr-only" aria-label="Choose the new version" onChange={(e) => { const f = e.target.files?.[0]; if (f && versionFor) newVersion.mutate({ doc: versionFor, f }); e.target.value = ''; }} />
      {list.isLoading ? <div className="space-y-2"><Skeleton className="h-9" /><Skeleton className="h-9" /></div>
        : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} />
        : !items.length ? <p className="text-[13px] text-ink-3">{photoOnly ? 'No files yet. Add photos of the bill or delivery note.' : `No files yet. Attach PDFs, scans, photos or spreadsheets up to ${MAX_MB} MB.`}</p>
        : (
          <ul className="-mx-1 divide-y divide-line">
            {items.map((d) => {
              const v = d.versions.find((x) => x.version === d.currentVersion) ?? d.versions.at(-1);
              return (
                <li key={d.id} className="flex items-center gap-2.5 px-1 py-2 text-[13px]">
                  <span className="grid size-8 shrink-0 place-items-center rounded-control bg-brand-soft text-brand"><FileIcon mime={v?.mime} /></span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{d.title}</p>
                    <p className="truncate text-2xs text-ink-3">{v?.originalName} · {fileSize(v?.sizeBytes)} · {v?.uploadedByName} · {dateTime(v?.at)}</p>
                  </div>
                  {d.currentVersion > 1 && <button className="rounded" onClick={() => setHistory(d)} aria-label={`Version history of ${d.title}`}><Badge tone="violet">v{d.currentVersion}</Badge></button>}
                  <Button size="sm" variant="ghost" aria-label={`Download ${d.title}`} icon={<Download className="size-3.5" />} onClick={() => downloadDoc(d.id).catch(toast.error)} />
                  {can('documents.document.edit') && <Button size="sm" variant="ghost" aria-label={`Upload a new version of ${d.title}`} icon={<History className="size-3.5" />} loading={newVersion.isPending && newVersion.variables?.doc.id === d.id} onClick={() => (setVersionFor(d), versionInput.current?.click())} />}
                  {can('documents.document.delete') && <Button size="sm" variant="ghost" aria-label={`Delete ${d.title}`} icon={<Trash2 className="size-3.5" />} onClick={() => setDeleting(d)} />}
                </li>
              );
            })}
          </ul>
        )}
      <Dialog open={!!deleting} onClose={() => setDeleting(null)} tone="danger" title={`Delete ${deleting?.title ?? ''}?`}
        footer={<><Button onClick={() => setDeleting(null)}>Keep</Button><Button variant="danger" loading={remove.isPending} onClick={() => deleting && remove.mutate(deleting)}>Delete</Button></>}>
        <p className="text-[13px]">It disappears from this record and the library. The file is retained for the audit trail.</p>
      </Dialog>
      {history && <VersionHistory doc={history} onClose={() => setHistory(null)} />}
    </Panel>
  );
}

export function VersionHistory({ doc, onClose }: { doc: StoredDoc; onClose: () => void }) {
  return (
    <Dialog open onClose={onClose} title={`${doc.title} — versions`} footer={<Button onClick={onClose}>Close</Button>}>
      <ol className="space-y-1.5">
        {[...doc.versions].reverse().map((v) => (
          <li key={v.version} className="flex items-center gap-2 rounded-control bg-sunken/70 px-3 py-2 text-[13px]">
            <Badge tone={v.version === doc.currentVersion ? 'positive' : 'neutral'}>v{v.version}</Badge>
            <span className="min-w-0 flex-1"><span className="block truncate">{v.originalName}</span><span className="text-2xs text-ink-3">{fileSize(v.sizeBytes)} · {v.uploadedByName} · {dateTime(v.at)}</span></span>
            <Button size="sm" variant="ghost" aria-label={`Download version ${v.version}`} icon={<Download className="size-3.5" />} onClick={() => downloadDoc(doc.id, v.version).catch(toast.error)} />
          </li>
        ))}
      </ol>
    </Dialog>
  );
}
