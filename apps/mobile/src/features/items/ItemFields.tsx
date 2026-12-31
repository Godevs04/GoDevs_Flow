import type { CustomFieldDef } from '@godevsflow/shared/customization';
import { BY_PRICE, byPriceNotices, followsPrice, GST_BY_PRICE_LABEL, gstChoice, slabsWith } from '@godevsflow/shared/billing';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useApi } from '@/api/hooks';
import { percent, toMinor } from '@/lib/format';
import { useSession } from '@/session/store';
import { Button, Notice, Panel, Txt } from '@/ui/base';
import { FilterChips, SelectField, TextInput } from '@/ui/inputs';
import { Toggle } from '@/ui/Toggle';
import { color, space } from '@/ui/theme';
import { BarcodeField, type Suggestion } from './BarcodeField';
import { CategoryField } from './CategoryField';
import { CustomFields } from './CustomFields';
import { DetailFields } from './details';
import { gstOf, KINDS, type ItemForm } from './form';

type Props = { f: ItemForm; set: (p: Partial<ItemForm>) => void; errors: Record<string, string>; defs: CustomFieldDef[]; productId?: string; prices: boolean; cost: boolean; has?: 'sizes' | 'style' };
const Group = ({ title, children }: { title: string; children: ReactNode }) => <Panel title={title}><View style={s.group}>{children}</View></Panel>;

/** The same details as on the website, the everyday ones first. */
export function ItemFields({ f, set, errors, defs, productId, prices, cost, has }: Props) {
  const modules = useSession((x) => x.session?.activeModules ?? []);
  const noGst = useSession((x) => { const all = x.session?.branches ?? []; return all.length > 0 && all.every((b) => b.chargesGst === false); });
  const brands = useApi<{ items: string[] }>('/products/brands').data?.items ?? [];
  const service = f.kind === 'service';
  const goods = !service && f.kind !== 'menu_item';
  const late = ['wholesalePriceMinor', 'sku', 'description', 'reorderQtyMilli', 'pluCode', 'warrantyMonths'].some((k) => errors[k]);
  const [more, setMore] = useState(false);
  const rupees = (key: keyof ItemForm, field: string, label: string, hint?: string) => <TextInput label={label} hint={hint} prefix="₹" keyboardType="decimal-pad" value={f[key] as string} onChangeText={(v) => set({ [key]: v })} error={errors[field]} />;
  const typed = f.brand.trim().toLowerCase();
  const like = typed ? brands.filter((b) => b.toLowerCase().startsWith(typed) && b.toLowerCase() !== typed).slice(0, 4) : [];
  const suggest = (x: Suggestion) => set({
    ...(!f.name.trim() && x.name ? { name: x.name } : {}), ...(!f.brand.trim() && x.brand ? { brand: x.brand } : {}), ...(!f.description.trim() && x.description ? { description: x.description } : {}),
    ...(!f.hsn.trim() && x.hsn ? { hsn: x.hsn } : {}), ...(x.unit && f.unit === 'pcs' ? { unit: x.unit } : {}), ...(!f.mrp.trim() && x.mrpMinor ? { mrp: String(x.mrpMinor / 100) } : {}),
  });
  return (
    <>
      <Group title="The item">
        <BarcodeField value={f.barcode} productId={productId} onChange={(barcode) => set({ barcode })} onSuggestion={suggest} error={errors.barcode} hint={productId || service ? undefined : 'Left empty, one is made for you'} />
        <TextInput label="Name" value={f.name} onChangeText={(name) => set({ name })} maxLength={160} error={errors.name} autoCapitalize="sentences" />
        <CategoryField value={f.categoryId} onChange={(categoryId) => set({ categoryId })} error={errors.categoryId} />
        <TextInput label="Brand (optional)" value={f.brand} onChangeText={(brand) => set({ brand })} maxLength={80} error={errors.brand} autoCapitalize="words" />
        {like.length ? <FilterChips label="Brands you already use" value="" onChange={(brand: string) => set({ brand })} options={like.map((b) => ({ value: b, label: b }))} /> : null}
      </Group>
      <Group title="Price and tax">
        {prices ? (
          <>
            {rupees('salePrice', 'salePriceMinor', 'Selling price')}
            <Toggle label="Price includes GST" value={f.priceIncludesTax} onChange={(priceIncludesTax) => set({ priceIncludesTax })} />
            {f.mrpExempt && goods ? null : rupees('mrp', 'mrpMinor', 'MRP (optional)', 'Bills above this are refused')}
            {cost ? rupees('cost', 'purchasePriceMinor', 'Purchase price (optional)', 'Before GST. Used until real purchase cost is known') : null}
          </>
        ) : <Txt v="small" c={color.ink3}>Your role cannot change prices.</Txt>}
        <SelectField label="GST rate" hint={noGst ? 'Kept for later: a business without a GSTIN charges no GST' : followsPrice(f) ? 'By the price of one pair or piece before GST, after any discount' : undefined} value={gstChoice(f)} onChange={(v) => set(gstOf(v, f.details))} options={[...slabsWith(followsPrice(f) ? null : f.taxRate).map((r) => ({ value: String(r), label: percent(r) })), { value: BY_PRICE, label: `${GST_BY_PRICE_LABEL} (shoes, clothes)` }]} />
        <TextInput label={service ? 'SAC (optional)' : 'HSN (optional)'} value={f.hsn} onChangeText={(hsn) => set({ hsn })} keyboardType="number-pad" maxLength={8} error={errors.hsn} />
        {byPriceNotices({ ...f, salePriceMinor: prices ? toMinor(f.salePrice) : null }, { chargesGst: !noGst }).map((text) => <Notice key={text} tone="warning">{text}</Notice>)}
      </Group>
      <Group title={service ? 'Unit' : 'Stock'}>
        <TextInput label="Unit" hint="pcs, kg, ltr, plate" value={f.unit} onChangeText={(unit) => set({ unit })} autoCapitalize="none" maxLength={12} error={errors.unit} />
        {service ? null : (
          <>
            <SelectField label="Track by" value={f.tracking} onChange={(v) => set({ tracking: v as ItemForm['tracking'] })} error={errors.tracking} options={[{ value: 'none', label: 'Quantity only' }, { value: 'batch', label: 'Batch and expiry' }, { value: 'serial', label: 'Serial or IMEI number', sub: 'Each unit has its own number' }]} />
            {f.tracking === 'none' ? <Toggle label="Keep a stock count" value={f.trackInventory} onChange={(trackInventory) => set({ trackInventory })} /> : null}
            {f.tracking !== 'none' || f.trackInventory ? <TextInput label="Reorder level (optional)" hint="You are told when stock falls to this" value={f.reorderLevel} onChangeText={(reorderLevel) => set({ reorderLevel })} keyboardType="decimal-pad" error={errors.reorderLevelMilli} /> : null}
          </>
        )}
      </Group>
      {goods ? <DetailFields value={f.details} onChange={(details) => set({ details })} errors={errors} has={has} /> : null}
      {defs.length ? <Group title="Your own details"><CustomFields defs={defs} value={f.custom} onChange={(custom) => set({ custom })} errors={errors} /></Group> : null}
      {more || late ? (
        <Group title="More details">
          <SelectField label="Type" value={f.kind} options={KINDS} onChange={(kind) => set({ kind })} error={errors.kind} />
          <TextInput label="SKU (optional)" hint={productId ? undefined : 'Left empty, one is made for you'} value={f.sku} onChangeText={(sku) => set({ sku })} autoCapitalize="characters" autoCorrect={false} maxLength={40} error={errors.sku} />
          <TextInput label="Description (optional)" value={f.description} onChangeText={(description) => set({ description })} maxLength={1000} multiline error={errors.description} />
          {prices ? rupees('wholesale', 'wholesalePriceMinor', 'Wholesale price (optional)') : null}
          {prices && goods ? <Toggle label="MRP does not apply" hint="Only for goods the law needs no MRP on, such as loose produce. Every change is recorded." value={f.mrpExempt} onChange={(mrpExempt) => set({ mrpExempt })} /> : null}
          {service ? null : (
            <>
              <TextInput label="Usual reorder quantity (optional)" value={f.reorderQty} onChangeText={(reorderQty) => set({ reorderQty })} keyboardType="decimal-pad" error={errors.reorderQtyMilli} />
              {f.tracking === 'serial' ? null : <Toggle label="Sold by weight from a label scale" value={f.isWeighed} onChange={(isWeighed) => set({ isWeighed })} />}
              {f.isWeighed && f.tracking !== 'serial' ? <TextInput label="PLU code" hint="The 6 digits the scale prints" value={f.pluCode} onChangeText={(pluCode) => set({ pluCode })} keyboardType="number-pad" maxLength={6} error={errors.pluCode} /> : null}
              <TextInput label="Warranty in months (optional)" value={f.warrantyMonths} onChangeText={(warrantyMonths) => set({ warrantyMonths })} keyboardType="number-pad" maxLength={3} error={errors.warrantyMonths} />
            </>
          )}
          {f.kind === 'menu_item' ? (
            <>
              <TextInput label="Kitchen station (optional)" hint="Tandoor, Bar" value={f.station} onChangeText={(station) => set({ station })} maxLength={40} />
              <SelectField label="Food type (optional)" value={f.foodType} onChange={(foodType) => set({ foodType })} options={[{ value: '', label: 'Not given' }, { value: 'veg', label: 'Veg' }, { value: 'non_veg', label: 'Non-veg' }, { value: 'egg', label: 'Egg' }]} />
            </>
          ) : null}
          {modules.includes('pharmacy') && !service ? (
            <>
              <TextInput label="Generic name (optional)" value={f.generic} onChangeText={(generic) => set({ generic })} maxLength={120} />
              <SelectField label="Schedule (optional)" hint="H, H1 and X need a prescription" value={f.schedule} onChange={(schedule) => set({ schedule })} options={[{ value: '', label: 'Not given' }, ...['OTC', 'G', 'H', 'H1', 'X'].map((x) => ({ value: x, label: x }))]} />
            </>
          ) : null}
          <Toggle label="Cannot be returned" hint="Returns are refused, and bills say so" value={f.nonReturnable} onChange={(nonReturnable) => set({ nonReturnable })} />
        </Group>
      ) : <Button kind="secondary" label="More details" hint="Type, SKU, wholesale price, warranty and more" onPress={() => setMore(true)} />}
    </>
  );
}
const s = StyleSheet.create({ group: { padding: space.lg, gap: space.lg } });
