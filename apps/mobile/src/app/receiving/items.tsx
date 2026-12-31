import { router, Stack } from 'expo-router';
import { Plus, ScanLine } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { Product } from '@/api/types';
import { addItem, againstOrder, chargesNoGst, clearDraft, enteredSizes, estimate, isEmpty, lineErrors, setSizes, unitOf, unitsOf, useDraft, type RLine } from '@/features/receiving/draft';
import { LineSheet } from '@/features/receiving/LineSheet';
import { lookup, ProductSearch, SizeSheet, type Found, type Many } from '@/features/sales/ProductSearch';
import { isDesign } from '@/features/trade';
import { money, qty } from '@/lib/format';
import { Button, ListItem, Notice, Panel, StatusBadge, TextLink, Txt } from '@/ui/base';
import { Scanner } from '@/ui/Scanner';
import { Screen } from '@/ui/screen';
import { BottomSheet, ConfirmationDialog } from '@/ui/sheet';
import { EmptyState } from '@/ui/states';
import { color, space, type Tone } from '@/ui/theme';

/** What a line says in the list, and what is still missing on it. */
export function LineRow({ l, noGst = false, first, over, extra, onPress }: { l: RLine; noGst?: boolean; first?: boolean; over?: boolean; extra?: boolean; onPress?: () => void }) {
  const left = isEmpty(l) && l.item.tracking !== 'serial';
  const missing = Object.values(lineErrors(l))[0];
  const est = estimate([l], noGst);
  const badge: { label: string; tone: Tone } | null = over ? { label: 'More than ordered', tone: 'danger' } : missing ? { label: left ? 'Enter quantity' : missing, tone: 'warning' } : extra ? { label: 'Not on the order', tone: 'info' } : null;
  const n = l.item.tracking === 'serial' ? qty(l.serials.length * 1000, l.item.unit) : `${l.qty || '0'} ${unitOf(l)}`;
  return <ListItem first={first} title={l.item.name} sub={`${n}${l.free && Number(l.free) ? ` (${l.item.tracking === 'serial' ? '' : '+'}${l.free} free)` : ''}${l.packId ? `, ${qty(unitsOf(l), l.item.unit)}` : ''}${l.rate ? ` at ₹${l.rate}` : ''}`} meta={[l.batchNo ? `Batch ${l.batchNo}` : '', l.refused && Number(l.refused) ? `${l.refused} not accepted` : ''].filter(Boolean).join(' · ') || null} value={est ? money(est.totalMinor) : undefined} badge={badge ? <StatusBadge {...badge} /> : undefined} chevron={!!onPress} onPress={onPress} />;
}

export default function ReceivingItems() {
  const d = useDraft();
  const [sheet, setSheet] = useState<'scan' | 'search' | 'discard' | null>(null);
  const [line, setLine] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [style, setStyle] = useState<Product | null>(null);
  if (!d.supplier) return <Screen><EmptyState title="No receipt is open" action={{ label: 'Receive goods', onPress: () => router.replace('/receiving') }} /></Screen>;
  const { over, extra } = againstOrder(d);
  const total = estimate(d.lines, chargesNoGst(d.supplier));
  const bad = d.lines.filter((l) => Object.keys(lineErrors(l)).length || over.has(l.item.id));
  const many: Many = { start: enteredSizes(d.lines), action: 'This is what came', onDone: (picks) => { setSizes(picks); setSheet(null); } };
  const sizes = (p: Product) => { setSheet(null); setStyle(p); return null; };
  /** Null closes the scanner or the search; a text keeps it open for the next item. */
  const take = (f: Found): string | null => {
    if (isDesign(f.product)) return sizes(f.product);
    const r = addItem(f.product, f.unitId, f.serialNo);
    if (typeof r === 'string') return r;
    if (r.counted) return r.text;
    setSheet(null);
    setLine(r.key);
    return null;
  };
  const pick = (f: Found) => {
    if (isDesign(f.product)) return sizes(f.product);
    const r = addItem(f.product, f.unitId);
    if (typeof r === 'string') { setProblem(r); return r; }
    setSheet(null);
    setLine(r.key);
    return null;
  };
  return (
    <>
      <Stack.Screen options={{ title: d.order ? `Receive ${d.order.number}` : 'Receive goods' }} />
      <Screen footer={<Button label={d.lines.length ? (bad.length ? `${bad.length} to complete` : `Check and save${total ? `, about ${money(total.totalMinor)}` : ''}`) : 'Add what came'} disabled={!d.lines.length} onPress={() => (bad[0] ? setLine(bad[0].key) : router.push('/receiving/review'))} />}>
        <Panel><ListItem first title={d.supplier.name} sub={d.order ? `Against order ${d.order.number}` : 'Without an order'} /></Panel>
        {d.order ? <Txt v="small" c={color.ink3}>The quantities still to come are filled in. Count the goods and correct them. What does not come stays open on the order.</Txt> : null}
        <View style={s.row}>
          <Button icon={ScanLine} label="Scan items" style={s.flex} onPress={() => setSheet('scan')} />
          <Button kind="secondary" icon={Plus} label="Find item" style={s.flex} onPress={() => { setProblem(null); setSheet('search'); }} />
        </View>
        {over.size ? <Notice tone="danger">More came than was ordered. Lower the quantity to what is still to come, and record the rest as a separate receipt without an order.</Notice> : null}
        {d.lines.length ? <Panel title={`Items (${d.lines.length})`}>{d.lines.map((l, i) => <LineRow key={l.key} l={l} noGst={chargesNoGst(d.supplier)} first={!i} over={over.has(l.item.id)} extra={extra.has(l.item.id)} onPress={() => setLine(l.key)} />)}</Panel>
          : <EmptyState title="Nothing entered yet" body="Scan each item, or search for it. Every scan counts one." />}
        <View style={s.center}><TextLink label="Discard this receipt" onPress={() => setSheet('discard')} /></View>
      </Screen>
      <Scanner open={sheet === 'scan'} keepOpen title="Scan items" onClose={() => setSheet(null)} onCode={async (c) => take(await lookup(c))} />
      <BottomSheet open={sheet === 'search'} title="Find item" scroll={false} onClose={() => setSheet(null)}>
        {problem ? <View style={s.pad}><Notice tone="danger">{problem}</Notice></View> : null}
        <ProductSearch price={false} many={many} onPick={pick} />
      </BottomSheet>
      {style ? <SizeSheet product={style} many={many} onClose={() => setStyle(null)} onPick={(product) => { pick({ product }); }} /> : null}
      {line ? <LineSheet key={line} lineKey={line} onClose={() => setLine(null)} onOpen={setLine} /> : null}
      <ConfirmationDialog open={sheet === 'discard'} danger title="Discard this receipt?" body="What you entered is removed from this phone. Nothing has been saved, and stock has not changed." confirm="Discard" onClose={() => setSheet(null)} onConfirm={() => { setSheet(null); router.back(); clearDraft(); }} />
    </>
  );
}
const s = StyleSheet.create({ row: { flexDirection: 'row', gap: space.md }, flex: { flex: 1 }, center: { alignItems: 'center' }, pad: { padding: space.lg, paddingBottom: 0 } });
