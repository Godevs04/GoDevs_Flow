import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { Ban, Plus, ReceiptIndianRupee } from 'lucide-react';
import { useState } from 'react';
import { ApiError, postOnce, tenantApi } from '../../../lib/api';
import { date, money } from '../../../lib/format';
import { useCan, useGstCredit, useTenant, useWhyNoCredit } from '../../../lib/session';
import {
  Badge, Button, Dialog, Drawer, EmptyState, ErrorState, Field, Input, MoneyInput, PageHeader, Pager, Panel, PartyPicker, SearchInput, Select, ShareBar, StatTile, Table,
  TableSkeleton, Td, Th, toast, useDebounced, type PartyLite,
} from '../../../ui';
import { DrawerChoice, useCashQuestion } from '../cash';
import { useShiftAt } from '../sell/CashShift';
import { Amt, PeriodPicker, periodRange, todayISO, type Account, type PeriodKey } from './shared';

interface Expense {
  id: string; number: string; date: string; accountId: string; account?: { code: string; name: string }; payee?: string; amountMinor: number; taxMinor: number;
  method: string; reference?: string; note?: string; status: 'posted' | 'void';
}

const METHODS = [['cash', 'Cash'], ['bank', 'Bank transfer'], ['upi', 'UPI'], ['card', 'Card'], ['other', 'Other']] as const;

export function ExpensesPage() {
  const can = useCan();
  const [q, setQ] = useState('');
  const [period, setPeriod] = useState<{ key: PeriodKey; from: string; to: string }>({ key: 'this_month', ...periodRange('this_month') });
  const [pageNo, setPageNo] = useState(1);
  const [creating, setCreating] = useState(false);
  const [voiding, setVoiding] = useState<Expense | null>(null);
  const dq = useDebounced(q);
  const list = useQuery({
    queryKey: ['expenses', dq, period.from, period.to, pageNo],
    queryFn: () => tenantApi.get<{ items: Expense[]; total: number; limit: number; totalMinor: number }>('/expenses', { q: dq, from: period.from, to: period.to, page: pageNo, limit: 50 }),
    placeholderData: (p) => p,
  });
  const byAccount = new Map<string, number>();
  for (const e of list.data?.items ?? []) if (e.status === 'posted') byAccount.set(e.account?.name ?? 'Other', (byAccount.get(e.account?.name ?? 'Other') ?? 0) + e.amountMinor);
  const parts = [...byAccount.entries()].sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value }));

  return (
    <>
      <PageHeader title="Expenses" description="Rent, power, transport, repairs — recorded once and posted to your books. GST on the bills is shown on its own."
        actions={can('accounting.expense.create') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>Record expense</Button>} />
      <div className="mb-4 grid grid-cols-1 gap-3 lg:grid-cols-[280px_1fr]">
        <StatTile label="Spent in period" tone="danger" icon={<ReceiptIndianRupee className="size-4" />} value={list.data ? money(list.data.totalMinor) : '…'} sub={list.data ? `${list.data.total} entries incl. void` : undefined} />
        <div className="glass rounded-panel p-4">
          <p className="mb-3 text-[12px] font-medium text-ink-3">Where it went{list.data && list.data.total > list.data.items.length ? ' (this page)' : ''}</p>
          <ShareBar parts={parts.slice(0, 6)} />
        </div>
      </div>
      <Panel flush>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <SearchInput value={q} onChange={(v) => (setQ(v), setPageNo(1))} placeholder="Number, payee or note" />
          <PeriodPicker value={period} onChange={(v) => (setPeriod(v), setPageNo(1))} />
        </div>
        {list.isLoading ? <TableSkeleton cols={6} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data?.items.length ? (
          <EmptyState icon={<ReceiptIndianRupee className="size-6" />} title="No expenses in this period" body="Record bills as you pay them so your profit stays accurate."
            action={can('accounting.expense.create') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>Record expense</Button>} />
        ) : (
          <Table>
            <thead><tr><Th>Date</Th><Th>Number</Th><Th>Account</Th><Th>Payee</Th><Th>Paid by</Th><Th align="right">GST</Th><Th align="right">Amount</Th><Th className="w-10" /></tr></thead>
            <tbody>
              {list.data.items.map((e, i) => (
                <motion.tr key={e.id} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 15) * 0.015 }} className={e.status === 'void' ? 'opacity-55' : ''}>
                  <Td className="whitespace-nowrap text-ink-2">{date(e.date)}</Td>
                  <Td className="font-mono whitespace-nowrap text-[12.5px]">{e.number}{e.status === 'void' && <Badge tone="danger" className="ml-1.5">void</Badge>}</Td>
                  <Td>{e.account ? <><span className="font-mono text-2xs text-ink-3">{e.account.code}</span> {e.account.name}</> : '—'}</Td>
                  <Td className="text-ink-2">{e.payee || '—'}{e.note && <span className="block max-w-[220px] truncate text-2xs text-ink-3">{e.note}</span>}</Td>
                  <Td><Badge tone="neutral" className="capitalize">{e.method}</Badge>{e.reference && <span className="ml-1 font-mono text-2xs text-ink-3">{e.reference}</span>}</Td>
                  <Td align="right"><Amt v={e.taxMinor} muted blankZero /></Td>
                  <Td align="right" className={e.status === 'void' ? 'line-through' : 'font-medium'}>{money(e.amountMinor)}</Td>
                  <Td>{e.status === 'posted' && can('accounting.expense.void') && (
                    <button aria-label={`Void ${e.number}`} title="Void" onClick={() => setVoiding(e)} className="rounded p-1 text-ink-3 hover:bg-danger-soft hover:text-danger"><Ban className="size-4" /></button>
                  )}</Td>
                </motion.tr>
              ))}
            </tbody>
          </Table>
        )}
        {list.data && <Pager page={pageNo} total={list.data.total} limit={list.data.limit} onPage={setPageNo} />}
      </Panel>
      <ExpenseDrawer open={creating} onClose={() => setCreating(false)} />
      <VoidDialog expense={voiding} onClose={() => setVoiding(null)} />
    </>
  );
}

function ExpenseDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const branchId = useTenant((s) => s.branchId);
  const accounts = useQuery({ queryKey: ['expense-categories'], queryFn: () => tenantApi.get<{ items: Pick<Account, 'id' | 'code' | 'name'>[] }>('/expenses/categories'), enabled: open });
  const expenseAccounts = accounts.data?.items ?? [];
  const blank = { date: todayISO(), accountId: '', payee: '', amountMinor: null as number | null, taxMinor: null as number | null, method: 'cash', reference: '', note: '', fromDrawer: true };
  const [d, setD] = useState(blank);
  const shift = useShiftAt(branchId);
  const inDrawer = d.method === 'cash' && shift === 'open';
  const [supplier, setSupplier] = useState<PartyLite | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (p: Partial<typeof d>) => setD((x) => ({ ...x, ...p }));
  const cash = useCashQuestion();
  const save = useMutation({
    mutationFn: (answer: object | void) => postOnce<Expense>('/expenses', {
      date: d.date, accountId: d.accountId, payee: d.payee || supplier?.name || undefined, amountMinor: d.amountMinor ?? 0, taxMinor: d.taxMinor ?? 0,
      method: d.method, reference: d.reference || undefined, note: d.note || undefined, branchId: branchId ?? undefined, fromDrawer: inDrawer ? d.fromDrawer : undefined, ...answer,
    }),
    onSuccess: (e) => {
      toast.success(`Expense ${e.number} recorded`);
      ['registers', 'register', 'expenses', 'accounts', 'journals', 'financials', 'ledger', 'money-summary'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      setD(blank); setSupplier(null); setErrors({});
      onClose();
    },
    onError: (e) => { if (cash.ask(e, (answer) => save.mutate(answer))) return; if (e instanceof ApiError && e.details?.fields) setErrors(e.details.fields); else toast.error(e); },
  });
  const gstCredit = useGstCredit();
  const why = useWhyNoCredit();
  const net = (d.amountMinor ?? 0) - (gstCredit ? d.taxMinor ?? 0 : 0);
  return (
    <>
    {cash.dialog}
    <Drawer open={open} onClose={onClose} width={520} title="Record expense" subtitle={gstCredit ? 'Enter the bill total. GST is kept separate and is not claimed as credit.' : `Enter the bill total. ${why}, so the GST in it is part of the expense.`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Record expense</Button></>}>
      <form className="grid grid-cols-2 gap-x-4 gap-y-3.5" onSubmit={(e) => (e.preventDefault(), save.mutate())}>
        <Field label="Date" error={errors.date}>{(f) => <Input {...f} type="date" max={todayISO()} value={d.date} onChange={(e) => set({ date: e.target.value })} />}</Field>
        <Field label="Expense account" error={errors.accountId}>{(f) => (
          <Select {...f} data-autofocus value={d.accountId} onChange={(e) => set({ accountId: e.target.value })}>
            <option value="">{accounts.isLoading ? 'Loading…' : 'Choose…'}</option>
            {expenseAccounts.map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
          </Select>
        )}</Field>
        <Field label="Supplier" optional className="col-span-2" hint="Pick a supplier, or just type the payee below">{(f) => <PartyPicker kind="suppliers" id={f.id} value={supplier} onChange={(p) => { setSupplier(p); if (p) set({ payee: p.name }); }} />}</Field>
        <Field label="Payee" optional className="col-span-2" error={errors.payee}>{(f) => <Input {...f} value={d.payee} onChange={(e) => set({ payee: e.target.value })} placeholder="e.g. TNEB, landlord" />}</Field>
        <Field label="Bill total (incl. GST)" error={errors.amountMinor}>{(f) => <MoneyInput {...f} value={d.amountMinor} onChange={(v) => set({ amountMinor: v })} />}</Field>
        <Field label="GST on bill" optional error={errors.taxMinor} hint={d.amountMinor ? `Expense booked: ${money(Math.max(0, net))}` : undefined}>{(f) => <MoneyInput {...f} value={d.taxMinor} onChange={(v) => set({ taxMinor: v })} />}</Field>
        <Field label="Paid by">{(f) => (
          <Select {...f} value={d.method} onChange={(e) => set({ method: e.target.value })}>
            {METHODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </Select>
        )}</Field>
        {d.method === 'cash' && <div className="col-span-2"><DrawerChoice shift={shift} value={d.fromDrawer} onChange={(fromDrawer) => set({ fromDrawer })} /></div>}
        <Field label="Reference" optional error={errors.reference}>{(f) => <Input {...f} value={d.reference} onChange={(e) => set({ reference: e.target.value })} placeholder="Bill / UTR no." />}</Field>
        <Field label="Note" optional className="col-span-2">{(f) => <Input {...f} value={d.note} onChange={(e) => set({ note: e.target.value })} />}</Field>
        <button type="submit" hidden />
      </form>
    </Drawer>
    </>
  );
}

function VoidDialog({ expense, onClose }: { expense: Expense | null; onClose: () => void }) {
  const qc = useQueryClient();
  const v = useMutation({
    mutationFn: () => tenantApi.post(`/expenses/${expense!.id}/void`),
    onSuccess: () => { toast.success(`${expense!.number} voided`); ['registers', 'register', 'expenses', 'accounts', 'journals', 'financials', 'ledger', 'money-summary'].forEach((k) => qc.invalidateQueries({ queryKey: [k] })); onClose(); },
    onError: toast.error,
  });
  return (
    <Dialog open={expense !== null} onClose={onClose} title={`Void ${expense?.number ?? ''}?`} tone="danger"
      footer={<><Button onClick={onClose}>Keep</Button><Button variant="danger" loading={v.isPending} onClick={() => v.mutate()}>Void expense</Button></>}>
      The {money(expense?.amountMinor)} posting is reversed in the ledger. The expense stays listed as void.
    </Dialog>
  );
}
