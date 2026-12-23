import { Paperclip } from 'lucide-react-native';
import { useState } from 'react';
import { api } from '@/api/client';
import { useApi, useWrite, writeError } from '@/api/hooks';
import { shareDocument } from '@/features/sales/share';
import { API_ORIGIN } from '@/lib/env';
import { dateTime } from '@/lib/format';
import { asUpload, BILL_PHOTO, type Photo } from '@/lib/photo';
import { errorText, useCan } from '@/session/store';
import { Button, ListItem, Notice, Panel, TextLink, Txt } from '@/ui/base';
import { PhotoSheet } from '@/ui/PhotoSheet';
import { BottomSheet, ConfirmationDialog, toast } from '@/ui/sheet';
import { color, space } from '@/ui/theme';

interface BillPhoto { id: string; name: string; mime: string; addedBy?: string; at: string; canRemove: boolean }

/** Photos of the supplier's bill, on every plan. They go with the receipt and its permissions. */
export function BillPhotos({ receiptId, name }: { receiptId: string; name: string }) {
  const can = useCan();
  const path = `/purchases/${receiptId}/files`;
  const [asking, setAsking] = useState(false);
  const [open, setOpen] = useState<BillPhoto | null>(null);
  const [removing, setRemoving] = useState<BillPhoto | null>(null);
  const [opening, setOpening] = useState(false);
  const list = useApi<{ items: BillPhoto[]; limits: { perReceipt: number; maxBytes: number } }>(path);
  const send = useWrite(async (p: Photo) => api.upload('POST', path, await asUpload(p)), () => toast('Photo added'));
  const remove = useWrite((p: BillPhoto) => api.del(`${path}/${p.id}`), () => { toast('Photo removed'); setRemoving(null); });
  const items = list.data?.items ?? [];
  const most = list.data?.limits.perReceipt ?? 0;
  const add = can('purchasing.receipt.create') && !!list.data && items.length < most;
  const show = async (p: BillPhoto) => {
    if (opening) return;
    setOpening(true);
    try { await shareDocument(`${path}/${p.id}/link`, p.name, p.mime, API_ORIGIN); setOpen(null); } catch (e) { toast(errorText(e), 'error'); } finally { setOpening(false); }
  };
  return (
    <Panel title="Supplier's bill" action={add ? <TextLink label={send.isPending ? 'Sending…' : 'Add a photo'} onPress={() => { if (!send.isPending) setAsking(true); }} /> : undefined}>
      {send.isError ? <Notice tone="danger">{writeError(send.error)}</Notice> : null}
      {items.length ? items.map((p, i) => <ListItem key={p.id} first={!i} icon={Paperclip} title={p.name} sub={[p.addedBy, dateTime(p.at)].filter(Boolean).join(' · ')} chevron onPress={() => setOpen(p)} />)
        : <Txt v="small" c={color.ink3} style={{ padding: space.lg }}>{list.isError ? 'The photos did not load.' : list.isPending ? 'Loading…' : `No photo yet. Add up to ${most} photos of the bill or delivery note.`}</Txt>}
      <PhotoSheet open={asking} title="Add a photo" name={name} max={BILL_PHOTO} onClose={() => setAsking(false)} onPhoto={(p) => send.mutate(p)} />
      <BottomSheet open={!!open} title={open?.name ?? ''} onClose={() => setOpen(null)}>
        <Button label="Open or share" loading={opening} onPress={() => { if (open) void show(open); }} />
        {open?.canRemove ? <Button kind="quiet" label="Remove this photo" onPress={() => { setRemoving(open); setOpen(null); }} /> : null}
      </BottomSheet>
      <ConfirmationDialog open={!!removing} danger title="Remove this photo?" body="It is taken off this receipt. The file is kept for the audit trail." confirm="Remove" loading={remove.isPending} onClose={() => setRemoving(null)} onConfirm={() => { if (removing) remove.mutate(removing); }}>
        {remove.isError ? <Notice tone="danger">{writeError(remove.error)}</Notice> : null}
      </ConfirmationDialog>
    </Panel>
  );
}
