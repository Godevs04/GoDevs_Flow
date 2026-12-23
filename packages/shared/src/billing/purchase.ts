/** A line bought in packs, such as cases of 24. Quantity and rate are then in packs. */
export interface BoughtLine { packUnitId?: string | null; packPriceMinor?: number | null; unitPriceMinor: number }

/** Quantity and rate of what is left of a saved line: in its pack, if that pack is still used and the rest makes whole packs. */
export function inPacks<P extends { id: string; sizeMilli: number; forPurchase?: boolean }>(packs: readonly P[] | null | undefined, l: BoughtLine, unitsMilli: number): { pack: P | null; qtyMilli: number; unitPriceMinor: number } {
  const pack = l.packUnitId && l.packPriceMinor != null ? packs?.find((x) => x.id === l.packUnitId && x.forPurchase) : undefined;
  if (!pack || unitsMilli % pack.sizeMilli !== 0) return { pack: null, qtyMilli: unitsMilli, unitPriceMinor: l.unitPriceMinor };
  return { pack, qtyMilli: (unitsMilli / pack.sizeMilli) * 1000, unitPriceMinor: l.packPriceMinor! };
}

/** The rate follows the pack, so a case is not taken at the price of one packet. */
export const rateIn = (rateMinor: number, from: { sizeMilli: number } | null | undefined, to: { sizeMilli: number } | null | undefined) => Math.round((rateMinor * (to?.sizeMilli ?? 1000)) / (from?.sizeMilli ?? 1000));

/** Written in the bill number field when there is none. */
const NO_NUMBER = new Set(['NA', 'NIL', 'NONE', 'NOBILL', 'NOBILLNO', '0']);

/**
 * A supplier's bill number without the ways people type it differently: case, spaces, punctuation and leading zeros.
 * Digits that a mark kept apart stay apart, so 12/627 is not 126/27. Null when there is no number to go by.
 */
export function billKey(no: string | null | undefined): string | null {
  const k = (no ?? '').normalize('NFKC').toUpperCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/(?<![0-9])-|-(?![0-9])/g, '').replace(/(^|[^0-9])0+(?=[0-9])/g, '$1');
  return !k || NO_NUMBER.has(k) ? null : k;
}

/** The financial year, from April, that a bill belongs to in India: suppliers may start their numbers again each year. */
export function billYear(date: Date): number {
  const d = new Date(date.getTime() + 330 * 60_000);
  return d.getUTCMonth() < 3 ? d.getUTCFullYear() - 1 : d.getUTCFullYear();
}
