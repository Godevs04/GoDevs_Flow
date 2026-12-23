import { useState } from 'react';
import { useDebounced, useList } from '@/api/hooks';
import { shareDocument } from '@/features/sales/share';
import { API_ORIGIN } from '@/lib/env';
import { date } from '@/lib/format';
import { errorText } from '@/session/store';
import { ListItem, StatusBadge } from '@/ui/base';
import { SearchInput } from '@/ui/inputs';
import { PagedList } from '@/ui/screen';
import { toast } from '@/ui/sheet';
import { EmptyState } from '@/ui/states';

interface Doc { id: string; title: string; entityLabel: string | null; createdAt: string; versions: { version: number; originalName: string; mime: string; sizeBytes: number }[] }
const size = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
export default function Documents() {
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const list = useList<Doc>('/documents', { q: useDebounced(q.trim()) });
  const open = async (d: Doc) => {
    const v = d.versions.at(-1);
    if (!v || busy) return;
    setBusy(d.id);
    try { await shareDocument(d.id, v.originalName, v.mime, API_ORIGIN); } catch (e) { toast(errorText(e), 'error'); } finally { setBusy(null); }
  };
  return <PagedList query={list} noun="documents" header={<SearchInput value={q} onChange={setQ} placeholder="Search documents" />} empty={<EmptyState title="No documents found" />}
    render={(d) => { const v = d.versions.at(-1); return <ListItem title={d.title} sub={d.entityLabel} meta={`${date(d.createdAt)}${v ? ` · ${size(v.sizeBytes)}` : ''}`} badge={busy === d.id ? <StatusBadge label="Opening" tone="info" /> : undefined} onPress={() => void open(d)} />; }} />;
}
