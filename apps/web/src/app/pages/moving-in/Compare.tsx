import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { Check } from 'lucide-react';
import { useState } from 'react';
import { ApiError, tenantApi } from '../../../lib/api';
import { countOf, date, money } from '../../../lib/format';
import { Button, Dialog, ErrorState, Field, MoneyInput, Panel, Table, TableSkeleton, Td, Th, toast, Tr } from '../../../ui';
import { type OpeningState, useOpeningChanged } from './api';

interface Line { key: string; name: string; oursMinor: number; oldMinor: number | null; differenceMinor: number | null; otherMinor?: number; required: boolean }
interface Reconciliation {
  startDate: string; bookedOn: string; lines: Line[]; missing: string[]; notCompared: string[]; different: string[]; finishedWith: Line[] | null;
  books: { customers: boolean; suppliers: boolean; debitEqualsCredit: boolean; stockDifferenceMinor: number };
  profitBeforeMinor: number | null; gstCredit: { confirmedAt: string | null } | null;
  capital: { amountMinor: number; allowed: boolean; why: string | null; moved: { number: string; amountMinor: number } | null };
}
type Typed = Record<string, number | null>;
const signed = (n: number) => `${n < 0 ? '−' : ''}${money(Math.abs(n))}`;
const FIELD: Record<string, string> = { customers: 'customersMinor', customerAdvances: 'customerAdvancesMinor', suppliers: 'suppliersMinor', supplierAdvances: 'supplierAdvancesMinor', stock: 'stockMinor', netWorth: 'netWorthMinor' };

/** Totals as the server takes them. A line that is less than nothing with us is typed without the sign, as the old program prints it. */
function totalsOf(lines: Line[], typed: Typed) {
  const out: Record<string, unknown> = {}; const accounts: Record<string, number> = {};
  for (const l of lines) {
    const v = typed[l.key];
    if (v == null) continue;
    const value = l.oursMinor < 0 ? -v : v;
    if (l.key.startsWith('account:')) accounts[l.key.slice(8)] = value; else out[FIELD[l.key]!] = value;
  }
  return { ...out, ...(Object.keys(accounts).length ? { accounts } : {}) };
}

export function Compare({ s }: { s: OpeningState }) {
  const q = useQuery({ queryKey: ['opening', 'reconciliation'], queryFn: () => tenantApi.get<Reconciliation>('/opening/reconciliation') });
  if (q.isLoading) return <Panel title="Compare with your old program"><TableSkeleton rows={5} cols={4} /></Panel>;
  if (q.isError || !q.data) return <Panel title="Compare with your old program"><ErrorState error={q.error} onRetry={() => q.refetch()} /></Panel>;
  return <>{/* The state and the comparison arrive one after the other: start again when both are there. */}<Lines key={`${s.status}-${Boolean(q.data.finishedWith)}`} r={q.data} s={s} />{s.status === 'finished' && <Capital r={q.data} />}</>;
}

function Lines({ r, s }: { r: Reconciliation; s: OpeningState }) {
  const qc = useQueryClient();
  const changed = useOpeningChanged();
  const finished = s.status === 'finished';
  const lines = (finished && r.finishedWith) || r.lines;
  const [typed, setTyped] = useState<Typed>(() => Object.fromEntries(lines.map((l) => [l.key, l.oldMinor === null ? null : Math.abs(l.oldMinor)])));
  const [profit, setProfit] = useState<number | null>(r.profitBeforeMinor === null ? null : Math.abs(r.profitBeforeMinor));
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string>();
  const body = () => ({ totals: totalsOf(lines, typed), profitBeforeMinor: profit });
  const old = (l: Line) => (typed[l.key] == null ? null : l.oursMinor < 0 ? -typed[l.key]! : typed[l.key]!);
  const diff = (l: Line) => { if (finished) return l.differenceMinor; const o = old(l); return o === null ? null : l.oursMinor - o; };
  const missing = lines.filter((l) => l.required && old(l) === null);
  const open = lines.filter((l) => (diff(l) ?? 0) !== 0 || (!l.required && old(l) === null));
  const keep = useMutation({ mutationFn: () => tenantApi.put<Reconciliation>('/opening/reconciliation', body()), onSuccess: () => { void qc.invalidateQueries({ queryKey: ['opening', 'reconciliation'] }); toast.success('Totals kept'); }, onError: toast.error });
  const finish = useMutation({
    mutationFn: () => tenantApi.post('/opening/finish', { ...body(), reason: open.length ? reason.trim() : undefined }),
    onSuccess: () => { changed(); toast.success('Moving in is finished'); },
    onError: (e) => { if (e instanceof ApiError && e.details?.fields?.reason) setError(e.message); else toast.error(e); void qc.invalidateQueries({ queryKey: ['opening', 'reconciliation'] }); },
  });
  const booksWrong = !r.books.customers || !r.books.suppliers || !r.books.debitEqualsCredit;
  return (
    <Panel title="Compare with your old program">
      <p className="text-[13.5px]">Type the totals your old program shows for the evening of {date(r.bookedOn)}. {finished ? 'This is the comparison as it was when you finished.' : 'Customers, suppliers and stock are needed; type 0 if there is nothing.'}</p>
      <div className="mt-4 overflow-hidden rounded-control border border-line">
        <Table>
          <thead><tr><Th>Balance</Th><Th align="right" className="hidden sm:table-cell">Here</Th><Th align="right">Old program</Th><Th align="right" className="hidden sm:table-cell">Difference</Th></tr></thead>
          <tbody>{lines.map((l) => {
            const d = diff(l);
            const difference = d === null ? '—' : d === 0 ? <span className="inline-flex items-center gap-1 text-positive"><Check className="size-3.5" aria-hidden />Equal</span> : signed(d);
            return (
              <Tr key={l.key}>
                <Td className="py-2 sm:min-w-40">{l.name}<span className="block font-medium tabular sm:hidden">{signed(l.oursMinor)}</span>{l.otherMinor ? <span className="block text-[12px] text-warning">{signed(l.otherMinor)} of it was booked here directly, not from a list</span> : null}</Td>
                <Td align="right" className="hidden font-medium sm:table-cell">{signed(l.oursMinor)}</Td>
                <Td align="right" className="min-w-36">{finished ? (l.oldMinor === null ? 'Not compared' : signed(l.oldMinor)) : <MoneyInput aria-label={`${l.name} in the old program`} value={typed[l.key]} onChange={(v) => setTyped((t) => ({ ...t, [l.key]: v }))} />}{d !== null && <span className={clsx('mt-1 block text-[12.5px] sm:hidden', d ? 'font-semibold text-danger' : 'text-ink-3')}>{d ? 'Difference ' : ''}{difference}</span>}</Td>
                <Td align="right" className={clsx('hidden whitespace-nowrap sm:table-cell', d ? 'font-semibold text-danger' : 'text-ink-3')}>{difference}</Td>
              </Tr>
            );
          })}</tbody>
        </Table>
      </div>
      <ul className="mt-3 space-y-1 text-[13px] text-ink-2">
        <li>{booksWrong ? <span className="font-medium text-danger">The lists and the books do not agree. Please contact support before you finish.</span> : 'Checked: the lists of customers and suppliers equal the books, and debit equals credit.'}</li>
        {r.books.stockDifferenceMinor !== 0 && <li>The stock account and the value of the items differ by {signed(r.books.stockDifferenceMinor)} today. Goods on the way between two places can be a reason.</li>}
        {r.gstCredit && !r.gstCredit.confirmedAt && <li>Your GST credit from before is marked “not checked”. You can finish and confirm it later.</li>}
      </ul>
      {s.hints.insideYear && (
        <div className="mt-4 max-w-md">
          {finished ? r.profitBeforeMinor !== null && <p className="text-[13px] text-ink-2">Profit of this year from before the start: {signed(r.profitBeforeMinor)}</p>
            : <Field label="Profit of this year in the old program" optional hint="Only a note for the annual accounts. It is contained in the net worth and is not booked as profit here.">{(f) => <MoneyInput {...f} value={profit} onChange={setProfit} />}</Field>}
        </div>
      )}
      {!finished && (
        <div className="mt-5 space-y-3 border-t border-line pt-4">
          {open.length > 0 && missing.length === 0 && <Field label={`Why ${countOf(open.length, 'line')} ${open.length === 1 ? 'differs or was' : 'differ or were'} not compared`} error={error} hint="It stays visible for you and your accountant" className="max-w-xl">{({ invalid, ...f }) => <textarea {...f} aria-invalid={invalid || undefined} rows={2} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} className="w-full rounded-control border border-line-strong bg-solid px-3 py-2 focus:border-brand focus:ring-3 focus:ring-brand/20 focus:outline-none" />}</Field>}
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" disabled={missing.length > 0 || booksWrong || (open.length > 0 && reason.trim().length < 5)} loading={finish.isPending} onClick={() => { setError(undefined); finish.mutate(); }}>Finish moving in</Button>
            <Button loading={keep.isPending} onClick={() => keep.mutate()}>Keep these totals for later</Button>
          </div>
          <p className="text-[13px] text-ink-3">After finishing, nobody can enter opening balances. The owner can open it again with a reason.</p>
        </div>
      )}
    </Panel>
  );
}

/** Net worth to the owner's capital: shown before it is booked, never by itself. */
function Capital({ r }: { r: Reconciliation }) {
  const changed = useOpeningChanged();
  const [asking, setAsking] = useState(false);
  const c = r.capital;
  const move = useMutation({ mutationFn: () => tenantApi.post('/opening/to-capital', { amountMinor: c.amountMinor }), onSuccess: () => { changed(); setAsking(false); toast.success("Moved to the owner's capital"); }, onError: toast.error });
  return (
    <Panel title="Net worth at the start">
      {c.moved ? <p className="text-[13.5px]">{signed(c.moved.amountMinor)} was moved to the owner's capital with entry {c.moved.number}.</p> : (
        <div className="space-y-3 text-[13.5px]">
          <p><b className="font-semibold tabular">{signed(c.amountMinor)}</b> stands in the account “Opening balance equity”.</p>
          {c.allowed ? <><p>You started on the first day of a financial year, or that year is closed, so it can go to the owner's capital. In a company or a partnership, ask your accountant first how it is divided.</p><Button onClick={() => setAsking(true)}>Move to capital</Button></> : <p className="text-ink-2">{c.why}</p>}
        </div>
      )}
      <Dialog open={asking} onClose={() => setAsking(false)} title="Move the net worth to capital?" footer={<><Button onClick={() => setAsking(false)}>Cancel</Button><Button variant="primary" loading={move.isPending} onClick={() => move.mutate()}>Book this entry</Button></>}>
        <Table><thead><tr><Th>Account</Th><Th align="right">Debit</Th><Th align="right">Credit</Th></tr></thead><tbody>
          <Tr><Td>Opening balance equity</Td><Td align="right">{c.amountMinor > 0 ? money(c.amountMinor) : ''}</Td><Td align="right">{c.amountMinor < 0 ? money(-c.amountMinor) : ''}</Td></Tr>
          <Tr><Td>Owner's capital</Td><Td align="right">{c.amountMinor < 0 ? money(-c.amountMinor) : ''}</Td><Td align="right">{c.amountMinor > 0 ? money(c.amountMinor) : ''}</Td></Tr>
        </tbody></Table>
      </Dialog>
    </Panel>
  );
}
