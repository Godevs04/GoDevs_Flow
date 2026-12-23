import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import { BookOpen, ChevronRight, Plus, Trash2, Undo2 } from 'lucide-react';
import { Fragment, useMemo, useState } from 'react';
import { ApiError, tenantApi } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { date, money } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import {
  Badge, Button, Dialog, Drawer, EmptyState, ErrorState, Field, Input, MoneyInput, PageHeader, Pager, Panel, SearchInput, Select, Table, TableSkeleton, Tabs, Td, Th, toast, useDebounced,
} from '../../../ui';
import { Amt, BalancedSeal, PeriodPicker, SOURCE_LABEL, TYPE_LABEL, periodRange, sumMinor, todayISO, type Account, type Journal, type PeriodKey } from './shared';

export function JournalsPage() {
  const can = useCan();
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<'all' | 'auto' | 'manual' | 'reversal'>('all');
  const [accountId, setAccountId] = useState('');
  const [period, setPeriod] = useState<{ key: PeriodKey; from: string; to: string }>({ key: 'this_month', ...periodRange('this_month') });
  const [pageNo, setPageNo] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [reversing, setReversing] = useState<Journal | null>(null);
  const dq = useDebounced(q);
  const accounts = useQuery({ queryKey: ['accounts'], queryFn: () => tenantApi.get<{ items: Account[] }>('/accounts') });
  const list = useQuery({
    queryKey: ['journals', dq, kind, accountId, period.from, period.to, pageNo],
    queryFn: () => tenantApi.get<{ items: Journal[]; total: number; limit: number }>('/journals', { q: dq, kind: kind === 'all' ? undefined : kind, accountId, from: period.from, to: period.to, page: pageNo, limit: 50 }),
    placeholderData: (p) => p,
  });
  const reset = () => setPageNo(1);

  return (
    <>
      <PageHeader title="Journals" description="The day book. Sales, purchases, payroll and expenses post here automatically; corrections are made by reversal, never by editing."
        actions={can('accounting.journal.create') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>Manual journal</Button>} />
      <Panel flush>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <SearchInput value={q} onChange={(v) => (setQ(v), reset())} placeholder="Entry no., memo or document" />
          <Tabs value={kind} onChange={(v) => (setKind(v), reset())} items={[{ value: 'all', label: 'All' }, { value: 'auto', label: 'Automatic' }, { value: 'manual', label: 'Manual' }, { value: 'reversal', label: 'Reversals' }]} />
          <Select aria-label="Account" className="w-52" value={accountId} onChange={(e) => (setAccountId(e.target.value), reset())}>
            <option value="">All accounts</option>
            {accounts.data?.items.map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
          </Select>
          <PeriodPicker value={period} onChange={(v) => (setPeriod(v), reset())} />
        </div>
        {list.isLoading ? <TableSkeleton cols={5} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data?.items.length ? (
          <EmptyState icon={<BookOpen className="size-6" />} title="No journal entries in this view" body="Entries appear as you bill, buy, pay and run payroll. Widen the dates or clear filters."
            action={can('accounting.journal.create') && <Button icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>Post a manual journal</Button>} />
        ) : (
          <Table>
            <thead><tr><Th className="w-8" /><Th>Date</Th><Th>Entry</Th><Th>Source</Th><Th>Memo</Th><Th align="right">Amount</Th></tr></thead>
            <tbody>
              {list.data.items.map((j) => {
                const expanded = open === j.id;
                const amount = j.totalMinor ?? sumMinor(j.lines.map((l) => l.debitMinor));
                return (
                  <Fragment key={j.id}>
                    <tr tabIndex={0} onClick={() => setOpen(expanded ? null : j.id)} onKeyDown={(e) => e.key === 'Enter' && setOpen(expanded ? null : j.id)} aria-expanded={expanded}
                      className={cn('cursor-pointer transition-colors hover:bg-brand-soft/40 focus-visible:bg-brand-soft focus-visible:outline-none', expanded && 'bg-brand-soft/30')}>
                      <Td className="pr-0"><ChevronRight className={cn('size-4 text-ink-3 transition-transform', expanded && 'rotate-90')} /></Td>
                      <Td className="whitespace-nowrap text-ink-2">{date(j.date)}</Td>
                      <Td className="font-mono whitespace-nowrap text-[12.5px]">{j.number}</Td>
                      <Td>
                        <Badge tone={j.kind === 'manual' ? 'brand' : j.kind === 'reversal' ? 'warning' : 'neutral'}>{j.kind === 'reversal' ? 'Reversal' : SOURCE_LABEL[j.source?.kind ?? 'manual'] ?? j.source?.kind}</Badge>
                        {j.source?.number && <span className="ml-1.5 font-mono text-2xs text-ink-3">{j.source.number}</span>}
                        {j.reversedBy && <Badge tone="danger" className="ml-1.5">reversed</Badge>}
                      </Td>
                      <Td className="max-w-[360px] truncate text-ink-2">{j.memo}</Td>
                      <Td align="right" className="font-medium">{money(amount)}</Td>
                    </tr>
                    <AnimatePresence initial={false}>
                      {expanded && (
                        <tr>
                          <td colSpan={6} className="border-b border-line bg-sunken/40 p-0">
                            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.18 }} className="overflow-hidden">
                              <div className="px-12 py-3">
                                <table className="w-full max-w-3xl text-[13px]">
                                  <thead><tr className="text-2xs font-semibold tracking-[0.04em] text-ink-3 uppercase"><th className="py-1 text-left">Account</th><th className="py-1 text-left">Note</th><th className="py-1 text-right">Dr</th><th className="py-1 text-right">Cr</th></tr></thead>
                                  <tbody>
                                    {j.lines.map((l, i) => (
                                      <tr key={i} className="border-t border-line/60">
                                        <td className={cn('py-1.5', l.creditMinor > 0 && 'pl-6')}><span className="font-mono text-2xs text-ink-3">{l.accountCode}</span> {l.accountName}{l.partyType && <span className="ml-1 text-2xs text-ink-3">({l.partyType})</span>}</td>
                                        <td className="py-1.5 text-ink-3">{l.note}</td>
                                        <td className="py-1.5 text-right"><Amt v={l.debitMinor} blankZero /></td>
                                        <td className="py-1.5 text-right"><Amt v={l.creditMinor} blankZero /></td>
                                      </tr>
                                    ))}
                                    <tr className="border-t border-ink/20 font-semibold"><td className="py-1.5" colSpan={2}>Total</td><td className="py-1.5 text-right"><Amt v={sumMinor(j.lines.map((l) => l.debitMinor))} /></td><td className="py-1.5 text-right"><Amt v={sumMinor(j.lines.map((l) => l.creditMinor))} /></td></tr>
                                  </tbody>
                                </table>
                                {j.kind === 'manual' && !j.reversedBy && can('accounting.journal.void') && (
                                  <Button size="sm" variant="danger" className="mt-3" icon={<Undo2 className="size-3.5" />} onClick={() => setReversing(j)}>Reverse this entry</Button>
                                )}
                              </div>
                            </motion.div>
                          </td>
                        </tr>
                      )}
                    </AnimatePresence>
                  </Fragment>
                );
              })}
            </tbody>
          </Table>
        )}
        {list.data && <Pager page={pageNo} total={list.data.total} limit={list.data.limit} onPage={setPageNo} />}
      </Panel>
      <JournalEditor open={creating} onClose={() => setCreating(false)} accounts={accounts.data?.items ?? []} />
      <ReverseDialog journal={reversing} onClose={() => setReversing(null)} />
    </>
  );
}

// ---------------------------------------------------------------- manual journal

interface DraftLine { key: number; accountId: string; debitMinor: number | null; creditMinor: number | null; note: string }
const DOC_MAINTAINED = ['receivable', 'payable', 'inventory'];
let keySeq = 1;
const blankLine = (): DraftLine => ({ key: keySeq++, accountId: '', debitMinor: null, creditMinor: null, note: '' });

function JournalEditor({ open, onClose, accounts }: { open: boolean; onClose: () => void; accounts: Account[] }) {
  const qc = useQueryClient();
  const session = useTenant((s) => s.session)!;
  const all = session.branchAccess.all;
  const branches = session.branches;
  const [branchId, setBranchId] = useState(all ? '' : branches.length === 1 ? branches[0]!.id : '');
  const [d, setD] = useState({ date: todayISO(), memo: '' });
  const [lines, setLines] = useState<DraftLine[]>(() => [blankLine(), blankLine()]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const usable = useMemo(() => accounts.filter((a) => !DOC_MAINTAINED.includes(a.subtype ?? '')), [accounts]);
  const dr = sumMinor(lines.map((l) => l.debitMinor));
  const cr = sumMinor(lines.map((l) => l.creditMinor));
  const filled = lines.filter((l) => l.accountId && (l.debitMinor || l.creditMinor));
  const balanced = dr === cr && dr > 0;
  const setLine = (key: number, patch: Partial<DraftLine>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const save = useMutation({
    mutationFn: () => tenantApi.post<Journal>('/journals', {
      date: d.date, memo: d.memo, branchId: branchId || undefined,
      lines: filled.map((l) => ({ accountId: l.accountId, debitMinor: l.debitMinor ?? 0, creditMinor: l.creditMinor ?? 0, note: l.note || undefined })),
    }),
    onSuccess: (j) => {
      toast.success(`Journal ${j.number} posted`);
      void qc.invalidateQueries({ queryKey: ['journals'] });
      void qc.invalidateQueries({ queryKey: ['accounts'] });
      void qc.invalidateQueries({ queryKey: ['ledger'] });
      void qc.invalidateQueries({ queryKey: ['financials'] });
      setD({ date: todayISO(), memo: '' });
      setLines([blankLine(), blankLine()]);
      setErrors({});
      onClose();
    },
    onError: (e) => (e instanceof ApiError && e.details?.fields ? setErrors(e.details.fields) : toast.error(e)),
  });
  const invalidLine = filled.some((l) => (l.debitMinor ?? 0) > 0 && (l.creditMinor ?? 0) > 0);
  return (
    <Drawer open={open} onClose={onClose} width={760} title="Manual journal" subtitle="For opening balances, owner's capital, depreciation and corrections. Receivables, payables and stock are changed only by their documents."
      footer={<>
        <span className="mr-auto self-center"><BalancedSeal balanced={balanced} label={`Balanced · ${money(dr)}`} diff={dr - cr} /></span>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" disabled={(!all && !branchId) || !balanced || filled.length < 2 || invalidLine || d.memo.trim().length < 3} loading={save.isPending} onClick={() => save.mutate()}>Post journal</Button>
      </>}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[160px_200px_1fr]">
        <Field label="Date" error={errors.date}>{(f) => <Input {...f} type="date" max={todayISO()} value={d.date} onChange={(e) => setD({ ...d, date: e.target.value })} />}</Field>
        <Field label="Branch" error={errors.branchId}>{(f) => (
          <Select {...f} value={branchId} onChange={(e) => setBranchId(e.target.value)}>
            <option value="" disabled={!all}>{all ? 'Whole business' : 'Choose the branch…'}</option>
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </Select>
        )}</Field>
        <Field label="Narration" error={errors.memo} hint="Why this entry is needed — it is kept forever">{(f) => <Input {...f} data-autofocus value={d.memo} onChange={(e) => setD({ ...d, memo: e.target.value })} placeholder="e.g. Owner's capital introduced" />}</Field>
      </div>
      <table className="mt-5 w-full text-[13px]">
        <thead>
          <tr className="text-2xs font-semibold tracking-[0.04em] text-ink-3 uppercase">
            <th className="pb-1.5 text-left">Account</th><th className="w-36 pb-1.5 text-right">Debit</th><th className="w-36 pb-1.5 text-right">Credit</th><th className="w-8" />
          </tr>
        </thead>
        <tbody>
          <AnimatePresence initial={false}>
            {lines.map((l) => (
              <motion.tr key={l.key} initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="align-top">
                <td className="py-1 pr-2">
                  <Select aria-label="Account" value={l.accountId} onChange={(e) => setLine(l.key, { accountId: e.target.value })}>
                    <option value="">Choose account…</option>
                    {(['asset', 'liability', 'equity', 'income', 'expense'] as const).map((t) => (
                      <optgroup key={t} label={TYPE_LABEL[t]}>
                        {usable.filter((a) => a.type === t).map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
                      </optgroup>
                    ))}
                  </Select>
                  <Input aria-label="Line note" className="mt-1 h-8 text-[12.5px]" placeholder="Line note (optional)" value={l.note} onChange={(e) => setLine(l.key, { note: e.target.value })} />
                </td>
                <td className="py-1 pr-2"><MoneyInput aria-label="Debit" value={l.debitMinor} onChange={(v) => setLine(l.key, { debitMinor: v, ...(v ? { creditMinor: null } : {}) })} /></td>
                <td className="py-1 pr-1"><MoneyInput aria-label="Credit" value={l.creditMinor} onChange={(v) => setLine(l.key, { creditMinor: v, ...(v ? { debitMinor: null } : {}) })} /></td>
                <td className="py-1">
                  <button type="button" aria-label="Remove line" disabled={lines.length <= 2} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} className="mt-1.5 rounded p-1 text-ink-3 hover:bg-danger-soft hover:text-danger disabled:opacity-30">
                    <Trash2 className="size-4" />
                  </button>
                </td>
              </motion.tr>
            ))}
          </AnimatePresence>
          <tr className="border-t border-ink/20 font-semibold">
            <td className="py-2.5">
              <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => setLines((ls) => [...ls, blankLine()])} disabled={lines.length >= 100}>Add line</Button>
            </td>
            <td className="py-2.5 pr-2 text-right"><Amt v={dr} strong /></td>
            <td className="py-2.5 pr-1 text-right"><Amt v={cr} strong /></td>
            <td />
          </tr>
          {dr !== cr && (
            <tr><td colSpan={4} className="text-right text-[12.5px] text-danger">Difference {money(Math.abs(dr - cr))} — {dr > cr ? 'add credits' : 'add debits'} to balance.</td></tr>
          )}
        </tbody>
      </table>
    </Drawer>
  );
}

function ReverseDialog({ journal, onClose }: { journal: Journal | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [reason, setReason] = useState('');
  const rev = useMutation({
    mutationFn: () => tenantApi.post<Journal>(`/journals/${journal!.id}/reverse`, { reason }),
    onSuccess: (r) => {
      toast.success(`Reversed by ${r.number}`);
      ['journals', 'accounts', 'ledger', 'financials'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      setReason('');
      onClose();
    },
    onError: toast.error,
  });
  return (
    <Dialog open={journal !== null} onClose={onClose} title={`Reverse ${journal?.number ?? ''}?`} tone="danger"
      footer={<><Button onClick={onClose}>Keep</Button><Button variant="danger" disabled={reason.trim().length < 3} loading={rev.isPending} onClick={() => rev.mutate()}>Post reversal</Button></>}>
      <p className="mb-3">A new entry with debits and credits swapped is posted today. The original stays in the books for audit.</p>
      <Field label="Reason">{(f) => <Input {...f} data-autofocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Posted to the wrong account" />}</Field>
    </Dialog>
  );
}
