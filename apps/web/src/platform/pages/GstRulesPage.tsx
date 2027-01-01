import { beautyRule, gstRule, GST_RULE_KEYS, indiaDay, type GstRuleKey, type GstRuleValues } from '@godevsflow/shared/billing';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { ApiError, platformApi } from '../../lib/api';
import { date, money } from '../../lib/format';
import { usePlatform } from '../../lib/session';
import { Badge, Button, Dialog, ErrorState, Field, Input, MoneyInput, PageHeader, Panel, pct, RateInput, Skeleton, Table, Td, Th, toast } from '../../ui';

type State = 'proposed' | 'approved' | 'effective' | 'ended' | 'withdrawn';
type Value = GstRuleValues[GstRuleKey];
interface Rule { id: string; key: GstRuleKey; from: string; until: string | null; value: Value; state: State; instrument: string | null; note: string | null; proposedBy: string; approvedBy: string | null; withdrawnBy: string | null }

const NAME: Record<GstRuleKey, { title: string; body: string }> = {
  rates: { title: 'Rates to choose from', body: 'The GST rates offered when an item is entered' },
  by_price: { title: 'Shoes and clothes', body: 'The rate follows the price of one piece before GST' },
  hotel_rooms: { title: 'Hotel rooms', body: 'The table a new hotel starts with, by the price of a night before GST. Hotels that saved a table of their own keep it' },
  usual: { title: 'Usual rate', body: 'What a new item starts with, and labour or delivery that the program adds itself' },
  beauty: { title: 'Beauty and wellness services', body: 'What a service with a SAC of group 99972 starts with. Until a rule is approved, the usual rate' },
};
const STATE: Record<State, { label: string; tone: 'neutral' | 'positive' | 'warning' | 'info' }> = {
  proposed: { label: 'Proposed', tone: 'warning' }, approved: { label: 'Approved, counts later', tone: 'info' }, effective: { label: 'Counts today', tone: 'positive' }, ended: { label: 'Ended', tone: 'neutral' }, withdrawn: { label: 'Taken back', tone: 'neutral' },
};

export function ruleText(key: GstRuleKey, value: Value): string {
  if (key === 'rates') return (value as GstRuleValues['rates']).map(pct).join(', ');
  if (key === 'usual' || key === 'beauty') return pct((value as GstRuleValues['usual']).rate);
  if (key === 'by_price') { const v = value as GstRuleValues['by_price']; return `${pct(v.rate)} up to ${money(v.upToMinor)}, ${pct(v.above)} above`; }
  const rows = value as GstRuleValues['hotel_rooms'];
  return rows.map((r, i) => (r.upToMinor !== null ? `${pct(r.taxRate)} up to ${money(r.upToMinor)}` : i ? `${pct(r.taxRate)} above` : `${pct(r.taxRate)} always`)).join(', ');
}

export function GstRulesPage() {
  const admin = usePlatform((s) => s.user?.role) === 'super_admin';
  const qc = useQueryClient();
  const rules = useQuery({ queryKey: ['p', 'gst-rules'], queryFn: () => platformApi.get<{ today: string; items: Rule[] }>('/gst-rules') });
  const [adding, setAdding] = useState<GstRuleKey | null>(null);
  const [approving, setApproving] = useState<Rule | null>(null);
  const [leaving, setLeaving] = useState<Rule | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ['p', 'gst-rules'] });
  const withdraw = useMutation({
    mutationFn: (r: Rule) => platformApi.post(`/gst-rules/${r.id}/withdraw`, {}),
    onSuccess: async () => (setLeaving(null), await refresh(), toast.success('Rule taken back')),
    onError: (e) => toast.error(e),
  });
  return (
    <div>
      <PageHeader
        title="GST rules"
        description="Rates and limits for all businesses, with the day each one begins. A proposal does nothing until it is approved with the number of its notification. Bills already made never change."
      />
      {rules.isLoading ? <Skeleton className="h-80 w-full" /> : !rules.data ? <Panel><ErrorState error={rules.error} onRetry={() => rules.refetch()} /></Panel> : (
        <div className="flex flex-col gap-4">
          {GST_RULE_KEYS.map((key) => (
            <Panel key={key} flush title={NAME[key].title} actions={admin && <Button size="sm" icon={<Plus className="size-3.5" />} aria-label={`Propose a rule: ${NAME[key].title}`} onClick={() => setAdding(key)}>Propose</Button>}>
              <p className="px-4 pb-3 pt-1 text-[13px] text-ink-3">{NAME[key].body}.</p>
              <Table>
                <thead><tr><Th>From</Th><Th>Until</Th><Th>Rule</Th><Th>State</Th><Th>Source</Th><Th /></tr></thead>
                <tbody>
                  {rules.data.items.filter((r) => r.key === key).map((r) => (
                    <tr key={r.id}>
                      <Td className="whitespace-nowrap">{date(r.from)}</Td>
                      <Td className="whitespace-nowrap">{r.until ? date(r.until) : '—'}</Td>
                      <Td>{ruleText(key, r.value)}</Td>
                      <Td><Badge tone={STATE[r.state].tone}>{STATE[r.state].label}</Badge></Td>
                      <Td>{r.instrument ?? r.note ?? '—'}<span className="block text-2xs text-ink-3">{r.proposedBy === 'Program' ? (r.state === 'proposed' ? 'Prepared by the program. Read the notification before you approve' : r.approvedBy && !r.approvedBy.startsWith('Taken over') ? `Approved by ${r.approvedBy}` : '') : r.approvedBy ? `Approved by ${r.approvedBy}` : `Proposed by ${r.proposedBy}`}{r.withdrawnBy ? `, taken back by ${r.withdrawnBy}` : ''}{r.note ? ` · ${r.note}` : ''}</span></Td>
                      <Td align="right">
                        {admin && (r.state === 'proposed' || r.state === 'approved') && (
                          <span className="inline-flex gap-2">
                            {r.state === 'proposed' && <Button size="sm" variant="primary" onClick={() => setApproving(r)}>Approve</Button>}
                            <Button size="sm" onClick={() => setLeaving(r)}>Take back</Button>
                          </span>
                        )}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </Panel>
          ))}
        </div>
      )}
      {adding && <ProposeDialog ruleKey={adding} onClose={() => setAdding(null)} onDone={refresh} />}
      {approving && <ApproveDialog rule={approving} onClose={() => setApproving(null)} onDone={refresh} />}
      <Dialog open={Boolean(leaving)} onClose={() => setLeaving(null)} title="Take this rule back?"
        footer={<><Button onClick={() => setLeaving(null)}>Cancel</Button><Button variant="danger" loading={withdraw.isPending} onClick={() => leaving && withdraw.mutate(leaving)}>Take back</Button></>}>
        {leaving && <p className="text-[13px]">{NAME[leaving.key].title}, from {date(leaving.from)}: {ruleText(leaving.key, leaving.value)}. {leaving.state === 'approved' ? 'The rule before it then goes on.' : 'It never counted.'}</p>}
      </Dialog>
    </div>
  );
}

const errorsOf = (e: unknown) => (e instanceof ApiError && e.details?.fields ? e.details.fields : null);

function ProposeDialog({ ruleKey: key, onClose, onDone }: { ruleKey: GstRuleKey; onClose: () => void; onDone: () => Promise<unknown> }) {
  const [from, setFrom] = useState('');
  const [note, setNote] = useState('');
  const [value, setValue] = useState<Value>(() => structuredClone(key === 'beauty' ? beautyRule() ?? gstRule('usual') : gstRule(key)));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: () => platformApi.post('/gst-rules', { key, from, value, note: note || undefined }),
    onSuccess: async () => (await onDone(), toast.success('Rule proposed. It does nothing until it is approved'), onClose()),
    onError: (e) => { const f = errorsOf(e); if (f) setErrors(f); else toast.error(e); },
  });
  const wrong = Object.entries(errors).find(([k]) => k.startsWith('value'))?.[1];
  return (
    <Dialog open onClose={onClose} title={`Propose a rule: ${NAME[key].title}`} wide
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!from} loading={save.isPending} onClick={() => save.mutate()}>Propose</Button></>}>
      <div className="flex flex-col gap-4">
        <ValueFields ruleKey={key} value={value} onChange={setValue} />
        {wrong && <p role="alert" className="text-[13px] text-danger">{wrong}</p>}
        <Field label="Counts from" error={errors.from} hint="The day the notification names">{(p) => <Input {...p} type="date" value={from} onChange={(e) => setFrom(e.target.value)} />}</Field>
        <Field label="Note" optional error={errors.note}>{(p) => <Input {...p} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />}</Field>
      </div>
    </Dialog>
  );
}

function ValueFields({ ruleKey, value, onChange }: { ruleKey: GstRuleKey; value: Value; onChange: (v: Value) => void }) {
  if (ruleKey === 'usual' || ruleKey === 'beauty') {
    const v = value as GstRuleValues['usual'];
    return <Field label="Rate">{(p) => <RateInput id={p.id} value={v.rate} onChange={(rate) => onChange({ rate })} />}</Field>;
  }
  if (ruleKey === 'by_price') {
    const v = value as GstRuleValues['by_price'];
    return (
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Price of a piece up to">{(p) => <MoneyInput {...p} value={v.upToMinor} onChange={(m) => onChange({ ...v, upToMinor: m ?? 0 })} />}</Field>
        <Field label="Rate up to there">{(p) => <RateInput id={p.id} value={v.rate} onChange={(rate) => onChange({ ...v, rate })} />}</Field>
        <Field label="Rate above">{(p) => <RateInput id={p.id} value={v.above} onChange={(above) => onChange({ ...v, above })} />}</Field>
      </div>
    );
  }
  if (ruleKey === 'rates') {
    const v = value as GstRuleValues['rates'];
    return (
      <div className="flex flex-col gap-2">
        {v.map((rate, i) => (
          <div key={i} className="flex items-end gap-2">
            <Field label={`Rate ${i + 1}`} className="flex-1">{(p) => <RateInput id={p.id} value={rate} onChange={(r) => onChange(v.map((x, k) => (k === i ? r : x)))} />}</Field>
            <button type="button" aria-label={`Remove rate ${i + 1}`} className="mb-2 text-ink-3 hover:text-danger" onClick={() => onChange(v.filter((_, k) => k !== i))}><Trash2 className="size-4" /></button>
          </div>
        ))}
        {v.length < 20 && <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => onChange([...v, 0])}>Add rate</Button>}
      </div>
    );
  }
  const v = value as GstRuleValues['hotel_rooms'];
  const set = (i: number, p: Partial<(typeof v)[number]>) => onChange(v.map((x, k) => (k === i ? { ...x, ...p } : x)));
  return (
    <div className="flex flex-col gap-2">
      {v.map((row, i) => (
        <div key={i} className="grid grid-cols-[minmax(0,1fr)_120px_28px] items-end gap-2">
          {row.upToMinor === null ? <p className="pb-2 text-[13px] text-ink-3">{i ? 'Above that' : 'Every price'}</p> : <Field label="Night up to">{(p) => <MoneyInput {...p} value={row.upToMinor} onChange={(m) => set(i, { upToMinor: m ?? 0 })} />}</Field>}
          <Field label="Rate">{(p) => <RateInput id={p.id} value={row.taxRate} onChange={(taxRate) => set(i, { taxRate })} />}</Field>
          {row.upToMinor !== null ? <button type="button" aria-label={`Remove line ${i + 1}`} className="mb-2 text-ink-3 hover:text-danger" onClick={() => onChange(v.filter((_, k) => k !== i))}><Trash2 className="size-4" /></button> : <span />}
        </div>
      ))}
      {v.length < 8 && <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => onChange([...v.slice(0, -1), { upToMinor: (v.at(-2)?.upToMinor ?? 0) + 100_000, taxRate: v.at(-1)!.taxRate }, v.at(-1)!])}>Add line</Button>}
    </div>
  );
}

function ApproveDialog({ rule, onClose, onDone }: { rule: Rule; onClose: () => void; onDone: () => Promise<unknown> }) {
  const [from, setFrom] = useState(rule.from);
  const [instrument, setInstrument] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const past = from <= indiaDay();
  const save = useMutation({
    mutationFn: () => platformApi.post(`/gst-rules/${rule.id}/approve`, { from, instrument }),
    onSuccess: async () => (await onDone(), toast.success('Rule approved'), onClose()),
    onError: (e) => { const f = errorsOf(e); if (f) setErrors(f); else toast.error(e); },
  });
  return (
    <Dialog open onClose={onClose} title={`Approve: ${NAME[rule.key].title}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!instrument.trim() || !from} loading={save.isPending} onClick={() => save.mutate()}>Approve for all businesses</Button></>}>
      <div className="flex flex-col gap-4">
        <p className="text-[13px]"><b>{ruleText(rule.key, rule.value)}</b>{rule.note && <span className="block text-ink-3">{rule.note}</span>}</p>
        <Field label="Notification or Act" error={errors.instrument} hint="With its number, as printed in the Gazette">{(p) => <Input {...p} value={instrument} maxLength={200} onChange={(e) => setInstrument(e.target.value)} />}</Field>
        <Field label="Counts from" error={errors.from}>{(p) => <Input {...p} type="date" value={from} onChange={(e) => setFrom(e.target.value)} />}</Field>
        <p className="text-[13px] text-ink-2">{past ? 'It counts for every new bill of every business as soon as you approve. After that it can only be followed by a newer rule, not taken back.' : 'Until that day it can still be taken back.'}</p>
      </div>
    </Dialog>
  );
}
