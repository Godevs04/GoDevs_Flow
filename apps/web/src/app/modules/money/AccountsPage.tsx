import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { ArrowLeft, BookOpen, Landmark, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ApiError, tenantApi } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { date } from '../../../lib/format';
import { useCan } from '../../../lib/session';
import { Badge, Button, Dialog, EmptyState, ErrorState, Field, Input, PageHeader, Panel, SearchInput, Select, StatTile, Table, TableSkeleton, Td, Th, Tr, toast } from '../../../ui';
import { Amt, ExportBar, PeriodPicker, SOURCE_LABEL, TYPE_LABEL, TYPE_TONE, downloadCsv, periodRange, rupees, sumMinor, type Account, type PeriodKey } from './shared';

const ORDER: Account['type'][] = ['asset', 'liability', 'equity', 'income', 'expense'];

export function AccountsPage() {
  const can = useCan();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [creating, setCreating] = useState(false);
  const list = useQuery({ queryKey: ['accounts'], queryFn: () => tenantApi.get<{ items: Account[] }>('/accounts') });
  const items = useMemo(() => list.data?.items ?? [], [list.data]);
  const groups = useMemo(() => {
    const s = q.trim().toLowerCase();
    const f = s ? items.filter((a) => a.name.toLowerCase().includes(s) || a.code.includes(s)) : items;
    return ORDER.map((t) => ({ type: t, rows: f.filter((a) => a.type === t) })).filter((g) => g.rows.length);
  }, [items, q]);
  const total = (t: Account['type']) => sumMinor(items.filter((a) => a.type === t).map((a) => a.balanceMinor));
  const profit = total('income') - total('expense');

  return (
    <>
      <PageHeader title="Chart of accounts" description="Every rupee lands in one of these accounts. Balances are live from posted journals."
        actions={<>{can('accounting.opening.manage') && <Button onClick={() => navigate('/app/settings/moving-in')}>Opening balances</Button>}{can('accounting.account.manage') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>New account</Button>}</>} />
      {list.isLoading ? <Panel><TableSkeleton cols={4} /></Panel> : list.isError ? <Panel><ErrorState error={list.error} onRetry={() => list.refetch()} /></Panel> : (
        <>
          <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatTile label="Assets" value={<Amt v={total('asset')} />} tone="accent" icon={<Landmark className="size-4" />} sub="What the business owns" />
            <StatTile label="Liabilities" value={<Amt v={total('liability')} />} tone="warning" sub="What it owes" />
            <StatTile label="Equity" value={<Amt v={total('equity')} />} tone="brand" sub="Owner's capital" />
            <StatTile label="Profit to date" value={<Amt v={profit} />} tone={profit >= 0 ? 'accent' : 'danger'} sub="Income less expenses, all time" />
          </div>
          <Panel flush>
            <div className="flex items-center gap-2 border-b border-line px-4 py-3">
              <SearchInput value={q} onChange={setQ} placeholder="Account name or code" />
              <span className="ml-auto text-[12.5px] text-ink-3">{items.length} accounts</span>
            </div>
            {!groups.length ? <EmptyState icon={<BookOpen className="size-6" />} title={`No account matches “${q}”`} /> : (
              <Table>
                <thead><tr><Th className="w-24">Code</Th><Th>Account</Th><Th align="right">Debits</Th><Th align="right">Credits</Th><Th align="right">Balance</Th></tr></thead>
                <tbody>
                  {groups.map((g) => (
                    <GroupRows key={g.type} type={g.type} rows={g.rows} onOpen={(id) => navigate(`/app/accounts/${id}`)} />
                  ))}
                </tbody>
              </Table>
            )}
          </Panel>
        </>
      )}
      <NewAccountDialog open={creating} onClose={() => setCreating(false)} />
    </>
  );
}

function GroupRows({ type, rows, onOpen }: { type: Account['type']; rows: Account[]; onOpen: (id: string) => void }) {
  return (
    <>
      <tr>
        <td colSpan={5} className="border-b border-line bg-sunken/50 px-4 pt-4 pb-1.5">
          <span className="flex items-center gap-2 text-2xs font-semibold tracking-[0.06em] text-ink-3 uppercase">
            <Badge tone={TYPE_TONE[type]}>{TYPE_LABEL[type]}</Badge>
            <span className="ml-auto normal-case tracking-normal"><Amt v={sumMinor(rows.map((r) => r.balanceMinor))} strong /></span>
          </span>
        </td>
      </tr>
      {rows.map((a, i) => {
        const child = a.code.length > 0 && !a.code.endsWith('00');
        return (
          <motion.tr key={a.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: Math.min(i, 20) * 0.01 }} tabIndex={0}
            onClick={() => onOpen(a.id)} onKeyDown={(e) => e.key === 'Enter' && onOpen(a.id)}
            className="cursor-pointer transition-colors hover:bg-brand-soft/40 focus-visible:bg-brand-soft focus-visible:outline-none">
            <Td className="font-mono whitespace-nowrap text-[12.5px] text-ink-2">{a.code}</Td>
            <Td><span className={cn(child && 'pl-4')}>{a.name}</span>{a.system && <span className="ml-2 text-2xs text-ink-3">system</span>}</Td>
            <Td align="right"><Amt v={a.debitMinor} muted blankZero /></Td>
            <Td align="right"><Amt v={a.creditMinor} muted blankZero /></Td>
            <Td align="right"><Amt v={a.balanceMinor} strong={Boolean(a.balanceMinor)} muted={!a.balanceMinor} /></Td>
          </motion.tr>
        );
      })}
    </>
  );
}

function NewAccountDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [d, setD] = useState({ code: '', name: '', type: 'expense' as Account['type'] });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: () => tenantApi.post<Account>('/accounts', d),
    onSuccess: (a) => { toast.success(`${a.code} ${a.name} added`); void qc.invalidateQueries({ queryKey: ['accounts'] }); setD({ code: '', name: '', type: 'expense' }); onClose(); },
    onError: (e) => (e instanceof ApiError && e.details?.fields ? setErrors(e.details.fields) : toast.error(e)),
  });
  return (
    <Dialog open={open} onClose={onClose} title="New account"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Add account</Button></>}>
      <form className="grid grid-cols-[120px_1fr] gap-3" onSubmit={(e) => (e.preventDefault(), save.mutate())}>
        <Field label="Code" error={errors.code} hint="4–6 digits">{(f) => <Input {...f} data-autofocus className="font-mono" inputMode="numeric" value={d.code} onChange={(e) => setD({ ...d, code: e.target.value })} />}</Field>
        <Field label="Name" error={errors.name}>{(f) => <Input {...f} value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder="e.g. Electricity" />}</Field>
        <Field label="Type" className="col-span-2">{(f) => (
          <Select {...f} value={d.type} onChange={(e) => setD({ ...d, type: e.target.value as Account['type'] })}>
            {ORDER.map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
          </Select>
        )}</Field>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

// ---------------------------------------------------------------- ledger

interface LedgerRow { id: string; date: string; number: string; memo?: string; source?: { kind?: string; number?: string }; kind: string; debit: number; credit: number; balance: number }

export function AccountLedgerPage() {
  const { id } = useParams();
  const can = useCan();
  const [period, setPeriod] = useState<{ key: PeriodKey; from: string; to: string }>({ key: 'this_month', ...periodRange('this_month') });
  const read = (limit?: number) => tenantApi.get<{ account: Account; openingMinor: number; closingMinor: number; totalLines: number; lines: LedgerRow[] }>(`/accounts/${id}/ledger`, { from: period.from, to: period.to, limit });
  const ledger = useQuery({
    queryKey: ['ledger', id, period.from, period.to],
    queryFn: () => read(),
    placeholderData: (p) => p,
  });
  const a = ledger.data?.account;
  const dr = sumMinor(ledger.data?.lines.map((l) => l.debit) ?? []);
  const cr = sumMinor(ledger.data?.lines.map((l) => l.credit) ?? []);
  // The screen lists the first entries only. A file has all of them, or is not made.
  const file = useMutation({
    mutationFn: async () => {
      const d = ledger.data!.totalLines > ledger.data!.lines.length ? await read(50_000) : ledger.data!;
      if (d.totalLines > d.lines.length) throw new Error(`This period has ${d.totalLines.toLocaleString('en-IN')} entries, too many for one file. Choose a shorter period.`);
      return d;
    },
    onSuccess: (d) => save(d),
    onError: toast.error,
  });
  const csv = () => { if (ledger.data) file.mutate(); };
  const save = (d: NonNullable<typeof ledger.data>) => downloadCsv(`ledger-${a?.code}-${period.from}-${period.to}.csv`, [
    ['Date', 'Entry', 'Source', 'Memo', 'Debit', 'Credit', 'Balance'],
    ['', '', '', 'Opening balance', '', '', rupees(d.openingMinor)],
    ...d.lines.map((l) => [date(l.date), l.number, SOURCE_LABEL[l.source?.kind ?? ''] ?? l.source?.kind ?? '', l.memo ?? '', l.debit ? rupees(l.debit) : '', l.credit ? rupees(l.credit) : '', rupees(l.balance)]),
  ]);
  return (
    <>
      <Link to="/app/accounts" className="no-print mb-2 inline-flex items-center gap-1 text-[13px] text-ink-3 hover:text-brand"><ArrowLeft className="size-3.5" /> Chart of accounts</Link>
      <PageHeader title={a ? `${a.code} · ${a.name}` : 'Account ledger'} description={a ? `${TYPE_LABEL[a.type]} ledger with running balance` : undefined}
        actions={<ExportBar canExport={can('accounting.report.export')} onCsv={csv} />} />
      <Panel flush>
        <div className="no-print flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
          <PeriodPicker value={period} onChange={setPeriod} />
        </div>
        {ledger.isLoading ? <TableSkeleton cols={6} /> : ledger.isError ? <ErrorState error={ledger.error} onRetry={() => ledger.refetch()} /> : (
          <Table>
            <thead><tr><Th>Date</Th><Th>Entry</Th><Th>Particulars</Th><Th align="right">Debit</Th><Th align="right">Credit</Th><Th align="right">Balance</Th></tr></thead>
            <tbody>
              <tr className="bg-sunken/40"><td colSpan={5} className="h-10 border-b border-line px-4 font-medium text-ink-2">Opening balance · {date(period.from)}</td><td className="border-b border-line px-4 text-right"><Amt v={ledger.data!.openingMinor} strong /></td></tr>
              {!ledger.data!.lines.length && <tr><td colSpan={6}><EmptyState title="No entries in this period" body="Try a wider date range." /></td></tr>}
              {ledger.data!.lines.map((l, i) => (
                <Tr key={`${l.id}-${i}`}>
                  <Td className="whitespace-nowrap text-ink-2">{date(l.date)}</Td>
                  <Td className="font-mono whitespace-nowrap text-[12.5px] whitespace-nowrap">{l.number}</Td>
                  <Td><span className="mr-2"><Badge tone={l.kind === 'manual' ? 'brand' : l.kind === 'reversal' ? 'warning' : 'neutral'}>{SOURCE_LABEL[l.source?.kind ?? 'manual'] ?? l.source?.kind}</Badge></span><span className="text-ink-2">{l.memo}</span></Td>
                  <Td align="right"><Amt v={l.debit} blankZero /></Td>
                  <Td align="right"><Amt v={l.credit} blankZero /></Td>
                  <Td align="right"><Amt v={l.balance} /></Td>
                </Tr>
              ))}
              {ledger.data!.totalLines > ledger.data!.lines.length && <tr><td colSpan={6} className="border-b border-line bg-warning-soft px-4 py-2 text-[13px] text-warning">Only the first {ledger.data!.lines.length.toLocaleString('en-IN')} of {ledger.data!.totalLines.toLocaleString('en-IN')} entries are listed, and the totals below cover those. The closing balance covers all of them. Choose a shorter period to see every entry.</td></tr>}
              <tr><td colSpan={3} className="h-10 border-b border-line px-4 font-semibold">{ledger.data!.totalLines > ledger.data!.lines.length ? 'Total of entries listed' : 'Period total'}</td><td className="border-b border-line px-4 text-right"><Amt v={dr} strong /></td><td className="border-b border-line px-4 text-right"><Amt v={cr} strong /></td><td className="border-b border-line" /></tr>
              <tr className="bg-brand-soft/40"><td colSpan={5} className="h-11 border-b-4 border-double border-ink/30 px-4 font-semibold">Closing balance · {date(period.to)}</td><td className="border-b-4 border-double border-ink/30 px-4 text-right text-[15px]"><Amt v={ledger.data!.closingMinor} strong /></td></tr>
            </tbody>
          </Table>
        )}
      </Panel>
    </>
  );
}
