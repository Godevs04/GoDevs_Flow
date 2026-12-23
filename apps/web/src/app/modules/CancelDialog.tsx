import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ApiError, tenantApi } from '../../lib/api';
import { Button, Dialog, Field, Input, toast } from '../../ui';

/** Cancels a saved receipt, payment or goods receipt. The record stays, marked cancelled, and its entries are reversed. */
export function CancelDialog({ path, title, body, confirm, done, refresh, onClose }: { path: string; title: string; body: string; confirm: string; done: string; refresh: string[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string>();
  const save = useMutation({
    mutationFn: () => tenantApi.post(path, { reason: reason.trim() }),
    onSuccess: () => {
      toast.success(done);
      for (const k of refresh) void qc.invalidateQueries({ queryKey: [k] });
      onClose();
    },
    onError: (e) => (e instanceof ApiError && e.details?.fields?.reason ? setError(e.details.fields.reason) : toast.error(e)),
  });
  return (
    <Dialog open onClose={onClose} title={title} tone="danger"
      footer={<><Button onClick={onClose}>Keep it</Button><Button variant="danger" disabled={reason.trim().length < 3} loading={save.isPending} onClick={() => save.mutate()}>{confirm}</Button></>}>
      <p className="text-[13px]">{body}</p>
      <Field label="Reason" error={error} className="mt-3">{(f) => <Input {...f} data-autofocus maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Entered twice, wrong amount…" />}</Field>
    </Dialog>
  );
}
