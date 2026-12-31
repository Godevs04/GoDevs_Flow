import { BY_PRICE, followsPrice, slabsWith } from '@godevsflow/shared/billing';
import { percent } from '@/lib/format';
import { Notice } from '@/ui/base';
import { SelectField } from '@/ui/inputs';
import type { Item } from './draft';

/** The GST on a supplier's bill: the item's rate until another is chosen, and none from a supplier without a GSTIN. */
export function GstField({ item, chosen, rate, noGst, onChange, error }: { item: Item; chosen: number | null; /** What counts at the price typed so far. */ rate: number; noGst: boolean; onChange: (rate: number | null) => void; error?: string }) {
  if (noGst) return error ? <Notice tone="danger">{error}</Notice> : <Notice>No GST: this supplier has no GSTIN on record. If the bill shows GST, add the GSTIN to the supplier first.</Notice>;
  const byPrice = followsPrice(item);
  return (
    <SelectField label="GST rate" value={byPrice && chosen === null ? BY_PRICE : String(chosen ?? rate)} onChange={(v) => onChange(v === BY_PRICE ? null : Number(v))} error={error}
      options={[...(byPrice ? [{ value: BY_PRICE, label: chosen === null ? `${percent(rate)}, by price` : 'By price' }] : []), ...slabsWith(chosen ?? (byPrice ? null : item.taxRate)).map((r) => ({ value: String(r), label: percent(r) }))]} />
  );
}
