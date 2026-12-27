import { isoDay } from '@/lib/format';
import type { Tone } from '@/ui/theme';
import type { Named } from './dealers';

export interface PriceList { id: string; name: string; note: string | null; startsAt: string | null; endsAt: string | null; minOrderQtyMilli: number | null; priority: number; version: number; itemCount: number; ruleCount: number; customerCount: number; assignedCount: number; waiting: number }
export interface PriceItem { productId: string; minQtyMilli: number; priceMinor: number }
export interface FullList extends Omit<PriceList, 'itemCount' | 'ruleCount' | 'customerCount' | 'assignedCount' | 'waiting'> {
  items: (PriceItem & { product: { name: string; sku: string; salePriceMinor: number } })[];
  rules: { categoryId: string | null; category?: { name: string } | null; minQtyMilli: number; discountRate: number }[];
  classes: Named[]; assigned: Named[]; customers: Named[];
}
/** The server sends the start of the day in India, which is the evening before in the time it uses. */
export const india = (v: string) => isoDay(new Date(+new Date(v) + (330 + new Date(v).getTimezoneOffset()) * 60_000));
export const dayOf = (v: string | null) => (v ? india(v) : undefined);

export function listState(l: Pick<PriceList, 'startsAt' | 'endsAt' | 'version'>, now = new Date()): { label: string; tone: Tone } {
  const today = india(now.toISOString());
  if (l.endsAt && india(l.endsAt) < today) return { label: 'Over', tone: 'neutral' };
  if (l.startsAt && india(l.startsAt) > today) return { label: 'Not yet', tone: 'info' };
  return l.version === 0 ? { label: 'Not yet in use', tone: 'neutral' } : { label: 'In use', tone: 'positive' };
}

/** What may be changed besides the prices. Everything but the name belongs to advanced wholesale. */
export interface ListTerms { name?: string; startsAt?: string; endsAt?: string; minOrderQtyMilli?: number | null; priority?: number; classIds?: string[]; rules?: { categoryId: string | null; minQtyMilli: number; discountRate: number }[] }
/** The whole list as it is sent back, with other prices. Without advanced wholesale the server keeps the other parts by itself. */
export const listBody = (l: FullList, items: PriceItem[], advanced: boolean, change: ListTerms = {}) => ({
  name: change.name ?? l.name, note: l.note ?? undefined,
  items: items.filter((i) => advanced || !i.minQtyMilli).map(({ productId, minQtyMilli, priceMinor }) => ({ productId, minQtyMilli, priceMinor })),
  ...(advanced ? { startsAt: dayOf(l.startsAt), endsAt: dayOf(l.endsAt), minOrderQtyMilli: l.minOrderQtyMilli, priority: l.priority, rules: l.rules.map(({ categoryId, minQtyMilli, discountRate }) => ({ categoryId, minQtyMilli, discountRate })), classIds: l.classes.map((c) => c.id), customerIds: l.assigned.map((c) => c.id), ...change } : {}),
});
