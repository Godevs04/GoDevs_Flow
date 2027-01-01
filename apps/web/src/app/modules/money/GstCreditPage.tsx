import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileJson, HandCoins, Hourglass, Undo2 } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { claimQuestions, CREDIT_DISCLAIMER, CREDIT_FOUND, CREDIT_STEP, creditRemark, creditStep, giveBackNote, likelyMonth, monthName, returnMonths, statementNote, taxTotal, type CreditMatch, type CreditStepAsk, type TaxAmounts } from '@godevsflow/shared/billing';
import { postOnce, tenantApi } from '../../../lib/api';
import { countOf, date, money } from '../../../lib/format';
import { useCan, useGstCredit, useTenant, useWhyNoCredit } from '../../../lib/session';
import {
  Badge, Button, Checkbox, Dialog, Drawer, EmptyState, ErrorState, Field, Input, Meta, PageHeader, Pager, Panel, SearchInput, Select, StatTile, Table, TableSkeleton, Tabs, Td, Th, toast, Tr, useDebounced,
} from '../../../ui';

type List = 'waiting' | 'claimed' | 'unpaid' | 'given_back' | 'late' | 'lost' | 'all';
export interface GstCredit {
  id: string; receiptId: string | null; number: string; gstin: string; billDate: string; supplierName: string; supplierGstin: string | null; supplierInvoiceNo: string | null;
  bill: TaxAmounts; waiting: TaxAmounts; claimed: TaxAmounts; waitingMinor: number; claimedMinor: number; givenBackMinor: number; lostMinor: number; claimableMinor: number;
  match: CreditMatch;
  claimUntil: string; late: boolean; unpaidMinor: number | null; unpaidTooLongFrom: string; toGiveBackMinor: number; claimAgainMinor: number;
}
interface Entry { id: string; step: string; returnMonth: string | null; totalMinor: number; reason: string | null; takenBack: boolean; createdAt: string; createdByName: string | null }
interface Page { items: GstCredit[]; total: number; limit: number; more: boolean; summary: { waitingMinor: number; claimedMinor: number; givenBackMinor: number; late: { count: number; amountMinor: number }; soon: { count: number; amountMinor: number; until: string | null } } }
interface Statement { id: string; gstin: string; month: string; generatedOn: string; readCount: number; missing: number; leftOut: { section: string; count: number }[] }
interface Doc { id: string; kind: string; supplierGstin: string; supplierName: string; number: string; date: string; cgst: number; sgst: number; igst: number; cess: number; available: string; reason: string | null; reverseCharge: boolean }

const useChanged = () => { const qc = useQueryClient(); return () => ['gst-credits', 'gst-statements', 'money-summary', 'financials', 'accounts', 'journals'].forEach((k) => void qc.invalidateQueries({ queryKey: [k] })); };

/** GST paid to suppliers: what waits, what was claimed, and what GSTR-2B says about it. */
export function GstCreditPage() {
  const can = useCan();
  const manage = can('accounting.gst.manage');
  const all = useTenant((s) => s.session?.branchAccess.all === true);
  const hasCredit = useGstCredit();
  const whyNone = useWhyNoCredit();
  const changed = useChanged();
  const file = useRef<HTMLInputElement>(null);
  const [params, setParams] = useSearchParams();
  const [list, setList] = useState<List>('waiting');
  const [q, setQ] = useState('');
  const [found, setFound] = useState(false);
  const [page, setPage] = useState(1);
  const [chosen, setChosen] = useState<Map<string, GstCredit>>(new Map());
  const [claiming, setClaiming] = useState(false);
  const [statement, setStatement] = useState<Statement | null>(null);
  const dq = useDebounced(q);
  const open = params.get('open');
  const show = (id: string | null) => setParams(id ? { open: id } : {}, { replace: true });

  const credits = useQuery({
    queryKey: ['gst-credits', list, dq, found, page],
    queryFn: () => tenantApi.get<Page>('/gst-credits', { list, q: dq, found: found && list === 'waiting' ? '1' : undefined, page }),
    placeholderData: (p) => p,
  });
  const statements = useQuery({ queryKey: ['gst-statements'], queryFn: () => tenantApi.get<{ items: Statement[] }>('/gst-statements'), enabled: all });
  const read = useMutation({
    mutationFn: (text: string) => tenantApi.postText<{ outcome: string; month: string; added: number; missing: number; leftOut: unknown[] }>('/gst-statements', text),
    onSuccess: (r) => {
      changed();
      setChosen(new Map());
      if (r.outcome === 'same') toast.success(`This file for ${monthName(r.month)} was read before`);
      else toast.success(`GSTR-2B for ${monthName(r.month)}: ${countOf(r.added, 'bill or note', 'bills and notes')} read${r.missing ? `. ${countOf(r.missing, 'bill')} still missing: read the other parts of the file too` : ''}${r.leftOut.length ? '. Open it below: not everything in it was used' : ''}`);
    },
    onError: toast.error,
  });
  const pick = async (f?: File) => {
    if (!f) return;
    if (/\.(xlsx?|zip|pdf|csv)$/i.test(f.name)) return toast.error(/zip$/i.test(f.name) ? 'Unpack the ZIP first, then choose the JSON file inside' : 'Choose the JSON file of GSTR-2B from the GST portal, not the Excel or PDF one');
    if (f.size > 10 * 1024 * 1024) return toast.error('This file is larger than 10 MB. Download it from the portal in parts.');
    read.mutate(await f.text());
  };

  const d = credits.data;
  const s = d?.summary;
  const items = d?.items ?? [];
  const canChoose = manage && list === 'waiting';
  const free = items.filter((c) => c.claimableMinor > 0);
  const picked = [...chosen.values()];
  const pickedMinor = picked.reduce((a, c) => a + c.claimableMinor, 0);
  const choose = (cs: GstCredit[], on: boolean) => setChosen((m) => { const n = new Map(m); cs.forEach((c) => (on ? n.set(c.id, c) : n.delete(c.id))); return n; });
  const go = (l: List) => { setList(l); setPage(1); setChosen(new Map()); };

  return (
    <>
      <PageHeader title="GST on purchases" description="GST you paid to suppliers waits here until you claim it. Only what you claim lowers the GST to pay."
        actions={manage && all && (
          <>
            <input ref={file} type="file" accept=".json,application/json" className="sr-only" aria-label="Choose the GSTR-2B file" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
            <Button variant="primary" icon={<FileJson className="size-4" />} loading={read.isPending} onClick={() => file.current?.click()}>Read GSTR-2B</Button>
          </>
        )} />
      {!hasCredit && <p className="mb-4 rounded-control border border-line bg-sunken px-4 py-2.5 text-[13px] text-ink-2">{whyNone}: GST on new purchases is part of the cost. Goods you sell on as they are can be an exception.</p>}
      {s && (
        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <StatTile label="Waiting" tone="warning" icon={<Hourglass className="size-4" />} value={money(s.waitingMinor)} sub="Not taken off the GST to pay" />
          <StatTile label="Claimed" tone="brand" icon={<HandCoins className="size-4" />} value={money(s.claimedMinor)} sub="Taken off the GST to pay" />
          <StatTile label="Given back" tone="accent" icon={<Undo2 className="size-4" />} value={money(s.givenBackMinor)} sub="Comes back once the supplier is paid" />
        </div>
      )}
      {!!s?.soon.count && <Note tone="warning">The last day to claim {money(s.soon.amountMinor)} of {countOf(s.soon.count, 'purchase')} is {date(s.soon.until)}. It is earlier if you file the annual return before.</Note>}
      {!!s?.late.count && <Note tone="danger">{money(s.late.amountMinor)} of {countOf(s.late.count, 'purchase')} was not claimed in time. <button className="font-medium underline" onClick={() => go('late')}>Look at them</button></Note>}

      {!!statements.data?.items.length && (
        <Panel className="mb-4" title="GSTR-2B read here">
          <ul className="flex flex-wrap gap-2">
            {statements.data.items.slice(0, 12).map((x) => (
              <li key={x.id}>
                <button onClick={() => setStatement(x)} className="rounded-control border border-line bg-solid px-3 py-1.5 text-left text-[13px] hover:border-brand">
                  <span className="block font-medium">{monthName(x.month)}</span>
                  <span className="block text-2xs text-ink-3">{countOf(x.readCount, 'bill')}, file of {date(x.generatedOn)}{x.missing ? <b className="text-warning"> · {x.missing} missing</b> : x.leftOut.length ? <b className="text-warning"> · not all used</b> : null}</span>
                </button>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <Panel flush>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <Tabs value={list} onChange={go} items={[{ value: 'waiting', label: 'Waiting' }, { value: 'claimed', label: 'Claimed' }, { value: 'unpaid', label: 'Unpaid for 180 days' }, { value: 'given_back', label: 'Given back' }, { value: 'late', label: 'Too late' }, { value: 'all', label: 'All' }]} />
          <SearchInput value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Purchase, supplier or their bill no." />
          {list === 'waiting' && <Checkbox label="Only bills found in GSTR-2B" checked={found} onChange={(e) => { setFound(e.target.checked); setPage(1); }} />}
        </div>
        {credits.isError ? <ErrorState error={credits.error} onRetry={() => credits.refetch()} /> : !d ? <TableSkeleton rows={5} /> : !items.length ? (
          <EmptyState title={EMPTY[list]} body={list === 'waiting' && !found ? 'The GST of every new purchase appears here. Purchases from before this page existed stay counted as they were.' : undefined} />
        ) : (
          <>
            <Table>
              <thead><tr>
                {canChoose && <Th className="w-10"><input type="checkbox" aria-label="Choose all on this page" className="size-4 accent-brand" disabled={!free.length} checked={free.length > 0 && free.every((c) => chosen.has(c.id))} onChange={(e) => choose(free, e.target.checked)} /></Th>}
                <Th>Purchase</Th><Th>Bill date</Th><Th>GSTR-2B</Th><Th align="right">{list === 'claimed' ? 'Claimed' : list === 'given_back' ? 'Given back' : list === 'unpaid' ? 'To give back' : 'Waiting'}</Th><Th align="right">{list === 'waiting' ? 'Can be claimed' : 'GST of the bill'}</Th><Th>{list === 'claimed' || list === 'unpaid' ? 'Unpaid' : 'Last day'}</Th>
              </tr></thead>
              <tbody>
                {items.map((c) => (
                  <Tr key={c.id} selected={chosen.has(c.id)} onClick={() => show(c.id)}>
                    {canChoose && <Td onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label={`Choose ${c.number}`} className="size-4 accent-brand" disabled={!c.claimableMinor} checked={chosen.has(c.id)} onChange={(e) => choose([c], e.target.checked)} /></Td>}
                    <Td><p className="font-medium">{c.supplierName}</p><p className="text-2xs text-ink-3"><span className="font-mono">{c.number}</span>{c.supplierInvoiceNo ? ` · their bill ${c.supplierInvoiceNo}` : ''}</p></Td>
                    <Td className="whitespace-nowrap">{date(c.billDate)}</Td>
                    <Td><Badge tone={CREDIT_FOUND[c.match.result].tone}>{CREDIT_FOUND[c.match.result].label}</Badge></Td>
                    <Td align="right" className="font-medium">{money(list === 'claimed' ? c.claimedMinor : list === 'given_back' ? c.givenBackMinor : list === 'unpaid' ? c.toGiveBackMinor : c.waitingMinor)}</Td>
                    <Td align="right">{money(list === 'waiting' ? c.claimableMinor : taxTotal(c.bill))}</Td>
                    <Td className="whitespace-nowrap text-ink-2">{list === 'claimed' || list === 'unpaid' ? (c.unpaidMinor ? money(c.unpaidMinor) : '—') : <span className={c.late ? 'text-danger' : ''}>{date(c.claimUntil)}</span>}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
            {d.more && <p className="border-t border-line px-4 py-2 text-[12.5px] text-ink-3">Only the 2,000 oldest purchases were looked at. Claim these first, or search for a supplier.</p>}
            <Pager page={page} total={d.total} limit={d.limit} onPage={setPage} />
          </>
        )}
      </Panel>
      <p className="mt-3 text-[12.5px] text-ink-3">{CREDIT_DISCLAIMER}</p>

      {picked.length > 0 && canChoose && (
        <div role="region" aria-label="Chosen purchases" className="sticky bottom-3 z-10 mt-4 flex flex-wrap items-center gap-3 rounded-panel border border-line bg-solid px-4 py-3 shadow-[var(--shadow-lift)]">
          <p className="text-[13.5px]"><b>{countOf(picked.length, 'purchase')}</b> chosen, <b className="tabular">{money(pickedMinor)}</b> GST</p>
          <div className="ml-auto flex gap-2"><Button onClick={() => setChosen(new Map())}>Clear</Button><Button variant="primary" onClick={() => setClaiming(true)}>Claim…</Button></div>
        </div>
      )}
      {claiming && <ClaimDialog items={picked} onClose={() => setClaiming(false)} onDone={() => { setClaiming(false); setChosen(new Map()); changed(); }} />}
      {open && <CreditDrawer id={open} manage={manage} onClose={() => show(null)} />}
      {statement && <StatementDrawer s={statement} onClose={() => setStatement(null)} />}
    </>
  );
}

const EMPTY: Record<List, string> = { waiting: 'No GST is waiting', claimed: 'Nothing claimed yet', unpaid: 'No claimed bill is unpaid for more than 180 days', given_back: 'Nothing was given back', late: 'Nothing is too late', lost: 'Nothing was lost', all: 'No purchases with GST yet' };
const Note = ({ tone, children }: { tone: 'warning' | 'danger'; children: React.ReactNode }) => <div role="status" className={`mb-4 rounded-control px-4 py-2.5 text-[13px] ${tone === 'danger' ? 'bg-danger-soft' : 'bg-warning-soft'}`}>{children}</div>;

function MonthField({ months, value, onChange }: { months: string[]; value: string; onChange: (m: string) => void }) {
  return <Field label="In the GST return for" className="max-w-xs">{(f) => <Select {...f} value={value} onChange={(e) => onChange(e.target.value)}>{months.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}</Select>}</Field>;
}

export function ClaimDialog({ items, onClose, onDone }: { items: GstCredit[]; onClose: () => void; onDone: () => void }) {
  const months = useMemo(() => returnMonths(items), [items]);
  const [month, setMonth] = useState(() => likelyMonth(months));
  const [received, setReceived] = useState(false);
  const [forBusiness, setForBusiness] = useState(false);
  const [seen, setSeen] = useState(false);
  const missing = items.filter((c) => c.match.result === 'missing').length;
  const total = items.reduce((a, c) => a + c.claimableMinor, 0);
  const say = claimQuestions(items.length, missing);
  const claim = useMutation({
    mutationFn: () => postOnce('/gst-credits/claim', { items: items.map((c) => ({ creditId: c.id, amountMinor: c.claimableMinor })), returnMonth: month, received, forBusiness, seenOnPortal: missing > 0 && seen }),
    onSuccess: () => { toast.success(`${money(total)} claimed for ${monthName(month)}`); onDone(); },
    onError: toast.error,
  });
  return (
    <Dialog open wide onClose={onClose} title={`Claim ${money(total)} GST of ${countOf(items.length, 'purchase')}?`}
      footer={<><Button onClick={onClose}>Not now</Button><Button variant="primary" loading={claim.isPending} disabled={!received || !forBusiness || (missing > 0 && !seen)} onClick={() => claim.mutate()}>Claim for {monthName(month)}</Button></>}>
      <div className="space-y-4 text-[13.5px]">
        <MonthField months={months} value={month} onChange={setMonth} />
        <div className="space-y-2.5">
          <Checkbox label={say.received} checked={received} onChange={(e) => setReceived(e.target.checked)} />
          <Checkbox label={say.forBusiness} description={say.forBusinessHint} checked={forBusiness} onChange={(e) => setForBusiness(e.target.checked)} />
          {say.seen && <Checkbox label={say.seen} description={say.seenHint} checked={seen} onChange={(e) => setSeen(e.target.checked)} />}
        </div>
        <p className="text-[12.5px] text-ink-3">{say.note}</p>
      </div>
    </Dialog>
  );
}

function CreditDrawer({ id, manage, onClose }: { id: string; manage: boolean; onClose: () => void }) {
  const changed = useChanged();
  const q = useQuery({ queryKey: ['gst-credits', 'one', id], queryFn: () => tenantApi.get<GstCredit & { entries: Entry[] }>(`/gst-credits/${id}`) });
  const [ask, setAsk] = useState<{ what: 'claim' } | CreditStepAsk | null>(null);
  const c = q.data;
  const rows: [string, React.ReactNode][] = c ? [
    ['Supplier', c.supplierName], ['Their GSTIN', c.supplierGstin ?? '—'], ['Their bill', c.supplierInvoiceNo ?? 'No number entered'], ['Bill date', date(c.billDate)],
    ['Purchase', c.receiptId ? <Link key="p" className="text-brand hover:underline" to={`/app/purchases/${c.receiptId}`}>{c.number}</Link> : c.number], ['Last day to claim', date(c.claimUntil)],
    ...(c.unpaidMinor ? [['Unpaid', money(c.unpaidMinor)] as [string, React.ReactNode]] : []),
  ] : [];
  const doc = c?.match.document;
  return (
    <Drawer open onClose={onClose} title={c ? c.supplierName : 'GST of a purchase'} subtitle={c?.number}
      footer={manage && c ? (
        <>
          {c.waitingMinor > 0 && !c.late && <Button onClick={() => setAsk({ what: 'goods' })}>Goods are gone</Button>}
          {c.waitingMinor > 0 && c.late && <Button variant="primary" onClick={() => setAsk({ what: 'late' })}>Book as a cost</Button>}
          {c.toGiveBackMinor > 0 && <Button variant="primary" onClick={() => setAsk({ what: 'give-back' })}>Give back {money(c.toGiveBackMinor)}</Button>}
          {c.claimAgainMinor > 0 && <Button variant="primary" onClick={() => setAsk({ what: 'claim-again' })}>Claim {money(c.claimAgainMinor)} again</Button>}
          {c.claimableMinor > 0 && <Button variant="primary" onClick={() => setAsk({ what: 'claim' })}>Claim {money(c.claimableMinor)}</Button>}
        </>
      ) : undefined}>
      {q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !c ? <TableSkeleton rows={4} /> : (
        <div className="space-y-5">
          <Meta items={rows} />
          <section>
            <h3 className="mb-2 text-[13.5px] font-semibold">Compared with GSTR-2B</h3>
            <p className="mb-2 text-[13px]"><Badge tone={CREDIT_FOUND[c.match.result].tone}>{CREDIT_FOUND[c.match.result].label}</Badge>{doc && <span className="ml-2 text-ink-3">{monthName(doc.month)}</span>}</p>
            {creditRemark(c.match, c.supplierInvoiceNo) && <p className="mb-2 text-[13px] text-ink-2">{creditRemark(c.match, c.supplierInvoiceNo)}</p>}
            <Table>
              <thead><tr><Th>Tax</Th><Th align="right">Our purchase</Th><Th align="right">GSTR-2B</Th></tr></thead>
              <tbody>{(['cgst', 'sgst', 'igst', 'cess'] as const).filter((h) => c.bill[h] || doc?.tax[h]).map((h) => <Tr key={h}><Td>{h === 'cess' ? 'Cess' : h.toUpperCase()}</Td><Td align="right">{money(c.bill[h])}</Td><Td align="right">{doc ? money(doc.tax[h]) : '—'}</Td></Tr>)}</tbody>
            </Table>
          </section>
          <section>
            <h3 className="mb-2 text-[13.5px] font-semibold">What happened</h3>
            <Meta items={[['Waiting', money(c.waitingMinor)], ['Claimed', money(c.claimedMinor)], ...(c.givenBackMinor ? [['Given back', money(c.givenBackMinor)] as [string, React.ReactNode]] : []), ...(c.lostMinor ? [['Booked as a cost', money(c.lostMinor)] as [string, React.ReactNode]] : [])]} />
            {c.toGiveBackMinor > 0 && <Note tone="warning">{giveBackNote(c.toGiveBackMinor)}</Note>}
            <ol className="mt-3 divide-y divide-line text-[13px]">
              {c.entries.map((e) => (
                <li key={e.id} className="flex items-start gap-3 py-2">
                  <span className="min-w-0 flex-1"><b className="font-medium">{CREDIT_STEP[e.step] ?? e.step}</b>{e.returnMonth ? ` · ${monthName(e.returnMonth)}` : ''}<span className="block text-2xs text-ink-3">{date(e.createdAt)}{e.createdByName ? ` · ${e.createdByName}` : ''}{e.reason ? ` · ${e.reason}` : ''}</span>
                    {manage && e.step === 'claim' && !e.takenBack && <button className="mt-0.5 text-2xs font-medium text-brand hover:underline" onClick={() => setAsk({ what: 'unclaim', entry: e })}>Take this claim back</button>}</span>
                  <span className={`tabular ${e.takenBack ? 'text-ink-3 line-through' : ''}`}>{money(e.totalMinor)}</span>
                </li>
              ))}
            </ol>
          </section>
        </div>
      )}
      {c && ask?.what === 'claim' && <ClaimDialog items={[c]} onClose={() => setAsk(null)} onDone={() => { setAsk(null); changed(); }} />}
      {c && ask && ask.what !== 'claim' && <StepDialog c={c} ask={ask} onClose={() => setAsk(null)} onDone={() => { setAsk(null); changed(); }} />}
    </Drawer>
  );
}

function StepDialog({ c, ask, onClose, onDone }: { c: GstCredit; ask: CreditStepAsk; onClose: () => void; onDone: () => void }) {
  const months = useMemo(() => returnMonths([c]), [c]);
  const [month, setMonth] = useState(() => likelyMonth(months));
  const [reason, setReason] = useState('');
  const step = creditStep(ask, c, date(c.claimUntil));
  const withMonth = step.asks === 'month';
  const go = useMutation({
    mutationFn: () => tenantApi.post(step.path, step.send({ month, reason })),
    onSuccess: () => { toast.success('Saved'); onDone(); },
    onError: toast.error,
  });
  return (
    <Dialog open onClose={onClose} title={step.title} tone={withMonth ? undefined : 'danger'} footer={<><Button onClick={onClose}>Not now</Button><Button variant={withMonth ? 'primary' : 'danger'} loading={go.isPending} disabled={step.asks === 'reason' && reason.trim().length < 3} onClick={() => go.mutate()}>{step.button}</Button></>}>
      <div className="space-y-3 text-[13.5px]">
        <p>{step.body}</p>
        {withMonth && <MonthField months={months} value={month} onChange={setMonth} />}
        {step.asks === 'reason' && <Field label="Reason">{({ invalid, ...f }) => <Input {...f} aria-invalid={invalid || undefined} value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder={ask.what === 'goods' ? 'What happened to the goods' : 'Why it is taken back'} />}</Field>}
      </div>
    </Dialog>
  );
}

function StatementDrawer({ s, onClose }: { s: Statement; onClose: () => void }) {
  const [show, setShow] = useState<'unknown' | 'unavailable' | 'notes'>('unknown');
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: ['gst-statements', s.id, show, page], queryFn: () => tenantApi.get<{ items: Doc[]; total: number; limit: number }>(`/gst-statements/${s.id}/documents`, { show, page }), placeholderData: (p) => p });
  return (
    <Drawer open onClose={onClose} width={640} title={`GSTR-2B for ${monthName(s.month)}`} subtitle={`${s.gstin} · ${countOf(s.readCount, 'bill')} · file of ${date(s.generatedOn)}`}>
      {s.missing > 0 && <Note tone="warning">{countOf(s.missing, 'bill')} of this month {s.missing === 1 ? 'is' : 'are'} missing. The file seems to have more parts: read them too.</Note>}
      {s.leftOut.length > 0 && (
        <Note tone="warning">
          <p className="font-medium">Not used or not checked by the program. Look at these on the portal:</p>
          <ul className="mt-1 list-disc pl-5">{s.leftOut.map((x) => <li key={x.section}>{statementNote(x)}</li>)}</ul>
        </Note>
      )}
      <Tabs value={show} onChange={(v) => { setShow(v); setPage(1); }} items={[{ value: 'unknown', label: 'Not in your purchases' }, { value: 'unavailable', label: 'Without credit' }, { value: 'notes', label: 'Credit and debit notes' }]} />
      <p className="my-3 text-[13px] text-ink-3">{show === 'unknown' ? 'Bills a supplier reported for you that are not entered as a purchase. They can be expenses, goods still on the way, or a mistake of the supplier.' : show === 'unavailable' ? 'The portal says that these give no credit, or that it must be given back.' : 'Compare these with your purchase returns. The program changes nothing by itself.'}</p>
      {q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data ? <TableSkeleton rows={4} /> : !q.data.items.length ? <EmptyState title="None" /> : (
        <>
          <Table>
            <thead><tr><Th>Supplier</Th><Th>Number</Th><Th>Date</Th><Th align="right">GST</Th></tr></thead>
            <tbody>{q.data.items.map((x) => <Tr key={x.id}><Td><p className="font-medium">{x.supplierName || '—'}</p><p className="font-mono text-2xs text-ink-3">{x.supplierGstin}</p></Td><Td className="font-mono">{x.number}{x.kind === 'credit_note' ? <span className="block font-sans text-2xs text-ink-3">Credit note</span> : x.kind === 'debit_note' ? <span className="block font-sans text-2xs text-ink-3">Debit note</span> : null}</Td><Td className="whitespace-nowrap">{date(x.date)}</Td><Td align="right">{x.available === 'reversed' && !taxTotal(x) ? 'Not stated' : money(taxTotal(x))}</Td></Tr>)}</tbody>
          </Table>
          <Pager page={page} total={q.data.total} limit={q.data.limit} onPage={setPage} />
        </>
      )}
    </Drawer>
  );
}

/** On the page of a purchase: where its GST stands. */
export function PurchaseGst({ receiptId }: { receiptId: string }) {
  const can = useCan();
  const q = useQuery({ queryKey: ['gst-credits', 'of', receiptId], queryFn: () => tenantApi.get<Page>('/gst-credits', { list: 'all', receiptId }), enabled: can('accounting.gst.view') });
  const c = q.data?.items[0];
  if (!c) return null;
  return (
    <Panel title="GST of this purchase" actions={<Link className="text-[13px] font-medium text-brand hover:underline" to={`/app/gst-credit?open=${c.id}`}>Open</Link>}>
      <Meta items={[['Waiting', money(c.waitingMinor)], ['Claimed', money(c.claimedMinor)], ...(c.givenBackMinor ? [['Given back', money(c.givenBackMinor)] as [string, React.ReactNode]] : []), ...(c.lostMinor ? [['Booked as a cost', money(c.lostMinor)] as [string, React.ReactNode]] : []), ['GSTR-2B', <Badge key="b" tone={CREDIT_FOUND[c.match.result].tone}>{CREDIT_FOUND[c.match.result].label}</Badge>]]} />
    </Panel>
  );
}
