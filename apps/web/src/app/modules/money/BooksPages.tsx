import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, Building2, CheckCircle2, Landmark, Link2, LockKeyhole, Plus, ScanLine, Sparkles, Unlink, Upload } from 'lucide-react';
import { useMemo, useState } from 'react';
import { ApiError, tenantApi } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { date, money } from '../../../lib/format';
import { useCan } from '../../../lib/session';
import {
  Badge, Button, Dialog, Drawer, EmptyState, ErrorState, Field, Input, Meta, MoneyInput, PageHeader, Panel, PartyPicker, Select, Skeleton, StatTile, Table, TableSkeleton, Tabs, Td, Th, toast,
  type PartyLite,
} from '../../../ui';
import { Amt, todayISO, type Account } from './shared';

const invalidateBooks = (qc: ReturnType<typeof useQueryClient>) => ['bank', 'assets', 'periods', 'accounts', 'journals', 'financials', 'ledger'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
const fieldErrors = (e: unknown, set: (f: Record<string, string>) => void) => (e instanceof ApiError && e.details?.fields ? set(e.details.fields as Record<string, string>) : toast.error(e));

// ================================================================ bank reconciliation

interface BankAccountRow { id: string; code: string; name: string; bookBalanceMinor: number; unmatched: number; matched: number; ignored: number; lastStatementDate?: string }
interface StatementLine { id: string; date: string; description: string; reference?: string; amountMinor: number; status: 'unmatched' | 'matched' | 'ignored'; journalId?: string; journalNumber?: string }
interface BookItem { id: string; number: string; date: string; memo?: string; source?: { kind?: string; number?: string }; amountMinor: number }
interface Workspace {
  account: { id: string; code: string; name: string };
  statement: StatementLine[];
  uncleared: BookItem[];
  suggestions: Record<string, { id: string; number: string; date: string; memo?: string }[]>;
  summary: { bookBalanceMinor: number; unclearedDepositsMinor: number; unclearedPaymentsMinor: number; bankOnlyMinor: number; expectedBankBalanceMinor: number };
}

export function BankReconciliationPage() {
  const can = useCan();
  const qc = useQueryClient();
  const accounts = useQuery({ queryKey: ['bank', 'accounts'], queryFn: () => tenantApi.get<{ items: BankAccountRow[] }>('/bank/accounts') });
  const [picked, setPicked] = useState<string | null>(null);
  const accountId = picked ?? accounts.data?.items[0]?.id ?? null;
  const [asOf, setAsOf] = useState(todayISO());
  const [statementBalance, setStatementBalance] = useState<number | null>(null);
  const [importing, setImporting] = useState(false);
  const [booking, setBooking] = useState<StatementLine | null>(null);
  const [view, setView] = useState<'open' | 'all'>('open');
  const ws = useQuery({
    queryKey: ['bank', 'workspace', accountId, asOf],
    queryFn: () => tenantApi.get<Workspace>(`/bank/${accountId}/workspace`, { to: asOf }),
    enabled: Boolean(accountId),
    placeholderData: (p) => p,
  });
  const act = useMutation({
    mutationFn: ({ path, body }: { path: string; body?: unknown }) => tenantApi.post<{ matched?: number }>(path, body),
    onSuccess: (r, v) => {
      if (v.path.endsWith('auto-match')) toast.success(r.matched ? `${r.matched} line(s) matched` : 'No confident matches found. Match the rest by hand.');
      invalidateBooks(qc);
    },
    onError: toast.error,
  });
  const manage = can('accounting.bank.manage');
  const s = ws.data?.summary;
  const diff = s && statementBalance != null ? statementBalance - s.expectedBankBalanceMinor : null;
  const lines = (ws.data?.statement ?? []).filter((l) => view === 'all' || l.status === 'unmatched');

  if (accounts.isLoading) return <><PageHeader title="Bank reconciliation" /><Skeleton className="h-40" /></>;
  if (accounts.isError) return <><PageHeader title="Bank reconciliation" /><ErrorState error={accounts.error} onRetry={() => accounts.refetch()} /></>;
  if (!accounts.data?.items.length) {
    return (
      <>
        <PageHeader title="Bank reconciliation" />
        <EmptyState icon={<Landmark className="size-6" />} title="No bank accounts yet" body="Add an account of type Asset with the bank subtype in the chart of accounts, then import its statement here." />
      </>
    );
  }

  return (
    <>
      <PageHeader title="Bank reconciliation" description="Tick off the bank statement against the books. What is left over explains the difference."
        actions={manage && accountId && (
          <div className="flex gap-2">
            <Button icon={<Sparkles className="size-4" />} loading={act.isPending && act.variables?.path.endsWith('auto-match')} onClick={() => act.mutate({ path: `/bank/${accountId}/auto-match` })}>Auto-match</Button>
            <Button variant="primary" icon={<Upload className="size-4" />} onClick={() => setImporting(true)}>Import statement</Button>
          </div>
        )} />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div role="tablist" aria-label="Bank account" className="flex flex-wrap gap-2">
          {accounts.data.items.map((a) => (
            <button key={a.id} role="tab" aria-selected={a.id === accountId} onClick={() => setPicked(a.id)}
              className={cn('glass flex items-center gap-3 rounded-panel px-3.5 py-2 text-left transition', a.id === accountId ? 'ring-2 ring-brand/60' : 'opacity-80 hover:opacity-100')}>
              <Landmark className="size-4 text-brand" />
              <span>
                <span className="block text-[13px] font-semibold">{a.name}</span>
                <span className="block text-2xs text-ink-3">Books {money(a.bookBalanceMinor)}{a.unmatched ? ` · ${a.unmatched} to match` : a.matched ? ' · all matched' : ''}</span>
              </span>
            </button>
          ))}
        </div>
        <label className="ml-auto flex items-center gap-2 text-[13px] text-ink-3">
          Statement date
          <Input type="date" aria-label="Statement date" className="w-40" value={asOf} max={todayISO()} onChange={(e) => e.target.value && setAsOf(e.target.value)} />
        </label>
      </div>

      {ws.isLoading ? <Skeleton className="h-48" /> : ws.isError ? <ErrorState error={ws.error} onRetry={() => ws.refetch()} /> : ws.data && s && (
        <>
          <Panel className="mb-4" title="Reconciliation statement">
            <div className="grid grid-cols-1 gap-x-8 gap-y-1 text-[13.5px] md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-y-1.5">
                <dt>Balance as per books</dt><dd className="text-right"><Amt v={s.bookBalanceMinor} strong /></dd>
                <dt className="text-ink-2">Less: deposits not yet in the bank</dt><dd className="text-right"><Amt v={-s.unclearedDepositsMinor} /></dd>
                <dt className="text-ink-2">Add: payments not yet cleared</dt><dd className="text-right"><Amt v={s.unclearedPaymentsMinor} /></dd>
                <dt className="text-ink-2">Bank items not in the books</dt><dd className="text-right"><Amt v={s.bankOnlyMinor} /></dd>
                <dt className="border-t border-line pt-1.5 font-semibold">Expected bank balance</dt><dd className="border-t border-line pt-1.5 text-right"><Amt v={s.expectedBankBalanceMinor} strong /></dd>
              </dl>
              <div className="flex flex-col justify-center gap-3 rounded-control bg-sunken/60 p-4">
                <Field label="Closing balance on the bank statement" hint="Type it from the statement to see the difference.">
                  {(f) => <MoneyInput {...f} value={statementBalance} onChange={setStatementBalance} />}
                </Field>
                <AnimatePresence mode="wait">
                  {diff != null && (
                    <motion.div key={diff === 0 ? 'ok' : 'off'} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                      className={cn('flex items-center gap-2 rounded-full px-3 py-1.5 text-[13px] font-semibold', diff === 0 ? 'bg-positive-soft text-positive' : 'bg-warning-soft text-warning')}>
                      {diff === 0 ? <><CheckCircle2 className="size-4" /> Reconciled. Books and bank agree.</> : <>Difference of {money(Math.abs(diff))}: {diff > 0 ? 'the bank shows more' : 'the bank shows less'} than expected</>}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </Panel>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
            <Panel flush title="Bank statement" actions={<Tabs value={view} onChange={setView} items={[{ value: 'open', label: 'To match' }, { value: 'all', label: 'All lines' }]} />}>
              {!ws.data.statement.length ? (
                <EmptyState icon={<ScanLine className="size-6" />} title="No statement imported" body="Download the statement from net banking as CSV and paste it in. Re-importing the same lines is safe; duplicates are skipped."
                  action={manage && <Button variant="primary" icon={<Upload className="size-4" />} onClick={() => setImporting(true)}>Import statement</Button>} />
              ) : !lines.length ? (
                <EmptyState icon={<CheckCircle2 className="size-6" />} title="Every line is matched" body="Nothing on the statement is waiting. Switch to All lines to review the matches." />
              ) : (
                <Table>
                  <thead><tr><Th>Date</Th><Th>Narration</Th><Th align="right">Amount</Th><Th>Match</Th></tr></thead>
                  <tbody>
                    {lines.map((l) => (
                      <StatementRow key={l.id} line={l} suggestions={ws.data!.suggestions[l.id]} uncleared={ws.data!.uncleared} manage={manage} busy={act.isPending}
                        onMatch={(journalId) => act.mutate({ path: `/bank/lines/${l.id}/match`, body: { journalId } })}
                        onUnmatch={() => act.mutate({ path: `/bank/lines/${l.id}/unmatch` })}
                        onIgnore={() => act.mutate({ path: `/bank/lines/${l.id}/ignore`, body: { reason: 'Not a business transaction' } })}
                        onBook={() => setBooking(l)} />
                    ))}
                  </tbody>
                </Table>
              )}
            </Panel>
            <Panel flush title="In the books, not yet in the bank">
              {!ws.data.uncleared.length ? (
                <EmptyState icon={<CheckCircle2 className="size-6" />} title="Nothing outstanding" body="Every book entry up to this date has a matching statement line." />
              ) : (
                <Table>
                  <thead><tr><Th>Date</Th><Th>Entry</Th><Th align="right">Amount</Th></tr></thead>
                  <tbody>
                    {ws.data.uncleared.map((i) => (
                      <tr key={i.id} className="border-b border-line/70">
                        <Td className="whitespace-nowrap text-ink-2">{date(i.date)}</Td>
                        <Td className="max-w-0 w-full"><span className="font-mono text-2xs text-ink-3">{i.number}</span><span className="block truncate text-[13px]" title={i.memo}>{i.memo}</span></Td>
                        <Td align="right" className="whitespace-nowrap">
                          <span className={cn('mr-1.5 text-2xs font-semibold uppercase', i.amountMinor > 0 ? 'text-positive' : 'text-warning')}>{i.amountMinor > 0 ? 'in' : 'out'}</span>
                          <Amt v={Math.abs(i.amountMinor)} />
                        </Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              )}
            </Panel>
          </div>
        </>
      )}
      {accountId && <ImportDialog open={importing} accountId={accountId} onClose={() => setImporting(false)} />}
      <BookLineDialog line={booking} onClose={() => setBooking(null)} />
    </>
  );
}

function StatementRow({ line, suggestions, uncleared, manage, busy, onMatch, onUnmatch, onIgnore, onBook }: {
  line: StatementLine; suggestions?: { id: string; number: string; date: string }[]; uncleared: BookItem[]; manage: boolean; busy: boolean;
  onMatch: (journalId: string) => void; onUnmatch: () => void; onIgnore: () => void; onBook: () => void;
}) {
  const sameAmount = uncleared.filter((u) => u.amountMinor === line.amountMinor);
  const [choice, setChoice] = useState('');
  return (
    <motion.tr layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} className={cn('border-b border-line/70 align-top', line.status !== 'unmatched' && 'opacity-70')}>
      <Td className="whitespace-nowrap text-ink-2">{date(line.date)}</Td>
      <Td>
        <span className="block max-w-[280px] truncate text-[13px]" title={line.description}>{line.description}</span>
        {line.reference && <span className="font-mono text-2xs text-ink-3">{line.reference}</span>}
      </Td>
      <Td align="right"><Amt v={line.amountMinor} strong /></Td>
      <Td className="min-w-[230px]">
        {line.status === 'matched' ? (
          <span className="flex items-center gap-2 text-[12.5px]"><Badge tone="positive"><Link2 className="mr-1 inline size-3" />{line.journalNumber}</Badge>
            {manage && <button className="rounded p-1 text-ink-3 hover:bg-sunken hover:text-ink" aria-label={`Unmatch ${line.description}`} title="Unmatch" disabled={busy} onClick={onUnmatch}><Unlink className="size-3.5" /></button>}</span>
        ) : line.status === 'ignored' ? (
          <span className="flex items-center gap-2"><Badge tone="neutral">Ignored</Badge>{manage && <button className="text-2xs text-brand hover:underline" onClick={onUnmatch}>Undo</button>}</span>
        ) : !manage ? <Badge tone="warning">Unmatched</Badge> : (
          <div className="flex flex-col gap-1.5">
            {suggestions?.length === 1 ? (
              <Button size="sm" variant="primary" icon={<Link2 className="size-3.5" />} disabled={busy} onClick={() => onMatch(suggestions[0]!.id)}>Match {suggestions[0]!.number}</Button>
            ) : sameAmount.length ? (
              <div className="flex gap-1.5">
                <Select aria-label={`Book entry for ${line.description}`} className="h-8 min-w-0 flex-1 text-[12.5px]" value={choice} onChange={(e) => setChoice(e.target.value)}>
                  <option value="">{sameAmount.length} entr{sameAmount.length === 1 ? 'y' : 'ies'} with this amount…</option>
                  {sameAmount.map((u) => <option key={u.id} value={u.id}>{u.number} · {date(u.date)}</option>)}
                </Select>
                <Button size="sm" disabled={!choice || busy} onClick={() => onMatch(choice)}>Match</Button>
              </div>
            ) : null}
            <div className="flex gap-3 text-[12px]">
              <button className="font-medium whitespace-nowrap text-brand hover:underline" onClick={onBook}>Book it…</button>
              <button className="text-ink-3 hover:text-ink hover:underline" onClick={onIgnore}>Ignore</button>
            </div>
          </div>
        )}
      </Td>
    </motion.tr>
  );
}

/** Parses pasted CSV from net banking into signed paise, without floating point. */
function parseStatement(text: string) {
  const toPaise = (raw: string) => {
    const t = raw.replace(/[₹,\s]/g, '').replace(/^\((.*)\)$/, '-$1');
    if (!t) return 0;
    if (!/^-?\d+(\.\d{1,2})?$/.test(t)) return null;
    const neg = t.startsWith('-');
    const [r, p = ''] = t.replace('-', '').split('.');
    return (neg ? -1 : 1) * (Number(r) * 100 + Number(p.padEnd(2, '0')));
  };
  const toDate = (raw: string) => {
    const t = raw.trim();
    let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    m = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
    if (m) { const y = m[3]!.length === 2 ? `20${m[3]}` : m[3]; return `${y}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`; }
    return null;
  };
  const split = (row: string) => {
    const out: string[] = []; let cur = ''; let q = false;
    for (const ch of row) { if (ch === '"') q = !q; else if (ch === ',' && !q) { out.push(cur); cur = ''; } else cur += ch; }
    out.push(cur);
    return out.map((c) => c.trim());
  };
  const rows = text.split(/\r?\n/).map((r) => r.trim()).filter(Boolean).map(split);
  if (!rows.length) return { lines: [], errors: ['Paste the statement rows'] };
  const head = rows[0]!.map((h) => h.toLowerCase());
  const has = (re: RegExp) => head.findIndex((h) => re.test(h));
  const hasHeader = head.some((h) => /date|narration|description|debit|credit|amount/.test(h));
  const col = hasHeader
    ? { date: has(/date/), desc: has(/narration|description|particulars|details|remarks/), ref: has(/ref|chq|cheque|utr/), debit: has(/debit|withdrawal|dr\b/), credit: has(/credit|deposit|cr\b/), amount: has(/^amount/) }
    : { date: 0, desc: 1, ref: -1, debit: -1, credit: -1, amount: 2 };
  const errors: string[] = [];
  const lines: { date: string; description: string; reference?: string; amountMinor: number }[] = [];
  rows.slice(hasHeader ? 1 : 0).forEach((r, i) => {
    const d = toDate(r[col.date] ?? '');
    let amt: number | null;
    if (col.amount >= 0) amt = toPaise(r[col.amount] ?? '');
    else { const cr = toPaise(r[col.credit] ?? ''); const dr = toPaise(r[col.debit] ?? ''); amt = cr == null || dr == null ? null : cr - dr; }
    if (!d || amt == null) { errors.push(`Row ${i + 1}: could not read the date or amount`); return; }
    if (amt === 0) return;
    lines.push({ date: d, description: (r[col.desc] ?? '').slice(0, 300) || 'Bank entry', reference: col.ref >= 0 ? r[col.ref] || undefined : undefined, amountMinor: amt });
  });
  return { lines, errors };
}

function ImportDialog({ open, accountId, onClose }: { open: boolean; accountId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [text, setText] = useState('');
  const parsed = useMemo(() => (text.trim() ? parseStatement(text) : null), [text]);
  const go = useMutation({
    mutationFn: () => tenantApi.post<{ imported: number; duplicates: number }>(`/bank/${accountId}/import`, { lines: parsed!.lines }),
    onSuccess: (r) => { toast.success(`${r.imported} line(s) imported${r.duplicates ? `, ${r.duplicates} already there` : ''}`); invalidateBooks(qc); setText(''); onClose(); },
    onError: toast.error,
  });
  const inflow = parsed?.lines.filter((l) => l.amountMinor > 0).reduce((s, l) => s + l.amountMinor, 0) ?? 0;
  const outflow = parsed?.lines.filter((l) => l.amountMinor < 0).reduce((s, l) => s - l.amountMinor, 0) ?? 0;
  return (
    <Dialog open={open} onClose={onClose} wide title="Import bank statement"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!parsed?.lines.length} loading={go.isPending} onClick={() => go.mutate()}>Import {parsed?.lines.length ?? 0} line(s)</Button></>}>
      <p className="mb-2 text-[13px] text-ink-2">Paste CSV rows from net banking, including the header. Columns are recognised by name: <b>Date</b>, <b>Narration</b>, <b>Ref</b>, and either <b>Debit</b>/<b>Credit</b> or a signed <b>Amount</b>. Dates may be DD/MM/YYYY or YYYY-MM-DD.</p>
      <textarea aria-label="Statement CSV" value={text} onChange={(e) => setText(e.target.value)} rows={9} spellCheck={false}
        placeholder={'Date,Narration,Ref,Debit,Credit\n02/12/2026,NEFT CR SRI MURUGAN TRADERS,UTR8812,,45000.00\n03/12/2026,ATM CASH WDL,,10000.00,'}
        className="w-full rounded-control border border-line-strong bg-solid/90 p-3 font-mono text-[12px] focus:border-brand focus:ring-4 focus:ring-brand/15 focus:outline-none" />
      {parsed && (
        <div className="mt-3 flex flex-wrap items-center gap-3 text-[13px]">
          <Badge tone={parsed.lines.length ? 'positive' : 'warning'}>{parsed.lines.length} line(s) read</Badge>
          <span className="text-ink-2">In <Amt v={inflow} /> · Out <Amt v={outflow} /></span>
          {parsed.errors.slice(0, 3).map((e) => <span key={e} className="text-danger">{e}</span>)}
        </div>
      )}
    </Dialog>
  );
}

function BookLineDialog({ line, onClose }: { line: StatementLine | null; onClose: () => void }) {
  const qc = useQueryClient();
  const accounts = useQuery({ queryKey: ['accounts'], queryFn: () => tenantApi.get<{ items: Account[] }>('/accounts'), enabled: Boolean(line) });
  const [accountId, setAccountId] = useState('');
  const [memo, setMemo] = useState('');
  const options = (accounts.data?.items ?? []).filter((a) => !['receivable', 'payable', 'inventory', 'bank'].includes(a.subtype ?? ''));
  const go = useMutation({
    mutationFn: () => tenantApi.post<{ number: string }>(`/bank/lines/${line!.id}/post`, { accountId, memo: memo || undefined }),
    onSuccess: (j) => { toast.success(`Booked as ${j.number} and matched`); invalidateBooks(qc); setAccountId(''); setMemo(''); onClose(); },
    onError: toast.error,
  });
  return (
    <Dialog open={line !== null} onClose={onClose} title="Book a bank-only item"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!accountId} loading={go.isPending} onClick={() => go.mutate()}>Post and match</Button></>}>
      {line && (
        <div className="grid gap-3">
          <Meta items={[['Narration', line.description], ['Date', date(line.date)], ['Amount', <Amt key="a" v={line.amountMinor} strong />]]} />
          <Field label={line.amountMinor < 0 ? 'Charge it to' : 'Credit it to'} hint="Bank charges, interest received, a direct debit. Customer and supplier money goes through receipts and payments instead.">
            {(f) => (
              <Select {...f} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                <option value="">Choose account…</option>
                {options.map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
              </Select>
            )}
          </Field>
          <Field label="Memo" optional>{(f) => <Input {...f} value={memo} onChange={(e) => setMemo(e.target.value)} placeholder={`Bank: ${line.description}`} />}</Field>
        </div>
      )}
    </Dialog>
  );
}

// ================================================================ fixed assets

interface Asset {
  id: string; code: string; name: string; category: string; location?: string; serialNo?: string; purchaseDate: string; inUseFrom: string; costMinor: number; salvageMinor: number;
  method: 'slm' | 'wdv'; usefulLifeMonths?: number; wdvRateBps?: number; accumulatedMinor: number; bookValueMinor: number; depreciatedThrough?: string; status: 'active' | 'disposed';
  disposal?: { date: string; proceedsMinor: number; gainLossMinor: number };
}
interface Run { id: string; month: string; totalMinor: number; journalNumber: string; assets: number }

const thisMonth = () => todayISO().slice(0, 7);
const monthLabel = (m: string) => new Date(`${m}-01T12:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
const methodLabel = (a: Pick<Asset, 'method' | 'usefulLifeMonths' | 'wdvRateBps'>) => (a.method === 'slm' ? `SLM · ${a.usefulLifeMonths} mo` : `WDV · ${((a.wdvRateBps ?? 0) / 100).toLocaleString('en-IN')}%`);

export function FixedAssetsPage() {
  const can = useCan();
  const [status, setStatus] = useState<'active' | 'disposed'>('active');
  const [adding, setAdding] = useState(false);
  const [running, setRunning] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const list = useQuery({ queryKey: ['assets', status], queryFn: () => tenantApi.get<{ items: Asset[]; runs: Run[]; totals: { costMinor: number; accumulatedMinor: number; bookValueMinor: number } }>('/assets', { status }) });
  const t = list.data?.totals;
  const lastRun = list.data?.runs[0];
  return (
    <>
      <PageHeader title="Fixed assets" description="Equipment, furniture and vehicles: cost, depreciation each month, and what they are worth on the books today."
        actions={<div className="flex gap-2">
          {can('accounting.asset.manage') && <Button icon={<ScanLine className="size-4" />} onClick={() => setRunning(true)}>Run depreciation</Button>}
          {can('accounting.asset.create') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setAdding(true)}>Add asset</Button>}
        </div>} />
      <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-4">
        <StatTile label="Cost of assets in use" icon={<Building2 className="size-4" />} value={t ? money(t.costMinor) : '…'} />
        <StatTile label="Depreciated so far" tone="warning" value={t ? money(t.accumulatedMinor) : '…'} />
        <StatTile label="Book value" tone="accent" value={t ? money(t.bookValueMinor) : '…'} />
        <StatTile label="Last depreciation" tone="neutral" value={lastRun ? monthLabel(lastRun.month) : 'Not run yet'} sub={lastRun ? `${money(lastRun.totalMinor)} · ${lastRun.journalNumber}` : undefined} />
      </div>
      <Panel flush actions={<Tabs value={status} onChange={setStatus} items={[{ value: 'active', label: 'In use' }, { value: 'disposed', label: 'Disposed' }]} />} title="Asset register">
        {list.isLoading ? <TableSkeleton cols={8} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data?.items.length ? (
          <EmptyState icon={<Building2 className="size-6" />} title={status === 'active' ? 'No assets registered' : 'Nothing disposed yet'}
            body={status === 'active' ? 'Register the till, refrigerators, furniture and vehicles so depreciation and book value are right.' : undefined}
            action={status === 'active' && can('accounting.asset.create') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setAdding(true)}>Add asset</Button>} />
        ) : (
          <Table>
            <thead><tr><Th>Code</Th><Th>Asset</Th><Th>In use from</Th><Th>Method</Th><Th align="right">Cost</Th><Th align="right">Depreciated</Th><Th align="right">Book value</Th><Th className="w-40">Life used</Th></tr></thead>
            <tbody>
              {list.data.items.map((a, i) => {
                const used = Math.min(100, Math.round((a.accumulatedMinor / Math.max(1, a.costMinor - a.salvageMinor)) * 100));
                return (
                  <motion.tr key={a.id} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 12) * 0.02 }}
                    className="cursor-pointer border-b border-line/70 hover:bg-brand-soft/30" onClick={() => setOpen(a.id)}>
                    <Td className="font-mono whitespace-nowrap text-[12.5px]">{a.code}</Td>
                    <Td><span className="font-medium">{a.name}</span><span className="block text-2xs text-ink-3">{a.category}{a.location ? ` · ${a.location}` : ''}</span></Td>
                    <Td className="whitespace-nowrap text-ink-2">{date(a.inUseFrom)}</Td>
                    <Td><Badge tone="neutral">{methodLabel(a)}</Badge></Td>
                    <Td align="right"><Amt v={a.costMinor} /></Td>
                    <Td align="right"><Amt v={a.accumulatedMinor} muted /></Td>
                    <Td align="right"><Amt v={a.status === 'disposed' ? 0 : a.bookValueMinor} strong /></Td>
                    <Td>
                      {a.status === 'disposed' ? <Badge tone={(a.disposal?.gainLossMinor ?? 0) >= 0 ? 'positive' : 'danger'}>Sold {a.disposal ? date(a.disposal.date) : ''}</Badge> : (
                        <div className="flex items-center gap-2" title={`${used}% of depreciable value used`}>
                          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-sunken"><motion.div className="h-full rounded-full bg-brand" initial={{ width: 0 }} animate={{ width: `${used}%` }} transition={{ duration: 0.6 }} /></div>
                          <span className="tabular text-2xs text-ink-3">{used}%</span>
                        </div>
                      )}
                    </Td>
                  </motion.tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Panel>
      <AddAssetDrawer open={adding} onClose={() => setAdding(false)} />
      <DepreciationDialog open={running} onClose={() => setRunning(false)} />
      <AssetDrawer id={open} onClose={() => setOpen(null)} />
    </>
  );
}

function AddAssetDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const accounts = useQuery({ queryKey: ['accounts'], queryFn: () => tenantApi.get<{ items: Account[] }>('/accounts'), enabled: open });
  const fixed = (accounts.data?.items ?? []).filter((a) => a.type === 'asset' && a.subtype === 'fixed');
  const blank = { name: '', category: 'Furniture & equipment', accountId: '', location: '', serialNo: '', purchaseDate: todayISO(), inUseFrom: '', costMinor: null as number | null, salvageMinor: null as number | null, method: 'slm' as 'slm' | 'wdv', lifeYears: '5', wdvRate: '15', funding: 'paid' as 'paid' | 'payable' | 'existing', payMethod: 'bank' };
  const [d, setD] = useState(blank);
  const [supplier, setSupplier] = useState<PartyLite | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (p: Partial<typeof d>) => setD((x) => ({ ...x, ...p }));
  const save = useMutation({
    mutationFn: () => {
      const life = Math.round(Number(d.lifeYears) * 12);
      const [ri, rf = ''] = d.wdvRate.split('.');
      const bps = Number(ri || 0) * 100 + Number(rf.slice(0, 2).padEnd(2, '0'));
      return tenantApi.post<Asset>('/assets', {
        name: d.name, category: d.category, accountId: d.accountId || undefined, location: d.location || undefined, serialNo: d.serialNo || undefined, purchaseDate: d.purchaseDate,
        inUseFrom: d.inUseFrom || undefined, costMinor: d.costMinor ?? 0, salvageMinor: d.salvageMinor ?? 0, method: d.method,
        usefulLifeMonths: d.method === 'slm' && life > 0 ? life : undefined, wdvRateBps: d.method === 'wdv' && bps > 0 ? bps : undefined,
        funding: d.funding === 'paid' ? { mode: 'paid', method: d.payMethod } : d.funding === 'payable' ? { mode: 'payable', supplierId: supplier?.id ?? '' } : { mode: 'existing' },
      });
    },
    onSuccess: (a) => { toast.success(`${a.code} ${a.name} registered`); invalidateBooks(qc); setD(blank); setSupplier(null); setErrors({}); onClose(); },
    onError: (e) => fieldErrors(e, setErrors),
  });
  return (
    <Drawer open={open} onClose={onClose} width={560} title="Add fixed asset" subtitle="Cost is the capitalised amount: price plus installation, less any GST you claim as input credit."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Register asset</Button></>}>
      <form className="grid grid-cols-2 gap-x-4 gap-y-3.5" onSubmit={(e) => (e.preventDefault(), save.mutate())}>
        <Field label="Asset name" className="col-span-2" error={errors.name}>{(f) => <Input {...f} data-autofocus value={d.name} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Visi cooler 400 L" />}</Field>
        <Field label="Category" error={errors.category}>{(f) => <Input {...f} list="asset-categories" value={d.category} onChange={(e) => set({ category: e.target.value })} />}</Field>
        <datalist id="asset-categories">{['Furniture & equipment', 'Computers', 'Kitchen equipment', 'Vehicles', 'Plant & machinery', 'Electrical fittings'].map((c) => <option key={c} value={c} />)}</datalist>
        <Field label="Asset account" error={errors.accountId}>{(f) => (
          <Select {...f} value={d.accountId} onChange={(e) => set({ accountId: e.target.value })}>
            <option value="">1500 · Furniture & equipment</option>
            {fixed.filter((a) => a.code !== '1500').map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
          </Select>
        )}</Field>
        <Field label="Location" optional>{(f) => <Input {...f} value={d.location} onChange={(e) => set({ location: e.target.value })} placeholder="Branch or room" />}</Field>
        <Field label="Serial number" optional>{(f) => <Input {...f} value={d.serialNo} onChange={(e) => set({ serialNo: e.target.value })} />}</Field>
        <Field label="Purchase date" error={errors.purchaseDate}>{(f) => <Input {...f} type="date" max={todayISO()} value={d.purchaseDate} onChange={(e) => set({ purchaseDate: e.target.value })} />}</Field>
        <Field label="Put to use on" optional hint="Depreciation starts this month">{(f) => <Input {...f} type="date" value={d.inUseFrom} min={d.purchaseDate} onChange={(e) => set({ inUseFrom: e.target.value })} />}</Field>
        <Field label="Cost" error={errors.costMinor}>{(f) => <MoneyInput {...f} value={d.costMinor} onChange={(v) => set({ costMinor: v })} />}</Field>
        <Field label="Salvage value" optional error={errors.salvageMinor}>{(f) => <MoneyInput {...f} value={d.salvageMinor} onChange={(v) => set({ salvageMinor: v })} />}</Field>
        <Field label="Method" className="col-span-2">{() => (
          <Tabs value={d.method} onChange={(m) => set({ method: m })} items={[{ value: 'slm', label: 'Straight line (SLM)' }, { value: 'wdv', label: 'Written-down value (WDV)' }]} />
        )}</Field>
        {d.method === 'slm'
          ? <Field label="Useful life (years)" error={errors.usefulLifeMonths}>{(f) => <Input {...f} inputMode="decimal" value={d.lifeYears} onChange={(e) => set({ lifeYears: e.target.value.replace(/[^\d.]/g, '') })} />}</Field>
          : <Field label="Annual rate (%)" error={errors.wdvRateBps}>{(f) => <Input {...f} inputMode="decimal" value={d.wdvRate} onChange={(e) => set({ wdvRate: e.target.value.replace(/[^\d.]/g, '') })} />}</Field>}
        <div className="col-span-2 mt-1 border-t border-line pt-3">
          <Field label="How was it paid for?">{() => (
            <Tabs value={d.funding} onChange={(m) => set({ funding: m })} items={[{ value: 'paid', label: 'Paid now' }, { value: 'payable', label: 'On supplier credit' }, { value: 'existing', label: 'Already in the books' }]} />
          )}</Field>
        </div>
        {d.funding === 'paid' && <Field label="Paid from">{(f) => <Select {...f} value={d.payMethod} onChange={(e) => set({ payMethod: e.target.value })}><option value="bank">Bank</option><option value="cash">Cash</option><option value="upi">UPI</option><option value="card">Card</option></Select>}</Field>}
        {d.funding === 'payable' && <Field label="Supplier" className="col-span-2" error={errors['funding.supplierId'] ?? errors.funding}>{(f) => <PartyPicker kind="suppliers" id={f.id} value={supplier} onChange={setSupplier} />}</Field>}
        {d.funding === 'existing' && <p className="col-span-2 text-[12.5px] text-ink-3">No journal is posted. Use this for assets already carried in the asset account, such as opening balances.</p>}
        <button type="submit" hidden />
      </form>
    </Drawer>
  );
}

function DepreciationDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [month, setMonth] = useState(thisMonth());
  const preview = useQuery({
    queryKey: ['assets', 'depreciation', month],
    queryFn: () => tenantApi.get<{ posted: { journalNumber: string } | null; lines: { assetId: string; code: string; name: string; amountMinor: number; bookValueAfterMinor: number; catchUp: boolean }[]; totalMinor: number }>('/assets/depreciation/preview', { month }),
    enabled: open && /^\d{4}-\d{2}$/.test(month),
  });
  const post = useMutation({
    mutationFn: () => tenantApi.post<{ journalNumber: string; totalMinor: number }>('/assets/depreciation', { month }),
    onSuccess: (r) => { toast.success(`Depreciation ${money(r.totalMinor)} posted as ${r.journalNumber}`); invalidateBooks(qc); onClose(); },
    onError: toast.error,
  });
  const lines = preview.data?.lines.filter((l) => l.amountMinor > 0) ?? [];
  return (
    <Dialog open={open} onClose={onClose} wide title="Monthly depreciation"
      footer={<><Button onClick={onClose}>Close</Button><Button variant="primary" disabled={!lines.length || Boolean(preview.data?.posted)} loading={post.isPending} onClick={() => post.mutate()}>Post {preview.data ? money(preview.data.totalMinor) : ''}</Button></>}>
      <div className="mb-3 flex items-center gap-3">
        <Field label="Month">{(f) => <Input {...f} type="month" className="w-44" max={thisMonth()} value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />}</Field>
        <p className="text-[12.5px] text-ink-3">Posted on the last day of the month: Depreciation (6950) debit, Accumulated depreciation (1590) credit. Months that were missed are caught up.</p>
      </div>
      {preview.isLoading ? <TableSkeleton rows={3} cols={3} /> : preview.isError ? <ErrorState error={preview.error} /> : preview.data?.posted ? (
        <EmptyState icon={<CheckCircle2 className="size-6" />} title={`Already posted for ${monthLabel(month)}`} body={`Journal ${preview.data.posted.journalNumber}.`} />
      ) : !lines.length ? (
        <EmptyState icon={<Building2 className="size-6" />} title="Nothing to depreciate" body="No asset in use has value left to depreciate for this month." />
      ) : (
        <Table>
          <thead><tr><Th>Asset</Th><Th align="right">Charge</Th><Th align="right">Book value after</Th></tr></thead>
          <tbody>{lines.map((l) => (
            <tr key={l.assetId} className="border-b border-line/70">
              <Td><span className="font-mono text-2xs text-ink-3">{l.code}</span> {l.name}{l.catchUp && <Badge tone="warning" className="ml-2">includes missed months</Badge>}</Td>
              <Td align="right"><Amt v={l.amountMinor} strong /></Td>
              <Td align="right"><Amt v={l.bookValueAfterMinor} muted /></Td>
            </tr>
          ))}</tbody>
        </Table>
      )}
    </Dialog>
  );
}

function AssetDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const can = useCan();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['assets', 'one', id], queryFn: () => tenantApi.get<{ asset: Asset; schedule: { month: string; journalNumber: string; amountMinor: number; bookValueAfterMinor: number }[] }>(`/assets/${id}`), enabled: Boolean(id) });
  const [disposing, setDisposing] = useState(false);
  const [d, setD] = useState({ date: todayISO(), proceedsMinor: null as number | null, method: 'bank' });
  const a = q.data?.asset;
  const dispose = useMutation({
    mutationFn: () => tenantApi.post<{ gainLossMinor: number; journalNumber: string }>(`/assets/${id}/dispose`, { date: d.date, proceedsMinor: d.proceedsMinor ?? 0, method: d.method }),
    onSuccess: (r) => { toast.success(`Disposed: ${r.gainLossMinor >= 0 ? 'gain' : 'loss'} of ${money(Math.abs(r.gainLossMinor))} (${r.journalNumber})`); invalidateBooks(qc); setDisposing(false); onClose(); },
    onError: toast.error,
  });
  return (
    <Drawer open={id !== null} onClose={onClose} width={540} title={a ? a.name : 'Asset'} subtitle={a ? `${a.code} · ${a.category}` : undefined}
      footer={a?.status === 'active' && can('accounting.asset.manage') ? <Button variant="danger" onClick={() => setDisposing(true)}>Sell or scrap…</Button> : undefined}>
      {q.isLoading ? <Skeleton className="h-40" /> : q.isError ? <ErrorState error={q.error} /> : a && (
        <div className="grid gap-4">
          <Meta items={[
            ['Purchased', date(a.purchaseDate)], ['In use from', date(a.inUseFrom)], ['Method', methodLabel(a)], ['Cost', money(a.costMinor)], ['Salvage', money(a.salvageMinor)],
            ['Depreciated', money(a.accumulatedMinor)], ['Book value', <b key="bv">{money(a.status === 'disposed' ? 0 : a.bookValueMinor)}</b>], ['Serial', a.serialNo ?? '—'],
          ]} />
          {a.disposal && <Badge tone={a.disposal.gainLossMinor >= 0 ? 'positive' : 'danger'}>Disposed {date(a.disposal.date)} for {money(a.disposal.proceedsMinor)}: {a.disposal.gainLossMinor >= 0 ? 'gain' : 'loss'} {money(Math.abs(a.disposal.gainLossMinor))}</Badge>}
          <div>
            <h3 className="mb-2 text-[12px] font-semibold tracking-wide text-ink-3 uppercase">Depreciation posted</h3>
            {!q.data!.schedule.length ? <p className="text-[13px] text-ink-3">None yet. Run depreciation for the month to start.</p> : (
              <Table>
                <thead><tr><Th>Month</Th><Th>Journal</Th><Th align="right">Charge</Th><Th align="right">Book value</Th></tr></thead>
                <tbody>{q.data!.schedule.map((s) => (
                  <tr key={s.month} className="border-b border-line/70"><Td>{monthLabel(s.month)}</Td><Td className="font-mono text-2xs">{s.journalNumber}</Td><Td align="right"><Amt v={s.amountMinor} /></Td><Td align="right"><Amt v={s.bookValueAfterMinor} muted /></Td></tr>
                ))}</tbody>
              </Table>
            )}
          </div>
        </div>
      )}
      <Dialog open={disposing} onClose={() => setDisposing(false)} tone="danger" title={`Dispose ${a?.name ?? ''}?`}
        footer={<><Button onClick={() => setDisposing(false)}>Cancel</Button><Button variant="danger" loading={dispose.isPending} onClick={() => dispose.mutate()}>Dispose</Button></>}>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Date">{(f) => <Input {...f} type="date" max={todayISO()} value={d.date} onChange={(e) => setD((x) => ({ ...x, date: e.target.value }))} />}</Field>
          <Field label="Sale proceeds" hint="Zero if scrapped">{(f) => <MoneyInput {...f} value={d.proceedsMinor} onChange={(v) => setD((x) => ({ ...x, proceedsMinor: v }))} />}</Field>
          <Field label="Received in">{(f) => <Select {...f} value={d.method} onChange={(e) => setD((x) => ({ ...x, method: e.target.value }))}><option value="bank">Bank</option><option value="cash">Cash</option><option value="upi">UPI</option></Select>}</Field>
          {a && <p className="self-end text-[12.5px] text-ink-3">Book value {money(a.bookValueMinor)}. {d.proceedsMinor != null && (d.proceedsMinor - a.bookValueMinor >= 0 ? `Gain ${money(d.proceedsMinor - a.bookValueMinor)}` : `Loss ${money(a.bookValueMinor - d.proceedsMinor)}`)}</p>}
        </div>
      </Dialog>
    </Drawer>
  );
}

// ================================================================ periods: lock and year-end close

interface YearRow { id: string; label: string; start: string; end: string; status: 'closed' | 'reopened'; netProfitMinor: number; journalNumber?: string; closedAt?: string; reopenedAt?: string; reopenReason?: string }
interface Periods { lock: { lockedThrough: string; note?: string } | null; years: YearRow[]; closable: { startYear: number; label: string; start: string; end: string }[]; current: { label: string; start: string; end: string } }

export function PeriodsPage() {
  const can = useCan();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['periods'], queryFn: () => tenantApi.get<Periods>('/books/periods') });
  const [lockDate, setLockDate] = useState<string | null>(null);
  const [closing, setClosing] = useState<{ startYear: number; label: string } | null>(null);
  const [reopening, setReopening] = useState<YearRow | null>(null);
  const manage = can('accounting.period.manage');
  const saveLock = useMutation({
    mutationFn: (v: string | null) => tenantApi.put('/books/lock', { lockedThrough: v }),
    onSuccess: (_r, v) => { toast.success(v ? `Books locked through ${date(v)}` : 'Books unlocked'); setLockDate(null); invalidateBooks(qc); },
    onError: toast.error,
  });
  const current = q.data?.lock?.lockedThrough ?? '';
  return (
    <>
      <PageHeader title="Year end & locks" description="Lock periods that have been filed or audited, and close the financial year into retained earnings." />
      {q.isLoading ? <Skeleton className="h-48" /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.data && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
          <Panel title="Books lock">
            <div className="flex items-start gap-4">
              <motion.div initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className={cn('grid size-12 shrink-0 place-items-center rounded-2xl', current ? 'bg-brand-soft text-brand' : 'bg-sunken text-ink-3')}>
                <LockKeyhole className="size-6" />
              </motion.div>
              <div className="min-w-0 flex-1">
                <p className="text-[15px] font-semibold">{current ? <>Locked through {date(current)}</> : 'All periods open'}</p>
                <p className="mt-0.5 text-[13px] text-ink-3">{current ? 'No sale, purchase, expense or journal can be dated on or before this day. Voids and returns post today.' : 'Lock a month once its GST return is filed so nothing changes behind it.'}</p>
                {manage && (
                  <div className="mt-3 flex flex-wrap items-end gap-2">
                    <Field label="Lock through">{(f) => <Input {...f} type="date" className="w-44" max={todayISO()} value={lockDate ?? current} onChange={(e) => setLockDate(e.target.value)} />}</Field>
                    <Button variant="primary" disabled={!lockDate || lockDate === current} loading={saveLock.isPending} onClick={() => saveLock.mutate(lockDate)}>Save lock</Button>
                    {current && <Button onClick={() => saveLock.mutate(null)}>Unlock all</Button>}
                  </div>
                )}
              </div>
            </div>
          </Panel>

          <Panel flush title="Financial years">
            <ol className="divide-y divide-line">
              <li className="flex items-center gap-3 px-4 py-3">
                <span className="size-2.5 rounded-full bg-positive" />
                <span className="flex-1"><b>{q.data.current.label}</b><span className="block text-2xs text-ink-3">{date(q.data.current.start)} – {date(q.data.current.end)}</span></span>
                <Badge tone="positive">Current</Badge>
              </li>
              {q.data.closable.map((y) => (
                <li key={y.startYear} className="flex items-center gap-3 px-4 py-3">
                  <span className="size-2.5 rounded-full bg-warning" />
                  <span className="flex-1"><b>{y.label}</b><span className="block text-2xs text-ink-3">Ended {date(y.end)}, not closed</span></span>
                  {manage && <Button size="sm" variant="primary" icon={<ArrowRight className="size-3.5" />} onClick={() => setClosing(y)}>Close year…</Button>}
                </li>
              ))}
              {q.data.years.map((y) => (
                <li key={y.id} className={cn('flex items-center gap-3 px-4 py-3', y.status === 'reopened' && 'opacity-70')}>
                  <span className={cn('size-2.5 rounded-full', y.status === 'closed' ? 'bg-ink-3' : 'bg-line-strong')} />
                  <span className="flex-1">
                    <b>{y.label}</b>
                    <span className="block text-2xs text-ink-3">
                      {y.status === 'closed' ? `Closed ${y.closedAt ? date(y.closedAt) : ''} · ${y.netProfitMinor >= 0 ? 'profit' : 'loss'} ${money(Math.abs(y.netProfitMinor))}${y.journalNumber ? ` · ${y.journalNumber}` : ''}` : `Reopened ${y.reopenedAt ? date(y.reopenedAt) : ''}: ${y.reopenReason ?? ''}`}
                    </span>
                  </span>
                  {y.status === 'closed' ? <><Badge tone="neutral">Closed</Badge>{manage && <Button size="sm" onClick={() => setReopening(y)}>Reopen…</Button>}</> : <Badge tone="warning">Reopened</Badge>}
                </li>
              ))}
            </ol>
          </Panel>
        </div>
      )}
      <CloseYearDialog year={closing} onClose={() => setClosing(null)} />
      <ReopenDialog year={reopening} onClose={() => setReopening(null)} />
    </>
  );
}

function CloseYearDialog({ year, onClose }: { year: { startYear: number; label: string } | null; onClose: () => void }) {
  const qc = useQueryClient();
  const preview = useQuery({
    queryKey: ['periods', 'preview', year?.startYear],
    queryFn: () => tenantApi.get<{ lines: { code: string; name: string; type: string; netMinor: number }[]; netProfitMinor: number; movedIn?: { startDate: string; profitBeforeMinor: number | null } | null }>('/books/year-close/preview', { startYear: year!.startYear }),
    enabled: Boolean(year),
  });
  const go = useMutation({
    mutationFn: () => tenantApi.post('/books/year-close', { startYear: year!.startYear }),
    onSuccess: () => { toast.success(`${year!.label} closed and locked`); invalidateBooks(qc); onClose(); },
    onError: toast.error,
  });
  const p = preview.data;
  return (
    <Dialog open={year !== null} onClose={onClose} wide title={`Close ${year?.label ?? ''}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!p} loading={go.isPending} onClick={() => go.mutate()}>Close and lock the year</Button></>}>
      <p className="mb-3 text-[13px] text-ink-2">Every income and expense account for the year is brought to zero, and the net result moves to <b>3100 Retained earnings</b> in one closing journal dated the last day of the year. The year is then locked. Reports for the year still show its profit. Reopening reverses the closing journal.</p>
      {preview.isLoading ? <TableSkeleton rows={4} cols={2} /> : preview.isError ? <ErrorState error={preview.error} /> : p && (
        <>
          <div className="max-h-64 overflow-auto rounded-control border border-line">
            <Table>
              <thead><tr><Th>Account</Th><Th align="right">Balance closed</Th></tr></thead>
              <tbody>{p.lines.map((l) => (
                <tr key={l.code} className="border-b border-line/70"><Td><span className="font-mono text-2xs text-ink-3">{l.code}</span> {l.name}</Td><Td align="right"><Amt v={l.type === 'income' ? -l.netMinor : l.netMinor} /></Td></tr>
              ))}</tbody>
            </Table>
          </div>
          <p className={cn('mt-3 text-[15px] font-semibold', p.netProfitMinor >= 0 ? 'text-positive' : 'text-danger')}>Net {p.netProfitMinor >= 0 ? 'profit' : 'loss'} {money(Math.abs(p.netProfitMinor))} to retained earnings</p>
          {p.movedIn && <p className="mt-2 rounded-control bg-warning-soft px-3 py-2.5 text-[13px]">You started here on {date(p.movedIn.startDate)}. The profit from before that day is not in this figure{p.movedIn.profitBeforeMinor !== null ? <>: your old program showed {p.movedIn.profitBeforeMinor < 0 ? 'a loss of ' : ''}{money(Math.abs(p.movedIn.profitBeforeMinor))}</> : ''}. The annual result of the business is both together.</p>}
        </>
      )}
    </Dialog>
  );
}

function ReopenDialog({ year, onClose }: { year: YearRow | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [reason, setReason] = useState('');
  const go = useMutation({
    mutationFn: () => tenantApi.post(`/books/year-close/${year!.id}/reopen`, { reason }),
    onSuccess: () => { toast.success(`${year!.label} reopened`); invalidateBooks(qc); setReason(''); onClose(); },
    onError: toast.error,
  });
  return (
    <Dialog open={year !== null} onClose={onClose} tone="danger" title={`Reopen ${year?.label ?? ''}?`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="danger" disabled={reason.trim().length < 5} loading={go.isPending} onClick={() => go.mutate()}>Reopen year</Button></>}>
      <p className="mb-3 text-[13px]">The closing journal {year?.journalNumber} is reversed and the lock moves back to the previous closed year. The reason is kept in the audit log.</p>
      <Field label="Reason">{(f) => <Input {...f} data-autofocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Auditor's depreciation adjustment" />}</Field>
    </Dialog>
  );
}
