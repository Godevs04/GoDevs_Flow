import { effectivePrice } from '@godevsflow/shared/billing';
import { create } from 'zustand';
import type { Product } from '@/api/types';
import { onTenantChange } from '@/session/store';

export interface CartLine {
  /** `salePriceMinor` is a guide shown in the cart. The amount charged always comes from the server. */
  product: Pick<Product, 'id' | 'name' | 'sku' | 'unit' | 'tracking' | 'isWeighed' | 'salePriceMinor' | 'trackInventory'> & { schedule?: string };
  qtyMilli: number;
  discountMinor: number;
  serialNos: string[];
}
export interface CartCustomer { id: string; name: string; phone: string | null }
interface Cart { lines: CartLine[]; customer: CartCustomer | null; billDiscountMinor: number; prescription: { doctorName: string; rxNo: string; patientName: string } }

const empty: Cart = { lines: [], customer: null, billDiscountMinor: 0, prescription: { doctorName: '', rxNo: '', patientName: '' } };
export const useCart = create<Cart>(() => empty);
export const clearCart = () => useCart.setState(empty, true);
onTenantChange(clearCart);

const set = (fn: (lines: CartLine[]) => CartLine[]) => useCart.setState((s) => ({ lines: fn(s.lines) }));

/** Adds an item, or raises the quantity when it is already in the cart. Serial-numbered items count their serials. */
export function addToCart(p: Product, opts: { qtyMilli?: number; serialNo?: string } = {}) {
  set((lines) => {
    const at = lines.findIndex((l) => l.product.id === p.id);
    const line = lines[at];
    if (p.tracking === 'serial') {
      if (!opts.serialNo || line?.serialNos.includes(opts.serialNo)) return lines;
      const serialNos = [...(line?.serialNos ?? []), opts.serialNo];
      const next = { product: pick(p), discountMinor: line?.discountMinor ?? 0, serialNos, qtyMilli: serialNos.length * 1000 };
      return line ? lines.map((l, i) => (i === at ? next : l)) : [...lines, next];
    }
    const add = opts.qtyMilli ?? 1000;
    return line ? lines.map((l, i) => (i === at ? { ...l, qtyMilli: l.qtyMilli + add } : l)) : [...lines, { product: pick(p), qtyMilli: add, discountMinor: 0, serialNos: [] }];
  });
}
const pick = (p: Product): CartLine['product'] => ({ id: p.id, name: p.name, sku: p.sku, unit: p.unit, tracking: p.tracking, isWeighed: p.isWeighed, salePriceMinor: effectivePrice(p), trackInventory: p.trackInventory, schedule: p.drug?.schedule });

export const setQty = (id: string, qtyMilli: number) => set((ls) => (qtyMilli <= 0 ? ls.filter((l) => l.product.id !== id) : ls.map((l) => (l.product.id === id ? { ...l, qtyMilli } : l))));
export const setSerials = (id: string, serialNos: string[]) => set((ls) => (serialNos.length ? ls.map((l) => (l.product.id === id ? { ...l, serialNos, qtyMilli: serialNos.length * 1000 } : l)) : ls.filter((l) => l.product.id !== id)));
export const setLineDiscount = (id: string, discountMinor: number) => set((ls) => ls.map((l) => (l.product.id === id ? { ...l, discountMinor } : l)));

/** Schedule H, H1 and X medicines need prescription details; the server refuses the sale without them. */
export const needsPrescription = (lines: CartLine[]) => lines.some((l) => ['H', 'H1', 'X'].includes(l.product.schedule ?? ''));

/** The part of the request that decides the price. Shared by the preview and the sale, so both price the same cart. */
export function pricedBody(cart: Cart, branchId: string) {
  return {
    branchId,
    ...(cart.customer ? { customerId: cart.customer.id } : {}),
    ...(cart.billDiscountMinor ? { billDiscountMinor: cart.billDiscountMinor } : {}),
    lines: cart.lines.map((l) => ({ productId: l.product.id, qtyMilli: l.qtyMilli, ...(l.discountMinor ? { discountMinor: l.discountMinor } : {}) })),
  };
}

export interface PayInput { method: 'cash' | 'upi' | 'card' | 'bank' | 'credit'; tenderedMinor?: number; reference?: string }
export function saleBody(cart: Cart, branchId: string, totalMinor: number, pay: PayInput) {
  const base = pricedBody(cart, branchId);
  return {
    ...base,
    lines: base.lines.map((l, i) => ({ ...l, ...(cart.lines[i]?.serialNos.length ? { serialNos: cart.lines[i]?.serialNos } : {}) })),
    payments: pay.method === 'credit' || totalMinor === 0 ? [] : [{ method: pay.method, amountMinor: totalMinor, ...(pay.reference ? { reference: pay.reference } : {}) }],
    ...(pay.method === 'cash' && pay.tenderedMinor ? { tenderedMinor: pay.tenderedMinor } : {}),
    ...(needsPrescription(cart.lines) ? { prescription: cart.prescription } : {}),
  };
}
export type SaleBody = ReturnType<typeof saleBody>;
