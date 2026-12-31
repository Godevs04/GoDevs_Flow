/**
 * A purchase order being written, new or changed. Nothing is ordered until the server has saved it.
 * It survives closing the app; see lib/kept.
 */
import { calculateDocument, followsPrice, inPacks, needsWholeQty, rateIn } from '@godevsflow/shared/billing';
import * as Crypto from 'expo-crypto';
import { create } from 'zustand';
import type { Product, PurchaseDoc, PurchaseLine } from '@/api/types';
import { chargesNoGst, itemOf, packOf, rupees, taxOf, unitOf, type From, type Item } from '@/features/receiving/draft';
import { toMilli, toMinor } from '@/lib/format';
import { keepOnPhone } from '@/lib/kept';

export type Order = PurchaseDoc & { lines: PurchaseLine[] };
export interface OLine { key: string; item: Item; /** Bought in this pack: quantity and rate are then in packs. */ packId: string | null; qty: string; rate: string; discount: string; /** Null while nobody chose one: the rate of the item. */ taxRate: number | null }
export interface OrderDraft {
  /** The saved order being changed, as it was when it was opened. */
  edit: { id: string; number: string; status: string; updatedAt?: string } | null;
  supplier: From | null; branchId: string | null; warehouseId: string | null;
  expected: string; note: string; lines: OLine[];
  /** Something was entered, so it is not thrown away without asking. */
  changed: boolean;
}
const blank: OrderDraft = { edit: null, supplier: null, branchId: null, warehouseId: null, expected: '', note: '', lines: [], changed: false };
export const useOrder = create<OrderDraft>(() => blank);
export const loadOrder = keepOnPhone('order', useOrder, blank, (d) => !d.edit && !d.supplier && !d.changed && !d.lines.length);
export const clearOrder = () => useOrder.setState(blank, true);
export const setOrder = (x: Partial<OrderDraft>) => useOrder.setState({ ...x, changed: true });

const emptyLine = (item: Item): OLine => ({ key: Crypto.randomUUID(), item, packId: null, qty: '', rate: '', discount: '', taxRate: null });
export const startOrder = (branchId: string | null, supplier: OrderDraft['supplier'] = null) => useOrder.setState({ ...blank, branchId, supplier }, true);

/** An item that cannot be read any more keeps its line, counted in single units. */
const gone = (l: PurchaseLine): Item => ({ id: l.productId, name: l.name, sku: l.sku ?? '', unit: l.unit ?? 'pcs', kind: 'standard', tracking: 'none', taxRate: l.taxRate ?? 0, packs: [] });
export function startChange(o: Order, products: Map<string, Product>) {
  useOrder.setState({
    edit: { id: o.id, number: o.number, status: o.status, updatedAt: o.updatedAt }, supplier: { id: o.supplierId, name: o.supplier.name ?? 'Supplier', gstin: o.supplier.gstin ?? null }, branchId: o.branchId, warehouseId: o.warehouseId ?? null,
    // Stored as midnight UTC, so the day is read from the text and not from the phone's time zone.
    expected: o.expectedDate?.slice(0, 10) ?? '', note: o.note ?? '', changed: false,
    lines: o.lines.map((l) => {
      const p = products.get(l.productId);
      const b = inPacks(p?.packs, l, l.qtyMilli);
      return { ...emptyLine(p ? itemOf(p) : gone(l)), packId: b.pack?.id ?? null, qty: String(b.qtyMilli / 1000), rate: rupees(b.unitPriceMinor), discount: l.discountRate ? String(l.discountRate / 100) : '', taxRate: followsPrice(p) ? null : l.taxRate ?? null };
    }),
  }, true);
}

export interface ToBuy { productId: string; suggested: number; price?: number | null }
/** An order filled from "What to reorder", at the price last paid. */
export function startFromList(rows: ToBuy[], products: Map<string, Product>, branchId: string | null, supplier: OrderDraft['supplier']) {
  const lines = rows.flatMap((r) => {
    const p = products.get(r.productId);
    return p ? [{ ...emptyLine(itemOf(p)), qty: String(r.suggested / 1000), rate: rupees(r.price ?? (p.purchasePriceMinor || null)) }] : [];
  });
  useOrder.setState({ ...blank, branchId, supplier, lines }, true);
}

export const setOLine = (key: string, x: Partial<OLine>) => setOrder({ lines: useOrder.getState().lines.map((l) => (l.key === key ? { ...l, ...x } : l)) });
export const removeOLine = (key: string) => setOrder({ lines: useOrder.getState().lines.filter((l) => l.key !== key) });
/** The rate follows the pack, so a case is not ordered at the price of one packet. */
export function chooseOPack(l: OLine, packId: string | null) {
  const rate = toMinor(l.rate);
  const next = l.item.packs.find((x) => x.id === packId) ?? null;
  setOLine(l.key, { packId: next?.id ?? null, ...(l.rate.trim() && rate !== null ? { rate: rupees(rateIn(rate, packOf(l), next)) } : {}) });
}

/** A scanned or chosen item; the same one again counts one more. A text says why it cannot be ordered. */
export function orderItem(p: Product, unitId?: string): { key: string; text: string } | string {
  if (p.kind === 'service' || p.kind === 'menu_item') return `${p.name} is not something you order from a supplier.`;
  const item = itemOf(p);
  const pack = item.packs.find((x) => x.id === unitId);
  if (unitId && !pack) return `${p.name} is not bought in that pack. Turn on "I buy it this way" for the pack first.`;
  const { lines } = useOrder.getState();
  const same = lines.find((l) => l.item.id === p.id && l.packId === (pack?.id ?? null));
  if (same) {
    const qty = String(((toMilli(same.qty) ?? 0) + 1000) / 1000);
    setOLine(same.key, { qty });
    return { key: same.key, text: `${p.name}: ${qty} ${unitOf(same)}` };
  }
  const cost = p.purchasePriceMinor || null;
  const l: OLine = { ...emptyLine(item), packId: pack?.id ?? null, qty: '1', rate: rupees(cost && rateIn(cost, null, pack)) };
  setOrder({ lines: [...lines, l] });
  return { key: l.key, text: `${p.name}: 1 ${unitOf(l)}` };
}

/** The size table of a style: each size gets its quantity, and one set to nothing leaves the order. */
export function setOrderSizes(picks: { product: Product; qtyMilli: number }[]) {
  let next = [...useOrder.getState().lines];
  for (const { product: p, qtyMilli } of picks) {
    const at = next.find((l) => l.item.id === p.id && !l.packId);
    if (at) next = qtyMilli ? next.map((l) => (l === at ? { ...l, qty: String(qtyMilli / 1000) } : l)) : next.filter((l) => l !== at);
    else if (qtyMilli) next.push({ ...emptyLine(itemOf(p)), qty: String(qtyMilli / 1000), rate: rupees(p.purchasePriceMinor || null) });
  }
  setOrder({ lines: next });
}

/** Field names are the server's, without the line number. */
export function orderLineErrors(l: OLine): Record<string, string> {
  const e: Record<string, string> = {};
  const qty = toMilli(l.qty);
  if (!qty) e.qtyMilli = 'Enter how many to order';
  else if ((l.packId || needsWholeQty(l.item)) && qty % 1000 !== 0) e.qtyMilli = `Whole ${unitOf(l)} only`;
  if (toMinor(l.rate) === null) e.unitPriceMinor = 'Enter the rate before GST';
  const off = l.discount.trim() ? toMinor(l.discount) : 0;
  if (off === null || off > 10_000) e.discountRate = 'Enter a percentage up to 100';
  return e;
}

const sent = (l: OLine) => ({ productId: l.item.id, unitId: l.packId ?? undefined, qtyMilli: toMilli(l.qty) ?? 0, unitPriceMinor: toMinor(l.rate) ?? 0, discountRate: toMinor(l.discount) || undefined });
/** An estimate from the shared calculation. Unfinished lines are left out. */
export function orderTotal(lines: OLine[], noGst: boolean, opts?: Parameters<typeof calculateDocument>[1]) {
  const ready = lines.filter((l) => !Object.keys(orderLineErrors(l)).length);
  try {
    return ready.length ? calculateDocument(ready.map((l) => ({ ...sent(l), unitsMilli: Math.round(((toMilli(l.qty) ?? 0) * (packOf(l)?.sizeMilli ?? 1000)) / 1000), ...taxOf(l, noGst), priceIncludesTax: false })), opts) : null;
  } catch {
    return null;
  }
}

/** `submit` sends it for approval; otherwise it is kept as a draft. */
export const orderBody = (d: OrderDraft, supplierId: string, branchId: string, submit: boolean) => ({ supplierId, branchId, warehouseId: d.warehouseId ?? undefined, expectedDate: d.expected || undefined, note: d.note.trim() || undefined, submit, lines: d.lines.map((l) => ({ ...sent(l), taxRate: chargesNoGst(d.supplier) ? undefined : l.taxRate ?? undefined })) });
export type OrderBody = ReturnType<typeof orderBody>;
