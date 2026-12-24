/** Pictures and PDF for support. A message is sent first and its files after it, one by one. */
import { SUPPORT_LIMITS } from '@godevsflow/shared/support';
import { File } from 'expo-file-system';
import { Camera, FileText, X } from 'lucide-react-native';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { create } from 'zustand';
import { api, ApiError } from '@/api/client';
import { usePostOnce } from '@/api/hooks';
import { asUpload, BILL_PHOTO, type Photo } from '@/lib/photo';
import { errorText, onTenantChange } from '@/session/store';
import { Button, IconButton, Notice, TextLink, Txt } from '@/ui/base';
import { PhotoSheet } from '@/ui/PhotoSheet';
import { toast } from '@/ui/sheet';
import { color, radius, space } from '@/ui/theme';
import { useRefresh, type ConversationDetail } from './support';

export interface Picked extends Photo { type: string }
const MB = 1024 * 1024;

export function FilePicker({ files, onChange, children }: { files: Picked[]; onChange: (f: Picked[]) => void; children?: ReactNode }) {
  const [asking, setAsking] = useState(false);
  const full = files.length >= SUPPORT_LIMITS.filesPerMessage;
  const add = (f: Picked) => {
    if (new File(f.uri).size > SUPPORT_LIMITS.fileBytes) toast(`${f.name} is larger than ${SUPPORT_LIMITS.fileBytes / MB} MB`, 'error');
    else onChange([...files, f]);
  };
  const pdf = async () => {
    const r = await File.pickFileAsync({ mimeTypes: ['application/pdf'] });
    if (r.canceled) return;
    // Some Android apps hand over a number instead of a name; the server wants the ending.
    let name = r.result.name;
    try { name = decodeURIComponent(name); } catch { /* not encoded */ }
    add({ uri: r.result.uri, name: /\.pdf$/i.test(name) ? name : 'document.pdf', type: 'application/pdf' });
  };
  return (
    <View style={s.group}>
      {files.map((f) => (
        <View key={f.uri} style={s.file}><Txt v="small" numberOfLines={1} style={s.flex}>{f.name}</Txt><IconButton icon={X} label={`Remove ${f.name}`} tint={color.ink3} onPress={() => onChange(files.filter((x) => x !== f))} /></View>
      ))}
      <View style={s.row}>
        <Button kind="secondary" icon={Camera} label="Picture" hint="Adds a picture" disabled={full} onPress={() => setAsking(true)} />
        <Button kind="secondary" icon={FileText} label="PDF" hint="Adds a PDF file" disabled={full} onPress={() => void pdf()} />
        {children}
      </View>
      {full ? <Txt v="small" c={color.ink3}>{`At most ${SUPPORT_LIMITS.filesPerMessage} files with one message`}</Txt> : null}
      <PhotoSheet open={asking} title="Add a picture" name={`picture-${files.length + 1}`} max={BILL_PHOTO} onClose={() => setAsking(false)} onPhoto={(p) => add({ ...p, type: 'image/jpeg' })} />
    </View>
  );
}

/** Files whose message arrived and they did not. `messageId` is missing when only the request itself is known. */
interface Unsent { conversationId: string; messageId?: string; files: Picked[]; reason: string }
export const useUnsent = create<{ items: Unsent[] }>(() => ({ items: [] }));
onTenantChange(() => useUnsent.setState({ items: [] }));
const drop = (u: Unsent) => useUnsent.setState((x) => ({ items: x.items.filter((i) => i !== u) }));

async function sendFiles(conversationId: string, first: string | undefined, files: Picked[]) {
  const left: Picked[] = [];
  let messageId = first;
  let reason = '';
  let connected = true;
  for (const f of files) {
    if (connected) {
      try {
        messageId ??= (await api.get<ConversationDetail>(`/support/conversations/${conversationId}`)).messages[0]?.id;
        await api.upload('POST', `/support/conversations/${conversationId}/messages/${messageId}/files`, { ...await asUpload(f), type: f.type });
        continue;
      } catch (e) {
        reason = errorText(e);
        connected = !(e instanceof ApiError && e.status === 0);
      }
    }
    left.push(f);
  }
  if (left.length) useUnsent.setState((x) => ({ items: [...x.items, { conversationId, messageId, files: left, reason }] }));
}

export function UnsentFiles({ conversationId }: { conversationId: string }) {
  const refresh = useRefresh();
  const items = useUnsent((x) => x.items).filter((u) => u.conversationId === conversationId);
  const [busy, setBusy] = useState(false);
  // The server keeps the same file once, so sending again is safe also when only the reply was lost.
  const again = async (u: Unsent) => {
    if (busy) return;
    setBusy(true);
    await sendFiles(conversationId, u.messageId, u.files);
    drop(u);
    setBusy(false);
    void refresh();
  };
  return items.map((u, i) => (
    <Notice key={i} tone="warning" action={<View style={s.links}><TextLink label={busy ? 'Sending…' : 'Send again'} onPress={() => void again(u)} /><TextLink label="Leave out" onPress={() => { if (!busy) drop(u); }} /></View>}>
      {`Your message was sent, but not ${u.files.map((f) => f.name).join(', ')}. ${u.reason}`}
    </Notice>
  ));
}

/** Sends a message once (see usePostOnce), then its files. `target` names the conversation and message they belong to. */
export function useSend<O>(path: string, target: (out: O) => { conversationId: string; messageId?: string }, onDone: (out: O) => void) {
  const refresh = useRefresh();
  const post = usePostOnce<O>(path);
  const [uploading, setUploading] = useState(false);
  const send = async (body: object, files: Picked[]) => {
    const out = await post.mutateAsync(body).catch(() => null);
    if (!out) return;
    if (files.length) {
      setUploading(true);
      const t = target(out);
      await sendFiles(t.conversationId, t.messageId, files);
      setUploading(false);
      void refresh();
    }
    onDone(out);
  };
  return { send, error: post.error, busy: post.isPending || uploading };
}

const s = StyleSheet.create({
  group: { gap: space.sm }, flex: { flex: 1 }, row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }, links: { flexDirection: 'row', gap: space.xl },
  file: { flexDirection: 'row', alignItems: 'center', paddingLeft: space.md, borderRadius: radius.md, backgroundColor: color.sunken },
});
