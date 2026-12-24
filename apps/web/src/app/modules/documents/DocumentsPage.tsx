import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Folder as FolderIcon, FolderOpen, FolderPlus, History, Inbox, Layers, Trash2, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { ApiError, tenantApi } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { date, dateTime } from '../../../lib/format';
import { useCan } from '../../../lib/session';
import { PlanNotes } from '../../pages/plan-usage';
import { Badge, Button, Dialog, Drawer, EmptyState, ErrorState, Field, Input, Meta, PageHeader, Pager, Panel, SearchInput, Select, Skeleton, Table, TableSkeleton, Td, Th, toast, useDebounced } from '../../../ui';
import { FileIcon, VersionHistory } from './Attachments';
import { ACCEPT, ENTITY_LABEL, MAX_MB, downloadDoc, entityLink, fileSize, uploadFile, type Folder, type StoredDoc } from './api';

const FOLDER_TONE: Record<string, string> = { violet: 'text-violet', sky: 'text-info', emerald: 'text-positive', amber: 'text-warning', rose: 'text-danger', slate: 'text-ink-3' };

export function DocumentsPage() {
  const can = useCan();
  const qc = useQueryClient();
  const [folder, setFolder] = useState<string>('all');
  const [type, setType] = useState('');
  const [q, setQ] = useState('');
  const [pageNo, setPageNo] = useState(1);
  const [open, setOpen] = useState<StoredDoc | null>(null);
  const [newFolder, setNewFolder] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const dq = useDebounced(q);
  const folders = useQuery({ queryKey: ['documents', 'folders'], queryFn: () => tenantApi.get<{ items: Folder[]; unfiled: number }>('/documents/folders') });
  const list = useQuery({
    queryKey: ['documents', 'list', folder, type, dq, pageNo],
    queryFn: () => tenantApi.get<{ items: StoredDoc[]; total: number; limit: number; types: string[] }>('/documents', { folderId: folder === 'all' ? undefined : folder, entityType: type || undefined, q: dq, page: pageNo, limit: 50 }),
    placeholderData: (p) => p,
  });
  const upload = useMutation({
    mutationFn: (f: File) => uploadFile('/documents', f, { folderId: folder !== 'all' && folder !== 'none' ? folder : undefined }),
    onSuccess: (d) => (toast.success(`${d.title} uploaded`), qc.invalidateQueries({ queryKey: ['documents'] })),
    onError: toast.error,
  });
  const fl = folders.data?.items ?? [];
  const total = fl.reduce((a, f) => a + f.count, 0) + (folders.data?.unfiled ?? 0);
  const folderName = (id?: string | null) => fl.find((f) => f.id === id)?.name;

  return (
    <>
      <PageHeader title="Documents" description="Contracts, ID proofs, bills and certificates — attached to the records they belong to, with every version kept."
        actions={can('documents.document.create') && (
          <>
            <input ref={fileInput} type="file" accept={ACCEPT} className="sr-only" aria-label="Choose a file to upload" onChange={(e) => { const f = e.target.files?.[0]; if (f) upload.mutate(f); e.target.value = ''; }} />
            <Button variant="primary" icon={<Upload className="size-4" />} loading={upload.isPending} onClick={() => fileInput.current?.click()}>Upload</Button>
          </>
        )} />
      <PlanNotes only={['storage.files_mb']} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[230px_minmax(0,1fr)]">
        <nav aria-label="Folders" className="glass h-fit rounded-panel p-2">
          {folders.isLoading ? <div className="space-y-1.5 p-1">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-8" />)}</div>
            : folders.isError ? <ErrorState error={folders.error} onRetry={() => folders.refetch()} />
            : (
              <ul className="space-y-0.5 text-[13px]">
                <FolderRow active={folder === 'all'} onClick={() => (setFolder('all'), setPageNo(1))} icon={<Layers className="size-4 text-brand" />} label="All documents" count={total} />
                <FolderRow active={folder === 'none'} onClick={() => (setFolder('none'), setPageNo(1))} icon={<Inbox className="size-4 text-ink-3" />} label="Unfiled" count={folders.data?.unfiled ?? 0} />
                {fl.map((f) => <FolderRow key={f.id} active={folder === f.id} onClick={() => (setFolder(f.id), setPageNo(1))} icon={folder === f.id ? <FolderOpen className={cn('size-4', FOLDER_TONE[f.color])} /> : <FolderIcon className={cn('size-4', FOLDER_TONE[f.color])} />} label={f.name} count={f.count} />)}
              </ul>
            )}
          {can('documents.folder.manage') && <Button size="sm" variant="ghost" className="mt-1 w-full justify-start" icon={<FolderPlus className="size-3.5" />} onClick={() => setNewFolder(true)}>New folder</Button>}
        </nav>
        <Panel flush>
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
            <SearchInput value={q} onChange={(v) => (setQ(v), setPageNo(1))} placeholder="Title, file name or record" />
            <Select aria-label="Attached to" className="w-44" value={type} onChange={(e) => (setType(e.target.value), setPageNo(1))}>
              <option value="">Any record</option>
              {(list.data?.types ?? []).map((t) => <option key={t} value={t}>{ENTITY_LABEL[t] ?? t}</option>)}
            </Select>
            {list.data && <span className="ml-auto text-[12.5px] text-ink-3">{list.data.total.toLocaleString('en-IN')} documents</span>}
          </div>
          {list.isLoading ? <TableSkeleton cols={6} />
            : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} />
            : !list.data?.items.length ? (
              <EmptyState icon={<FolderOpen className="size-6" />} title={q ? `Nothing matches “${q}”` : 'No documents here yet'}
                body={`Upload PDFs, images, text, CSV, Word or Excel files up to ${MAX_MB} MB, or attach them on an invoice, customer, supplier, item, employee or online order page.`}
                action={can('documents.document.create') && <Button variant="primary" onClick={() => fileInput.current?.click()}>Upload a file</Button>} />
            ) : (
              <Table>
                <thead><tr><Th>Document</Th><Th>Attached to</Th><Th>Folder</Th><Th align="center">Version</Th><Th align="right">Size</Th><Th>Updated</Th></tr></thead>
                <tbody>
                  {list.data.items.map((d) => {
                    const v = d.versions.find((x) => x.version === d.currentVersion) ?? d.versions.at(-1);
                    const href = entityLink(d.entityType, d.entityId);
                    return (
                      <tr key={d.id} tabIndex={0} onClick={() => setOpen(d)} onKeyDown={(e) => e.key === 'Enter' && setOpen(d)} className="cursor-pointer hover:bg-brand-soft/40 focus-visible:bg-brand-soft focus-visible:outline-none">
                        <Td>
                          <span className="flex items-center gap-2.5">
                            <span className="grid size-8 shrink-0 place-items-center rounded-control bg-brand-soft text-brand"><FileIcon mime={v?.mime} /></span>
                            <span className="min-w-0"><span className="block truncate font-medium">{d.title}</span><span className="block truncate text-2xs text-ink-3">{v?.originalName}</span></span>
                          </span>
                        </Td>
                        <Td>{d.entityType === 'general' ? <span className="text-ink-3">—</span> : (
                          <span className="flex items-center gap-1.5"><Badge tone="info">{ENTITY_LABEL[d.entityType]}</Badge>{href ? <Link to={href} onClick={(e) => e.stopPropagation()} className="truncate text-brand hover:underline">{d.entityLabel}</Link> : d.entityLabel}</span>
                        )}</Td>
                        <Td className="whitespace-nowrap text-ink-2">{folderName(d.folderId) ?? <span className="text-ink-3">Unfiled</span>}</Td>
                        <Td align="center"><Badge tone={d.currentVersion > 1 ? 'violet' : 'neutral'}>v{d.currentVersion}</Badge></Td>
                        <Td align="right" className="text-ink-2">{fileSize(v?.sizeBytes)}</Td>
                        <Td className="whitespace-nowrap text-ink-2">{date(d.updatedAt)}<span className="block text-2xs text-ink-3">{v?.uploadedByName}</span></Td>
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
            )}
          {list.data && <Pager page={pageNo} total={list.data.total} limit={list.data.limit} onPage={setPageNo} />}
        </Panel>
      </div>
      {open && <DocumentDrawer doc={open} folders={fl} onClose={() => setOpen(null)} />}
      <NewFolderDialog open={newFolder} onClose={() => setNewFolder(false)} />
    </>
  );
}

function FolderRow({ active, onClick, icon, label, count }: { active: boolean; onClick: () => void; icon: React.ReactNode; label: string; count: number }) {
  return (
    <li>
      <button onClick={onClick} aria-current={active || undefined} className={cn('flex w-full items-center gap-2 rounded-control px-2.5 py-1.5 text-left transition', active ? 'bg-solid font-semibold text-ink' : 'text-ink-2 hover:bg-solid')}>
        {icon}<span className="min-w-0 flex-1 truncate">{label}</span><span className="text-2xs text-ink-3 tabular">{count}</span>
      </button>
    </li>
  );
}

function DocumentDrawer({ doc, folders, onClose }: { doc: StoredDoc; folders: Folder[]; onClose: () => void }) {
  const can = useCan();
  const qc = useQueryClient();
  const versionInput = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState(doc.title);
  const [folderId, setFolderId] = useState(doc.folderId ?? '');
  const [note, setNote] = useState(doc.note ?? '');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [history, setHistory] = useState(false);
  const detail = useQuery({ queryKey: ['documents', 'detail', doc.id], queryFn: () => tenantApi.get<{ document: StoredDoc }>(`/documents/${doc.id}`), initialData: { document: doc } });
  const d = detail.data.document;
  const done = () => qc.invalidateQueries({ queryKey: ['documents'] });
  const save = useMutation({
    mutationFn: () => tenantApi.patch(`/documents/${doc.id}`, { title, folderId: folderId || null, note: note || undefined }),
    onSuccess: () => (toast.success('Saved'), done()),
    onError: (e) => toast.error(e instanceof ApiError ? e : e),
  });
  const version = useMutation({ mutationFn: (f: File) => uploadFile(`/documents/${doc.id}/versions`, f), onSuccess: (x) => (toast.success(`Version ${x.currentVersion} uploaded`), done()), onError: toast.error });
  const remove = useMutation({ mutationFn: () => tenantApi.del(`/documents/${doc.id}`), onSuccess: () => (toast.success('Document deleted'), done(), onClose()), onError: toast.error });
  const v = d.versions.find((x) => x.version === d.currentVersion);
  const href = entityLink(d.entityType, d.entityId);
  const editable = can('documents.document.edit');
  return (
    <Drawer open onClose={onClose} width={520} title={d.title} subtitle={d.entityType === 'general' ? 'General document' : `${ENTITY_LABEL[d.entityType]} · ${d.entityLabel ?? ''}`}
      footer={<>
        {can('documents.document.delete') && <Button variant="danger" className="mr-auto" icon={<Trash2 className="size-4" />} onClick={() => setConfirmDelete(true)}>Delete</Button>}
        <Button icon={<Download className="size-4" />} onClick={() => downloadDoc(d.id).catch(toast.error)}>Download</Button>
        {editable && <Button variant="primary" loading={save.isPending} disabled={!title.trim()} onClick={() => save.mutate()}>Save</Button>}
      </>}>
      <div className="space-y-4">
        <Meta items={[['Current file', v?.originalName ?? '—'], ['Size', fileSize(v?.sizeBytes)], ['Type', v?.mime ?? '—'], ['Uploaded', `${dateTime(v?.at)} by ${v?.uploadedByName ?? '—'}`], ['Attached to', href ? <Link to={href} className="text-brand hover:underline">{d.entityLabel}</Link> : (d.entityLabel ?? 'Nothing — general document')]]} />
        <Field label="Title">{(f) => <Input {...f} value={title} disabled={!editable} onChange={(e) => setTitle(e.target.value)} />}</Field>
        <Field label="Folder">{(f) => <Select {...f} value={folderId} disabled={!editable} onChange={(e) => setFolderId(e.target.value)}><option value="">Unfiled</option>{folders.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>}</Field>
        <Field label="Note" optional>{(f) => <Input {...f} value={note} disabled={!editable} onChange={(e) => setNote(e.target.value)} placeholder="Valid till, reference number…" />}</Field>
        <div className="rounded-control border border-line bg-solid p-3">
          <div className="flex items-center justify-between">
            <p className="text-[13px] font-semibold">Versions <Badge tone="violet">{d.versions.length}</Badge></p>
            <div className="flex gap-1.5">
              <Button size="sm" variant="ghost" icon={<History className="size-3.5" />} onClick={() => setHistory(true)}>History</Button>
              {editable && (
                <>
                  <input ref={versionInput} type="file" accept={ACCEPT} className="sr-only" aria-label="Choose the new version" onChange={(e) => { const f = e.target.files?.[0]; if (f) version.mutate(f); e.target.value = ''; }} />
                  <Button size="sm" icon={<Upload className="size-3.5" />} loading={version.isPending} onClick={() => versionInput.current?.click()}>New version</Button>
                </>
              )}
            </div>
          </div>
          <p className="mt-1 text-2xs text-ink-3">A new upload becomes the current version; earlier versions stay downloadable. Download links expire after five minutes.</p>
        </div>
      </div>
      {history && <VersionHistory doc={d} onClose={() => setHistory(false)} />}
      <Dialog open={confirmDelete} onClose={() => setConfirmDelete(false)} tone="danger" title={`Delete ${d.title}?`}
        footer={<><Button onClick={() => setConfirmDelete(false)}>Keep</Button><Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate()}>Delete</Button></>}>
        <p className="text-[13px]">It disappears from every list. The file is retained for the audit trail.</p>
      </Dialog>
    </Drawer>
  );
}

function NewFolderDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [color, setColor] = useState('violet');
  const [err, setErr] = useState<string>();
  const create = useMutation({
    mutationFn: () => tenantApi.post('/documents/folders', { name, color }),
    onSuccess: () => (toast.success(`Folder ${name} created`), qc.invalidateQueries({ queryKey: ['documents', 'folders'] }), setName(''), onClose()),
    onError: (e) => (e instanceof ApiError && e.details?.fields ? setErr(e.details.fields.name) : toast.error(e)),
  });
  return (
    <Dialog open={open} onClose={onClose} title="New folder" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={name.trim().length < 2} loading={create.isPending} onClick={() => create.mutate()}>Create</Button></>}>
      <div className="space-y-3">
        <Field label="Name" error={err}>{(f) => <Input {...f} autoFocus value={name} onChange={(e) => (setName(e.target.value), setErr(undefined))} placeholder="Supplier agreements" />}</Field>
        <fieldset>
          <legend className="mb-1 text-[13px] font-medium text-ink-2">Colour</legend>
          <div className="flex gap-2">
            {Object.keys(FOLDER_TONE).map((c) => (
              <button key={c} type="button" aria-label={c} aria-pressed={color === c} onClick={() => setColor(c)} className={cn('grid size-8 place-items-center rounded-control border', color === c ? 'border-brand bg-brand-soft' : 'border-line bg-solid')}>
                <FolderIcon className={cn('size-4', FOLDER_TONE[c])} />
              </button>
            ))}
          </div>
        </fieldset>
      </div>
    </Dialog>
  );
}
