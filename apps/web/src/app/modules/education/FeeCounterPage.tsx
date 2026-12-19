import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, IndianRupee, Printer, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { tenantApi } from '../../../lib/api';
import { date, money } from '../../../lib/format';
import { cn } from '../../../lib/cn';
import { useCan, useTenant } from '../../../lib/session';
import { Badge, Button, Checkbox, EmptyState, ErrorState, Kbd, MoneyInput, PageHeader, Panel, Skeleton, toast, useDebounced } from '../../../ui';
import { type BillQuote, PaymentsEditor, type PayRow, QuoteBreakup, newKey, toPayments } from '../restaurant/payments';
import { type Enrolment, type Student, instalmentState, outstanding } from './shared';

interface Profile { student: Student; payer: { _id: string; name: string; phone?: string } | null; enrolments: Enrolment[] }
type Hit = Student & { batches: string[]; balanceMinor: number; overdueMinor: number };

/** The front-office counter: find a student, tick instalments (or type an amount), take payment, print the receipt. */
export function FeeCounterPage() {
  const [params, setParams] = useSearchParams();
  const studentId = params.get('student');
  return (
    <>
      <PageHeader title="Fee counter" description="Each collection is a paid tax invoice in the payer's name, posted to the books as it is saved." />
      <div className="grid gap-4 lg:grid-cols-[340px_1fr]">
        <StudentFinder selected={studentId} onPick={(id) => setParams(id ? { student: id } : {})} />
        {studentId ? <Collect key={studentId} studentId={studentId} /> : <Panel><EmptyState icon={<IndianRupee className="size-6" />} title="Find a student" body="Search by name, admission number or the guardian's phone. Students with dues are listed first." /></Panel>}
      </div>
    </>
  );
}

function StudentFinder({ selected, onPick }: { selected: string | null; onPick: (id: string | null) => void }) {
  const branchId = useTenant((s) => s.branchId);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const dq = useDebounced(q, 200);
  const input = useRef<HTMLInputElement>(null);
  const list = useQuery({ queryKey: ['edu-students', 'counter', branchId, dq], queryFn: () => tenantApi.get<{ items: Hit[] }>('/education/students', { branchId: branchId ?? undefined, q: dq, status: 'active', limit: 40 }), placeholderData: (p) => p });
  const items = useMemo(() => [...(list.data?.items ?? [])].sort((a, b) => b.overdueMinor - a.overdueMinor || b.balanceMinor - a.balanceMinor), [list.data]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'F2') { e.preventDefault(); input.current?.focus(); } };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);
  return (
    <Panel flush className="self-start">
      <div className="border-b border-line p-3">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-3" />
          <input ref={input} autoFocus value={q} onChange={(e) => (setQ(e.target.value), setActive(0))} placeholder="Student, adm. no or phone" aria-label="Find student"
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, items.length - 1)); }
              if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
              if (e.key === 'Enter' && items[active]) { e.preventDefault(); onPick(items[active]._id); }
            }}
            className="h-10 w-full rounded-control border border-line-strong bg-solid/90 pr-12 pl-9 focus:border-brand focus:ring-4 focus:ring-brand/15 focus:outline-none" />
          <span className="absolute top-1/2 right-2 -translate-y-1/2"><Kbd>F2</Kbd></span>
        </div>
      </div>
      {list.isLoading ? <div className="space-y-2 p-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-11" />)}</div>
        : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} />
        : !items.length ? <p className="p-4 text-[13px] text-ink-3">No student matches.</p>
        : (
          <ul role="listbox" aria-label="Students" className="max-h-[640px] divide-y divide-line overflow-y-auto">
            {items.map((s, i) => (
              <li key={s._id} role="option" aria-selected={selected === s._id}>
                <button onClick={() => onPick(s._id)} onMouseEnter={() => setActive(i)} className={cn('flex w-full items-center gap-2 px-4 py-2 text-left', (selected === s._id) && 'bg-brand-soft/70', i === active && selected !== s._id && 'bg-brand-soft/30')}>
                  <span className="min-w-0 flex-1"><span className="block truncate font-medium">{s.name}</span><span className="block truncate text-2xs text-ink-3">{s.admissionNo} · {s.batches.join(', ') || 'no batch'}</span></span>
                  <span className="text-right text-2xs tabular">{s.overdueMinor > 0 ? <span className="font-semibold text-danger">{money(s.overdueMinor)} overdue</span> : s.balanceMinor > 0 ? <span className="text-ink-3">{money(s.balanceMinor)} due later</span> : <span className="text-positive">Paid up</span>}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
    </Panel>
  );
}

function Collect({ studentId }: { studentId: string }) {
  const qc = useQueryClient();
  const can = useCan();
  const q = useQuery({ queryKey: ['edu-student', studentId], queryFn: () => tenantApi.get<Profile>(`/education/students/${studentId}`) });
  const open = (q.data?.enrolments ?? []).filter((e) => e.status === 'active' && e.netFeeMinor > e.paidMinor);
  const [enrolmentId, setEnrolmentId] = useState<string | null>(null);
  const enrolment = open.find((e) => e._id === enrolmentId) ?? open[0];
  const [ticked, setTicked] = useState<Record<string, number | null>>({});
  const [rows, setRows] = useState<PayRow[]>([{ method: 'cash', amountMinor: null }]);
  const [key, setKey] = useState(newKey);
  const [done, setDone] = useState<{ _id: string; number: string; totalMinor: number } | null>(null);
  // Default: tick everything due up to today (or the next instalment if nothing is due yet).
  useEffect(() => {
    if (!enrolment) return;
    const now = new Date();
    const pending = enrolment.instalments.filter((i) => outstanding(i) > 0).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    const due = pending.filter((i) => new Date(i.dueDate) <= now);
    setTicked(Object.fromEntries((due.length ? due : pending.slice(0, 1)).map((i) => [i._id, outstanding(i)])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enrolment?._id, enrolment?.paidMinor]);
  const allocations = Object.entries(ticked).filter(([, v]) => (v ?? 0) > 0).map(([instalmentId, amountMinor]) => ({ instalmentId, amountMinor: amountMinor! }));
  const sum = allocations.reduce((a, x) => a + x.amountMinor, 0);
  const quote = useQuery({
    queryKey: ['edu-fee-quote', enrolment?._id, allocations],
    queryFn: () => tenantApi.post<BillQuote & { allocations: unknown[] }>('/education/fees/collect', { enrolmentId: enrolment!._id, allocations, preview: true }),
    enabled: !!enrolment && allocations.length > 0,
    placeholderData: (p) => p,
  });
  const total = quote.data?.totalMinor ?? sum;
  useEffect(() => { setRows((r) => (r.length === 1 ? [{ ...r[0]!, amountMinor: total || null }] : r)); }, [total]);
  const paid = rows.reduce((a, r) => a + (r.amountMinor ?? 0), 0);
  const collect = useMutation({
    mutationFn: () => tenantApi.post<{ _id: string; number: string; totalMinor: number }>('/education/fees/collect', { enrolmentId: enrolment!._id, allocations, payments: toPayments(rows).payments }, { 'Idempotency-Key': key }),
    onSuccess: (inv) => {
      setDone(inv);
      toast.success(`Receipt ${inv.number} — ${money(inv.totalMinor)}`);
      setKey(newKey());
      setRows([{ method: 'cash', amountMinor: null }]);
      void qc.invalidateQueries({ queryKey: ['edu-student', studentId] });
      void qc.invalidateQueries({ queryKey: ['edu-students'] });
      void qc.invalidateQueries({ queryKey: ['edu-dues'] });
    },
    onError: (e) => toast.error(e),
  });
  const ready = can('education.fee.create') && !!enrolment && allocations.length > 0 && !quote.isFetching && !!quote.data && paid === total;
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'F9' && ready && !collect.isPending) { e.preventDefault(); collect.mutate(); } };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [ready, collect]);
  if (q.isLoading) return <Skeleton className="h-96" />;
  if (q.isError || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const { student: s, payer } = q.data;
  return (
    <div className="space-y-4">
      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <Link to={`/app/students/${s._id}`} className="text-[16px] font-semibold hover:text-brand">{s.name}</Link>
            <p className="text-[13px] text-ink-3">{s.admissionNo} · payer {payer?.name ?? '—'}{payer?.phone ? ` · ${payer.phone}` : ''}</p>
          </div>
          {open.length > 1 && (
            <div className="flex gap-1" role="tablist" aria-label="Enrolment">
              {open.map((e) => <Button key={e._id} size="sm" variant={enrolment?._id === e._id ? 'primary' : 'secondary'} onClick={() => setEnrolmentId(e._id)}>{e.batchName}</Button>)}
            </div>
          )}
        </div>
      </Panel>
      {done && (
        <div role="status" className="anim-rise glass flex flex-wrap items-center gap-3 rounded-panel border border-positive/30 p-4">
          <CheckCircle2 className="size-5 text-positive" />
          <span className="flex-1">Receipt <b>{done.number}</b> saved for {money(done.totalMinor)}.</span>
          <Link to={`/app/print/sale/${done._id}`} target="_blank"><Button icon={<Printer className="size-4" />}>Print receipt</Button></Link>
          <Link to={`/app/sales/${done._id}`}><Button variant="ghost">Open invoice</Button></Link>
        </div>
      )}
      {!enrolment ? (
        <Panel><EmptyState icon={<CheckCircle2 className="size-6 text-positive" />} title="Nothing due" body={`${s.name} has no unpaid fee.`} /></Panel>
      ) : (
        <div className="grid items-start gap-4 xl:grid-cols-[1fr_440px]">
          <Panel flush title={`${enrolment.batchName} · instalments`}>
            <ul className="divide-y divide-line">
              {enrolment.instalments.map((i) => {
                const o = outstanding(i);
                const st = instalmentState(i);
                const on = ticked[i._id] !== undefined;
                return (
                  <li key={i._id} className={cn('flex items-center gap-3 px-4 py-2.5', o <= 0 && 'opacity-60')}>
                    <Checkbox disabled={o <= 0} checked={on} onChange={() => setTicked((t) => { const n = { ...t }; if (on) delete n[i._id]; else n[i._id] = o; return n; })}
                      label={<span className="font-medium">{i.label}</span>} description={`due ${date(i.dueDate)} · ${money(i.amountMinor)}${i.paidMinor ? ` · ${money(i.paidMinor)} paid` : ''}`} className="flex-1" />
                    <Badge tone={st.tone}>{st.label}</Badge>
                    {on ? <MoneyInput aria-label={`Amount for ${i.label}`} className="w-32" value={ticked[i._id]} onChange={(v) => setTicked((t) => ({ ...t, [i._id]: v }))} invalid={(ticked[i._id] ?? 0) > o} /> : <span className="w-32 text-right tabular text-ink-3">{o > 0 ? money(o) : '—'}</span>}
                  </li>
                );
              })}
            </ul>
            {allocations.some((a) => a.amountMinor > outstanding(enrolment.instalments.find((i) => i._id === a.instalmentId)!)) && <p role="alert" className="px-4 pb-3 text-[12px] text-danger">An amount is more than that instalment's balance.</p>}
          </Panel>
          <Panel title="Payment">
            {allocations.length === 0 ? <p className="text-[13px] text-ink-3">Tick an instalment to collect.</p> : (
              <div className="space-y-4">
                {quote.isError ? <ErrorState error={quote.error} /> : <QuoteBreakup q={quote.data} label="Collect" />}
                <PaymentsEditor rows={rows} onChange={setRows} dueMinor={total} />
                {paid !== total && <p className="text-[12px] text-warning">Fee receipts are collected in full: payments must equal {money(total)}. Lower an instalment amount to take a part payment.</p>}
                <Button size="lg" variant="primary" className="w-full" disabled={!ready} loading={collect.isPending} onClick={() => collect.mutate()}>Collect {money(total)} <Kbd>F9</Kbd></Button>
              </div>
            )}
          </Panel>
        </div>
      )}
    </div>
  );
}
