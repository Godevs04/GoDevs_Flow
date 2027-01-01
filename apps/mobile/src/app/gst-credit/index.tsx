import { router } from 'expo-router';
import { Square, SquareCheck } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useDebounced, useList } from '@/api/hooks';
import type { GstCredit, GstCreditPage } from '@/api/types';
import { ClaimSheet, FoundBadge } from '@/features/gst-credit';
import { date, money } from '@/lib/format';
import { useCan } from '@/session/store';
import { Button, ListItem, MetricSummary, Notice, TextLink, Txt } from '@/ui/base';
import { FilterChips, SearchInput } from '@/ui/inputs';
import { PagedList, Screen } from '@/ui/screen';
import { EmptyState, PermissionDeniedState } from '@/ui/states';
import { color, space } from '@/ui/theme';

const LISTS = [{ value: 'waiting', label: 'Waiting' }, { value: 'claimed', label: 'Claimed' }, { value: 'unpaid', label: 'Unpaid for 180 days' }, { value: 'given_back', label: 'Given back' }, { value: 'late', label: 'Too late' }, { value: 'all', label: 'All' }] as const;
type List = (typeof LISTS)[number]['value'];
const EMPTY: Record<List, string> = { waiting: 'No GST is waiting', claimed: 'Nothing claimed yet', unpaid: 'No claimed bill is unpaid for more than 180 days', given_back: 'Nothing was given back', late: 'Nothing is too late', all: 'No purchases with GST yet' };
/** The server takes at most this many in one claim. */
const MOST = 200;

/** GST paid to suppliers: what waits and what was claimed. The GSTR-2B file is read on the website; its result shows here. */
export default function GstOnPurchases() {
  const can = useCan();
  const { bottom } = useSafeAreaInsets();
  const allowed = can('accounting.gst.view');
  const [list, setList] = useState<List>('waiting');
  const [q, setQ] = useState('');
  const [chosen, setChosen] = useState<Map<string, GstCredit> | null>(null);
  const [claiming, setClaiming] = useState(false);
  const query = useList<GstCredit, GstCreditPage>('/gst-credits', { list, q: useDebounced(q.trim()) }, allowed);
  if (!allowed) return <Screen><PermissionDeniedState /></Screen>;
  const sum = (query.data?.pages[0] as GstCreditPage | undefined)?.summary;
  const picked = [...(chosen?.values() ?? [])];
  const pick = (c: GstCredit) => setChosen((m) => { const n = new Map(m); if (!n.delete(c.id) && n.size < MOST) n.set(c.id, c); return n; });
  const amount = (c: GstCredit) => (list === 'claimed' ? c.claimedMinor : list === 'unpaid' ? c.toGiveBackMinor : list === 'given_back' ? c.givenBackMinor : list === 'all' ? c.waitingMinor + c.claimedMinor + c.givenBackMinor + c.lostMinor : c.waitingMinor);
  return (
    <View style={s.fill}>
      <PagedList query={query} noun="purchases"
        header={<>
          {sum ? <MetricSummary items={[{ label: 'Waiting', value: money(sum.waitingMinor) }, { label: 'Claimed', value: money(sum.claimedMinor) }]} /> : null}
          <Txt v="small" c={color.ink3}>Only what you claim lowers the GST to pay. Read the GSTR-2B file on the website; bills found in it are marked here.</Txt>
          {sum?.late.count ? <Notice tone="warning">{`${money(sum.late.amountMinor)} can no longer be claimed: the last day has passed. Look under Too late.`}</Notice> : null}
          {sum?.soon.count && sum.soon.until ? <Notice tone="warning">{`${money(sum.soon.amountMinor)} must be claimed by ${date(sum.soon.until)}.`}</Notice> : null}
          <SearchInput value={q} onChange={setQ} placeholder="Purchase, supplier or their bill no." />
          <FilterChips label="Show" value={list} onChange={(l) => { setList(l); setChosen(null); }} options={[...LISTS]} />
          {list === 'waiting' && can('accounting.gst.manage') && query.data?.pages[0]?.total ? <TextLink label={chosen ? 'Stop choosing' : 'Choose several to claim'} onPress={() => setChosen(chosen ? null : new Map())} /> : null}
        </>}
        empty={<EmptyState title={q.trim() ? 'No purchase matches' : EMPTY[list]} />}
        render={(c) => {
          const on = chosen?.has(c.id);
          const common = { title: c.supplierName, sub: `${c.number}${c.supplierInvoiceNo ? ` · their bill ${c.supplierInvoiceNo}` : ''}`, meta: `${date(c.billDate)} · claim by ${date(c.claimUntil)}`, value: money(amount(c)), badge: <FoundBadge match={c.match} /> };
          if (!chosen) return <ListItem {...common} chevron onPress={() => router.push({ pathname: '/gst-credit/[id]', params: { id: c.id } })} />;
          if (!c.claimableMinor) return <ListItem {...common} lead={<Square size={22} color={color.line} />} meta="Nothing to claim" />;
          const Box = on ? SquareCheck : Square;
          return <ListItem {...common} value={money(c.claimableMinor)} lead={<Box size={22} color={on ? color.brand : color.ink3} />} label={`${on ? 'Chosen' : 'Choose'}: ${c.supplierName}, ${c.number}, ${money(c.claimableMinor)}`} onPress={() => pick(c)} />;
        }}
      />
      {picked.length ? <View style={[s.bar, { paddingBottom: bottom + space.md }]}><Button label={`Claim ${money(picked.reduce((a, c) => a + c.claimableMinor, 0))} of ${picked.length} ${picked.length === 1 ? 'purchase' : 'purchases'}`} onPress={() => setClaiming(true)} /></View> : null}
      {claiming ? <ClaimSheet items={picked} onClose={() => setClaiming(false)} onDone={() => { setClaiming(false); setChosen(null); }} /> : null}
    </View>
  );
}
const s = StyleSheet.create({ fill: { flex: 1, backgroundColor: color.canvas }, bar: { padding: space.lg, backgroundColor: color.surface, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.lineStrong } });
