import { useMutation, useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { Check, ExternalLink } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ApiError, tenantApi } from '../../../lib/api';
import { date, dateTime, indiaDay, money } from '../../../lib/format';
import { useCan, useIsOwner } from '../../../lib/session';
import { Badge, Button, ErrorState, Field, Input, PageHeader, Pager, Panel, Select, Table, TableSkeleton, Td, Th, toast, Tr } from '../../../ui';
import { CancelDialog } from '../../modules/CancelDialog';
import { type Batch, type OpeningState, useOpening, useOpeningChanged } from './api';
import { Compare } from './Compare';
import { OldBillDialog } from './OldBillDialog';
import { OtherBalances } from './OtherBalances';
import { PartyImport } from './PartyImport';

const STEPS = [
  { key: 'start', title: 'Start date' }, { key: 'customers', title: 'Customers and what they owe' }, { key: 'suppliers', title: 'Suppliers and what you owe' },
  { key: 'stock', title: 'Items and stock' }, { key: 'accounts', title: 'Cash, bank and others' }, { key: 'compare', title: 'Compare and finish' },
] as const;
type Step = (typeof STEPS)[number]['key'];

/** Settings → Moving in: everything a business brings from its old program, one step after the other. */
export function MovingInPage() {
  const q = useOpening();
  const [params, setParams] = useSearchParams();
  const s = q.data;
  const started = s && s.status !== 'not_started';
  const wanted = STEPS.find((x) => x.key === params.get('step'))?.key;
  const step: Step = !started ? 'start' : wanted ?? (s.status === 'finished' ? 'compare' : 'start');
  const go = (key: Step) => setParams({ step: key }, { replace: true });
  if (q.isLoading) return <><PageHeader title="Moving in" /><Panel><TableSkeleton rows={6} cols={2} /></Panel></>;
  if (q.isError || !s) return <><PageHeader title="Moving in" /><Panel><ErrorState error={q.error} onRetry={() => q.refetch()} /></Panel></>;
  const has = (kind: Batch['kind']) => s.saved.some((b) => b.kind === kind);
  const done: Record<Step, boolean> = {
    start: started!, customers: has('customers') || s.customers.bills.count + s.customers.advances.count > 0, suppliers: has('suppliers') || s.suppliers.bills.count + s.suppliers.advances.count > 0,
    stock: s.stockMinor !== 0, accounts: has('accounts'), compare: s.status === 'finished',
  };
  return (
    <div>
      <PageHeader title="Moving in" description="Bring customers, unpaid bills, stock and balances from your old program. Old bills are never counted as new sales." meta={s.status === 'finished' ? <Badge tone="positive">Finished {date(s.finishedAt)}</Badge> : undefined} />
      {s.status === 'finished' && <Finished s={s} />}
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[250px_minmax(0,1fr)]">
        <div className="lg:hidden">
          <Field label="Step">{(f) => <Select {...f} value={step} onChange={(e) => go(e.target.value as Step)}>{STEPS.map((x, i) => <option key={x.key} value={x.key} disabled={!started && x.key !== 'start'}>{i + 1}. {x.title}{done[x.key] ? ' (done)' : ''}</option>)}</Select>}</Field>
        </div>
        <nav aria-label="Steps" className="glass hidden rounded-panel p-2 lg:block">
          <ol>
            {STEPS.map((x, i) => (
              <li key={x.key}>
                <button type="button" disabled={!started && x.key !== 'start'} aria-current={x.key === step ? 'step' : undefined} onClick={() => go(x.key)}
                  className={clsx('flex w-full items-center gap-3 rounded-control px-2.5 py-2 text-left text-[13.5px] disabled:opacity-50', x.key === step ? 'bg-brand-soft font-medium text-ink' : 'text-ink-2 enabled:hover:bg-sunken')}>
                  <span className={clsx('flex size-6 shrink-0 items-center justify-center rounded-full border text-[12px] font-medium tabular', done[x.key] ? 'border-positive bg-positive text-white' : 'border-line-strong text-ink-3')}>{done[x.key] ? <Check className="size-3.5" strokeWidth={2.5} aria-label="Done" /> : i + 1}</span>
                  {x.title}
                </button>
              </li>
            ))}
          </ol>
        </nav>
        <div className="min-w-0 space-y-4">
          {step === 'start' && <StartDate key={s.startDate ?? ''} s={s} onDone={() => go('customers')} />}
          {step === 'customers' && <Party key="customers" who="customers" s={s} />}
          {step === 'suppliers' && <Party key="suppliers" who="suppliers" s={s} />}
          {step === 'stock' && <Stock s={s} />}
          {step === 'accounts' && <OtherBalances s={s} />}
          {step === 'compare' && <Compare s={s} />}
          {started && step !== 'start' && step !== 'compare' && step !== 'stock' && <Saved step={step} finished={s.status === 'finished'} />}
        </div>
      </div>
    </div>
  );
}

function StartDate({ s, onDone }: { s: OpeningState; onDone: () => void }) {
  const changed = useOpeningChanged();
  const today = indiaDay();
  const [day, setDay] = useState(s.startDate ?? today);
  const [error, setError] = useState<string>();
  const booked = s.saved.length > 0;
  const save = useMutation({
    mutationFn: () => tenantApi.put<OpeningState>('/opening', { startDate: day }),
    onSuccess: () => { changed(); toast.success('Start date saved'); onDone(); },
    onError: (e) => (e instanceof ApiError && e.details?.fields?.startDate ? setError(e.message) : toast.error(e)),
  });
  const first = `${day.slice(0, 8)}01`;
  const inside = Boolean(day) && day !== first;
  return (
    <Panel title="Your first day with GoDevsFlow">
      <p className="text-[13.5px]">From this day on you make every bill here. Balances from your old program are booked on the evening before. Bills made before this day stay in the old program; only what is still unpaid comes over.</p>
      <form className="mt-4 flex flex-wrap items-start gap-3" onSubmit={(e) => { e.preventDefault(); setError(undefined); save.mutate(); }}>
        <Field label="Start date" error={error} className="w-full max-w-52">{(f) => <Input {...f} type="date" required min="2017-07-01" max={indiaDay(new Date(Date.now() + 86_400_000))} disabled={booked || s.status === 'finished'} value={day} onChange={(e) => setDay(e.target.value)} />}</Field>
        <Button type="submit" variant="primary" className="sm:mt-[27px]" loading={save.isPending} disabled={!day || booked || s.status === 'finished'}>{s.startDate ? 'Change the date' : 'Use this date'}</Button>
      </form>
      {booked && s.status !== 'finished' && <p className="mt-3 text-[13px] text-ink-3">Balances are booked for this date. To change it, undo them first.</p>}
      {inside && <p className="mt-4 rounded-control bg-warning-soft px-3 py-2.5 text-[13px]">The first day of a month is easier: the GST return of a month then comes from one program. If you start inside a month, that return needs figures from both.</p>}
      <p className="mt-3 text-[13px] text-ink-2">Starting inside a financial year? Do not begin with bill number 1 in the same series again. <Link to="/app/settings" className="font-medium text-brand hover:underline">Choose a new beginning for your bill numbers</Link>, for example N/26-27/00001.</p>
    </Panel>
  );
}

function Party({ who, s }: { who: 'customers' | 'suppliers'; s: OpeningState }) {
  const [adding, setAdding] = useState(false);
  const sum = s[who];
  const customers = who === 'customers';
  const open = s.status === 'open';
  return (
    <>
      <Panel title={customers ? 'Customers and what they owe you' : 'Suppliers and what you owe them'} actions={open && <Button size="sm" onClick={() => setAdding(true)}>Enter one by hand</Button>}>
        <dl className="grid grid-cols-1 gap-3 text-[13px] sm:grid-cols-2">
          <div><dt className="text-ink-3">{customers ? 'Old bills not yet paid' : 'Old bills you have not paid'}</dt><dd className="text-[17px] font-semibold tabular">{money(sum.bills.amountMinor)}</dd><dd className="text-ink-3">{sum.bills.count.toLocaleString('en-IN')} bills, {money(sum.bills.openMinor)} still open today</dd></div>
          <div><dt className="text-ink-3">{customers ? 'Paid in advance to you' : 'You paid in advance'}</dt><dd className="text-[17px] font-semibold tabular">{money(sum.advances.amountMinor)}</dd><dd className="text-ink-3">{sum.advances.count.toLocaleString('en-IN')} entries</dd></div>
        </dl>
      </Panel>
      {open && <PartyImport who={who} business={s.business} />}
      {adding && <OldBillDialog who={who} startDate={s.startDate!} onClose={() => setAdding(false)} />}
    </>
  );
}

function Stock({ s }: { s: OpeningState }) {
  const can = useCan();
  return (
    <Panel title="Items and stock">
      <p className="text-[13.5px]">Bring your items with the list import on the Items page. A column “Opening stock” with the count of the evening before your start, and “Cost”, books the stock at the same time. Items with batches or serial numbers are entered under Stock adjustments, with the reason Opening stock.</p>
      <p className="mt-3 text-[13px] text-ink-2">Give the cost, never the sale price. If your costs contain GST that you claimed, say so when you bring the list, and the GST is taken out.</p>
      <p className="mt-4 text-[13px] text-ink-3">Opening stock booked so far</p>
      <p className="text-[17px] font-semibold tabular">{money(s.stockMinor)}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        {can('catalog.product.create') && <Link to="/app/products?import=1" className="inline-flex h-9 items-center gap-1.5 rounded-control border border-line-strong px-3 text-[13px] font-medium hover:bg-sunken">Bring in items <ExternalLink className="size-3.5" aria-hidden /></Link>}
        {can('inventory.adjustment.create') && <Link to="/app/stock/adjustments?new=1&reason=opening" className="inline-flex h-9 items-center gap-1.5 rounded-control border border-line-strong px-3 text-[13px] font-medium hover:bg-sunken">Enter opening stock <ExternalLink className="size-3.5" aria-hidden /></Link>}
      </div>
    </Panel>
  );
}

const KIND: Record<Batch['kind'], string> = { customers: 'Customer list', suppliers: 'Supplier list', bill: 'Entered by hand', accounts: 'Cash, bank and others' };

/** What was saved, newest first, each with a way back. */
function Saved({ step, finished }: { step: 'customers' | 'suppliers' | 'accounts'; finished: boolean }) {
  const [page, setPage] = useState(1);
  const [undoing, setUndoing] = useState<Batch | null>(null);
  const q = useQuery({ queryKey: ['opening', 'batches', step, page], queryFn: () => tenantApi.get<{ items: Batch[]; total: number; limit: number }>('/opening/batches', { page, limit: 10, for: step }) });
  if (q.isError) return <Panel title="Saved so far"><ErrorState error={q.error} onRetry={() => q.refetch()} /></Panel>;
  if (!q.data?.total) return null;
  return (
    <Panel title="Saved so far" flush>
      <Table>
        <thead><tr><Th>What</Th><Th>When</Th><Th align="right">Lines</Th><Th align="right">Open bills</Th><Th align="right">Advances</Th><Th /></tr></thead>
        <tbody>{q.data.items.map((b) => (
          <Tr key={b.id}>
            <Td><span className={clsx('font-medium', b.state === 'undone' && 'text-ink-3 line-through')}>{KIND[b.kind]}{b.partyName && `: ${b.partyName}`}</span>{b.state === 'undone' && <span title={b.undoReason ?? undefined}><Badge className="ml-2">Undone</Badge></span>}{b.kind !== 'bill' && b.kind !== 'accounts' && <span className="block text-[12px] text-ink-3">{b.createdCount.toLocaleString('en-IN')} new, {b.usedCount.toLocaleString('en-IN')} known, {b.leftOutCount.toLocaleString('en-IN')} lines left out</span>}</Td>
            <Td className="whitespace-nowrap text-ink-2">{dateTime(b.createdAt)}{b.createdByName && <span className="block text-[12px] text-ink-3">{b.createdByName}</span>}</Td>
            <Td align="right">{b.rowCount.toLocaleString('en-IN')}</Td><Td align="right">{b.billsMinor ? money(b.billsMinor) : '—'}</Td><Td align="right">{b.advancesMinor ? money(b.advancesMinor) : '—'}</Td>
            <Td align="right">{b.state === 'saved' && !finished && <Button size="sm" variant="ghost" onClick={() => setUndoing(b)}>Undo</Button>}</Td>
          </Tr>
        ))}</tbody>
      </Table>
      <Pager page={page} total={q.data.total} limit={q.data.limit} onPage={setPage} />
      {undoing && (
        <CancelDialog path={`/opening/batches/${undoing.id}/undo`} title="Take these balances back?" confirm="Undo" done="Taken back" refresh={['opening', 'customers', 'customer', 'customer-statement', 'suppliers', 'supplier', 'accounts', 'ledger', 'journals', 'financials']} onClose={() => setUndoing(null)}
          body={undoing.kind === 'customers' || undoing.kind === 'suppliers' ? 'Everything this list brought is taken back. New people from it who were not used since are archived; when you send the corrected list, they come back. If a payment was already taken for one of these bills, cancel that payment first.' : 'The balance is taken back with an opposite entry on the same date. Both entries stay in the books.'} />
      )}
    </Panel>
  );
}

function Finished({ s }: { s: OpeningState }) {
  const isOwner = useIsOwner();
  const [opening, setOpening] = useState(false);
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3 rounded-control border border-line bg-sunken px-4 py-3 text-[13.5px]">
      <p className="min-w-0 grow basis-72">Moving in is finished, so no more opening balances can be entered.{s.differenceReason && <> Reason given for what differs: <b className="font-medium">{s.differenceReason}</b></>}{!isOwner && ' The owner can open it again.'}</p>
      {isOwner && <Button size="sm" onClick={() => setOpening(true)}>Open again</Button>}
      {opening && <CancelDialog path="/opening/reopen" title="Open moving in again?" confirm="Open again" done="Moving in is open again" body="You can then change balances from before the start. Your reason stays on record. If the net worth was moved to the owner's capital, that entry is taken back." refresh={['opening', 'accounts', 'journals', 'financials']} onClose={() => setOpening(false)} />}
    </div>
  );
}
