import { useState } from 'react';
import { api } from '@/api/client';
import { useWrite, writeError } from '@/api/hooks';
import { Notice } from '@/ui/base';
import { TextInput } from '@/ui/inputs';
import { ConfirmationDialog, toast } from '@/ui/sheet';

/** Cancels a saved receipt, payment or goods receipt. The record stays, marked cancelled, and its entries are reversed. */
export function CancelSheet({ path, title, body, confirm, done, onClose }: { path: string; title: string; body: string; confirm: string; done: string; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const save = useWrite(() => api.post(path, { reason: reason.trim() }), () => { toast(done); onClose(); });
  return (
    <ConfirmationDialog open danger title={title} body={body} confirm={confirm} loading={save.isPending} onClose={onClose} onConfirm={() => (reason.trim().length >= 3 ? save.mutate(undefined) : toast('Give a reason first', 'error'))}>
      <TextInput label="Reason" value={reason} onChangeText={setReason} maxLength={300} />
      {save.isError ? <Notice tone="danger">{writeError(save.error)}</Notice> : null}
    </ConfirmationDialog>
  );
}
