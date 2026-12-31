import { divRound, RATE_SCALE } from '../money';
import { itemRateAt } from './gst';

export interface MrpItem {
  name: string;
  kind?: string | null;
  mrpMinor?: number | null;
  mrpExempt?: boolean | null;
  taxRate?: number | null;
  cessRate?: number | null;
  priceIncludesTax?: boolean | null;
  details?: unknown;
}

/** What the customer pays for a price, GST and cess included. */
export function priceWithTax(p: Pick<MrpItem, 'taxRate' | 'cessRate' | 'priceIncludesTax' | 'details'>, priceMinor: number): number {
  if (p.priceIncludesTax ?? true) return priceMinor;
  return Number(divRound(BigInt(priceMinor) * (RATE_SCALE + BigInt(itemRateAt(p, priceMinor) + (p.cessRate ?? 0))), RATE_SCALE));
}

/** The MRP limits the price of packed goods. Services, dishes, and items marked as not sold under an MRP are free of it. */
export const mrpApplies = (p: Pick<MrpItem, 'kind' | 'mrpExempt'>) => !p.mrpExempt && p.kind !== 'service' && p.kind !== 'menu_item';

const rupees = (minor: number) => `₹${(minor / 100).toFixed(2)}`;

/** Why a price may not be charged, or null. `mrpMinor` replaces the item's own MRP for a batch or a pack that carries another one. */
export function mrpError(p: MrpItem, priceMinor: number, mrpMinor: number | null | undefined = p.mrpMinor): string | null {
  if (!mrpMinor || !mrpApplies(p)) return null;
  const charged = priceWithTax(p, priceMinor);
  if (charged <= mrpMinor) return null;
  return `${p.name} cannot be sold at ${rupees(charged)}${p.priceIncludesTax === false ? ' with GST' : ''}. Its MRP is ${rupees(mrpMinor)}.`;
}
