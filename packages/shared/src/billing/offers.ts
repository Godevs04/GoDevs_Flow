/**
 * Works out the offers on a bill. The server runs it for the total it shows and again for the bill it saves; apps only
 * display the result. Everything here is exact: whole paise in and out, and the parts always add up to the whole.
 */
import { allocate, applyRate, divRound, extend, RATE_SCALE } from '../money';

export type OfferKind = 'multi_buy' | 'buy_get' | 'bundle' | 'percent' | 'amount';
export type OfferCustomers = 'all' | 'registered' | 'retail' | 'wholesale';

export interface OfferTarget { role: 'buy' | 'get'; productId?: string | null; categoryId?: string | null; qty: number }
/** Amounts are what the customer sees: tax included. */
export interface OfferRule {
  id: string;
  name: string;
  kind: OfferKind;
  onBill: boolean;
  buyQty?: number | null;
  getQty?: number | null;
  priceMinor?: number | null;
  rate?: number | null;
  amountMinor?: number | null;
  maxDiscountMinor?: number | null;
  minBillMinor?: number | null;
  minQty?: number | null;
  maxPerBill?: number | null;
  startsAt?: Date | string | null;
  endsAt?: Date | string | null;
  days?: readonly number[];
  fromMinute?: number | null;
  toMinute?: number | null;
  branchIds?: readonly string[];
  customers: OfferCustomers;
  priority: number;
  items: readonly OfferTarget[];
}

export interface OfferLine {
  productId: string;
  /** The item its sizes and colours belong to. */
  variantGroupId?: string | null;
  /** The item's category and those above it. */
  categoryIds: readonly string[];
  qtyMilli: number;
  unitPriceMinor: number;
  taxRate: number;
  cessRate?: number;
  priceIncludesTax?: boolean;
  /** Counted in whole units; only these can form groups. */
  counted: boolean;
  /** Typed in by a person for this line. */
  manualDiscountMinor?: number;
  /** Which offers may touch the line: none (hand-priced, a pack, or already at an offer price), those for wholesale customers, or any. */
  takes: 'any' | 'wholesale' | 'none';
}

export interface OfferContext { branchId: string; customer: { tier: string } | null; now: Date; manualBillDiscount?: boolean }
export interface AppliedOffer { promotionId: string; name: string; kind: OfferKind; times: number; savingMinor: number }
export interface OfferResult {
  /** Discount for each line in the line's own price basis, to add to its other discounts. */
  discounts: number[];
  applied: AppliedOffer[];
}

const minutesOf = (d: Date) => d.getHours() * 60 + d.getMinutes();

/** Whether an offer runs now, at this branch, for this customer. */
export function offerRuns(o: OfferRule, c: OfferContext): boolean {
  if (o.startsAt && new Date(o.startsAt) > c.now) return false;
  if (o.endsAt && new Date(o.endsAt) <= c.now) return false;
  if (o.branchIds?.length && !o.branchIds.includes(c.branchId)) return false;
  if (o.customers === 'registered' && !c.customer) return false;
  if (o.customers === 'wholesale' && c.customer?.tier !== 'wholesale') return false;
  if (o.customers === 'retail' && c.customer?.tier === 'wholesale') return false;
  const from = o.fromMinute ?? 0;
  const to = o.toMinute ?? 1440;
  const at = minutesOf(c.now);
  const overnight = to <= from;
  if (overnight ? at < from && at >= to : at < from || at >= to) return false;
  // After midnight an overnight offer still belongs to the day it began on.
  const day = overnight && at < to ? (c.now.getDay() + 6) % 7 : c.now.getDay();
  return !o.days?.length || o.days.includes(day);
}

/** Lines whose units may be put in one group: one GST rate, and one way of writing the price. */
interface Run { line: number; price: bigint; left: bigint; key: string }
interface Outcome { times: number; saving: bigint; perLine: Map<number, bigint>; left: Map<number, bigint> }

const min = (a: bigint, b: bigint) => (a < b ? a : b);
const UNIT = 1000n;

export function applyOffers(lines: readonly OfferLine[], offers: readonly OfferRule[], c: OfferContext): OfferResult {
  const withTax = (l: OfferLine, v: bigint) => (l.priceIncludesTax ?? true ? v : divRound(v * (RATE_SCALE + BigInt(l.taxRate + (l.cessRate ?? 0))), RATE_SCALE));
  const value = lines.map((l) => withTax(l, extend(BigInt(l.unitPriceMinor), l.qtyMilli)));
  const net = lines.map((l, i) => { const v = value[i]! - withTax(l, BigInt(l.manualDiscountMinor ?? 0)); return v > 0n ? v : 0n; });
  const billBefore = net.reduce((a, b) => a + b, 0n);
  const saved = lines.map(() => 0n);
  const runs: Run[] = lines.map((l, line) => ({
    line, price: withTax(l, BigInt(l.unitPriceMinor)), left: l.takes === 'none' || l.manualDiscountMinor || l.unitPriceMinor <= 0 ? 0n : BigInt(l.qtyMilli),
    key: `${l.taxRate}|${l.cessRate ?? 0}|${l.priceIncludesTax ?? true}`,
  }));
  const applied: AppliedOffer[] = [];

  const hits = (o: OfferRule, r: Run, targets: readonly OfferTarget[]) => {
    const l = lines[r.line]!;
    if (l.takes === 'none' || (l.takes === 'wholesale' && o.customers !== 'wholesale')) return false;
    return !targets.length || targets.some((t) => (t.productId ? t.productId === l.productId || t.productId === l.variantGroupId : l.categoryIds.includes(t.categoryId ?? '')));
  };

  /** What an offer would save on the units nothing else has taken yet. */
  const work = (o: OfferRule): Outcome | null => {
    const left = new Map(runs.map((r) => [r.line, r.left]));
    const perLine = new Map<number, bigint>();
    const most = o.maxPerBill ? BigInt(o.maxPerBill) : null;
    let times = 0n;
    let saving = 0n;
    /** One or more equal groups: `units` of each line per group, priced, with `off` saved per group. */
    const give = (group: { run: Run; units: bigint }[], off: bigint, count: bigint) => {
      const worth = group.map((g) => g.run.price * g.units);
      allocate(off * count, worth).forEach((v, i) => perLine.set(group[i]!.run.line, (perLine.get(group[i]!.run.line) ?? 0n) + v));
      for (const g of group) left.set(g.run.line, left.get(g.run.line)! - g.units * UNIT * count);
      saving += off * count;
      times += count;
    };
    const units = (r: Run) => left.get(r.line)! / UNIT;
    /** Takes `n` units from sorted runs; undefined when there are not enough. */
    const take = (pool: Run[], n: bigint, used: Map<number, bigint>) => {
      const out: { run: Run; units: bigint }[] = [];
      let need = n;
      for (const r of pool) {
        if (need <= 0n) break;
        const k = min(need, units(r) - (used.get(r.line) ?? 0n));
        if (k <= 0n) continue;
        out.push({ run: r, units: k });
        used.set(r.line, (used.get(r.line) ?? 0n) + k);
        need -= k;
      }
      return need > 0n ? undefined : out;
    };
    /** How often this very group can be made before one of its lines runs out: large quantities take one step, not thousands. */
    const repeat = (group: { run: Run; units: bigint }[]) => {
      const fits = group.map((g) => units(g.run) / g.units).reduce(min);
      return most === null ? fits : min(fits, most - times);
    };
    const buy = o.items.filter((t) => t.role === 'buy');
    const get = o.items.filter((t) => t.role === 'get');
    const counted = runs.filter((r) => lines[r.line]!.counted && r.left >= UNIT);
    const dear = (a: Run, b: Run) => (a.price === b.price ? a.line - b.line : a.price > b.price ? -1 : 1);
    const cheap = (a: Run, b: Run) => -dear(a, b);
    const byKey = (list: Run[]) => [...new Set(list.map((r) => r.key))].map((k) => list.filter((r) => r.key === k));
    const room = () => most === null || times < most;

    if (o.kind === 'multi_buy' && o.buyQty && o.priceMinor != null) {
      for (const pool of byKey(counted.filter((r) => hits(o, r, buy)).sort(dear))) {
        while (room()) {
          const g = take(pool, BigInt(o.buyQty), new Map());
          if (!g) break;
          const off = g.reduce((a, x) => a + x.run.price * x.units, 0n) - BigInt(o.priceMinor);
          if (off <= 0n) break; // the rest is cheaper still
          give(g, off, repeat(g));
        }
      }
    } else if (o.kind === 'buy_get' && o.buyQty && o.getQty) {
      const rate = BigInt(o.rate ?? 10_000);
      for (const same of byKey(counted)) {
        const from = same.filter((r) => hits(o, r, buy)).sort(dear);
        const to = get.length ? same.filter((r) => hits(o, r, get)).sort(cheap) : null;
        while (room()) {
          const used = new Map<number, bigint>();
          let paid: { run: Run; units: bigint }[] | undefined;
          let free: { run: Run; units: bigint }[] | undefined;
          if (to) {
            // Units of the reward are set aside first, so an item that counts for both sides is not used up by the paying side.
            free = take(to, BigInt(o.getQty), used);
            paid = free && take(from, BigInt(o.buyQty), used);
          } else {
            const all = take(from, BigInt(o.buyQty + o.getQty), used);
            if (all) {
              // The cheapest of the group are the reward.
              let need = BigInt(o.getQty);
              free = [];
              paid = [];
              for (const g of [...all].reverse()) {
                const k = min(need, g.units);
                if (k > 0n) free.push({ run: g.run, units: k });
                if (g.units > k) paid.push({ run: g.run, units: g.units - k });
                need -= k;
              }
            }
          }
          if (!paid || !free) break;
          const off = applyRate(free.reduce((a, x) => a + x.run.price * x.units, 0n), rate);
          if (off <= 0n) break;
          const merged = new Map<number, { run: Run; units: bigint }>();
          for (const g of [...paid, ...free]) merged.set(g.run.line, { run: g.run, units: (merged.get(g.run.line)?.units ?? 0n) + g.units });
          const group = [...merged.values()];
          give(group, off, repeat(group));
        }
      }
    } else if (o.kind === 'bundle' && o.priceMinor != null && buy.length) {
      for (const pool of byKey([...counted].sort(dear))) {
        while (room()) {
          const used = new Map<number, bigint>();
          const parts = buy.map((t) => take(pool.filter((r) => hits(o, r, [t])), BigInt(t.qty), used));
          if (parts.some((p) => !p)) break;
          const merged = new Map<number, { run: Run; units: bigint }>();
          for (const g of parts.flatMap((p) => p!)) merged.set(g.run.line, { run: g.run, units: (merged.get(g.run.line)?.units ?? 0n) + g.units });
          const group = [...merged.values()];
          const off = group.reduce((a, x) => a + x.run.price * x.units, 0n) - BigInt(o.priceMinor);
          if (off <= 0n) break;
          give(group, off, repeat(group));
        }
      }
    } else if (!o.onBill && (o.kind === 'percent' || o.kind === 'amount')) {
      const pool = runs.filter((r) => r.left > 0n && hits(o, r, buy)).sort(dear);
      const total = pool.reduce((a, r) => a + r.left, 0n);
      if (o.minQty && total < BigInt(o.minQty) * UNIT) return null;
      let quota = most === null ? null : most * UNIT;
      const cut: { line: number; off: bigint; qty: bigint }[] = [];
      for (const r of pool) {
        const qty = quota === null ? r.left : min(quota, r.left);
        if (qty <= 0n) break;
        const worth = divRound(r.price * qty, UNIT);
        const off = o.kind === 'percent' ? applyRate(worth, o.rate ?? 0) : min(divRound(BigInt(o.amountMinor ?? 0) * qty, UNIT), worth);
        if (off > 0n) cut.push({ line: r.line, off, qty });
        if (quota !== null) quota -= qty;
      }
      const sum = cut.reduce((a, x) => a + x.off, 0n);
      if (sum <= 0n) return null;
      saving = o.maxDiscountMinor != null ? min(sum, BigInt(o.maxDiscountMinor)) : sum;
      allocate(saving, cut.map((x) => x.off)).forEach((v, i) => perLine.set(cut[i]!.line, v));
      for (const x of cut) left.set(x.line, left.get(x.line)! - x.qty);
      times = 1n;
    }
    return saving > 0n ? { times: Number(times), saving, perLine, left } : null;
  };

  const live = offers.filter((o) => offerRuns(o, c) && (o.minBillMinor == null || o.onBill || billBefore >= BigInt(o.minBillMinor)));
  const open = live.filter((o) => !o.onBill);
  while (open.length) {
    // The highest priority first; among equals, the one that saves the customer most.
    const top = Math.max(...open.map((o) => o.priority));
    let best: { o: OfferRule; r: Outcome } | null = null;
    for (const o of open.filter((x) => x.priority === top)) {
      const r = work(o);
      if (!r) { open.splice(open.indexOf(o), 1); continue; }
      if (!best || r.saving > best.r.saving) best = { o, r };
    }
    if (!best) continue;
    open.splice(open.indexOf(best.o), 1);
    for (const [line, v] of best.r.perLine) saved[line]! += v;
    for (const r of runs) r.left = best.r.left.get(r.line)!;
    applied.push({ promotionId: best.o.id, name: best.o.name, kind: best.o.kind, times: best.r.times, savingMinor: Number(best.r.saving) });
  }

  // One offer on the whole bill, on what is left after everything else. A discount typed on the bill takes its place.
  if (!c.manualBillDiscount) {
    const rest = net.map((v, i) => v - saved[i]!);
    const total = rest.reduce((a, b) => a + b, 0n);
    const worth = (o: OfferRule) => {
      if (total <= 0n || (o.minBillMinor != null && total < BigInt(o.minBillMinor))) return 0n;
      const off = o.kind === 'percent' ? applyRate(total, o.rate ?? 0) : BigInt(o.amountMinor ?? 0);
      return min(o.maxDiscountMinor != null ? min(off, BigInt(o.maxDiscountMinor)) : off, total);
    };
    const best = live.filter((o) => o.onBill).map((o) => ({ o, off: worth(o) })).filter((x) => x.off > 0n)
      .sort((a, b) => b.o.priority - a.o.priority || (a.off === b.off ? 0 : a.off > b.off ? -1 : 1))[0];
    if (best) {
      allocate(best.off, rest).forEach((v, i) => (saved[i]! += v));
      applied.push({ promotionId: best.o.id, name: best.o.name, kind: best.o.kind, times: 1, savingMinor: Number(best.off) });
    }
  }

  return {
    applied,
    discounts: lines.map((l, i) => {
      if (l.priceIncludesTax ?? true) return Number(saved[i]!);
      const own = divRound(saved[i]! * RATE_SCALE, RATE_SCALE + BigInt(l.taxRate + (l.cessRate ?? 0)));
      return Number(min(own, extend(BigInt(l.unitPriceMinor), l.qtyMilli) - BigInt(l.manualDiscountMinor ?? 0)));
    }),
  };
}

const rs = (minor: number | null | undefined) => `₹${((minor ?? 0) / 100).toLocaleString('en-IN', { minimumFractionDigits: (minor ?? 0) % 100 ? 2 : 0 })}`;
const pct = (rate: number | null | undefined) => `${(rate ?? 0) / 100}%`;

/** The offer in a few words, for lists: "Any 3 for ₹100". */
export function offerText(o: Pick<OfferRule, 'kind' | 'onBill' | 'buyQty' | 'getQty' | 'priceMinor' | 'rate' | 'amountMinor' | 'minBillMinor' | 'minQty' | 'maxDiscountMinor'>): string {
  const from = o.minBillMinor ? ` on bills from ${rs(o.minBillMinor)}` : '';
  const upTo = o.maxDiscountMinor ? `, up to ${rs(o.maxDiscountMinor)}` : '';
  switch (o.kind) {
    case 'multi_buy': return `Any ${o.buyQty} for ${rs(o.priceMinor)}${from}`;
    case 'buy_get': return `Buy ${o.buyQty}, get ${o.getQty} ${(o.rate ?? 10_000) === 10_000 ? 'free' : `at ${pct(o.rate)} off`}${from}`;
    case 'bundle': return `The set for ${rs(o.priceMinor)}${from}`;
    case 'percent': return `${pct(o.rate)} off${o.onBill ? ' the bill' : o.minQty ? ` from ${o.minQty} units` : ''}${upTo}${from}`;
    case 'amount': return `${rs(o.amountMinor)} off ${o.onBill ? 'the bill' : `each${o.minQty ? ` from ${o.minQty} units` : ''}`}${upTo}${from}`;
  }
}
