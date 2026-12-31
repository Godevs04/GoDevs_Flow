import { useMutation } from '@tanstack/react-query';
import { Download, FileSpreadsheet } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ApiError, postOnce, tenantApi } from '../../../lib/api';
import { countOf, date, money } from '../../../lib/format';
import { useTenant } from '../../../lib/session';
import { Badge, Button, Field, Panel, Select, Table, Tabs, Td, Th, toast, type Tone, Tr } from '../../../ui';
import { textOf } from '../../modules/stock/ImportDialog';
import { downloadFile, saveBlob } from '../../modules/sell/shared';
import { type OpeningState, useOpeningChanged } from './api';

type Result = 'new' | 'exists' | 'decide' | 'problem' | 'left_out';
type Reason = 'archived' | 'gstin' | 'phone' | 'name' | 'two_names' | 'minus';
interface Line { line: number; name: string; result: Result; reason?: Reason; message?: string; decideAt?: number; candidates?: { id: string; name: string; phone?: string; city?: string }[]; number?: string; billMinor?: number; advanceMinor?: number }
interface Report {
  token: string; rows: number; columns: { known: string[]; unknown: string[] }; sampleDate?: { text: string; day: string };
  counts: { new: number; exists: number; decide: number; problem: number; leftOut: number }; people: { new: number; existing: number };
  bills: number; billsMinor: number; advances: number; advancesMinor: number; lines: Line[]; leftOut: string | null; saved: boolean;
}
interface Input { csv: string; branchId?: string; minus?: 'advance' | 'bill'; decisions?: Record<string, string>; all?: Partial<Record<Reason, string>> }

const LABEL: Record<Result, string> = { new: 'New', exists: 'Known', decide: 'Please decide', problem: 'Problem', left_out: 'Left out' };
const TONE: Record<Result, Tone> = { new: 'positive', exists: 'info', decide: 'warning', problem: 'danger', left_out: 'neutral' };
const QUESTION: Record<Exclude<Reason, 'minus'>, string> = {
  archived: 'The phone number belongs to somebody archived', gstin: 'The same GSTIN as somebody you have', phone: 'The same phone number as somebody you have', name: 'The same name as somebody you have', two_names: 'Two names with one phone number in this list',
};
/** What can be chosen for a question. Somebody archived is not brought back by a list. */
const USE: Record<Exclude<Reason, 'minus'>, string> = { archived: 'It is this person: bring them back', gstin: 'It is this one', phone: 'It is this one', name: 'It is this one', two_names: 'They are the same: use the first name' };
const MAX_BYTES = 850_000;

/** The first lines of a list in a sheet, pasted, are separated by tabs. The server reads both. */
export function PartyImport({ who, business }: { who: 'customers' | 'suppliers'; business: OpeningState['business'] }) {
  const changed = useOpeningChanged();
  const branches = useTenant((s) => s.session?.branches) ?? [];
  const file = useRef<HTMLInputElement>(null);
  const [source, setSource] = useState<{ name: string } | null>(null);
  const [paste, setPaste] = useState<string | null>(null);
  const [input, setInput] = useState<Input | null>(null);
  const [filter, setFilter] = useState<Result | 'all'>('all');
  const [saved, setSaved] = useState<Report | null>(null);
  const word = who === 'customers' ? 'customer' : 'supplier';

  const check = useMutation({ mutationFn: (x: Input) => tenantApi.post<Report>(`/opening/import/${who}`, x), onError: (e) => { toast.error(e); } });
  const { mutate } = check;
  // Every decision is checked by the server at once: what is shown is always what would be saved.
  useEffect(() => { if (input) mutate(input); }, [input, mutate]);
  const save = useMutation({
    mutationFn: () => postOnce<Report>(`/opening/import/${who}`, { ...input!, token: check.data!.token, commit: true }),
    onSuccess: (r) => { changed(); setSaved({ ...check.data!, ...r }); setInput(null); setSource(null); check.reset(); toast.success('Saved'); },
    onError: (e) => { toast.error(e); if (e instanceof ApiError && e.details?.checkAgain && input) mutate(input); },
  });

  const begin = (name: string, csv: string) => { setSaved(null); setFilter('all'); setSource({ name }); setInput({ csv, branchId: input?.branchId }); };
  const pick = async (f?: File) => {
    if (!f) return;
    if (/\.xlsx?$/i.test(f.name)) return toast.error('Save the sheet as CSV first (File, Save as, CSV), or copy the rows and paste them here');
    if (f.size > MAX_BYTES) return toast.error('This file is too large. Split it into smaller files.');
    begin(f.name, await textOf(f));
  };
  const sample = async () => {
    try { await downloadFile(`/opening/sample/${who}`, {}, `${who}-sample.csv`); } catch (e) { toast.error(e); }
  };
  const r = check.data;
  const busy = check.isPending || save.isPending;
  const change = (x: Partial<Input>) => setInput((i) => (i ? { ...i, ...x } : i));
  const lines = r?.lines.filter((l) => filter === 'all' || l.result === filter) ?? [];
  const asked = [...new Set(r?.lines.flatMap((l) => (l.result === 'decide' && l.reason && l.reason !== 'minus' ? [l.reason] : [])))] as Exclude<Reason, 'minus'>[];
  const minusAsked = Boolean(input?.minus) || r?.lines.some((l) => l.reason === 'minus');
  const usable = r ? r.counts.new + r.counts.exists : 0;

  return (
    <Panel title={`Bring a list of ${who}`}>
      <p className="text-[13.5px]">Export the list with unpaid bills from your old program as CSV, or copy the rows in Excel and paste them here. The first row must have headings, such as Name, Phone, Bill No, Bill Date, Amount. Nothing is saved until you have seen the check and pressed Save. Bring only data that you are allowed to use.</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input ref={file} type="file" accept=".csv,text/csv,text/plain" className="sr-only" aria-label={`Choose the ${word} list`} onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
        <Button icon={<FileSpreadsheet className="size-4" />} onClick={() => file.current?.click()}>{source ? 'Choose another file' : 'Choose a file'}</Button>
        <Button onClick={() => setPaste(paste === null ? '' : null)} aria-expanded={paste !== null}>Paste from Excel</Button>
        <Button variant="ghost" icon={<Download className="size-4" />} onClick={() => void sample()}>Sample file</Button>
        {source && <span className="min-w-0 truncate text-[13px] text-ink-3">{source.name}</span>}
      </div>
      {paste !== null && (
        <div className="mt-3">
          <Field label="Rows with their headings">{({ invalid, ...f }) => <textarea {...f} aria-invalid={invalid || undefined} rows={6} value={paste} onChange={(e) => setPaste(e.target.value)} className="w-full rounded-control border border-line-strong bg-solid p-3 font-mono text-[12.5px] focus:border-brand focus:ring-3 focus:ring-brand/20 focus:outline-none" />}</Field>
          <Button className="mt-2" disabled={!paste.trim()} onClick={() => { begin('Pasted rows', paste); setPaste(null); }}>Check these rows</Button>
        </div>
      )}
      {input && branches.length > 1 && (
        <Field label="Branch these balances belong to" className="mt-3 max-w-xs">{(f) => <Select {...f} value={input.branchId ?? ''} onChange={(e) => change({ branchId: e.target.value || undefined })}><option value="">Main branch</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select>}</Field>
      )}
      {check.isPending && <p role="status" className="mt-4 text-[13px] text-ink-3">Checking the list…</p>}
      {check.isError && !check.isPending && <p role="alert" className="mt-4 rounded-control bg-danger-soft px-3 py-2.5 text-[13px]">{check.error.message}</p>}

      {r && input && (
        <div className="mt-5 space-y-4" aria-live="polite">
          <dl className="grid grid-cols-2 gap-3 text-[13px] sm:grid-cols-4">
            <Figure label={`New ${who}`} value={r.people.new.toLocaleString('en-IN')} /><Figure label="Known already" value={r.people.existing.toLocaleString('en-IN')} />
            <Figure label={countOf(r.bills, 'open bill')} value={money(r.billsMinor)} /><Figure label={countOf(r.advances, 'advance')} value={money(r.advancesMinor)} />
          </dl>
          {r.sampleDate && <p className="text-[13px] text-ink-2">Dates are read with the day first: <b className="font-medium">{r.sampleDate.text}</b> is <b className="font-medium">{date(r.sampleDate.day)}</b>.</p>}
          {r.columns.unknown.length > 0 && <p className="text-[13px] text-ink-2">These columns are not used: {r.columns.unknown.join(', ')}.</p>}

          {minusAsked && (
            <Field label="What does a minus sign mean in this list?" className="max-w-md">{(f) => (
              <Select {...f} value={input.minus ?? ''} onChange={(e) => change({ minus: (e.target.value || undefined) as Input['minus'] })}>
                <option value="">Please choose</option><option value="advance">{who === 'customers' ? 'The customer paid in advance' : 'You paid in advance'}</option><option value="bill">{who === 'customers' ? 'The customer owes this' : 'You owe this'}</option>
              </Select>
            )}</Field>
          )}
          {[...new Set([...asked, ...(Object.keys(input.all ?? {}) as Exclude<Reason, 'minus'>[])])].map((reason) => (
            <Field key={reason} label={`${QUESTION[reason]}: for all of them`} className="max-w-md">{(f) => (
              <Select {...f} value={input.all?.[reason] ?? ''} onChange={(e) => { const { [reason]: _old, ...rest } = input.all ?? {}; change({ all: e.target.value ? { ...rest, [reason]: e.target.value } : rest }); }}>
                <option value="">Decide line by line</option><option value="use">{USE[reason]}</option><option value="new">Add as a new {word}</option><option value="skip">Leave out</option>
              </Select>
            )}</Field>
          ))}

          <div className="max-w-full"><Tabs value={filter} onChange={setFilter} items={[{ value: 'all', label: 'All lines', count: r.rows }, ...(([['decide', r.counts.decide], ['problem', r.counts.problem], ['new', r.counts.new], ['exists', r.counts.exists], ['left_out', r.counts.leftOut]] as const).filter(([, n]) => n > 0).map(([value, count]) => ({ value, label: LABEL[value], count })))]} /></div>
          <div className="max-h-[28rem] overflow-y-auto rounded-control border border-line">
            <Table>
              <thead><tr><Th>Line</Th><Th>Name</Th><Th>Result</Th><Th align="right">Bill</Th><Th align="right">Advance</Th></tr></thead>
              <tbody>{lines.slice(0, 400).map((l) => (
                <Tr key={l.line}>
                  <Td className="tabular text-ink-3">{l.line}</Td>
                  <Td className="min-w-36">{l.name || '—'}{l.number && <span className="block text-[12px] text-ink-3">{l.number}</span>}</Td>
                  <Td className="min-w-64 py-2">
                    <Badge tone={TONE[l.result]}>{LABEL[l.result]}</Badge>{l.message && <span className="mt-1 block text-[12.5px] text-ink-2">{l.message}</span>}
                    {l.reason && l.reason !== 'minus' && l.decideAt !== undefined && (l.decideAt === l.line || !r.lines.some((x) => x.line === l.decideAt && x.decideAt === l.decideAt)) && (
                      <Select aria-label={`Decision for line ${l.line}`} className="mt-1.5 max-w-xs" value={input.decisions?.[l.decideAt] ?? ''} onChange={(e) => { const { [l.decideAt!]: _old, ...rest } = input.decisions ?? {}; change({ decisions: e.target.value ? { ...rest, [l.decideAt!]: e.target.value } : rest }); }}>
                        <option value="">{l.result === 'decide' ? 'Please choose' : 'As chosen for all'}</option>
                        {l.reason === 'two_names' || !l.candidates?.length ? <option value="use">{USE[l.reason]}</option> : l.candidates.map((c) => <option key={c.id} value={c.id}>Use {[c.name, c.phone, c.city].filter(Boolean).join(', ')}</option>)}
                        <option value="new">Add as a new {word}</option><option value="skip">Leave out</option>
                      </Select>
                    )}
                  </Td>
                  <Td align="right">{l.billMinor ? money(l.billMinor) : '—'}</Td><Td align="right">{l.advanceMinor ? money(l.advanceMinor) : '—'}</Td>
                </Tr>
              ))}</tbody>
            </Table>
          </div>
          {(lines.length > 400 || r.lines.length < r.rows) && <p className="text-[12.5px] text-ink-3">Not every line is shown. Every line with a question or a problem is counted above.</p>}

          <LeftOut report={r} who={who} />
          <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
            <Button variant="primary" disabled={busy || !usable || r.counts.decide > 0} loading={save.isPending} onClick={() => save.mutate()}>Save {countOf(usable, 'line')}</Button>
            <p className="min-w-0 grow basis-56 text-[13px] text-ink-2">into <b className="font-medium">{business.name}</b>{business.gstin ? <> · GSTIN <span className="font-mono">{business.gstin}</span></> : ' · without a GSTIN'}{r.counts.decide > 0 && <span className="block text-warning">Decide {countOf(r.counts.decide, 'open line')} first, or leave them out.</span>}</p>
            <Button variant="ghost" disabled={busy} onClick={() => { setInput(null); setSource(null); check.reset(); }}>Do not save</Button>
          </div>
        </div>
      )}
      {saved && (
        <div role="status" className="mt-5 rounded-control bg-positive-soft px-3 py-2.5 text-[13.5px]">
          <p>{countOf(saved.people.new, `new ${word}`)} added, {countOf(saved.people.existing, `known ${word}`)} used. Open bills {money(saved.billsMinor)}, advances {money(saved.advancesMinor)}.</p>
          <LeftOut report={saved} who={who} />
        </div>
      )}
    </Panel>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return <div className="rounded-control border border-line px-3 py-2"><dt className="text-ink-3">{label}</dt><dd className="font-semibold tabular">{value}</dd></div>;
}

/** Lines left out, given back to correct and send again. They are not kept on the server. */
function LeftOut({ report, who }: { report: Report; who: string }) {
  if (!report.leftOut) return null;
  return (
    <p className="mt-1 flex flex-wrap items-center gap-2 text-[13px]">
      {countOf(report.counts.problem + report.counts.leftOut, 'line')} left out.
      <Button size="sm" icon={<Download className="size-3.5" />} onClick={() => saveBlob(new Blob([`\ufeff${report.leftOut}`], { type: 'text/csv' }), `${who}-to-correct.csv`)}>Download them with the reason</Button>
    </p>
  );
}
