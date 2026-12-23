import { useMutation } from '@tanstack/react-query';
import { ReceiptIndianRupee } from 'lucide-react';
import { useState } from 'react';
import { tenantApi } from '../../../lib/api';
import { date, money } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import { Badge, Button, Dialog, Field, Input, MoneyInput, Select, toast } from '../../../ui';
import { newKey } from '../restaurant/payments';
import { NoShiftNotice, useNoShift } from '../sell/CashShift';

/**
 * Advances on job cards and alteration / stitching jobs. An advance is a real customer receipt on
 * account (it shows on the customer's ledger); it is adjusted against the invoice at delivery, and on
 * cancellation it is refunded or kept as the customer's credit.
 */
export interface AdvanceFields {
  advanceMinor?: number; advanceLeftMinor?: number; advanceAppliedMinor?: number; advanceRefundedMinor?: number; advanceKeptMinor?: number; cancelReason?: string;
  advances?: { number: string; amountMinor: number; method: string; reference?: string; at: string; by?: string }[];
}
export const ADVANCE_METHODS = [{ value: 'cash', label: 'Cash' }, { value: 'upi', label: 'UPI' }, { value: 'card', label: 'Card' }, { value: 'bank', label: 'Bank transfer' }] as const;
export type AdvanceMethod = (typeof ADVANCE_METHODS)[number]['value'];
export type AdvanceChoice = AdvanceMethod | 'keep';

export const advanceLeft = (x: AdvanceFields) => x.advanceLeftMinor ?? Math.max(0, (x.advanceMinor ?? 0) - (x.advanceAppliedMinor ?? 0) - (x.advanceRefundedMinor ?? 0) - (x.advanceKeptMinor ?? 0));

/** The receipts taken on a job, and what became of them. */
export function AdvanceSummary({ item }: { item: AdvanceFields }) {
  if (!item.advanceMinor) return null;
  return (
    <div className="rounded-control border border-accent/20 bg-accent-soft/40 p-3 text-[12.5px]">
      <p className="mb-1 flex items-center gap-1.5 font-semibold"><ReceiptIndianRupee className="size-4 text-accent" />Advance received {money(item.advanceMinor)}</p>
      <ul className="space-y-0.5 text-ink-2">
        {(item.advances ?? []).map((a) => <li key={a.number}>{a.number} · {money(a.amountMinor)} by {a.method.toUpperCase()}{a.reference ? ` (${a.reference})` : ''} · {date(a.at)}</li>)}
      </ul>
      <p className="mt-1 flex flex-wrap gap-1">
        {!!item.advanceAppliedMinor && <Badge tone="positive">{money(item.advanceAppliedMinor)} adjusted on the bill</Badge>}
        {!!item.advanceRefundedMinor && <Badge tone="warning">{money(item.advanceRefundedMinor)} refunded</Badge>}
        {!!item.advanceKeptMinor && <Badge tone="info">{money(item.advanceKeptMinor)} kept as customer credit</Badge>}
        {advanceLeft(item) > 0 && <Badge tone="accent">{money(advanceLeft(item))} to adjust at delivery</Badge>}
      </p>
    </div>
  );
}

/** Takes an advance on an open job: POST `{path}` with the amount and payment method (retries are safe). */
export function TakeAdvanceDialog({ path, title, onClose, onDone }: { path: string; title: string; onClose: () => void; onDone: () => void }) {
  const [amount, setAmount] = useState<number | null>(null);
  const [method, setMethod] = useState<AdvanceMethod>('cash');
  const [reference, setReference] = useState('');
  const [key] = useState(newKey);
  const noShift = useNoShift(useTenant((s) => s.branchId) ?? '');
  const take = useMutation({
    mutationFn: () => tenantApi.post(path, { amountMinor: amount, method, reference: reference || undefined }, { 'idempotency-key': key }),
    onSuccess: () => (toast.success(`Advance of ${money(amount ?? 0)} received`), onDone(), onClose()),
    onError: toast.error,
  });
  return (
    <Dialog open onClose={onClose} title={title}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!amount} loading={take.isPending} onClick={() => take.mutate()}>Receive advance</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Amount">{(p) => <MoneyInput {...p} value={amount} onChange={setAmount} />}</Field>
        <Field label="Paid by">{(p) => <Select {...p} value={method} onChange={(e) => setMethod(e.target.value as AdvanceMethod)}>{ADVANCE_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}</Select>}</Field>
        {method !== 'cash' && <Field label="Reference" optional className="col-span-2">{(p) => <Input {...p} value={reference} onChange={(e) => setReference(e.target.value)} placeholder="UPI / card / UTR reference" />}</Field>}
        <p className="col-span-2 text-[12px] text-ink-3">A receipt is posted to the customer's account now and adjusted on the invoice at delivery.</p>
      </div>
      {method === 'cash' && noShift && <NoShiftNotice>You have no cash shift open at this branch, so this cash will not be counted in a drawer.</NoShiftNotice>}
    </Dialog>
  );
}

/** Choice for advance money that is not used by a bill: refund it (by a method) or keep it as customer credit. */
export function AdvanceChoiceField({ label, amountMinor, value, onChange }: { label: string; amountMinor: number; value: AdvanceChoice; onChange: (v: AdvanceChoice) => void }) {
  const can = useCan();
  const refund = can('pos.sale.refund');
  const noShift = useNoShift(useTenant((s) => s.branchId) ?? '');
  return (
    <>
    <Field label={label} hint={refund ? undefined : 'Refunds need a manager; the money stays as customer credit'}>
      {(p) => (
        <Select {...p} value={value} onChange={(e) => onChange(e.target.value as AdvanceChoice)}>
          <option value="keep">Keep {money(amountMinor)} as customer credit</option>
          {refund && ADVANCE_METHODS.map((m) => <option key={m.value} value={m.value}>Refund {money(amountMinor)} by {m.label}</option>)}
        </Select>
      )}
    </Field>
    {value === 'cash' && noShift && <NoShiftNotice>You have no cash shift open at this branch, so cash cannot be given back. Choose another way, or</NoShiftNotice>}
    </>
  );
}

/** Cancels a job with a reason; any unused advance is refunded or kept on account. */
export function CancelJobDialog({ path, title, item, consequence, onClose, onDone }: { path: string; title: string; item: AdvanceFields; consequence?: string; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState('');
  const [advance, setAdvance] = useState<AdvanceChoice>('keep');
  const left = advanceLeft(item);
  const cancel = useMutation({
    mutationFn: () => tenantApi.post(path, { status: 'cancelled', note, advance }),
    onSuccess: () => (toast.success('Job cancelled'), onDone(), onClose()),
    onError: toast.error,
  });
  return (
    <Dialog open onClose={onClose} tone="danger" title={title}
      footer={<><Button onClick={onClose}>Keep the job</Button><Button variant="danger" disabled={note.trim().length < 3} loading={cancel.isPending} onClick={() => cancel.mutate()}>Cancel job</Button></>}>
      <div className="space-y-3">
        <Field label="Reason" hint="Recorded on the job and in the audit log">{(p) => <Input {...p} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Customer took the vehicle away, estimate declined…" />}</Field>
        {left > 0 && <AdvanceChoiceField label="Advance received" amountMinor={left} value={advance} onChange={setAdvance} />}
        {consequence && <p className="text-[12px] text-ink-3">{consequence}</p>}
      </div>
    </Dialog>
  );
}
