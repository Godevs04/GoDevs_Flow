import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { postOnceError, usePostOnce } from '@/api/hooks';
import { ApiError } from '@/api/client';
import type { OldBill } from '@/api/types';
import { SupplierSheet } from '@/features/receiving/SupplierSheet';
import { CashQuestion, cashQuestion } from '@/features/sales/cash';
import { CustomerSheet } from '@/features/sales/CustomerSheet';
import { useShiftAt } from '@/features/sales/shift';
import { date, isoDay, money, toMinor } from '@/lib/format';
import { useSession } from '@/session/store';
import { Button, Field, ListItem, Notice, Panel, StatusBadge, Txt } from '@/ui/base';
import { DatePicker, FilterChips, TextInput } from '@/ui/inputs';
import { BottomSheet, toast } from '@/ui/sheet';
import { color, space } from '@/ui/theme';

/** Old bills stand apart from our own and are settled by payments like them. */
export function OldBills({ rows = [], onPay }: { rows?: OldBill[]; onPay?: (b: OldBill) => void }) {
  if (!rows.length) return null;
  const today = isoDay();
  return (
    <Panel title="From before your start">
      {rows.map((b, i) => {
        const open = b.balanceMinor > 0;
        const late = open && b.kind === 'bill' && !!b.dueDate && b.dueDate.slice(0, 10) < today;
        const badge = b.kind === 'advance' ? <StatusBadge label={open ? 'Advance' : 'Used up'} tone={open ? 'info' : 'neutral'} /> : !open ? <StatusBadge label="Paid" tone="positive" /> : late ? <StatusBadge label="Overdue" tone="danger" /> : undefined;
        return (
          <ListItem key={b.id} first={!i} title={b.number} sub={`${date(b.date)}${b.dueDate ? ` · due ${date(b.dueDate)}` : ''}`} value={money(open ? b.balanceMinor : b.amountMinor)} badge={badge}
            {...(onPay && open && b.kind === 'bill' ? { chevron: true, onPress: () => onPay(b), label: `Record a payment for old bill ${b.number}, ${money(b.balanceMinor)} open` } : {})} />
        );
      })}
      <Txt v="small" c={color.ink3} style={s.note}>A return or a discount on one of these bills changes its GST. Enter it in your old program, not here.</Txt>
    </Panel>
  );
}

/** One unpaid old bill or advance by hand. Lists from a file are brought on the website. */
export function OldBillSheet({ who, startDate, onClose }: { who: 'customer' | 'supplier'; startDate: string; onClose: () => void }) {
  const customer = who === 'customer';
  const [party, setParty] = useState<{ id: string; name: string } | null>(null);
  const [kind, setKind] = useState<'bill' | 'advance'>('bill');
  const [f, setF] = useState({ amount: '', number: '', date: '', dueDate: '' });
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const minor = toMinor(f.amount);
  const eve = new Date(Date.parse(`${startDate}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  const save = usePostOnce('/opening/bills', () => { toast(kind === 'bill' ? 'Old bill saved' : 'Advance saved'); onClose(); });
  const fields = (save.error instanceof ApiError && (save.error.details as { fields?: Record<string, string> } | undefined)?.fields) || {};
  const shown = ['amountMinor', 'number', 'date', 'dueDate'].some((k) => fields[k]);
  const pick = (p: { id: string; name: string } | null) => { if (p) setParty({ id: p.id, name: p.name }); };
  // The list to choose from comes first: two sheets cannot be open together on an iPhone.
  if (!party) return customer ? <CustomerSheet named open onClose={onClose} onPick={pick} /> : <SupplierSheet open onClose={onClose} onPick={pick} />;
  const body = { party: who, partyId: party.id, kind, amountMinor: minor, number: f.number.trim() || undefined, date: f.date || undefined, ...(kind === 'bill' ? { dueDate: f.dueDate || undefined } : {}) };
  return (
    <BottomSheet open title={`${party.name}: from before`} onClose={onClose} footer={<Button label={minor ? `Save ${money(minor)}` : 'Save'} disabled={!minor} loading={save.isPending} onPress={() => save.mutate(body)} />}>
      {save.isError && !shown ? <Notice tone="danger">{postOnceError(save.error)}</Notice> : null}
      <FilterChips label="Kind" value={kind} onChange={setKind} options={customer ? [{ value: 'bill', label: 'They owe you' }, { value: 'advance', label: 'They paid in advance' }] : [{ value: 'bill', label: 'You owe them' }, { value: 'advance', label: 'You paid in advance' }]} />
      <TextInput label="Amount still open" prefix="₹" keyboardType="decimal-pad" value={f.amount} onChangeText={set('amount')} error={fields.amountMinor ?? (f.amount && minor === null ? 'Enter an amount such as 500 or 499.50' : undefined)} />
      <TextInput label="Old number (optional)" value={f.number} onChangeText={set('number')} maxLength={60} error={fields.number} hint={kind === 'bill' ? 'Leave empty for one balance without bills' : undefined} />
      <DatePicker label={kind === 'bill' ? 'Bill date (optional)' : 'Paid on (optional)'} value={f.date} onChange={set('date')} max={eve} error={fields.date} />
      {kind === 'bill' ? <DatePicker label="Due date (optional)" value={f.dueDate} onChange={set('dueDate')} error={fields.dueDate} /> : null}
    </BottomSheet>
  );
}

interface OpenBill { id: string; number: string; date: string; balanceMinor: number }
type Method = 'cash' | 'upi' | 'card' | 'bank';
/** Pays a supplier. The server settles the oldest bill first; the list shows what that will be. */
export function PaySupplierSheet({ id, name, balance, bills, onClose }: { id: string; name: string; balance: number; bills: OpenBill[]; onClose: () => void }) {
  const branchId = useSession((s) => s.branchId);
  const [amount, setAmount] = useState(balance > 0 ? String(balance / 100) : '');
  const [method, setMethod] = useState<Method>('bank');
  const [from, setFrom] = useState<'drawer' | 'elsewhere'>('drawer');
  const [reference, setReference] = useState('');
  const drawer = useShiftAt(branchId) === 'open' && method === 'cash';
  const minor = toMinor(amount);
  let left = minor ?? 0;
  const settles = [...bills].sort((a, b) => Date.parse(a.date) - Date.parse(b.date)).map((b) => { const take = Math.min(left, b.balanceMinor); left -= take; return { ...b, take }; }).filter((b) => b.take > 0);
  const body = { amountMinor: minor, method, reference: reference.trim() || undefined, branchId: branchId ?? undefined, ...(drawer ? { fromDrawer: from === 'drawer' } : {}) };
  const save = usePostOnce<{ number: string; fromDrawer?: boolean }>(`/suppliers/${id}/payments`, (p) => { toast(`${p.number} saved${p.fromDrawer ? '. The cash left your drawer.' : ''}`); onClose(); });
  return (
    <BottomSheet open title={`Pay ${name}`} onClose={onClose} footer={<Button label={minor ? `Record ${money(minor)}` : 'Record payment'} disabled={!minor} loading={save.isPending} onPress={() => save.mutate(body)} />}>
      {save.isError && !cashQuestion(save.error) ? <Notice tone="danger">{postOnceError(save.error)}</Notice> : null}
      <CashQuestion error={save.error} onAnswer={(a) => save.mutate({ ...body, ...a })} onDrop={onClose} />
      <TextInput label="Amount" prefix="₹" keyboardType="decimal-pad" value={amount} onChangeText={setAmount} error={amount && minor === null ? 'Enter an amount such as 500 or 499.50' : undefined} hint={minor && left > 0 ? `${money(left)} more than the open bills. It is kept as an advance.` : undefined} />
      <FilterChips label="Paid by" value={method} onChange={setMethod} options={[{ value: 'bank', label: 'Bank' }, { value: 'upi', label: 'UPI' }, { value: 'cash', label: 'Cash' }, { value: 'card', label: 'Card' }]} />
      {drawer ? <FilterChips label="Cash taken from" value={from} onChange={setFrom} options={[{ value: 'drawer', label: 'My open drawer' }, { value: 'elsewhere', label: 'Somewhere else' }]} /> : null}
      <TextInput label="Reference (optional)" value={reference} onChangeText={setReference} maxLength={80} />
      {settles.length ? <Panel title="Settles, oldest first"><View style={s.pad}>{settles.map((b) => <Field key={b.id} label={b.number} value={b.take < b.balanceMinor ? `${money(b.take)} of ${money(b.balanceMinor)}` : money(b.take)} />)}</View></Panel> : null}
    </BottomSheet>
  );
}
const s = StyleSheet.create({ pad: { paddingVertical: space.sm }, note: { padding: space.lg } });
