/**
 * Goods being checked in. Nothing here changes stock: the finished receipt goes to the server, which posts stock,
 * supplier balance, GST and accounts together. The draft survives closing the app; see lib/kept.
 */
import { calculateDocument, followsPrice, inPacks, lineTax, needsWholeQty, rateIn } from '@godevsflow/shared/billing';
import * as Crypto from 'expo-crypto';
import { create } from 'zustand';
import type { Pack, Product, PurchaseDoc, PurchaseLine } from '@/api/types';
import { keepOnPhone } from '@/lib/kept';
import { qty, toMilli, toMinor } from '@/lib/format';

/** The part of an item a purchase line needs, with the packs it is bought in. */
export type Item = Pick<Product, 'id' | 'name' | 'sku' | 'unit' | 'kind' | 'tracking' | 'taxRate'> & { packs: Pick<Pack, 'id' | 'name' | 'sizeMilli'>[]; /** Days from packing to expiry, when the item has it. */ shelfLifeDays?: number; /** Shoes and clothes: the GST rate follows the price. */ details?: { gstByPrice: true } };
/** Who the goods are from. `gstin` is left out in a draft started before the app asked for it. */
export interface From { id: string; name: string; gstin?: string | null }
export const chargesNoGst = (s: From | null) => !!s && s.gstin !== undefined && !s.gstin?.trim();
export interface RLine {
  key: string; item: Item;
  /** Bought in this pack: quantity, free quantity and rate are then in packs. */
  packId: string | null;
  qty: string; free: string; rate: string; discount: string; /** Null while nobody chose one: the rate of the item. */ taxRate: number | null;
  batchNo: string; expiry: string; mrp: string; price: string; serials: string[];
  /** Left out in a draft started before the app knew these. */
  packed?: string; bestBefore?: string;
  /** Came, but was not accepted: not in stock, not paid for, and still open on the order. */
  refused?: string; refusedWhy?: string;
}
/** What the order asked for, in the item's own unit. */
export interface Ordered { productId: string; name: string; unit: string; orderedMilli: number; beforeMilli: number }
export interface Pay { on: boolean; amount: string; method: 'cash' | 'upi' | 'bank' | 'card' | 'other'; fromDrawer: boolean; reference: string }
export interface Draft {
  supplier: From | null; branchId: string | null; warehouseId: string | null;
  order: { id: string; number: string; lines: Ordered[] } | null;
  billNo: string; billDate: string; note: string; lines: RLine[]; pay: Pay;
  /** Asked only of a business whose own rate allows no credit. */
  gstForResale?: boolean;
}

const blank: Draft = { supplier: null, branchId: null, warehouseId: null, order: null, billNo: '', billDate: '', note: '', gstForResale: false, lines: [], pay: { on: false, amount: '', method: 'cash', fromDrawer: true, reference: '' } };
export const useDraft = create<Draft>(() => blank);
export const loadDraft = keepOnPhone('receiving', useDraft, blank, (d) => !d.supplier);
export const clearDraft = () => useDraft.setState(blank, true);

export const itemOf = (p: Product): Item => ({ id: p.id, name: p.name, sku: p.sku, unit: p.unit, kind: p.kind, tracking: p.tracking, taxRate: p.taxRate, packs: (p.packs ?? []).filter((x) => x.forPurchase).map(({ id, name, sizeMilli }) => ({ id, name, sizeMilli })), ...(p.details?.food?.shelfLifeDays ? { shelfLifeDays: p.details.food.shelfLifeDays } : {}) , ...(followsPrice(p) ? { details: { gstByPrice: true as const } } : {}) });
export const rupees = (v: number | null | undefined) => (v == null ? '' : String(v / 100));
const emptyLine = (item: Item): RLine => ({ key: Crypto.randomUUID(), item, packId: null, qty: '', free: '', rate: '', discount: '', taxRate: null, batchNo: '', expiry: '', mrp: '', price: '', serials: [] });

export const packOf = (l: Pick<RLine, 'item' | 'packId'>) => l.item.packs.find((x) => x.id === l.packId) ?? null;
export const unitOf = (l: Pick<RLine, 'item' | 'packId'>) => packOf(l)?.name ?? l.item.unit;
const amount = (text: string) => (text.trim() ? toMilli(text) ?? 0 : 0);
/** In the unit chosen on the line. Items with serial numbers are counted by their numbers. */
const qtyOf = (l: RLine) => (l.item.tracking === 'serial' ? Math.max(0, l.serials.length * 1000 - amount(l.free)) : amount(l.qty));
const refusedOf = (l: RLine) => amount(l.refused ?? '');
/** Paid-for units of the item itself, whatever pack they came in. */
export const unitsOf = (l: RLine) => Math.round((qtyOf(l) * (packOf(l)?.sizeMilli ?? 1000)) / 1000);
/** Nothing of this item came, so the line is left out. */
export const isEmpty = (l: RLine) => !refusedOf(l) && !qtyOf(l) && !amount(l.free) && !l.serials.length && (!l.qty.trim() || Number(l.qty) === 0);

export function startDirect(supplier: From, branchId: string, today: string) {
  useDraft.setState({ ...blank, supplier, branchId, billDate: today }, true);
}

/** Fills the draft with what is still to come on the order, at the order's rates. */
export function startOrder(o: PurchaseDoc & { lines: PurchaseLine[] }, products: Map<string, Product>, today: string) {
  const ordered = new Map<string, Ordered>();
  const lines: RLine[] = [];
  for (const l of o.lines) {
    const p = products.get(l.productId);
    const was = ordered.get(l.productId) ?? { productId: l.productId, name: l.name, unit: l.unit ?? 'pcs', orderedMilli: 0, beforeMilli: 0 };
    ordered.set(l.productId, { ...was, orderedMilli: was.orderedMilli + l.qtyMilli, beforeMilli: was.beforeMilli + (l.receivedQtyMilli ?? 0) });
    const left = l.qtyMilli - (l.receivedQtyMilli ?? 0);
    if (left <= 0 || !p) continue;
    const item = itemOf(p);
    const b = p.tracking === 'serial' ? { pack: null, qtyMilli: left, unitPriceMinor: l.unitPriceMinor } : inPacks(p.packs, l, left);
    lines.push({ ...emptyLine(item), packId: b.pack?.id ?? null, qty: p.tracking === 'serial' ? '' : String(b.qtyMilli / 1000), rate: rupees(b.unitPriceMinor), discount: l.discountRate ? String(l.discountRate / 100) : '', taxRate: followsPrice(p) ? null : l.taxRate ?? null });
  }
  useDraft.setState({ ...blank, supplier: { id: o.supplierId, name: o.supplier.name ?? 'Supplier', gstin: o.supplier.gstin ?? null }, branchId: o.branchId, warehouseId: o.warehouseId ?? null, order: { id: o.id, number: o.number, lines: [...ordered.values()] }, billDate: today, lines }, true);
}

export const setLine = (key: string, x: Partial<RLine>) => useDraft.setState((d) => ({ lines: d.lines.map((l) => (l.key === key ? { ...l, ...x } : l)) }));
export const removeLine = (key: string) => useDraft.setState((d) => ({ lines: d.lines.filter((l) => l.key !== key) }));
export const setPay = (x: Partial<Pay>) => useDraft.setState((d) => ({ pay: { ...d.pay, ...x } }));
/** The rate follows the pack, so a case is not taken at the price of one packet. */
export function choosePack(l: RLine, packId: string | null) {
  const rate = toMinor(l.rate);
  const next = l.item.packs.find((x) => x.id === packId) ?? null;
  setLine(l.key, { packId: next?.id ?? null, ...(l.rate.trim() && rate !== null ? { rate: rupees(rateIn(rate, packOf(l), next)) } : {}) });
}
/** A second batch of the same item, at the same rate. */
export function addBatch(l: RLine) {
  const line = { ...l, key: Crypto.randomUUID(), qty: '', free: '', batchNo: '', expiry: '', packed: '', bestBefore: '', refused: '', refusedWhy: '', mrp: '', price: '', serials: [] };
  useDraft.setState((d) => ({ lines: d.lines.flatMap((x) => (x.key === l.key ? [x, line] : [x])) }));
  return line.key;
}

/** Whole sizes of a style that are counted loose, as entered so far. */
export const enteredSizes = (lines: { item: { id: string }; packId: string | null; qty: string }[]) => Object.fromEntries(lines.filter((l) => !l.packId).map((l) => [l.item.id, amount(l.qty)]));
/** The size table of a style: each size gets its quantity. A size set to nothing leaves the receipt, or stays open on the order. */
export function setSizes(picks: { product: Product; qtyMilli: number }[]) {
  const { lines, order } = useDraft.getState();
  let next = [...lines];
  for (const { product: p, qtyMilli } of picks) {
    const at = next.find((l) => l.item.id === p.id && !l.packId);
    const qty = qtyMilli ? String(qtyMilli / 1000) : '';
    if (at) next = qty || order?.lines.some((o) => o.productId === p.id) ? next.map((l) => (l === at ? { ...l, qty: qty || '0' } : l)) : next.filter((l) => l !== at);
    else if (qty) next.push({ ...emptyLine(itemOf(p)), qty, rate: rupees(p.purchasePriceMinor || null) });
  }
  useDraft.setState({ lines: next });
}
/** The day the goods expire, from the day they were packed. */
export function expiryFrom(packed: string, days?: number) {
  if (!day(packed) || !packed || !days) return '';
  const d = new Date(`${packed}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export type Added = { key: string; /** Counted already, so the next label can be scanned. */ counted: boolean; text: string };
/** A scanned or chosen item. Without an order each scan counts one more; on an order the person checks the line. */
export function addItem(p: Product, unitId?: string, serialNo?: string): Added | string {
  if (p.kind === 'service' || p.kind === 'menu_item') return `${p.name} is not something you receive.`;
  const { lines, order } = useDraft.getState();
  const item = itemOf(p);
  const pack = item.packs.find((x) => x.id === unitId);
  if (unitId && !pack) return `${p.name} is not bought in that pack. Turn on "I buy it this way" for the pack first.`;
  const same = lines.filter((l) => l.item.id === p.id);
  const line = same.find((l) => l.packId === (pack?.id ?? null)) ?? (order || p.tracking !== 'none' ? same[0] : undefined);
  if (serialNo) return `${p.name} with number ${serialNo} is already in stock.`;
  if (!line) {
    const cost = p.purchasePriceMinor || null;
    const l: RLine = { ...emptyLine(item), packId: pack?.id ?? null, qty: p.tracking === 'none' ? '1' : '', rate: rupees(cost && rateIn(cost, null, pack)) };
    useDraft.setState({ lines: [...lines, l] });
    return { key: l.key, counted: p.tracking === 'none' && !order, text: `${p.name}: 1 ${unitOf(l)}` };
  }
  if (order || p.tracking !== 'none') return { key: line.key, counted: false, text: p.name };
  const n = String((amount(line.qty) + 1000) / 1000);
  setLine(line.key, { qty: n });
  return { key: line.key, counted: true, text: `${p.name}: ${n} ${unitOf(line)}` };
}

/** Adds a scanned number to a line; the text says what happened. */
export function addSerial(key: string, raw: string): string {
  const n = raw.trim().toUpperCase();
  const { lines } = useDraft.getState();
  const line = lines.find((l) => l.key === key);
  if (!line || !n) return 'Scan a serial number';
  if (n.length > 40) return 'That is too long for a serial number';
  if (lines.some((l) => l.item.id === line.item.id && l.serials.includes(n))) return `${n} is already on the list`;
  setLine(key, { serials: [...line.serials, n] });
  return `${n} added. ${line.serials.length + 1} so far`;
}

const day = (v: string) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v);
/** Field names are the server's, without the line number. */
export function lineErrors(l: RLine): Record<string, string> {
  const e: Record<string, string> = {};
  const counted = !!l.packId || needsWholeQty(l.item);
  const whole = (v: string) => v.trim() && (toMilli(v) ?? 0) % 1000 !== 0;
  if (l.item.tracking === 'serial') { if (!l.serials.length) e.serialNos = 'Scan each unit'; else if (!qtyOf(l)) e.serialNos = 'At least one unit must be paid for'; }
  else if (!toMilli(l.qty)) e.qtyMilli = refusedOf(l) ? 'Enter how many you keep, or receive nothing of it' : 'Enter how many came';
  else if (counted && whole(l.qty)) e.qtyMilli = `Whole ${unitOf(l)} only`;
  if (l.free.trim() && Number(l.free) !== 0 && !toMilli(l.free)) e.freeQtyMilli = 'Enter a number';
  else if (counted && whole(l.free)) e.freeQtyMilli = 'Whole numbers only';
  if ((l.refused ?? '').trim() && Number(l.refused) !== 0 && !refusedOf(l)) e.rejectedQtyMilli = 'Enter a number';
  else if (counted && whole(l.refused ?? '')) e.rejectedQtyMilli = 'Whole numbers only';
  if (refusedOf(l) && (l.refusedWhy ?? '').trim().length < 3) e.rejectReason = 'Say why it was not accepted';
  if (toMinor(l.rate) === null) e.unitPriceMinor = 'Enter the rate before GST';
  const off = l.discount.trim() ? toMinor(l.discount) : 0;
  if (off === null || off > 10_000) e.discountRate = 'Enter a percentage up to 100';
  if (l.item.tracking === 'batch' && !l.batchNo.trim()) e.batchNo = 'Enter the batch number';
  if (!day(l.expiry) || (l.item.kind === 'medicine' && !l.expiry)) e.expiryDate = 'Choose the expiry date';
  if (l.mrp.trim() && toMinor(l.mrp) === null) e.mrpMinor = 'Enter an amount';
  if (l.price.trim() && toMinor(l.price) === null) e.salePriceMinor = 'Enter an amount';
  return e;
}

export interface Shortage { name: string; text: string; unit: string; leftMilli: number }
/** Compares the lines with the order. The server refuses more than was ordered. */
export function againstOrder(d: Pick<Draft, 'order' | 'lines'>) {
  const got = new Map<string, number>();
  for (const l of d.lines) got.set(l.item.id, (got.get(l.item.id) ?? 0) + unitsOf(l));
  const over = new Set<string>();
  const short: Shortage[] = [];
  for (const o of d.order?.lines ?? []) {
    const left = Math.max(0, o.orderedMilli - o.beforeMilli);
    const now = got.get(o.productId) ?? 0;
    if (now > left) over.add(o.productId);
    else if (now < left) short.push({ name: o.name, unit: o.unit, leftMilli: left - now, text: `${o.name} ${qty(now)} of ${qty(left, o.unit)}` });
  }
  const { order } = d;
  const extra = new Set(order ? [...got.keys()].filter((id) => got.get(id) && !order.lines.some((o) => o.productId === id)) : []);
  return { over, short, extra };
}

/** What the shared calculation needs about the GST of a line, on a receipt or an order. */
export const taxOf = (l: { item: Item; taxRate: number | null }, noGst: boolean) => (noGst ? { taxRate: 0 } : l.taxRate !== null ? { taxRate: l.taxRate } : lineTax(l.item));
const calcLine = (l: RLine, noGst: boolean) => ({ qtyMilli: qtyOf(l), unitsMilli: unitsOf(l), unitPriceMinor: toMinor(l.rate) ?? 0, discountRate: toMinor(l.discount) ?? 0, ...taxOf(l, noGst), priceIncludesTax: false });
/** The rate at the price typed so far, before there is a quantity too. */
export function rateNow(l: { item: Item; taxRate: number | null; packId: string | null; rate: string; discount: string }, noGst: boolean) {
  const off = toMinor(l.discount) ?? 0;
  const [line] = calculateDocument([{ qtyMilli: 1000, unitsMilli: packOf(l)?.sizeMilli ?? 1000, unitPriceMinor: toMinor(l.rate) ?? 0, discountRate: off > 10_000 ? 0 : off, ...taxOf(l, noGst), priceIncludesTax: false }]).lines;
  return line?.taxRate ?? 0;
}
/** An estimate for the person holding the bill. The server works out the real figures. */
export function estimate(lines: RLine[], noGst: boolean) {
  const ready = lines.filter((l) => qtyOf(l) > 0 && toMinor(l.rate) !== null);
  try {
    return ready.length ? calculateDocument(ready.map((l) => calcLine(l, noGst))) : null;
  } catch {
    return null;
  }
}

const NOTE = 500;
/** A draft that says who the goods are from and where they arrived. */
export type OpenDraft = Draft & { supplier: NonNullable<Draft['supplier']>; branchId: string };
export const isOpen = (d: Draft): d is OpenDraft => !!d.supplier && !!d.branchId;

/** The request. `prices` says whether this person may change MRP and selling price; the server refuses it otherwise. */
export function receiptBody(d: OpenDraft, opts: { prices: boolean; mayPay: boolean; drawer: boolean; shortInNote: boolean; noCreditTrade?: boolean }) {
  const { short } = againstOrder(d);
  const missing = opts.shortInNote && short.length ? `Short: ${short.map((x) => x.text).join('; ')}` : '';
  const paid = opts.mayPay && d.pay.on ? toMinor(d.pay.amount) : 0;
  return {
    supplierId: d.supplier.id, branchId: d.branchId, warehouseId: d.warehouseId ?? undefined, purchaseOrderId: d.order?.id,
    ...(opts.noCreditTrade ? { gstForResale: !!d.gstForResale } : {}),
    supplierInvoiceNo: d.billNo.trim() || undefined, supplierInvoiceDate: d.billDate || undefined, note: [d.note.trim(), missing].filter(Boolean).join('\n').slice(0, NOTE) || undefined,
    lines: d.lines.filter((l) => !isEmpty(l)).map((l) => ({
      productId: l.item.id, unitId: l.packId ?? undefined, qtyMilli: qtyOf(l), freeQtyMilli: amount(l.free) || undefined, unitPriceMinor: toMinor(l.rate) ?? 0, discountRate: toMinor(l.discount) || undefined, taxRate: chargesNoGst(d.supplier) ? undefined : l.taxRate ?? undefined,
      ...(l.item.tracking === 'batch' ? { batchNo: l.batchNo.trim(), expiryDate: l.expiry || undefined, packedDate: l.packed || undefined, bestBeforeDate: l.bestBefore || undefined, ...(opts.prices ? { mrpMinor: toMinor(l.mrp) || undefined, salePriceMinor: toMinor(l.price) || undefined } : {}) } : {}),
      ...(l.item.tracking === 'serial' ? { serialNos: l.serials } : {}),
      // Always in units of the item itself, whatever pack it came in.
      ...(refusedOf(l) ? { rejectedQtyMilli: Math.round((refusedOf(l) * (packOf(l)?.sizeMilli ?? 1000)) / 1000), rejectReason: (l.refusedWhy ?? '').trim() || undefined } : {}),
    })),
    paid: paid ? { method: d.pay.method, amountMinor: paid, reference: d.pay.reference.trim() || undefined, ...(d.pay.method === 'cash' && opts.drawer ? { fromDrawer: d.pay.fromDrawer } : {}) } : undefined,
  };
}
export type ReceiptBody = ReturnType<typeof receiptBody>;

/** Turns "lines.2.batchNo" from the server into the line it means, counting only the lines that were sent. */
export function serverLineErrors(fields: Record<string, string> | undefined, lines: RLine[]) {
  return lineFields(fields, lines.filter((l) => !isEmpty(l)));
}
/** The same for lines that were all sent. */
export function lineFields(fields: Record<string, string> | undefined, sent: { key: string }[]) {
  const out: Record<string, Record<string, string>> = {};
  for (const [k, text] of Object.entries(fields ?? {})) {
    const m = /^lines\.(\d+)\.(\w+)$/.exec(k);
    const line = m && sent[Number(m[1])];
    if (line && m[2]) (out[line.key] ??= {})[m[2]] = text;
  }
  return out;
}
