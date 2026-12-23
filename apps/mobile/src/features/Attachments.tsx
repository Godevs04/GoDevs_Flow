import { Paperclip } from 'lucide-react-native';
import { useState } from 'react';
import { api } from '@/api/client';
import { useApi, useWrite, writeError } from '@/api/hooks';
import { shareDocument } from '@/features/sales/share';
import { API_ORIGIN } from '@/lib/env';
import { date } from '@/lib/format';
import { asUpload, BILL_PHOTO, type Photo } from '@/lib/photo';
import { errorText, useCan } from '@/session/store';
import { ListItem, Notice, Panel, StatusBadge, TextLink, Txt } from '@/ui/base';
import { PhotoSheet } from '@/ui/PhotoSheet';
import { toast } from '@/ui/sheet';
import { color, space } from '@/ui/theme';

interface Doc { id: string; title: string; createdAt: string; versions: { version: number; originalName: string; mime: string }[] }

/** Files of one record. The Documents module must be on, and the role must include it. */
export function Attachments({ entityType, entityId, title, name, ask, photosTo }: { entityType: string; entityId: string; title: string; name: string; ask: string; /** Where someone who may not add documents can still add a photo. */ photosTo?: string }) {
  const can = useCan();
  const [asking, setAsking] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);
  const view = can('documents.document.view');
  const list = useApi<{ items: Doc[] }>('/documents', { entityType, entityId, limit: 50 }, { enabled: view });
  const mayAdd = can('documents.document.create');
  const send = useWrite(async (p: Photo) => (mayAdd || !photosTo ? api.upload('POST', '/documents', await asUpload(p), { entityType, entityId }) : api.upload('POST', photosTo, await asUpload(p))), () => toast('Photo attached'));
  const add = mayAdd || !!photosTo;
  if (!view) return null;
  const open = async (d: Doc) => {
    const v = d.versions.at(-1);
    if (!v || opening) return;
    setOpening(d.id);
    try { await shareDocument(`/documents/${d.id}/link`, v.originalName, v.mime, API_ORIGIN); } catch (e) { toast(errorText(e), 'error'); } finally { setOpening(null); }
  };
  const items = list.data?.items ?? [];
  return (
    <Panel title={title} action={add ? <TextLink label={send.isPending ? 'Sending…' : ask} onPress={() => { if (!send.isPending) setAsking(true); }} /> : undefined}>
      {send.isError ? <Notice tone="danger">{writeError(send.error)}</Notice> : null}
      {items.length ? items.map((d, i) => <ListItem key={d.id} first={!i} icon={Paperclip} title={d.title} sub={date(d.createdAt)} badge={opening === d.id ? <StatusBadge label="Opening" tone="info" /> : undefined} onPress={() => void open(d)} />)
        : <Txt v="small" c={color.ink3} style={{ padding: space.lg }}>{list.isError ? 'The files did not load.' : list.isPending ? 'Loading…' : 'No files yet.'}</Txt>}
      <PhotoSheet open={asking} title={ask} name={name} max={BILL_PHOTO} onClose={() => setAsking(false)} onPhoto={(p) => send.mutate(p)} />
    </Panel>
  );
}
