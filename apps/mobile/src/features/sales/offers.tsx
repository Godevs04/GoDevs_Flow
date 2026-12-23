import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useApi } from '@/api/hooks';
import type { OfferGiven, PackedLine } from '@/api/types';
import { date, money, qty } from '@/lib/format';
import { Field, ListItem, Panel, TextLink } from '@/ui/base';
import { BottomSheet } from '@/ui/sheet';
import { space } from '@/ui/theme';

/** Offers the server gave on this bill. */
export function OffersGiven({ offers }: { offers?: OfferGiven[] }) {
  if (!offers?.length) return null;
  return <Panel title="Offers given"><View style={s.pad}>{offers.map((o, i) => <Field key={i} label={o.times > 1 ? `${o.name} × ${o.times}` : o.name} value={money(o.savingMinor)} />)}</View></Panel>;
}

interface Offer { id: string; name: string; text: string; customers: string; fromMinute: number | null; toMinute: number | null; endsOn: string | null; items: string[] }
const FOR: Record<string, string> = { registered: 'Only for customers on the bill by name', retail: 'Only for named customers with retail prices', wholesale: 'Only for wholesale customers' };
const clock = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** What the counter can tell customers about. Offers are set up on the website. */
export function OffersToday({ branchId }: { branchId: string }) {
  const [open, setOpen] = useState(false);
  const items = useApi<{ items: Offer[] }>('/promotions/today', { branchId }).data?.items ?? [];
  if (!items.length) return null;
  return (
    <>
      <TextLink label={`Offers today (${items.length})`} onPress={() => setOpen(true)} />
      <BottomSheet open={open} title="Offers today" onClose={() => setOpen(false)}>
        <Panel>{items.map((o, i) => <ListItem key={o.id} first={!i} title={o.text} sub={[o.name, o.items.join(', ')].filter(Boolean).join(': ')} meta={[FOR[o.customers], o.fromMinute !== null && o.toMinute !== null ? `${clock(o.fromMinute)} to ${clock(o.toMinute)}` : '', o.endsOn ? `Until ${date(o.endsOn)}` : ''].filter(Boolean).join(' · ') || null} />)}</Panel>
      </BottomSheet>
    </>
  );
}

/** "2 case (48 pcs) at ₹500", or "3 pcs at ₹20". */
export const lineText = (l: PackedLine & { qtyMilli: number; unit?: string; unitPriceMinor: number }) =>
  l.packName && l.packQtyMilli != null ? `${qty(l.packQtyMilli, l.packName)} (${qty(l.qtyMilli, l.unit)}) at ${money(l.packPriceMinor ?? l.unitPriceMinor)}` : `${qty(l.qtyMilli, l.unit)} at ${money(l.unitPriceMinor)}`;
const s = StyleSheet.create({ pad: { paddingVertical: space.sm } });
