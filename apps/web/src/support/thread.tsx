/** A conversation with support, drawn the same for the customer and for the team. */
import clsx from 'clsx';
import { FileText, Paperclip, Send, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { SUPPORT_FILE_TYPES, SUPPORT_LIMITS } from '@godevsflow/shared/support';
import { API_ORIGIN, ApiError, getAccessToken, postOnce, refresh, type Realm } from '../lib/api';
import { dateTime } from '../lib/format';
import { Button, toast } from '../ui';

export interface SupportFile { id: string; name: string; mime: string; sizeBytes: number }
export interface SupportMessage { id: string; from: 'customer' | 'support'; name: string; body: string; at: string; files: SupportFile[] }

export const textareaClass = 'w-full rounded-control border border-line-strong bg-solid px-3 py-2 text-ink placeholder:text-ink-3 focus:border-brand focus:ring-3 focus:ring-brand/20 focus:outline-none disabled:bg-sunken';
/** Chat is looked at every few seconds, a ticket now and then. React Query stops while the page is hidden. */
export const pollEvery = (c: { channel: string; status: string } | undefined) => (!c || c.status === 'closed' || c.status === 'resolved' ? false : c.channel === 'chat' ? 5_000 : 30_000);

const base = (realm: Realm) => `${API_ORIGIN}/api/v1${realm === 'platform' ? '/platform/helpdesk' : '/support'}`;

async function call(realm: Realm, path: string, init: RequestInit = {}) {
  const go = () => {
    const token = getAccessToken(realm);
    return fetch(base(realm) + path, { ...init, credentials: 'include', headers: { 'x-gdf-client': 'web', ...init.headers, ...(token ? { authorization: `Bearer ${token}` } : {}) } });
  };
  let res = await go();
  if (res.status === 401 && (await refresh(realm))) res = await go();
  if (res.ok) return res;
  const body = (await res.json().catch(() => ({}))) as { error?: { code?: string; message?: string } };
  throw new ApiError(res.status, body.error?.code ?? 'NETWORK', body.error?.message ?? 'The file could not be sent or opened');
}

async function openFile(realm: Realm, f: SupportFile) {
  try {
    const url = URL.createObjectURL(await (await call(realm, `/files/${f.id}`)).blob());
    const a = Object.assign(document.createElement('a'), { href: url, download: f.name });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (e) {
    toast.error(e);
  }
}

/** Sends the files one after another to a message that has just been sent. Says which did not arrive; the message itself stays. */
export async function sendFiles(realm: Realm, conversationId: string, messageId: string, files: File[]) {
  for (const f of files) {
    try {
      await call(realm, `/conversations/${conversationId}/messages/${messageId}/files`, { method: 'POST', body: f, headers: { 'content-type': f.type || 'application/octet-stream', 'x-file-name': encodeURIComponent(f.name) } });
    } catch (e) {
      toast.error(`Your message was sent, but not ${f.name}: ${e instanceof Error ? e.message : 'no connection'}`);
    }
  }
}

const size = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);

export function Thread({ realm, messages, mine, className }: { realm: Realm; messages: SupportMessage[]; mine: SupportMessage['from']; className?: string }) {
  const end = useRef<HTMLDivElement>(null);
  const last = messages.at(-1)?.id;
  useEffect(() => { end.current?.scrollIntoView?.({ block: 'nearest' }); }, [last]);
  return (
    <div role="log" aria-label="Messages" aria-live="polite" className={clsx('flex flex-col gap-3', className)}>
      {messages.map((m) => (
        <article key={m.id} className={clsx('max-w-[85%] rounded-panel border px-3.5 py-2.5', m.from === mine ? 'self-end border-brand/20 bg-brand-soft' : 'self-start border-line bg-solid')}>
          <p className="text-[12px] text-ink-3"><span className="font-medium text-ink-2">{m.name}</span> · <time dateTime={m.at}>{dateTime(m.at)}</time></p>
          <p className="mt-1 text-[14px] break-words whitespace-pre-wrap">{m.body}</p>
          {m.files.length > 0 && (
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {m.files.map((f) => (
                <li key={f.id}><button type="button" onClick={() => void openFile(realm, f)} aria-label={`Download ${f.name}`} className="flex max-w-full items-center gap-1.5 rounded-control border border-line-strong bg-solid px-2 py-1 text-[12.5px] hover:bg-sunken pointer-coarse:min-h-11"><FileText className="size-3.5 shrink-0 text-ink-3" aria-hidden /><span className="truncate">{f.name}</span><span className="text-ink-3">{size(f.sizeBytes)}</span></button></li>
              ))}
            </ul>
          )}
        </article>
      ))}
      <div ref={end} />
    </div>
  );
}

/** Chooses pictures and PDF. The server looks at each file again. */
export function FilePicker({ files, onChange }: { files: File[]; onChange: (f: File[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const add = (list: FileList | null) => {
    const next = [...files];
    for (const f of list ?? []) {
      if (!(SUPPORT_FILE_TYPES as readonly string[]).includes(f.type)) toast.error(`${f.name}: choose a picture (JPEG, PNG, WebP) or a PDF`);
      else if (f.size > SUPPORT_LIMITS.fileBytes) toast.error(`${f.name} is larger than ${SUPPORT_LIMITS.fileBytes / 1024 / 1024} MB`);
      else if (next.length >= SUPPORT_LIMITS.filesPerMessage) { toast.error(`At most ${SUPPORT_LIMITS.filesPerMessage} files with one message`); break; }
      else next.push(f);
    }
    onChange(next);
    if (input.current) input.current.value = '';
  };
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      <input ref={input} type="file" multiple accept={SUPPORT_FILE_TYPES.join(',')} className="hidden" aria-label="Files to send" onChange={(e) => add(e.target.files)} />
      <Button size="sm" variant="ghost" icon={<Paperclip className="size-4" aria-hidden />} onClick={() => input.current?.click()}>Add picture or PDF</Button>
      {files.map((f, i) => (
        <span key={i} className="flex max-w-full items-center gap-1 rounded-control bg-sunken px-2 py-1 text-[12.5px]"><span className="max-w-40 truncate">{f.name}</span>
          <button type="button" aria-label={`Remove ${f.name}`} onClick={() => onChange(files.filter((_, n) => n !== i))} className="rounded p-0.5 text-ink-3 hover:text-ink"><X className="size-3.5" aria-hidden /></button>
        </span>
      ))}
    </div>
  );
}

/** The box to write in. `actions` sits beside the send button. */
export function Composer({ realm, conversationId, label, onSent, extra, actions }: { realm: Realm; conversationId: string; label: string; onSent: (reply: SupportMessage & { mail?: string }) => unknown; extra?: object; actions?: ReactNode }) {
  const [body, setBody] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const send = async () => {
    if (!body.trim() || busy) return;
    setBusy(true);
    try {
      const m = await postOnce<SupportMessage & { mail?: string }>(`${realm === 'platform' ? '/helpdesk' : '/support'}/conversations/${conversationId}/messages`, { body, ...extra }, realm);
      await sendFiles(realm, conversationId, m.id, files);
      setBody('');
      setFiles([]);
      await onSent(m);
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={(e) => (e.preventDefault(), void send())} className="flex flex-col gap-2">
      <textarea aria-label={label} placeholder={label} rows={3} maxLength={SUPPORT_LIMITS.message} value={body} onChange={(e) => setBody(e.target.value)} className={textareaClass}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void send(); } }} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <FilePicker files={files} onChange={setFiles} />
        <div className="ml-auto flex flex-wrap items-center gap-2">{actions}<Button type="submit" variant="primary" icon={<Send className="size-4" aria-hidden />} loading={busy} disabled={!body.trim()}>Send</Button></div>
      </div>
    </form>
  );
}
