/** The MRP limit on prices kept with an item. Bills and quotations are checked in sales/pricing.service.ts. */
import { mrpApplies, mrpError, type MrpItem } from '@godevsflow/shared/billing';
import { db } from '../../db/client';
import { AppError } from '../../lib/errors';
import { perPack } from './packs';

type PricedItem = MrpItem & { salePriceMinor?: number | null; wholesalePriceMinor?: number | null; offerPriceMinor?: number | null };
const PRICES = [['salePriceMinor', 'salePriceMinor', ''], ['wholesalePriceMinor', 'wholesalePriceMinor', 'wholesale '], ['offerPriceMinor', 'offer', 'offer ']] as const;

/** The first of an item's own prices that is above its MRP. */
export function itemMrpProblem(p: PricedItem) {
  for (const [k, field, label] of PRICES) {
    if (p[k] == null) continue;
    const e = mrpError(p, p[k]);
    if (e) return { field, message: `${e} Lower the ${label}price, or correct the MRP.` };
  }
  return null;
}

export function assertItemMrp(p: PricedItem, field?: string) {
  const e = itemMrpProblem(p);
  if (e) throw new AppError('VALIDATION_FAILED', e.message, { fields: { [field ?? e.field]: 'Above MRP' }, mrp: true });
}

export interface PackPrice { name: string; sizeMilli: number; salePriceMinor?: number | null; mrpMinor?: number | null }
export function packMrpProblem(p: MrpItem & { salePriceMinor: number }, u: PackPrice): string | null {
  if (!mrpApplies(p)) return null;
  return mrpError({ ...p, name: `${p.name} (${u.name})` }, u.salePriceMinor ?? perPack(p.salePriceMinor, u.sizeMilli), u.mrpMinor || (p.mrpMinor ? perPack(p.mrpMinor, u.sizeMilli) : null));
}

/** For a price taken down before the bill is made (a part on a job, a minibar item), so the bill is not refused later. */
export function assertPriceMrp(p: MrpItem, priceMinor: number, field = 'unitPriceMinor') {
  const e = mrpError(p, priceMinor);
  if (e) throw new AppError('VALIDATION_FAILED', `${e} Lower the price, or correct the item.`, { fields: { [field]: 'Above MRP' }, mrp: true });
}

/** Active items that cannot be billed at their own price: above the item's MRP, or above the MRP on a batch still in stock. */
export async function itemsAboveMrp(): Promise<string[]> {
  const items = await db().product.findMany({
    where: { status: 'active', mrpExempt: false, kind: { notIn: ['service', 'menu_item'] }, OR: [{ mrpMinor: { gt: 0 } }, { tracking: 'batch' }] },
    select: { id: true, name: true, kind: true, mrpMinor: true, mrpExempt: true, taxRate: true, cessRate: true, priceIncludesTax: true, salePriceMinor: true, wholesalePriceMinor: true, offerPriceMinor: true, tracking: true, packs: { where: { archivedAt: null, forSale: true } } },
  });
  const lots = items.some((i) => i.tracking === 'batch') ? await db().batch.findMany({ where: { mrpMinor: { gt: 0 }, balances: { some: { qtyMilli: { gt: 0 } } } }, select: { productId: true, mrpMinor: true } }) : [];
  const lowest = new Map<string, number>();
  for (const l of lots) lowest.set(l.productId, Math.min(l.mrpMinor!, lowest.get(l.productId) ?? Infinity));
  return items.filter((p) => itemMrpProblem(p) || (lowest.has(p.id) && mrpError(p, p.salePriceMinor, lowest.get(p.id))) || p.packs.some((u) => packMrpProblem(p, u))).map((p) => p.id);
}
