import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { api } from '@/api/client';
import { useApi, useDebounced, useWrite, writeError } from '@/api/hooks';
import type { Page, Product } from '@/api/types';
import { percent, toRate, useDealerClasses } from '@/features/dealers';
import { useCategories } from '@/features/items/CategoryField';
import { dayOf, india, listBody, listState, type FullList, type ListTerms, type PriceItem } from '@/features/price-lists';
import { date, dateTime, money, qty, toMilli, toMinor } from '@/lib/format';
import { useCan } from '@/session/store';
import { Button, Field, ListItem, Notice, Panel, StatusBadge, TextLink, Txt } from '@/ui/base';
import { DatePicker, SearchInput, SelectField, TextInput } from '@/ui/inputs';
import { QueryScreen, Screen } from '@/ui/screen';
import { BottomSheet, toast } from '@/ui/sheet';
import { EmptyState, PermissionDeniedState, Skeleton } from '@/ui/states';
import { Toggle } from '@/ui/Toggle';
import { color, space } from '@/ui/theme';

interface Version { id: string; version: number; status: 'pending' | 'active' | 'rejected' | 'replaced'; createdAt: string; createdByName: string | null; decidedByName: string | null; decisionNote: string | null; content: { items: (PriceItem & { name: string })[] } }
const VERSION = { pending: { label: 'Waits for approval', tone: 'warning' }, active: { label: 'In use', tone: 'positive' }, rejected: { label: 'Turned down', tone: 'danger' }, replaced: { label: 'Earlier', tone: 'neutral' } } as const;
type Target = Pick<PriceItem, 'productId'> & Partial<PriceItem> & { name: string; usualMinor: number };
const same = (a: PriceItem, b: Partial<PriceItem>) => a.productId === b.productId && a.minQtyMilli === b.minQtyMilli;

/** One price list: its prices, whom it is for, and changes that wait for approval. */
export default function PriceListScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const can = useCan();
  const view = can('wholesale.pricelist.view'), manage = can('wholesale.pricelist.manage'), advanced = can('wholesale.dealer.view');
  const q = useApi<FullList>(`/price-lists/${id}`, undefined, { enabled: view });
  const [target, setTarget] = useState<Target | null>(null);
  const [adding, setAdding] = useState(false);
  const [sheet, setSheet] = useState<'terms' | 'rule' | null>(null);
  const [removing, setRemoving] = useState<number | null>(null);
  const [open, setOpen] = useState<Version | null>(null);
  const versions = useApi<{ items: Version[] }>(`/price-lists/${id}/versions`, undefined, { enabled: view && advanced });
  if (!view) return <Screen><PermissionDeniedState /></Screen>;
  return (
    <>
      <QueryScreen query={q} footer={manage ? () => <Button label="Add a price" onPress={() => setAdding(true)} /> : undefined}>
        {(l) => (
          <>
            <View style={s.head}><Txt v="title">{l.name}</Txt><StatusBadge {...listState(l)} />{l.note ? <Txt c={color.ink3}>{l.note}</Txt> : null}</View>
            {manage || l.startsAt || l.endsAt || l.minOrderQtyMilli || l.classes.length || l.customers.length || l.assigned.length ? <Panel title="Terms" action={manage ? <TextLink label="Change" onPress={() => setSheet('terms')} /> : undefined}><View style={s.pad}>
              {advanced ? <Field label="Priority" value={String(l.priority)} /> : null}{l.startsAt ? <Field label="From" value={date(india(l.startsAt))} /> : null}{l.endsAt ? <Field label="Until" value={date(india(l.endsAt))} /> : null}{l.minOrderQtyMilli ? <Field label="Smallest order" value={qty(l.minOrderQtyMilli)} /> : null}
              {l.classes.length ? <Field label="Classes" value={l.classes.map((c) => c.name).join(', ')} /> : null}{l.customers.length + l.assigned.length ? <Field label="Dealers" value={[...l.customers, ...l.assigned].map((c) => c.name).join(', ')} /> : null}
            </View></Panel> : null}
            {l.items.length ? <Panel title="Prices">{l.items.map((i, n) => <ListItem key={`${i.productId}${i.minQtyMilli}`} first={!n} title={i.product.name} sub={i.minQtyMilli ? `From ${qty(i.minQtyMilli)}` : i.product.sku} meta={`Usually ${money(i.product.salePriceMinor)}`} value={money(i.priceMinor)} chevron={manage} onPress={manage && (advanced || !i.minQtyMilli) ? () => setTarget({ ...i, name: i.product.name, usualMinor: i.product.salePriceMinor }) : undefined} />)}</Panel> : <EmptyState title="No prices yet" body="A price on a design counts for all its sizes and colours." />}
            {advanced && (l.rules.length || manage) ? <Panel title="Discounts by category" action={manage ? <TextLink label="Add" onPress={() => setSheet('rule')} /> : undefined}>{l.rules.map((r, n) => <ListItem key={n} first={!n} chevron={manage} onPress={manage ? () => setRemoving(n) : undefined} title={r.category?.name ?? 'All items'} sub={r.minQtyMilli ? `From ${qty(r.minQtyMilli)}` : null} value={percent(r.discountRate)} />)}</Panel> : null}
            {versions.data?.items.length ? <Panel title="Versions">{versions.data.items.map((v, n) => <ListItem key={v.id} first={!n} title={`Version ${v.version}`} sub={`${dateTime(v.createdAt)}${v.createdByName ? `, ${v.createdByName}` : ''}`} meta={v.decisionNote} badge={<StatusBadge {...VERSION[v.status]} />} chevron={v.status !== 'active'} onPress={v.status === 'active' ? undefined : () => setOpen(v)} />)}</Panel> : null}
          </>
        )}
      </QueryScreen>
      {adding ? <ItemSearch onClose={() => setAdding(false)} onPick={(p) => { setAdding(false); setTarget({ productId: p.id, name: p.name, usualMinor: p.salePriceMinor }); }} /> : null}
      {q.data && target ? <PriceSheet list={q.data} target={target} advanced={advanced} onClose={() => setTarget(null)} /> : null}
      {q.data && sheet === 'terms' ? <TermsSheet list={q.data} advanced={advanced} onClose={() => setSheet(null)} /> : null}
      {q.data && (sheet === 'rule' || removing !== null) ? <RuleSheet list={q.data} at={removing} onClose={() => { setSheet(null); setRemoving(null); }} /> : null}
      {q.data && open ? <VersionSheet list={q.data} v={open} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

const useSaveTerms = (list: FullList, advanced: boolean, onClose: () => void) => useWrite((change: ListTerms) => api.put<{ waiting: boolean }>(`/price-lists/${list.id}`, listBody(list, list.items, advanced, change)), (r) => { toast(r.waiting ? 'Sent for approval. Until then nothing changes' : 'Price list saved'); onClose(); });

function TermsSheet({ list, advanced, onClose }: { list: FullList; advanced: boolean; onClose: () => void }) {
  const classes = useDealerClasses(advanced);
  const [d, setD] = useState({ name: list.name, from: dayOf(list.startsAt) ?? '', until: dayOf(list.endsAt) ?? '', min: list.minOrderQtyMilli ? String(list.minOrderQtyMilli / 1000) : '', priority: String(list.priority) });
  const [ids, setIds] = useState(list.classes.map((c) => c.id));
  const min = d.min.trim() ? toMilli(d.min) : null;
  const badMin = !!d.min.trim() && min === null, badPriority = !/^-?\d{1,3}$/.test(d.priority.trim());
  const save = useSaveTerms(list, advanced, onClose);
  return (
    <BottomSheet open title="Terms of the list" onClose={onClose} footer={<Button label="Save" disabled={d.name.trim().length < 2 || badMin || badPriority} loading={save.isPending} onPress={() => save.mutate({ name: d.name.trim(), ...(advanced ? { startsAt: d.from || undefined, endsAt: d.until || undefined, minOrderQtyMilli: min, priority: Number(d.priority), classIds: ids } : {}) })} />}>
      {save.isError ? <Notice tone="danger">{writeError(save.error)}</Notice> : null}
      <TextInput label="Name" value={d.name} onChangeText={(name) => setD({ ...d, name })} maxLength={80} />
      {advanced ? <>
        <DatePicker label="From (optional)" value={d.from} onChange={(from) => setD({ ...d, from })} />{d.from ? <TextLink label="No first day" onPress={() => setD({ ...d, from: '' })} /> : null}
        <DatePicker label="Until (optional)" value={d.until} min={d.from || undefined} onChange={(until) => setD({ ...d, until })} />{d.until ? <TextLink label="No last day" onPress={() => setD({ ...d, until: '' })} /> : null}
        <TextInput label="Smallest order (optional)" hint="Pieces in one order" keyboardType="decimal-pad" value={d.min} onChangeText={(m) => setD({ ...d, min: m })} error={badMin ? 'Enter a number' : undefined} />
        <TextInput label="Priority" hint="With several lists for a dealer, the higher number counts first" keyboardType="numbers-and-punctuation" value={d.priority} onChangeText={(priority) => setD({ ...d, priority })} error={badPriority ? 'Enter a whole number' : undefined} />
        {classes.data?.items.length ? <Panel title="For these classes"><View style={s.form}>{classes.data.items.map((c) => <Toggle key={c.id} label={c.name} value={ids.includes(c.id)} onChange={(on) => setIds(on ? [...ids, c.id] : ids.filter((x) => x !== c.id))} />)}</View></Panel> : null}
      </> : null}
    </BottomSheet>
  );
}

/** Adds a discount for a category, or changes or takes off the one at `at`. */
function RuleSheet({ list, at, onClose }: { list: FullList; at: number | null; onClose: () => void }) {
  const cats = useCategories();
  const was = at === null ? undefined : list.rules[at];
  const [categoryId, setCategoryId] = useState(was?.categoryId ?? '');
  const [rate, setRate] = useState(was ? String(was.discountRate / 100) : '');
  const [from, setFrom] = useState(was?.minQtyMilli ? String(was.minQtyMilli / 1000) : '');
  const others = list.rules.filter((_, n) => n !== at).map((r) => ({ categoryId: r.categoryId, minQtyMilli: r.minQtyMilli, discountRate: r.discountRate }));
  const n = toRate(rate), min = from.trim() ? toMilli(from) : 0;
  const save = useSaveTerms(list, true, onClose);
  return (
    <BottomSheet open title={was ? 'Change the discount' : 'Discount for a category'} onClose={onClose} footer={<Button label="Save discount" disabled={!n || min === null} loading={save.isPending} onPress={() => { if (n && min !== null) save.mutate({ rules: [...others, { categoryId: categoryId || null, minQtyMilli: min, discountRate: n }] }); }} />}>
      {save.isError ? <Notice tone="danger">{writeError(save.error)}</Notice> : null}
      <SelectField label="Category" value={categoryId} onChange={setCategoryId} options={[{ value: '', label: 'All items' }, ...(cats.data?.items ?? []).map((c) => ({ value: c.id, label: c.name }))]} />
      <TextInput label="Discount %" keyboardType="decimal-pad" value={rate} onChangeText={setRate} error={n === null ? 'Enter a number up to 100' : undefined} />
      <TextInput label="From quantity (optional)" keyboardType="decimal-pad" value={from} onChangeText={setFrom} error={min === null ? 'Enter a number' : undefined} />
      {was ? <Button kind="quiet" label="Take off the list" disabled={save.isPending} onPress={() => save.mutate({ rules: others })} /> : null}
    </BottomSheet>
  );
}

function ItemSearch({ onClose, onPick }: { onClose: () => void; onPick: (p: Product) => void }) {
  const [q, setQ] = useState('');
  const list = useApi<Page<Product>>('/products', { q: useDebounced(q.trim()), limit: 30 }, { keep: true });
  return (
    <BottomSheet open title="Which item?" onClose={onClose}>
      <SearchInput value={q} onChange={setQ} placeholder="Search name, SKU or barcode" />
      {!list.data ? <Skeleton rows={4} /> : list.data.items.length ? <Panel>{list.data.items.map((p, i) => <ListItem key={p.id} first={!i} title={p.name} sub={p.sku} value={money(p.salePriceMinor)} onPress={() => onPick(p)} />)}</Panel> : <EmptyState title="No item found" />}
    </BottomSheet>
  );
}

function PriceSheet({ list, target: t, advanced, onClose }: { list: FullList; target: Target; advanced: boolean; onClose: () => void }) {
  const [price, setPrice] = useState(t.priceMinor === undefined ? '' : String(t.priceMinor / 100));
  const [from, setFrom] = useState(t.minQtyMilli ? String(t.minQtyMilli / 1000) : '');
  const minor = toMinor(price);
  const min = from.trim() ? toMilli(from) : 0;
  const others = list.items.filter((i) => !same(i, t));
  const twice = min !== null && others.some((i) => same(i, { productId: t.productId, minQtyMilli: min }));
  const send = useWrite((items: PriceItem[]) => api.put<{ waiting: boolean }>(`/price-lists/${list.id}`, listBody(list, items, advanced)), (r) => { toast(r.waiting ? 'Sent for approval. Until then nothing changes' : 'Price list saved'); onClose(); });
  return (
    <BottomSheet open title={t.name} onClose={onClose} footer={<Button label="Save price" disabled={minor === null || min === null || twice} loading={send.isPending} onPress={() => { if (min !== null && minor !== null) send.mutate([...others, { productId: t.productId, minQtyMilli: min, priceMinor: minor }]); }} />}>
      {send.isError ? <Notice tone="danger">{writeError(send.error)}</Notice> : null}
      <Txt v="small" c={color.ink3}>{`Usually ${money(t.usualMinor)}`}</Txt>
      <TextInput label="Price" prefix="₹" keyboardType="decimal-pad" value={price} onChangeText={setPrice} error={price && minor === null ? 'Enter an amount such as 499.50' : undefined} />
      {advanced ? <TextInput label="From quantity (optional)" keyboardType="decimal-pad" value={from} onChangeText={setFrom} error={min === null ? 'Enter a number' : twice ? 'There is already a price from this quantity' : undefined} /> : null}
      {t.priceMinor !== undefined ? <Button kind="quiet" label="Take off the list" disabled={send.isPending} onPress={() => send.mutate(others)} /> : null}
    </BottomSheet>
  );
}

function VersionSheet({ list, v, onClose }: { list: FullList; v: Version; onClose: () => void }) {
  const can = useCan();
  const [note, setNote] = useState<string | null>(null);
  const act = useWrite((what: 'approve' | 'reject' | 'restore') => api.post<{ waiting?: boolean }>(`/price-lists/${list.id}/versions/${v.version}/${what}`, note?.trim() ? { note: note.trim() } : {}), (r, what) => { toast(what === 'approve' ? 'Approved and in use' : what === 'reject' ? 'Turned down' : r.waiting ? 'Sent for approval' : `Version ${v.version} is in use again`); onClose(); });
  const now = (i: PriceItem) => list.items.find((x) => same(x, i))?.priceMinor;
  const differs = v.content.items.filter((i) => now(i) !== i.priceMinor);
  const gone = list.items.filter((i) => !v.content.items.some((x) => same(x, i)));
  return (
    <BottomSheet open title={`Version ${v.version}`} onClose={onClose} footer={v.status === 'pending' && can('wholesale.pricelist.approve') ? (note === null ? <Button label="Approve" loading={act.isPending} onPress={() => act.mutate('approve')} /> : <Button label="Turn down" disabled={note.trim().length < 3} loading={act.isPending} onPress={() => act.mutate('reject')} />) : v.status === 'replaced' && can('wholesale.pricelist.manage') ? <Button label="Use again" loading={act.isPending} onPress={() => act.mutate('restore')} /> : undefined}>
      {act.isError ? <Notice tone="danger">{writeError(act.error)}</Notice> : null}
      {differs.length || gone.length ? <Panel title="Different from now">
        {differs.map((i, n) => { const was = now(i); return <ListItem key={`${i.productId}${i.minQtyMilli}`} first={!n} title={i.name} sub={`${i.minQtyMilli ? `From ${qty(i.minQtyMilli)}. ` : ''}Now ${was === undefined ? 'not in the list' : money(was)}`} value={money(i.priceMinor)} />; })}
        {gone.map((i, n) => <ListItem key={`${i.productId}${i.minQtyMilli}`} first={!n && !differs.length} title={i.product.name} sub="Not in this version" />)}
      </Panel> : <Notice>The same item prices as now.</Notice>}
      {v.status === 'pending' && can('wholesale.pricelist.approve') ? (note === null ? <TextLink label="Turn down instead" onPress={() => setNote('')} /> : <TextInput label="Why?" value={note} onChangeText={setNote} maxLength={300} />) : null}
    </BottomSheet>
  );
}
const s = StyleSheet.create({ head: { gap: space.xs, alignItems: 'flex-start' }, pad: { paddingVertical: space.sm }, form: { padding: space.lg, gap: space.lg } });
