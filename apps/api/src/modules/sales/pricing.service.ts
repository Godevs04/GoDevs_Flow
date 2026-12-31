/**
 * Prices the lines of a bill or quotation: list, wholesale, offer and pack prices, the MRP limit, and the offers running now.
 * The total a screen shows and the bill that is saved both come from here, so they cannot differ.
 */
import { applyOffers, effectivePrice, mrpApplies, mrpError, needsWholeQty, rateAt, type AppliedOffer, type CalcLineInput, type OfferLine } from '@godevsflow/shared/billing';
import { db } from '../../db/client';
import type { Ctx } from '../../lib/context';
import { AppError } from '../../lib/errors';
import { chargesGst, saleTax } from '../../lib/gst';
import { dealerDiscount, hasAdvanced, less, listsFor, type PartyTerms, type RunningList } from '../crm/dealer-terms';
import { loadPacks, packOf, perPack, perUnit, unitsIn, type LinePack } from '../catalog/packs';
import type { ProductRow } from '../catalog/product-view';
import { allocateBatches } from '../inventory/stock.service';

type Priced = {
  salePriceMinor?: number | null; wholesalePriceMinor?: number | null;
  offer?: { priceMinor?: number | null; from?: Date | null; to?: Date | null } | null;
  offerPriceMinor?: number | null; offerFrom?: Date | null; offerTo?: Date | null;
};
const offerOf = (p: Priced) => (p.offer !== undefined ? p.offer : p.offerPriceMinor != null ? { priceMinor: p.offerPriceMinor, from: p.offerFrom ?? null, to: p.offerTo ?? null } : null);

/** Effective selling price: active offer > wholesale tier > list price. Accepts a product row or its API view. */
export function priceFor(p: Priced, tier?: string | null, at = new Date()) {
  return effectivePrice({ salePriceMinor: p.salePriceMinor, wholesalePriceMinor: p.wholesalePriceMinor, offer: offerOf(p) }, tier, at);
}

export interface PriceLineInput {
  productId: string;
  /** In packs when `unitId` is given. */
  qtyMilli: number;
  unitId?: string;
  /** A pack as it was on an earlier document (a quotation), used as it stands. */
  pack?: Omit<LinePack, 'packQtyMilli' | 'packPriceMinor'>;
  /** Price of one unit, or of one pack. */
  unitPriceMinor?: number;
  discountRate?: number;
  discountMinor?: number;
  batchId?: string;
  taxRate?: number;
  /** Where a trusted price came from (an order's line). */
  priceListId?: string | null;
}
export interface PricedLine {
  p: ProductRow | undefined;
  /** In the item's own unit, for stock. */
  qtyMilli: number;
  unitPriceMinor: number;
  listPriceMinor: number;
  /** The price list the price is from, when it was left as it is. */
  priceListId: string | null;
  pack: LinePack | null;
  offerDiscountMinor: number;
  calc: CalcLineInput;
}

const runningOffer = (p: Priced, now: Date) => { const o = offerOf(p); return o?.priceMinor != null && (!o.from || o.from <= now) && (!o.to || o.to >= now); };

type Customer = PartyTerms & { priceTier?: string | null };
interface Agreed { priceMinor: number; listId: string | null }
const parentsOf = async () => new Map((await db().category.findMany({ select: { id: true, parentId: true } })).map((c) => [c.id, c.parentId]));
/** A category and those above it, the closest first. */
const above = (parents: Map<string, string | null>, id: string | null) => { const out: string[] = []; for (let c = id; c && !out.includes(c); c = parents.get(c) ?? null) out.push(c); return out; };

/**
 * The prices agreed with a customer, by line. A price on an item counts that item's units; a price on a design counts the units
 * of all its sizes and colours together, so a carton of mixed sizes reaches the carton price; a category discount counts the
 * units of the category. Which list and which price comes first is in crm/dealer-terms.ts.
 */
async function agreedPrices(ctx: Ctx, customer: Customer | null, lines: { p: ProductRow | undefined; qtyMilli: number }[], now: Date): Promise<Map<number, Agreed>> {
  const out = new Map<number, Agreed>();
  const [lists, rate] = await Promise.all([listsFor(ctx, customer, now), dealerDiscount(ctx, customer)]);
  if (!lists.length && !rate) return out;
  const designOf = (p: ProductRow) => p.variantGroupId ?? p.id;
  const ids = [...new Set(lines.flatMap(({ p }) => (p ? [p.id, designOf(p)] : [])))];
  const steps = lists.length ? await db().priceListItem.findMany({ where: { priceListId: { in: lists.map((l) => l.id) }, productId: { in: ids }, ...(hasAdvanced(ctx) ? {} : { minQtyMilli: 0 }) }, orderBy: { minQtyMilli: 'desc' } }) : [];
  const parents = lists.some((l) => l.rules.some((r) => r.categoryId)) ? await parentsOf() : new Map<string, string | null>();
  const total = (match: (p: ProductRow) => boolean) => lines.reduce((a, l) => a + (l.p && match(l.p) ? l.qtyMilli : 0), 0);
  // Offers are for the counter: a discount for a dealer is taken from the price without them.
  const usual = (p: ProductRow) => priceFor({ salePriceMinor: p.salePriceMinor, wholesalePriceMinor: p.wholesalePriceMinor }, customer?.priceTier, now);

  const inList = (l: RunningList, p: ProductRow): number | undefined => {
    const mine = steps.filter((s) => s.priceListId === l.id);
    const step = mine.find((s) => s.productId === p.id && s.minQtyMilli <= total((x) => x.id === p.id))
      ?? mine.find((s) => s.productId === designOf(p) && s.minQtyMilli <= total((x) => designOf(x) === designOf(p)));
    if (step) return step.priceMinor;
    for (const c of [...above(parents, p.categoryId), null]) {
      const fits = l.rules.filter((r) => r.categoryId === c && r.minQtyMilli <= total((x) => c === null || above(parents, x.categoryId).includes(c)));
      const rule = fits.sort((x, y) => y.minQtyMilli - x.minQtyMilli)[0];
      if (rule) return less(usual(p), rule.discountRate);
    }
    return undefined;
  };
  lines.forEach(({ p }, i) => {
    if (!p) return;
    for (const l of lists) {
      const priceMinor = inList(l, p);
      if (priceMinor !== undefined) { out.set(i, { priceMinor, listId: l.id }); return; }
    }
    if (rate) out.set(i, { priceMinor: less(usual(p), rate), listId: null });
  });
  return out;
}

const overMrp = (message: string, i: number) => new AppError('VALIDATION_FAILED', `${message} Lower the price, or correct the item.`, { fields: { [`lines.${i}.unitPriceMinor`]: 'Above MRP' }, mrp: true });

/** Checks a line against the MRP of the batches it is taken from (or the item's, where a batch has none). A pack may cost what its units may cost together. */
export function assertBatchMrp(p: ProductRow, calc: CalcLineInput, batches: { mrpMinor?: number | null; batchNo: string }[], i: number, packSizeMilli?: number) {
  for (const b of batches) {
    // The pack's own MRP, or the item's, was checked with the pack.
    if (packSizeMilli && !b.mrpMinor) continue;
    const unit = b.mrpMinor || p.mrpMinor;
    const e = mrpError({ ...p, details: null, taxRate: rateAt(calc, calc.unitPriceMinor, packSizeMilli ?? 1000), cessRate: calc.cessRate, name: `${p.name} (batch ${b.batchNo})` }, calc.unitPriceMinor, unit && packSizeMilli ? perPack(unit, packSizeMilli) : unit);
    if (e) throw overMrp(e, i);
  }
}

async function runningOffers(at: Date) {
  return db().promotion.findMany({
    where: { status: 'active', AND: [{ OR: [{ startsAt: null }, { startsAt: { lte: at } }] }, { OR: [{ endsAt: null }, { endsAt: { gt: at } }] }] },
    include: { items: true }, orderBy: { id: 'asc' },
  });
}

export async function priceLines(ctx: Ctx, input: {
  branchId: string; lines: PriceLineInput[]; customer: Customer | null; billDiscountMinor?: number;
}, o: {
  /** Refuse a price the person may not set. Off for totals that other modules only display. */
  checkPrices?: boolean;
  /** The caller set the prices, or the GST rates, itself. */
  trustedPrices?: boolean;
  trustedRates?: boolean;
  applyOffers?: boolean;
  /** Which batches' MRP counts: those at this stock location, or `later` when the caller checks the batches it takes. Otherwise the item's MRP. */
  batches?: { warehouseId: string } | 'later';
}): Promise<{ lines: PricedLine[]; offers: AppliedOffer[] }> {
  const now = new Date();
  const registered = await chargesGst(input.branchId);
  const tier = input.customer?.priceTier;
  const byId = new Map((await db().product.findMany({ where: { id: { in: [...new Set(input.lines.map((l) => l.productId))] } } })).map((p) => [p.id, p]));
  const packs = await loadPacks(input.lines);
  const mayPrice = o.trustedPrices || ctx.can('catalog.price.edit');
  const agreed = await agreedPrices(ctx, input.customer, input.lines.map((l) => {
    const size = (l.unitId ? packs.get(l.unitId)?.sizeMilli : undefined) ?? l.pack?.packSizeMilli;
    return { p: byId.get(l.productId), qtyMilli: size ? Math.round((l.qtyMilli * size) / 1000) : l.qtyMilli };
  }), now);
  const takes: OfferLine['takes'][] = [];

  const lines: PricedLine[] = [];
  for (const [i, l] of input.lines.entries()) {
    const p = byId.get(l.productId);
    if (o.checkPrices && p?.status !== 'active') throw new AppError('VALIDATION_FAILED', `Item on line ${i + 1} is not available`, { fields: { [`lines.${i}.productId`]: 'Item not found' } });
    const unit = p ? packOf(packs, l, 'forSale', i, p.name) : null;
    const pack = unit ? { packUnitId: unit.id, packName: unit.name, packSizeMilli: unit.sizeMilli } : l.pack ?? null;
    // An agreed price comes before the wholesale price. A running offer still wins when it is lower.
    const own = agreed.get(i)?.priceMinor;
    const usual = p ? priceFor(p, tier, now) : 0;
    const unitList = own === undefined ? usual : p && runningOffer(p, now) ? Math.min(own, usual) : own;
    const fromList = own !== undefined && unitList === own;
    const list = pack ? (fromList ? null : unit?.salePriceMinor) ?? perPack(unitList, pack.packSizeMilli) : unitList;
    const price = l.unitPriceMinor ?? list;
    if (o.checkPrices && price !== list && list !== 0 && !mayPrice) throw new AppError('FORBIDDEN', `You cannot change the price of ${p!.name}`, { permission: 'catalog.price.edit' });
    const qtyMilli = pack && p ? unitsIn(p, { name: pack.packName, sizeMilli: pack.packSizeMilli }, l.qtyMilli, i) : l.qtyMilli;
    const calc: CalcLineInput = { qtyMilli: l.qtyMilli, unitsMilli: qtyMilli, unitPriceMinor: price, discountRate: l.discountRate, discountMinor: l.discountMinor, ...saleTax(registered, p, (o.trustedPrices || o.trustedRates) ? l.taxRate : undefined), priceIncludesTax: p?.priceIncludesTax ?? true };
    // At this price, before a discount. The bill itself decides the rate after the discounts.
    const taxRate = rateAt(calc, price, pack?.packSizeMilli ?? 1000);
    const { cessRate } = calc;

    if (p && mrpApplies(p)) {
      const byBatch = p.tracking === 'batch' && p.trackInventory ? o.batches : undefined;
      if (pack) {
        const now = unit ?? packs.get(pack.packUnitId ?? '');
        const e = mrpError({ ...p, details: null, taxRate, cessRate, name: `${p.name} (${pack.packName})` }, price, (now?.sizeMilli === pack.packSizeMilli && now.mrpMinor) || (p.mrpMinor ? perPack(p.mrpMinor, pack.packSizeMilli) : null));
        if (e) throw overMrp(e, i);
      } else if (!byBatch) {
        const e = mrpError({ ...p, details: null, taxRate, cessRate }, price);
        if (e) throw overMrp(e, i);
      }
      if (byBatch && byBatch !== 'later') {
        const from = await allocateBatches(ctx, p.id, byBatch.warehouseId, qtyMilli, { batchId: l.batchId }).catch((e: unknown) => { if (e instanceof AppError) return null; throw e; });
        assertBatchMrp(p, calc, from ?? [{ batchNo: 'any', mrpMinor: pack ? null : p.mrpMinor }], i, pack?.packSizeMilli);
      }
    }
    const onItemOffer = !fromList && p ? runningOffer(p, now) && unitList === offerOf(p)!.priceMinor : false;
    takes.push(!p || pack || o.trustedPrices || price !== list || l.discountRate || l.discountMinor || onItemOffer ? 'none' : fromList || (tier === 'wholesale' && p.wholesalePriceMinor) ? 'wholesale' : 'any');
    lines.push({
      p, qtyMilli, calc, offerDiscountMinor: 0, listPriceMinor: pack ? perUnit(list, pack.packSizeMilli) : list,
      priceListId: o.trustedPrices ? l.priceListId ?? null : fromList && price === list ? agreed.get(i)!.listId : null,
      unitPriceMinor: pack ? perUnit(price, pack.packSizeMilli) : price, pack: pack && { ...pack, packQtyMilli: l.qtyMilli, packPriceMinor: price },
    });
  }

  let offers: AppliedOffer[] = [];
  if (o.applyOffers) {
    const running = await runningOffers(now);
    if (running.length) {
      const parents = running.some((x) => x.items.some((t) => t.categoryId)) ? await parentsOf() : new Map<string, string | null>();
      const r = applyOffers(lines.map((x, i): OfferLine => {
        const gross = Math.round((x.calc.unitPriceMinor * x.calc.qtyMilli) / 1000);
        return {
          productId: x.p?.id ?? '', variantGroupId: x.p?.variantGroupId, categoryIds: above(parents, x.p?.categoryId ?? null), qtyMilli: x.calc.qtyMilli, unitPriceMinor: x.calc.unitPriceMinor,
          taxRate: rateAt(x.calc, x.calc.unitPriceMinor, x.pack?.packSizeMilli ?? 1000), cessRate: x.calc.cessRate, priceIncludesTax: x.calc.priceIncludesTax, counted: Boolean(x.p && needsWholeQty(x.p)), takes: takes[i]!,
          manualDiscountMinor: Math.min(gross, Math.round((gross * (x.calc.discountRate ?? 0)) / 10_000) + (x.calc.discountMinor ?? 0)),
        };
      }), running, { branchId: input.branchId, customer: input.customer ? { tier: tier ?? 'retail' } : null, now, manualBillDiscount: Boolean(input.billDiscountMinor) });
      offers = r.applied;
      r.discounts.forEach((d, i) => {
        if (!d) return;
        lines[i]!.offerDiscountMinor = d;
        lines[i]!.calc.discountMinor = (lines[i]!.calc.discountMinor ?? 0) + d;
      });
    }
  }
  return { lines, offers };
}
