import { Select, qty, type Pack, type ProductLite } from '../../ui';
import { cn } from '../../lib/cn';
import { money } from '../../lib/format';

/** Units with a serial number are sold one by one, each with its own number. */
export const packsFor = (p: ProductLite | null, use: 'forSale' | 'forPurchase') => (use === 'forSale' && p?.tracking === 'serial' ? [] : p?.packs ?? []).filter((x) => x[use]);

/** Single units or one of the item's packs. Shows nothing for an item without packs. */
export function PackSelect({ product, value, use, onChange, className }: { product: ProductLite | null; value: Pack | null | undefined; use: 'forSale' | 'forPurchase'; onChange: (p: Pack | null) => void; className?: string }) {
  const packs = packsFor(product, use);
  if (!packs.length || !product) return null;
  return (
    <Select aria-label={`Unit for ${product.name}`} value={value?.id ?? ''} onChange={(e) => onChange(packs.find((x) => x.id === e.target.value) ?? null)} className={cn('h-8 text-[12.5px]', className)}>
      <option value="">{product.unit}</option>
      {packs.map((x) => <option key={x.id} value={x.id}>{x.name} of {qty(x.sizeMilli)}</option>)}
    </Select>
  );
}

/** How a saved line was bought or sold, when it was in packs. */
export interface PackedLine { packName?: string | null; packSizeMilli?: number | null; packQtyMilli?: number | null; packPriceMinor?: number | null; packUnitId?: string | null }

export function LineQty({ l }: { l: PackedLine & { qtyMilli: number; unit?: string | null } }) {
  if (!l.packName || l.packQtyMilli == null) return <>{qty(l.qtyMilli, l.unit ?? undefined)}</>;
  return <>{qty(l.packQtyMilli, l.packName)}<span className="block text-2xs text-ink-3">{qty(l.qtyMilli, l.unit ?? undefined)}</span></>;
}
export const lineRate = (l: PackedLine & { unitPriceMinor: number }) => money(l.packPriceMinor ?? l.unitPriceMinor);
