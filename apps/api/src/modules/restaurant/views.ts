/**
 * API shapes of restaurant orders. Items and KOTs are child tables; the web app reads them as the
 * `items` and `kots` arrays of the order, and the customer snapshot as `customer: { id, name, phone, address }`.
 * The hotel pack (room-service orders) reads orders through these too.
 */
import { db } from '../../db/client';
import type { Prisma } from '../../generated/prisma/client';

export const ORDER_INCLUDE = {
  items: { orderBy: { lineNo: 'asc' } },
  kots: { orderBy: { at: 'asc' } },
} as const satisfies Prisma.RestaurantOrderInclude;

export type Modifier = { name: string; priceMinor: number };

/** Row types as the client returns them (BigInt money already numbers, see withMoney). */
const _fullOrder = (id: string) => db().restaurantOrder.findFirst({ where: { id }, include: ORDER_INCLUDE });
export type OrderRow = NonNullable<Awaited<ReturnType<typeof _fullOrder>>>;
type ItemRow = OrderRow['items'][number];

export const modifiersOf = (m: unknown): Modifier[] => (Array.isArray(m) ? (m as Modifier[]) : []);

export function itemOut(i: ItemRow) {
  const { organizationId: _o, orderId: _ord, lineNo: _l, createdAt: _c, updatedAt: _u, modifiers, ...rest } = i;
  return { ...rest, modifiers: modifiersOf(modifiers) };
}

export function lineTotal(i: { qtyMilli?: number | null; unitPriceMinor?: number | null; modifiers?: unknown }) {
  const unit = (i.unitPriceMinor ?? 0) + modifiersOf(i.modifiers).reduce((a, m) => a + (m.priceMinor ?? 0), 0);
  return Math.round((unit * (i.qtyMilli ?? 0)) / 1000);
}

/** Running totals of what is still to be billed, and where the items are in the kitchen. */
export function summarise(o: { items: { status: string; qtyMilli: number; unitPriceMinor: number; modifiers: unknown; billedInvoiceId: string | null }[] }) {
  const live = o.items.filter((i) => i.status !== 'cancelled' && !i.billedInvoiceId);
  return {
    amountMinor: live.reduce((a, i) => a + lineTotal(i), 0),
    itemCount: live.length,
    unsent: live.filter((i) => i.status === 'new').length,
    cooking: live.filter((i) => i.status === 'sent' || i.status === 'preparing').length,
    ready: live.filter((i) => i.status === 'ready').length,
  };
}

/** A full order (ORDER_INCLUDE) in the API shape. */
export function orderOut(o: OrderRow) {
  const { customerId, customerName, customerPhone, customerAddress, items, kots, ...rest } = o;
  return {
    ...rest,
    customer: customerId || customerName || customerPhone || customerAddress
      ? { id: customerId ?? undefined, name: customerName ?? undefined, phone: customerPhone ?? undefined, address: customerAddress ?? undefined }
      : null,
    items: items.map(itemOut),
    kots: kots.map((k) => ({ no: k.no, at: k.at, station: k.station, by: k.by })),
  };
}
