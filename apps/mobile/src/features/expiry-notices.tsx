import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { api } from '@/api/client';
import { useApi, useList, useWrite, writeError } from '@/api/hooks';
import { useTradeRules } from '@/features/trade';
import { date, dateTime, qty } from '@/lib/format';
import { useCan } from '@/session/store';
import { Button, ListItem, Notice, Panel, Txt } from '@/ui/base';
import { FilterChips, SelectField, TextInput } from '@/ui/inputs';
import { BottomSheet, toast } from '@/ui/sheet';
import { EmptyState, ErrorState, Skeleton } from '@/ui/states';
import { Toggle } from '@/ui/Toggle';
import { color, space } from '@/ui/theme';

interface Choice { branchId: string | null; inApp: boolean; email: boolean }
interface Person extends Choice { userId: string; name: string }
interface State { enabled: boolean; days: number[]; onExpiry: boolean; emailConfirmed: boolean; mine: Choice[]; people?: Person[] }
interface Notice { id: string; stepDays: number; expiryDate: string; qtyMilli: number; recipients: number; createdAt: string; batch: { batchNo: string; product: { name: string } }; warehouse: { name: string } }
type Tab = 'mine' | 'people' | 'days' | 'sent';

/** "30, 15, 7" as days, the furthest first; null when something in it is not a day from 1 to 365, or there are more than six. */
export function readDays(text: string): number[] | null {
  const parts = text.split(/[,\s]+/).filter(Boolean).map(Number);
  return parts.length <= 6 && parts.every((n) => Number.isInteger(n) && n >= 1 && n <= 365) ? [...new Set(parts)].sort((a, b) => b - a) : null;
}

/** Who is told about batches that expire, when, and what was told so far. */
export function ExpiryNoticesSheet({ onClose }: { onClose: () => void }) {
  const manage = useCan()('core.organization.configure');
  const q = useApi<State>('/stock/expiry-notices/settings');
  const [tab, setTab] = useState<Tab>('mine');
  const s = q.data;
  return (
    <BottomSheet open title="Expiry notices" onClose={onClose}>
      {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : !s ? <Skeleton rows={3} /> : (
        <>
          {s.enabled ? null : <Notice>{manage ? 'Notices are switched off. Switch them on under Days.' : 'Notices are switched off for this business.'}</Notice>}
          <FilterChips<Tab> label="Show" value={tab} onChange={setTab} options={[{ value: 'mine', label: 'For me' }, ...(manage ? [{ value: 'people' as const, label: 'Everybody' }, { value: 'days' as const, label: 'Days' }] : []), { value: 'sent', label: 'Sent so far' }]} />
          {tab === 'mine' ? <Mine s={s} /> : tab === 'people' ? <People people={s.people ?? []} /> : tab === 'days' ? <DaysForm s={s} /> : <Sent />}
        </>
      )}
    </BottomSheet>
  );
}

const useBranches = () => useApi<{ items: { id: string; name: string }[] }>('/branches').data?.items ?? [];
function Mine({ s }: { s: State }) {
  const branches = useBranches();
  const [inApp, setInApp] = useState(s.mine.some((m) => m.inApp));
  const [email, setEmail] = useState(s.mine.some((m) => m.email));
  const [at, setAt] = useState<string[]>(s.mine.some((m) => m.branchId === null) ? [] : s.mine.flatMap((m) => m.branchId ?? []));
  const save = useWrite(() => api.put('/stock/expiry-notices/mine', { items: !inApp && !email ? [] : (at.length ? at : [null]).map((branchId) => ({ branchId, inApp, email })) }), () => toast('Saved'));
  return (
    <View style={st.gap}>
      {save.isError ? <Notice tone="danger">{writeError(save.error)}</Notice> : null}
      <Toggle label="Tell me in the app" value={inApp} onChange={setInApp} />
      <Toggle label="Tell me by email" hint={s.emailConfirmed ? undefined : 'Your email address is not confirmed yet'} value={email} onChange={setEmail} />
      {branches.length > 1 && (inApp || email) ? <Panel title="Only for these branches"><View style={st.form}>{branches.map((b) => <Toggle key={b.id} label={b.name} value={at.includes(b.id)} onChange={(on) => setAt(on ? [...at, b.id] : at.filter((x) => x !== b.id))} />)}<Txt v="small" c={color.ink3}>None chosen: every branch.</Txt></View></Panel> : null}
      <Button label="Save" loading={save.isPending} onPress={() => save.mutate(undefined)} />
    </View>
  );
}

function People({ people }: { people: Person[] }) {
  const branches = useBranches();
  const users = useApi<{ items: { id: string; name: string; status: string }[] }>('/users', { pageSize: 100 });
  const [who, setWho] = useState('');
  const [where, setWhere] = useState('');
  const [way, setWay] = useState<'app' | 'email' | 'both'>('app');
  const save = useWrite((rows: (Choice & { userId: string })[]) => api.put('/stock/expiry-notices/people', { items: rows.map(({ userId, branchId, inApp, email }) => ({ userId, branchId, inApp, email })) }), () => { toast('Saved'); setWho(''); });
  const branch = (id: string | null) => (id ? branches.find((b) => b.id === id)?.name ?? 'One branch' : 'Every branch');
  return (
    <View style={st.gap}>
      {save.isError ? <Notice tone="danger">{writeError(save.error)}</Notice> : null}
      {people.length ? <Panel>{people.map((p, i) => <ListItem key={`${p.userId}${p.branchId}`} first={!i} title={p.name} sub={`${branch(p.branchId)}, ${p.inApp && p.email ? 'app and email' : p.email ? 'email' : 'app'}`} value="Take off" valueTone={color.danger} label={`Take ${p.name} off`} onPress={save.isPending ? undefined : () => save.mutate(people.filter((x) => x !== p))} />)}</Panel> : <Txt c={color.ink3}>Nobody is chosen, so the owner is told in the app.</Txt>}
      <SelectField label="Add a person" value={who} onChange={setWho} options={(users.data?.items ?? []).filter((u) => u.status === 'active').map((u) => ({ value: u.id, label: u.name }))} />
      {who ? <>
        <SelectField label="Branch" value={where} onChange={setWhere} options={[{ value: '', label: 'Every branch' }, ...branches.map((b) => ({ value: b.id, label: b.name }))]} />
        <FilterChips label="How" value={way} onChange={setWay} options={[{ value: 'app', label: 'In the app' }, { value: 'email', label: 'By email' }, { value: 'both', label: 'Both' }]} />
        <Button label="Add" loading={save.isPending} onPress={() => save.mutate([...people, { userId: who, branchId: where || null, inApp: way !== 'email', email: way !== 'app' }])} />
      </> : null}
    </View>
  );
}

function DaysForm({ s }: { s: State }) {
  const rules = useTradeRules();
  const [enabled, setEnabled] = useState(s.enabled);
  const [text, setText] = useState(s.days.join(', '));
  const [onExpiry, setOnExpiry] = useState(s.onExpiry);
  const days = readDays(text);
  const save = useWrite(() => api.patch('/settings/business', { tradeConfig: { ...rules, expiryNotices: { enabled, days, onExpiry } } }), () => toast('Saved'));
  return (
    <View style={st.gap}>
      {save.isError ? <Notice tone="danger">{writeError(save.error)}</Notice> : null}
      <Toggle label="Send notices about batches that expire" hint="Once per batch for each step" value={enabled} onChange={setEnabled} />
      <TextInput label="Days before the last day" hint="With commas between them, up to six" keyboardType="numbers-and-punctuation" value={text} onChangeText={setText} error={days ? undefined : 'Enter days from 1 to 365, such as 30, 15, 7'} />
      <Toggle label="And once more when the last day is over" value={onExpiry} onChange={setOnExpiry} />
      <Button label="Save" disabled={!days} loading={save.isPending} onPress={() => save.mutate(undefined)} />
    </View>
  );
}

function Sent() {
  const q = useList<Notice>('/stock/expiry-notices');
  const rows = q.data?.pages.flatMap((p) => p.items) ?? [];
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (q.isPending) return <Skeleton rows={3} />;
  if (!rows.length) return <EmptyState title="Nothing was sent yet" />;
  return (
    <View style={st.gap}>
      <Panel>{rows.map((n, i) => <ListItem key={n.id} first={!i} title={n.batch.product.name} sub={`Batch ${n.batch.batchNo}, ${n.warehouse.name}, last day ${date(n.expiryDate)}`} meta={`${dateTime(n.createdAt)}, ${n.stepDays ? `${n.stepDays} days before` : 'after the last day'}, ${n.recipients} told`} value={qty(n.qtyMilli)} />)}</Panel>
      {q.hasNextPage ? <Button kind="secondary" label="Show more" loading={q.isFetchingNextPage} onPress={() => void q.fetchNextPage()} /> : null}
    </View>
  );
}
const st = StyleSheet.create({ gap: { gap: space.lg }, form: { padding: space.lg, gap: space.lg } });
