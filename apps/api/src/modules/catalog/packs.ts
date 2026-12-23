/** Packs an item is bought or sold in. Every document keeps its quantity in the item's own unit and notes the pack beside it. */
import { divRound } from '@godevsflow/shared/money';
import { wholeQtyError } from '@godevsflow/shared/billing';
import { db } from '../../db/client';
import { AppError } from '../../lib/errors';

/** The pack as a document line stores it. */
export interface LinePack { packUnitId: string | null; packName: string; packSizeMilli: number; packQtyMilli: number; packPriceMinor: number }
export type PackRow = NonNullable<Awaited<ReturnType<ReturnType<typeof db>['productUnit']['findFirst']>>>;

const bad = (message: string, index: number, field = 'unitId') => new AppError('VALIDATION_FAILED', message, { fields: { [`lines.${index}.${field}`]: message } });

export async function loadPacks(lines: { unitId?: string; pack?: { packUnitId: string | null } }[]) {
  const ids = [...new Set(lines.map((l) => l.unitId ?? l.pack?.packUnitId).filter((x): x is string => Boolean(x)))];
  return new Map(ids.length ? (await db().productUnit.findMany({ where: { id: { in: ids } } })).map((u) => [u.id, u]) : []);
}

/** The pack a line names, if it belongs to the item and is for this use. */
export function packOf(packs: Map<string, PackRow>, l: { unitId?: string; productId: string }, use: 'forSale' | 'forPurchase', index: number, name: string): PackRow | null {
  if (!l.unitId) return null;
  const u = packs.get(l.unitId);
  if (!u || u.productId !== l.productId || u.archivedAt || !u[use]) throw bad(`That pack of ${name} is not ${use === 'forSale' ? 'sold' : 'bought'} any more. Choose the unit again.`, index);
  return u;
}

/** Packs → the item's own unit. Only whole packs, and only packs that make a whole number of counted goods. */
export function unitsIn(p: { name: string; unit?: string | null; kind?: string | null }, pack: { name: string; sizeMilli: number }, packQtyMilli: number, index: number): number {
  if (packQtyMilli % 1000 !== 0) throw bad(`${p.name} is counted in whole ${pack.name}; enter a whole number`, index, 'qtyMilli');
  const qty = (packQtyMilli / 1000) * pack.sizeMilli;
  if (!Number.isSafeInteger(qty) || qty > 2_000_000_000) throw bad(`The quantity of ${p.name} is too large`, index, 'qtyMilli');
  const whole = wholeQtyError(p, qty);
  if (whole) throw bad(whole, index, 'qtyMilli');
  return qty;
}

/** Price of one unit of the item, for display; the line's value is always packs × pack price. */
export const perUnit = (packPriceMinor: number, sizeMilli: number) => Number(divRound(BigInt(packPriceMinor) * 1000n, BigInt(sizeMilli)));
/** A price for one unit, for a whole pack. */
export const perPack = (unitPriceMinor: number, sizeMilli: number) => Number(divRound(BigInt(unitPriceMinor) * BigInt(sizeMilli), 1000n));

/** A stored line's pack columns, or null. */
export const linePack = (l: { packUnitId?: string | null; packName?: string | null; packSizeMilli?: number | null; packQtyMilli?: number | null; packPriceMinor?: number | null }): LinePack | null =>
  l.packName != null && l.packSizeMilli != null && l.packQtyMilli != null && l.packPriceMinor != null
    ? { packUnitId: l.packUnitId ?? null, packName: l.packName, packSizeMilli: l.packSizeMilli, packQtyMilli: l.packQtyMilli, packPriceMinor: l.packPriceMinor } : null;

type Buyable = { name: string; unit?: string | null; kind?: string | null };
/** A purchase line in the item's own unit, with the pack it was bought in. */
export function boughtIn(packs: Map<string, PackRow>, p: Buyable, l: { unitId?: string; productId: string; qtyMilli: number; freeQtyMilli?: number; unitPriceMinor: number }, i: number) {
  const u = packOf(packs, l, 'forPurchase', i, p.name);
  if (!u) return { qtyMilli: l.qtyMilli, freeQtyMilli: l.freeQtyMilli ?? 0, unitPriceMinor: l.unitPriceMinor, pack: null };
  return {
    qtyMilli: unitsIn(p, u, l.qtyMilli, i), freeQtyMilli: l.freeQtyMilli ? unitsIn(p, u, l.freeQtyMilli, i) : 0, unitPriceMinor: perUnit(l.unitPriceMinor, u.sizeMilli),
    pack: { packUnitId: u.id, packName: u.name, packSizeMilli: u.sizeMilli, packQtyMilli: l.qtyMilli, packPriceMinor: l.unitPriceMinor } satisfies LinePack,
  };
}
