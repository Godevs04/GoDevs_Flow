import { useState } from 'react';
import { api, ApiError } from '@/api/client';
import { postOnceError, usePostOnce, useWrite, writeError } from '@/api/hooks';
import { money, toMinor } from '@/lib/format';
import { Button, Notice } from '@/ui/base';
import { TextInput } from '@/ui/inputs';
import { BottomSheet, toast } from '@/ui/sheet';
import { CashQuestion, cashQuestion } from './cash';
import { result, type Shift } from './shift';

const AMOUNT = 'Enter an amount such as 500 or 499.50';

export function CashSheet({ shift, kind, onClose }: { shift: Shift; kind: 'in' | 'out'; onClose: () => void }) {
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const minor = toMinor(amount);
  const body = { kind, amountMinor: minor, reason: reason.trim() };
  const save = usePostOnce<Shift>(`/registers/${shift.id}/cash`, () => { toast(kind === 'in' ? 'Cash added to the drawer' : 'Cash taken out recorded'); onClose(); });
  return (
    <BottomSheet open title={kind === 'in' ? 'Put cash in' : 'Take cash out'} onClose={onClose}
      footer={<Button label="Record" disabled={!minor || reason.trim().length < 3} loading={save.isPending} onPress={() => save.mutate(body)} />}>
      <CashQuestion error={save.error} onAnswer={(a) => save.mutate({ ...body, ...a })} onDrop={onClose} />
      {save.isError && !cashQuestion(save.error) ? <Notice tone="danger">{postOnceError(save.error)}</Notice> : null}
      <Notice>{kind === 'in' ? 'For change brought from the bank or safe. Bills, dues, advances and deposits are added by themselves.' : 'For cash moved to the bank or safe. Record business spending under Expenses, and supplier payments on the website: those take the cash out by themselves.'}</Notice>
      <TextInput label="Amount" prefix="₹" keyboardType="decimal-pad" value={amount} onChangeText={setAmount} error={amount && minor === null ? AMOUNT : undefined} />
      <TextInput label="Reason" value={reason} onChangeText={setReason} maxLength={120} />
    </BottomSheet>
  );
}

export function CloseSheet({ shift, expected, onClose, onClosed }: { shift: Shift; expected: number; onClose: () => void; onClosed: (s: Shift) => void }) {
  const [counted, setCounted] = useState('');
  const [note, setNote] = useState('');
  const minor = toMinor(counted);
  const diff = minor === null ? null : minor - expected;
  const save = useWrite(() => api.post<Shift>(`/registers/${shift.id}/close`, { countedCashMinor: minor, note: note.trim() || undefined }), (s) => { toast(`${s.register} closed. ${result(s.differenceMinor ?? 0).label}`); onClosed(s); });
  // The drawer may have changed since this was opened: the server then says so and asks for the reason.
  const e = save.error;
  return (
    <BottomSheet open title={`Close ${shift.register}`} onClose={onClose}
      footer={<Button label="Close shift" disabled={minor === null || (!!diff && note.trim().length < 3)} loading={save.isPending} onPress={() => save.mutate(undefined)} />}>
      {e ? <Notice tone="danger">{e instanceof ApiError && e.code === 'VALIDATION_FAILED' ? e.message : writeError(e)}</Notice> : null}
      <TextInput label="Cash counted" prefix="₹" keyboardType="decimal-pad" value={counted} onChangeText={setCounted} hint="Count every note and coin in the drawer." error={counted && minor === null ? AMOUNT : undefined} />
      {diff !== null ? <Notice tone={diff === 0 ? 'positive' : 'warning'}>{`Expected ${money(expected)}. ${result(diff).label}.`}</Notice> : null}
      <TextInput label={diff ? 'Reason for the difference' : 'Note (optional)'} value={note} onChangeText={setNote} maxLength={300} />
    </BottomSheet>
  );
}

export function CorrectSheet({ shift, onClose }: { shift: Shift; onClose: () => void }) {
  const [counted, setCounted] = useState('');
  const [reason, setReason] = useState('');
  const minor = toMinor(counted);
  const save = useWrite(() => api.post<Shift>(`/registers/${shift.id}/corrections`, { countedCashMinor: minor, reason: reason.trim() }), () => { toast('Recount recorded'); onClose(); });
  return (
    <BottomSheet open title="Correct the count" onClose={onClose}
      footer={<Button label="Record recount" disabled={minor === null || reason.trim().length < 3} loading={save.isPending} onPress={() => save.mutate(undefined)} />}>
      {save.isError ? <Notice tone="danger">{writeError(save.error)}</Notice> : null}
      <Notice>{`The count made at closing, ${money(shift.countedCashMinor)}, stays on record. Your recount and reason are added to it.`}</Notice>
      <TextInput label="Cash after recount" prefix="₹" keyboardType="decimal-pad" value={counted} onChangeText={setCounted} error={counted && minor === null ? AMOUNT : undefined} />
      <TextInput label="Reason" value={reason} onChangeText={setReason} maxLength={300} />
    </BottomSheet>
  );
}
