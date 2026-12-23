import { effectivePrice, packPrice } from '@godevsflow/shared/billing';
import { File, Paths } from 'expo-file-system';
import { create } from 'zustand';
import type { Pack, Product } from '@/api/types';
import { onTenantChange, useSession } from '@/session/store';

export interface CartLine {
  /** `salePriceMinor` (of one pack, when sold in packs) is a guide shown in the cart. The amount charged always comes from the server. */
  product: Pick<Product, 'id' | 'name' | 'sku' | 'unit' | 'tracking' | 'isWeighed' | 'salePriceMinor' | 'trackInventory'> & { schedule?: string };
  /** Set when sold by the case or packet; `qtyMilli` then counts packs. */
  pack?: Pick<Pack, 'id' | 'name' | 'sizeMilli'> | null;
  qtyMilli: number;
  discountMinor: number;
  serialNos: string[];
}
export interface CartCustomer { id: string; name: string; phone: string | null }
interface Cart { lines: CartLine[]; customer: CartCustomer | null; billDiscountMinor: number; prescription: { doctorName: string; rxNo: string; patientName: string } }

const empty: Cart = { lines: [], customer: null, billDiscountMinor: 0, prescription: { doctorName: '', rxNo: '', patientName: '' } };
export const useCart = create<Cart>(() => empty);
export const clearCart = () => useCart.setState(empty, true);

/**
 * The unfinished bill is kept on the phone, one per organisation and person, so closing the app or a crash
 * does not lose it. `owner` is the file of the person whose bill is on screen; while nobody's is, nothing is stored.
 */
let owner: File | null = null;
export function loadCart() {
  const s = useSession.getState().session;
  const file = s ? new File(Paths.document, `cart-${s.organization.id}-${s.user.id}.json`) : null;
  let saved: Cart | null = null;
  try {
    if (file?.exists) saved = JSON.parse(file.textSync()) as Cart;
  } catch {
    /* unreadable file: start with an empty bill */
  }
  owner = null;
  useCart.setState(Array.isArray(saved?.lines) ? { ...empty, ...saved } : empty, true);
  owner = file;
}
useCart.subscribe((c) => {
  if (!owner) return;
  try {
    if (!c.lines.length && !c.customer) {
      if (owner.exists) owner.delete();
      return;
    }
    owner.create({ overwrite: true });
    owner.writeSync(JSON.stringify(c));
  } catch {
    /* no space left: billing goes on, only the stored copy is missing */
  }
});
// Signing out takes the bill off the screen; the file stays for the same person's next sign-in.
onTenantChange(() => {
  owner = null;
  clearCart();
});

/** One item can be on a bill both loose and by the case, as two lines. */
export const lineKey = (l: Pick<CartLine, 'product' | 'pack'>) => (l.pack ? `${l.product.id}:${l.pack.id}` : l.product.id);
export const lineUnit = (l: Pick<CartLine, 'product' | 'pack'>) => l.pack?.name ?? l.product.unit;

const set = (fn: (lines: CartLine[]) => CartLine[]) => useCart.setState((s) => ({ lines: fn(s.lines) }));

/** Adds an item, or raises the quantity when it is already in the cart. Serial-numbered items count their serials. */
export function addToCart(p: Product, opts: { qtyMilli?: number; serialNo?: string; unitId?: string } = {}) {
  const from = opts.unitId ? p.packs?.find((x) => x.id === opts.unitId) : undefined;
  const pack = from ? { id: from.id, name: from.name, sizeMilli: from.sizeMilli } : null;
  set((lines) => {
    const at = lines.findIndex((l) => lineKey(l) === lineKey({ product: p, pack }));
    const line = lines[at];
    if (p.tracking === 'serial') {
      if (!opts.serialNo || line?.serialNos.includes(opts.serialNo)) return lines;
      const serialNos = [...(line?.serialNos ?? []), opts.serialNo];
      const next = { product: pick(p), discountMinor: line?.discountMinor ?? 0, serialNos, qtyMilli: serialNos.length * 1000 };
      return line ? lines.map((l, i) => (i === at ? next : l)) : [...lines, next];
    }
    const add = opts.qtyMilli ?? 1000;
    return line ? lines.map((l, i) => (i === at ? { ...l, qtyMilli: l.qtyMilli + add } : l)) : [...lines, { product: { ...pick(p), ...(from ? { salePriceMinor: packPrice(p, from) } : {}) }, pack, qtyMilli: add, discountMinor: 0, serialNos: [] }];
  });
}
const pick = (p: Product): CartLine['product'] => ({ id: p.id, name: p.name, sku: p.sku, unit: p.unit, tracking: p.tracking, isWeighed: p.isWeighed, salePriceMinor: effectivePrice(p), trackInventory: p.trackInventory, schedule: p.drug?.schedule });

/** Lines are found by their `lineKey`. */
export const setQty = (id: string, qtyMilli: number) => set((ls) => (qtyMilli <= 0 ? ls.filter((l) => lineKey(l) !== id) : ls.map((l) => (lineKey(l) === id ? { ...l, qtyMilli } : l))));
export const setSerials = (id: string, serialNos: string[]) => set((ls) => (serialNos.length ? ls.map((l) => (l.product.id === id ? { ...l, serialNos, qtyMilli: serialNos.length * 1000 } : l)) : ls.filter((l) => l.product.id !== id)));
export const setLineDiscount = (id: string, discountMinor: number) => set((ls) => ls.map((l) => (lineKey(l) === id ? { ...l, discountMinor } : l)));

/** Schedule H, H1 and X medicines need prescription details; the server refuses the sale without them. */
export const needsPrescription = (lines: CartLine[]) => lines.some((l) => ['H', 'H1', 'X'].includes(l.product.schedule ?? ''));

/** The part of the request that decides the price. Shared by the preview and the sale, so both price the same cart. */
export function pricedBody(cart: Cart, branchId: string) {
  return {
    branchId,
    ...(cart.customer ? { customerId: cart.customer.id } : {}),
    ...(cart.billDiscountMinor ? { billDiscountMinor: cart.billDiscountMinor } : {}),
    lines: cart.lines.map((l) => ({ productId: l.product.id, ...(l.pack ? { unitId: l.pack.id } : {}), qtyMilli: l.qtyMilli, ...(l.discountMinor ? { discountMinor: l.discountMinor } : {}) })),
  };
}

export interface PayInput { method: 'cash' | 'upi' | 'card' | 'bank' | 'credit'; tenderedMinor?: number; reference?: string }
export function saleBody(cart: Cart, branchId: string, totalMinor: number, pay: PayInput) {
  const base = pricedBody(cart, branchId);
  return {
    ...base,
    // The server refuses the sale when a price or offer changed since this total was shown.
    expectedTotalMinor: totalMinor,
    lines: base.lines.map((l, i) => ({ ...l, ...(cart.lines[i]?.serialNos.length ? { serialNos: cart.lines[i]?.serialNos } : {}) })),
    payments: pay.method === 'credit' || totalMinor === 0 ? [] : [{ method: pay.method, amountMinor: totalMinor, ...(pay.reference ? { reference: pay.reference } : {}) }],
    ...(pay.method === 'cash' && pay.tenderedMinor ? { tenderedMinor: pay.tenderedMinor } : {}),
    ...(needsPrescription(cart.lines) ? { prescription: cart.prescription } : {}),
  };
}
export type SaleBody = ReturnType<typeof saleBody>;
