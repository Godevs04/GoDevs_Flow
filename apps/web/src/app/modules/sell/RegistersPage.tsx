import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowDownLeft, ArrowUpRight, Lock, PencilLine, PlayCircle, Wallet } from 'lucide-react';
import { useState } from 'react';
import { ApiError, postOnce, tenantApi } from '../../../lib/api';
import { dateTime, money, relative } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import { Badge, Button, Dialog, Drawer, EmptyState, ErrorState, Field, Input, Meta, MoneyInput, PageHeader, Pager, Panel, Skeleton, StatTile, Table, TableSkeleton, Td, Th, Tr, toast } from '../../../ui';
import { useCashQuestion } from '../cash';
import { METHOD_LABEL } from './shared';

interface Shift {
  id: string; branchId: string; register: string; status: 'open' | 'closed'; openedByName?: string; openedAt: string; openingFloatMinor: number;
  cashMovements?: { id: string; kind: 'in' | 'out'; amountMinor: number; label: string; reason: string; at: string; by?: string }[];
  finalCountedCashMinor?: number | null; finalDifferenceMinor?: number | null;
  corrections?: { id: string; previousCountedCashMinor: number; countedCashMinor: number; reason: string; byName?: string; at: string }[];
  closedByName?: string; closedAt?: string; countedCashMinor?: number; expectedCashMinor?: number; differenceMinor?: number; totals?: Record<string, number>; billCount?: number; note?: string;
}
interface ShiftDetail { shift: Shift; totals: { byMethod: Record<string, number>; bills: number }; expectedCashMinor: number; breakdown: { key: string; label: string; amountMinor: number }[] }

const diffTone = (d?: number | null) => (d === undefined || d === null ? 'neutral' : d === 0 ? 'positive' : d > 0 ? 'info' : 'danger') as 'neutral' | 'positive' | 'info' | 'danger';
const diffLabel = (d: number) => (d === 0 ? 'Balanced' : d > 0 ? `Over ${money(d)}` : `Short ${money(-d)}`);

export function RegistersPage() {
  const [pageNo, setPageNo] = useState(1);
  const list = useQuery({ queryKey: ['registers', pageNo], queryFn: () => tenantApi.get<{ items: Shift[]; mine: Shift | null; total: number; limit: number }>('/registers', { page: pageNo }), placeholderData: (p) => p });
  const branches = useTenant((s) => s.session?.branches ?? []);
  const [viewing, setViewing] = useState<string | null>(null);
  const bName = new Map(branches.map((b) => [b.id, b.name]));
  return (
    <>
      <PageHeader title="Cash registers" description="Open a shift with a float, record cash taken in or paid out, and close with a counted drawer." />
      {list.isLoading ? <Skeleton className="mb-4 h-44 w-full rounded-panel" /> : list.isError ? <Panel><ErrorState error={list.error} onRetry={() => list.refetch()} /></Panel> : (
        <AnimatePresence mode="wait">
          <motion.div key={list.data?.mine?.id ?? 'none'} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} className="mb-4">
            {list.data?.mine ? <MyShift shiftId={list.data.mine.id} /> : <OpenShift />}
          </motion.div>
        </AnimatePresence>
      )}
      <Panel flush title="Shift history">
        {list.isLoading ? <TableSkeleton cols={7} /> : !list.data?.items.length ? <EmptyState icon={<Wallet className="size-6" />} title="No shifts yet" body="Shifts you and your team open appear here with their cash count." /> : (
          <Table>
            <thead><tr><Th>Register</Th><Th>Cashier</Th><Th>Opened</Th><Th>Closed</Th><Th align="right">Bills</Th><Th align="right">Expected cash</Th><Th align="right">Counted</Th><Th>Result</Th></tr></thead>
            <tbody>
              {list.data.items.map((s) => (
                <Tr key={s.id} onClick={() => setViewing(s.id)}>
                  <Td><p className="font-medium">{s.register}</p><p className="text-2xs text-ink-3">{bName.get(s.branchId) ?? ''}</p></Td>
                  <Td>{s.openedByName ?? '—'}</Td>
                  <Td className="whitespace-nowrap text-ink-2">{dateTime(s.openedAt)}</Td>
                  <Td className="whitespace-nowrap text-ink-2">{s.status === 'open' ? <Badge tone="positive">Open</Badge> : dateTime(s.closedAt)}</Td>
                  <Td align="right">{s.billCount ?? '—'}</Td>
                  <Td align="right">{s.expectedCashMinor != null ? money(s.expectedCashMinor) : '—'}</Td>
                  <Td align="right">{s.finalCountedCashMinor != null ? money(s.finalCountedCashMinor) : '—'}</Td>
                  <Td>{s.status === 'closed' && s.finalDifferenceMinor != null ? <><Badge tone={diffTone(s.finalDifferenceMinor)}>{diffLabel(s.finalDifferenceMinor)}</Badge>{!!s.corrections?.length && <span className="ml-1.5 text-2xs text-ink-3">recounted</span>}</> : '—'}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
        {list.data && <Pager page={pageNo} total={list.data.total} limit={list.data.limit} onPage={setPageNo} />}
      </Panel>
      <ShiftDrawer id={viewing} onClose={() => setViewing(null)} />
    </>
  );
}

function OpenShift() {
  const qc = useQueryClient();
  const can = useCan();
  const branchId = useTenant((s) => s.branchId);
  const branch = useTenant((s) => s.session?.branches.find((b) => b.id === s.branchId));
  const [register, setRegister] = useState('Counter 1');
  const [float, setFloat] = useState<number | null>(0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const open = useMutation({
    mutationFn: () => tenantApi.post('/registers/open', { branchId, register, openingFloatMinor: float ?? 0 }),
    onSuccess: () => (toast.success(`${register} is open`), qc.invalidateQueries({ queryKey: ['registers'] })),
    onError: (e) => (e instanceof ApiError && e.details?.fields ? setErrors(e.details.fields) : toast.error(e)),
  });
  if (!can('pos.register.view')) return null;
  return (
    <div className="glass relative overflow-hidden rounded-panel p-5">
      <div className="relative flex flex-wrap items-end gap-4">
        <div className="mr-auto">
          <p className="flex items-center gap-2 text-[15px] font-semibold"><PlayCircle className="size-5 text-brand" /> Start your shift</p>
          <p className="mt-0.5 text-[13px] text-ink-3">at {branch?.name ?? 'this branch'}. Count the notes in the drawer and enter the float.</p>
        </div>
        <Field label="Register" error={errors.register}>{(f) => <Input {...f} className="w-44" value={register} onChange={(e) => setRegister(e.target.value)} />}</Field>
        <Field label="Opening float" error={errors.openingFloatMinor}>{(f) => <MoneyInput {...f} className="w-40" value={float} onChange={setFloat} />}</Field>
        <Button variant="primary" size="lg" loading={open.isPending} disabled={!branchId} onClick={() => open.mutate()}>Open register</Button>
      </div>
    </div>
  );
}

function MyShift({ shiftId }: { shiftId: string }) {
  const qc = useQueryClient();
  const d = useQuery({ queryKey: ['register', shiftId], queryFn: () => tenantApi.get<ShiftDetail>(`/registers/${shiftId}`), refetchInterval: 30_000 });
  const [cash, setCash] = useState<'in' | 'out' | null>(null);
  const [closing, setClosing] = useState(false);
  if (d.isLoading) return <Skeleton className="h-44 w-full rounded-panel" />;
  if (d.isError) return <Panel><ErrorState error={d.error} onRetry={() => d.refetch()} /></Panel>;
  const { shift, totals, expectedCashMinor, breakdown } = d.data!;
  const net = Object.values(totals.byMethod).reduce((a, v) => a + v, 0);
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
        <StatTile className="md:col-span-2" tone="brand" label={`${shift.register} · open ${relative(shift.openedAt)}`} value={money(expectedCashMinor)} icon={<Wallet className="size-4" />}
          sub="Cash that should be in the drawer">
          <Breakdown lines={breakdown} />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" icon={<ArrowDownLeft className="size-3.5" />} onClick={() => setCash('in')}>Cash in</Button>
            <Button size="sm" icon={<ArrowUpRight className="size-3.5" />} onClick={() => setCash('out')}>Pay out</Button>
            <Button size="sm" variant="primary" icon={<Lock className="size-3.5" />} onClick={() => setClosing(true)}>Close shift</Button>
          </div>
        </StatTile>
        <StatTile tone="accent" label="Collected this shift" value={money(net)} sub={`${totals.bills} bills, returns netted`} />
        <StatTile tone="neutral" label="By method" value={<span className="text-[14px] font-medium">{Object.keys(totals.byMethod).length ? '' : 'No sales yet'}</span>}>
          <ul className="space-y-0.5 text-[12.5px]">{Object.entries(totals.byMethod).map(([k, v]) => <li key={k} className="flex justify-between"><span className="text-ink-2">{METHOD_LABEL[k] ?? k}</span><span className="font-medium tabular">{money(v)}</span></li>)}</ul>
        </StatTile>
      </div>
      {!!shift.cashMovements?.length && (
        <Panel flush title="Cash in and out, apart from bills">
          <Table><tbody>{shift.cashMovements.map((m) => (
            <Tr key={m.id}><Td className="w-20">{m.kind === 'in' ? <Badge tone="positive">In</Badge> : <Badge tone="warning">Out</Badge>}</Td><Td>{m.reason}<span className="block text-2xs text-ink-3">{m.label}</span></Td><Td className="text-ink-3">{m.by} · {dateTime(m.at)}</Td><Td align="right" className="font-medium">{money(m.amountMinor)}</Td></Tr>
          ))}</tbody></Table>
        </Panel>
      )}
      {cash && <CashDialog kind={cash} shiftId={shiftId} onClose={() => setCash(null)} />}
      {closing && <CloseDialog shift={shift} expected={expectedCashMinor} onClose={() => setClosing(false)} onDone={() => { void qc.invalidateQueries({ queryKey: ['registers'] }); setClosing(false); }} />}
    </div>
  );
}

/** What the expected cash is made of, worked out by the server. */
function Breakdown({ lines }: { lines: ShiftDetail['breakdown'] }) {
  return <ul className="mb-3 space-y-0.5 text-[12.5px]">{lines.map((l) => <li key={l.key} className="flex justify-between gap-4"><span className="text-ink-2">{l.label}</span><span className="font-medium tabular">{money(l.amountMinor)}</span></li>)}</ul>;
}

function CashDialog({ kind, shiftId, onClose }: { kind: 'in' | 'out'; shiftId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [amount, setAmount] = useState<number | null>(null);
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const question = useCashQuestion();
  const save = useMutation({
    mutationFn: (answer: object | void) => postOnce(`/registers/${shiftId}/cash`, { kind, amountMinor: amount ?? 0, reason, ...answer }),
    onSuccess: () => (toast.success(kind === 'in' ? 'Cash added to drawer' : 'Pay-out recorded'), qc.invalidateQueries({ queryKey: ['register', shiftId] }), qc.invalidateQueries({ queryKey: ['registers'] }), onClose()),
    onError: (e) => { if (question.ask(e, (answer) => save.mutate(answer))) return; if (e instanceof ApiError && e.details?.fields) setErrors(e.details.fields); else toast.error(e); },
  });
  return (
    <>
    {question.dialog}
    <Dialog open onClose={onClose} title={kind === 'in' ? 'Cash into drawer' : 'Pay out from drawer'}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!amount || reason.trim().length < 3} loading={save.isPending} onClick={() => save.mutate()}>Record</Button></>}>
      <div className="grid gap-3">
        <Field label="Amount" error={errors.amountMinor}>{(f) => <MoneyInput {...f} autoFocus value={amount} onChange={setAmount} />}</Field>
        <Field label="Reason" error={errors.reason}>{(f) => <Input {...f} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={kind === 'in' ? 'Change from bank' : 'Milk & tea, courier, petty cash'} />}</Field>
      </div>
      {kind === 'out' && <p className="mt-3 text-[12.5px] text-ink-3">For an expense or a supplier, record it on its own screen instead. It then leaves the drawer by itself and is in the books.</p>}
    </Dialog>
    </>
  );
}

function CloseDialog({ shift, expected, onClose, onDone }: { shift: Shift; expected: number; onClose: () => void; onDone: () => void }) {
  const [counted, setCounted] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const save = useMutation({
    mutationFn: () => tenantApi.post<Shift>(`/registers/${shift.id}/close`, { countedCashMinor: counted ?? 0, note: note || undefined }),
    onSuccess: (s) => (toast.success(`${s.register} closed — ${diffLabel(s.differenceMinor ?? 0).toLowerCase()}`), onDone()),
    onError: (e) => (e instanceof ApiError && e.details?.fields?.note ? setError(e.message) : toast.error(e)),
  });
  const diff = counted === null ? null : counted - expected;
  return (
    <Dialog open onClose={onClose} title={`Close ${shift.register}`}
      footer={<><Button onClick={onClose}>Not yet</Button><Button variant="primary" disabled={counted === null || (!!diff && note.trim().length < 3)} loading={save.isPending} onClick={() => save.mutate()}>Close shift</Button></>}>
      <p className="text-[13px]">Count every note and coin in the drawer. It is compared with everything taken in and paid out in cash since you opened.</p>
      <div className="mt-3 grid gap-3">
        <Field label="Counted cash">{(f) => <MoneyInput {...f} autoFocus value={counted} onChange={setCounted} />}</Field>
        {diff !== null && (
          <motion.div initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} className={`rounded-control px-3 py-2 text-[13px] font-medium ${diff === 0 ? 'bg-positive-soft text-positive' : diff > 0 ? 'bg-info-soft text-info' : 'bg-danger-soft text-danger'}`}>
            Expected {money(expected)} · {diffLabel(diff)}
          </motion.div>
        )}
        <Field label={diff ? 'Reason for the difference' : 'Note'} optional={!diff} error={error || undefined}>{(f) => <Input {...f} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
      </div>
    </Dialog>
  );
}

function ShiftDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const can = useCan();
  const [correcting, setCorrecting] = useState(false);
  const d = useQuery({ queryKey: ['register', id], queryFn: () => tenantApi.get<ShiftDetail>(`/registers/${id}`), enabled: !!id });
  const s = d.data?.shift;
  return (
    <Drawer open={!!id} onClose={onClose} title={s ? `${s.register} — ${s.openedByName ?? ''}` : 'Shift'} subtitle={s ? `${dateTime(s.openedAt)} → ${s.closedAt ? dateTime(s.closedAt) : 'still open'}` : undefined}>
      {d.isLoading ? <Skeleton className="h-40 w-full" /> : d.isError ? <ErrorState error={d.error} /> : s && (
        <div className="space-y-5">
          <Meta items={[
            ['Opening float', money(s.openingFloatMinor)],
            ['Expected cash', money(s.status === 'closed' ? s.expectedCashMinor : d.data!.expectedCashMinor)],
            ['Counted at closing', s.countedCashMinor != null ? money(s.countedCashMinor) : '—'],
            ['Result at closing', s.differenceMinor != null ? <Badge key="r" tone={diffTone(s.differenceMinor)}>{diffLabel(s.differenceMinor)}</Badge> : '—'],
            ['Bills', String(d.data!.totals.bills)],
            ['Closed by', s.closedByName ?? '—'],
            ['Note', s.note ?? '—'],
          ]} />
          {!!s.corrections?.length && (
            <div>
              <p className="mb-1.5 text-[12px] font-semibold text-ink-3 uppercase">Recounts</p>
              {s.corrections.map((c) => <div key={c.id} className="border-b border-line py-1.5 text-[13px]"><p className="flex justify-between"><span>{money(c.previousCountedCashMinor)} → {money(c.countedCashMinor)}</span><span className="text-ink-3">{c.byName} · {dateTime(c.at)}</span></p><p className="text-ink-2">{c.reason}</p></div>)}
              <p className="mt-1.5 text-[13px]">Result now: <Badge tone={diffTone(s.finalDifferenceMinor)}>{diffLabel(s.finalDifferenceMinor ?? 0)}</Badge></p>
            </div>
          )}
          {s.status === 'closed' && can('pos.register.manage') && <Button size="sm" icon={<PencilLine className="size-3.5" />} onClick={() => setCorrecting(true)}>Correct the count</Button>}
          <div>
            <p className="mb-1.5 text-[12px] font-semibold text-ink-3 uppercase">How the expected cash is made up</p>
            <Breakdown lines={d.data!.breakdown} />
          </div>
          <div>
            <p className="mb-1.5 text-[12px] font-semibold text-ink-3 uppercase">Collections by method</p>
            {Object.entries(d.data!.totals.byMethod).map(([k, v]) => <p key={k} className="flex justify-between border-b border-line py-1.5 text-[13px]"><span>{METHOD_LABEL[k] ?? k}</span><span className="font-medium tabular">{money(v)}</span></p>)}
          </div>
          {!!s.cashMovements?.length && (
            <div>
              <p className="mb-1.5 text-[12px] font-semibold text-ink-3 uppercase">Cash in / out</p>
              {s.cashMovements.map((m) => <p key={m.id} className="flex justify-between border-b border-line py-1.5 text-[13px]"><span>{m.kind === 'in' ? '+' : '−'} {m.reason} <span className="text-ink-3">· {m.by}</span></span><span className="tabular">{money(m.amountMinor)}</span></p>)}
            </div>
          )}
        </div>
      )}
      {correcting && s && <CorrectDialog shift={s} onClose={() => setCorrecting(false)} />}
    </Drawer>
  );
}

/** A manager's recount of a closed shift. The first count stays on record. */
function CorrectDialog({ shift, onClose }: { shift: Shift; onClose: () => void }) {
  const qc = useQueryClient();
  const [counted, setCounted] = useState<number | null>(null);
  const [reason, setReason] = useState('');
  const save = useMutation({
    mutationFn: () => tenantApi.post(`/registers/${shift.id}/corrections`, { countedCashMinor: counted ?? 0, reason }),
    onSuccess: () => (toast.success('Recount recorded'), qc.invalidateQueries({ queryKey: ['register', shift.id] }), qc.invalidateQueries({ queryKey: ['registers'] }), onClose()),
    onError: toast.error,
  });
  return (
    <Dialog open onClose={onClose} title={`Correct the count of ${shift.register}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={counted === null || reason.trim().length < 3} loading={save.isPending} onClick={() => save.mutate()}>Record recount</Button></>}>
      <p className="text-[13px]">The count made at closing, {money(shift.countedCashMinor ?? 0)}, stays on record. Your recount and reason are added to it.</p>
      <div className="mt-3 grid gap-3">
        <Field label="Cash after recount">{(f) => <MoneyInput {...f} autoFocus value={counted} onChange={setCounted} />}</Field>
        <Field label="Reason">{(f) => <Input {...f} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. A bundle was left in the tray" />}</Field>
      </div>
    </Dialog>
  );
}
