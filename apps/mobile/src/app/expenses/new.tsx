import { router } from 'expo-router';
import { useState } from 'react';
import { postOnceError, useApi, usePostOnce } from '@/api/hooks';
import type { Expense } from '@/api/types';
import { CashQuestion, cashQuestion } from '@/features/sales/cash';
import { useShiftAt } from '@/features/sales/shift';
import { isoDay, money, toMinor } from '@/lib/format';
import { useCan, useGstCredit, useWhyNoCredit, useSession } from '@/session/store';
import { Button, Notice } from '@/ui/base';
import { BranchPicker } from '@/ui/BranchPicker';
import { DatePicker, FilterChips, SelectField, TextInput } from '@/ui/inputs';
import { Screen } from '@/ui/screen';
import { toast } from '@/ui/sheet';
import { PermissionDeniedState } from '@/ui/states';

type Method = 'cash' | 'upi' | 'card' | 'bank';
export default function NewExpense() {
  const can = useCan();
  const branchId = useSession((s) => s.branchId);
  const gstCredit = useGstCredit(branchId);
  const why = useWhyNoCredit(branchId);
  const accounts = useApi<{ items: { id: string; code: string; name: string }[] }>('/expenses/categories', undefined, { enabled: can('accounting.expense.create') });
  const [f, setF] = useState({ accountId: '', amount: '', tax: '', payee: '', note: '', reference: '', date: isoDay() });
  const [method, setMethod] = useState<Method>('cash');
  const [from, setFrom] = useState<'drawer' | 'elsewhere'>('drawer');
  const inDrawer = useShiftAt(branchId) === 'open' && method === 'cash';
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const amount = toMinor(f.amount);
  const tax = f.tax ? toMinor(f.tax) : 0;
  const badTax = tax === null || (!!amount && tax >= amount);
  const body = { date: f.date, accountId: f.accountId, payee: f.payee.trim() || undefined, amountMinor: amount, taxMinor: tax, method, reference: f.reference.trim() || undefined, note: f.note.trim() || undefined, branchId: branchId ?? undefined, fromDrawer: inDrawer ? from === 'drawer' : undefined };
  const save = usePostOnce<Expense>('/expenses', (e) => { toast(`Expense ${e.number} saved`); router.back(); });
  if (!can('accounting.expense.create')) return <Screen><PermissionDeniedState /></Screen>;
  const options = (accounts.data?.items ?? []).map((a) => ({ value: a.id, label: a.name, sub: a.code }));
  return (
    <Screen footer={<Button label={amount ? `Save ${money(amount)}` : 'Save expense'} disabled={!amount || !f.accountId || badTax} loading={save.isPending} onPress={() => save.mutate(body)} />}>
      {save.isError && !cashQuestion(save.error) ? <Notice tone="danger">{postOnceError(save.error)}</Notice> : null}
      <CashQuestion error={save.error} onAnswer={(a) => save.mutate({ ...body, ...a })} onDrop={() => router.back()} />
      <BranchPicker />
      <TextInput label="Amount, including GST" prefix="₹" keyboardType="decimal-pad" value={f.amount} onChangeText={set('amount')} error={f.amount && amount === null ? 'Enter an amount such as 500 or 499.50' : undefined} />
      <SelectField label="Category" value={f.accountId} options={options} onChange={set('accountId')} error={accounts.isError ? 'Categories did not load. Go back and try again.' : undefined} />
      <DatePicker label="Date" value={f.date} onChange={set('date')} max={isoDay()} />
      <FilterChips label="Paid by" value={method} onChange={setMethod} options={[{ value: 'cash', label: 'Cash' }, { value: 'upi', label: 'UPI' }, { value: 'card', label: 'Card' }, { value: 'bank', label: 'Bank' }]} />
      {inDrawer ? <FilterChips label="Cash taken from" value={from} onChange={setFrom} options={[{ value: 'drawer', label: 'My open drawer' }, { value: 'elsewhere', label: 'Somewhere else' }]} /> : null}
      <TextInput label="Paid to (optional)" value={f.payee} onChangeText={set('payee')} maxLength={120} />
      <TextInput label="GST in this amount (optional)" hint={gstCredit ? 'Kept separate. It is not claimed as credit.' : `Part of the expense. ${why}.`} prefix="₹" keyboardType="decimal-pad" value={f.tax} onChangeText={set('tax')} error={f.tax && badTax ? 'Must be less than the amount' : undefined} />
      <TextInput label="Reference (optional)" value={f.reference} onChangeText={set('reference')} maxLength={80} />
      <TextInput label="Note (optional)" value={f.note} onChangeText={set('note')} maxLength={300} multiline />
    </Screen>
  );
}
