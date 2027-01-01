import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { ApiError, postOnce } from '../../../lib/api';
import { Button, Checkbox, Dialog, Field, Input, MoneyInput, type PartyLite, PartyPicker, RateInput, Select, toast } from '../../../ui';
import { useOpeningChanged } from './api';

/** One unpaid old bill or advance. Without a number it is the whole opening balance of this person. */
export function OldBillDialog({ who, startDate, party: given, onClose }: { who: 'customers' | 'suppliers'; startDate: string; party?: PartyLite; onClose: () => void }) {
  const changed = useOpeningChanged();
  const customers = who === 'customers';
  const [party, setParty] = useState<PartyLite | null>(given ?? null);
  const [kind, setKind] = useState<'bill' | 'advance'>('bill');
  const [d, setD] = useState<{ number: string; date: string; dueDate: string; amountMinor: number | null; taxMinor: number | null; taxRate: number | null; creditTaken: boolean }>({ number: '', date: '', dueDate: '', amountMinor: null, taxMinor: null, taxRate: null, creditTaken: false });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (x: Partial<typeof d>) => setD((v) => ({ ...v, ...x }));
  const eve = new Date(new Date(`${startDate}T00:00:00Z`).getTime() - 86_400_000).toISOString().slice(0, 10);
  const save = useMutation({
    mutationFn: () => postOnce('/opening/bills', {
      party: customers ? 'customer' : 'supplier', partyId: party!.id, kind, amountMinor: d.amountMinor, number: d.number || undefined, date: d.date || undefined, ...(kind === 'bill' ? { dueDate: d.dueDate || undefined } : {}),
      ...(d.taxMinor != null ? { taxMinor: d.taxMinor } : {}), ...(d.taxRate ? { taxRate: d.taxRate } : {}), ...(!customers && kind === 'bill' && d.taxMinor ? { creditTaken: d.creditTaken } : {}),
    }),
    onSuccess: () => { changed(); toast.success(kind === 'bill' ? 'Old bill saved' : 'Advance saved'); onClose(); },
    onError: (e) => (e instanceof ApiError && e.details?.fields ? setErrors(e.details.fields) : toast.error(e)),
  });
  return (
    <Dialog open onClose={onClose} wide title={given ? `Balance of ${given.name} from before` : customers ? 'What a customer owes from before' : 'What you owe a supplier from before'}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!party || !d.amountMinor} loading={save.isPending} onClick={() => { setErrors({}); save.mutate(); }}>Save</Button></>}>
      <form className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); if (party && d.amountMinor) save.mutate(); }}>
        {!given && <Field label={customers ? 'Customer' : 'Supplier'} error={errors.partyId} className="sm:col-span-2">{(f) => <PartyPicker id={f.id} invalid={f.invalid} kind={who} value={party} onChange={setParty} />}</Field>}
        <Field label="Kind">{(f) => <Select {...f} value={kind} onChange={(e) => setKind(e.target.value as 'bill' | 'advance')}><option value="bill">{customers ? 'They owe you' : 'You owe them'}</option><option value="advance">{customers ? 'They paid in advance' : 'You paid in advance'}</option></Select>}</Field>
        <Field label="Amount still open" error={errors.amountMinor}>{(f) => <MoneyInput {...f} value={d.amountMinor} onChange={(amountMinor) => set({ amountMinor })} />}</Field>
        <Field label="Old number" optional error={errors.number} hint={kind === 'bill' ? 'Leave empty for one balance without bills' : undefined}>{(f) => <Input {...f} maxLength={60} value={d.number} onChange={(e) => set({ number: e.target.value })} />}</Field>
        <Field label={kind === 'bill' ? 'Bill date' : 'Paid on'} optional error={errors.date} hint="Before your start date">{(f) => <Input {...f} type="date" max={eve} value={d.date} onChange={(e) => set({ date: e.target.value })} />}</Field>
        {kind === 'bill' && <Field label="Due date" optional error={errors.dueDate}>{(f) => <Input {...f} type="date" value={d.dueDate} onChange={(e) => set({ dueDate: e.target.value })} />}</Field>}
        <Field label={kind === 'bill' ? 'GST in this bill' : 'GST already paid on it'} optional error={errors.taxMinor} hint="For your information. It is in no GST report here">{(f) => <MoneyInput {...f} value={d.taxMinor} onChange={(taxMinor) => set({ taxMinor })} />}</Field>
        {kind === 'bill' && d.taxMinor ? <Field label="GST rate" optional error={errors.taxRate}>{(f) => <RateInput id={f.id} value={d.taxRate} onChange={(taxRate) => set({ taxRate })} />}</Field> : null}
        {!customers && kind === 'bill' && d.taxMinor ? <Checkbox className="self-center text-[13px]" label="This GST was claimed in the old program" checked={d.creditTaken} onChange={(e) => set({ creditTaken: e.target.checked })} /> : null}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
