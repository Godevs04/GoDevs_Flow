import { customPayload, useCustomFieldDefs } from '../customize/api';
import { Attachments } from '../documents/Attachments';
import { CustomFieldsEditor, CustomFieldsPanel, CustomListCells, CustomListHeads, useListFields } from '../customize/CustomFields';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { AlertTriangle, Archive, Barcode, Boxes, Copy, Download, FileSpreadsheet, PackagePlus, Pencil, Plus, Tag } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { BY_PRICE, byPriceNotices, chooseGst, followsPrice, gstByPriceLabel, gstByPriceShort, gstChoice, slabsWith, gstRule } from '@godevsflow/shared/billing';
import { experienceFor, type ProductDetails, variantLabel } from '@godevsflow/shared/industry';
import { ApiError, tenantApi } from '../../../lib/api';
import { date, money } from '../../../lib/format';
import { useCan, useChargesGst, useTenant } from '../../../lib/session';
import {
  Badge, Button, Checkbox, Dialog, Drawer, EmptyState, ErrorState, Field, Input, Meta, MoneyInput, PageHeader, Pager, Panel, QtyInput, SearchInput, Select, Table,
  TableSkeleton, Tabs, Td, Th, Tr, pct, qty, toast, useDebounced, type ProductLite,
} from '../../../ui';
import { useWords } from '../../pages/trade';
import { useBatches, useTradeRules } from './common';
import { CopyDialog, DesignPanel, VariantDialog } from './DesignPanel';
import { cleanDetails, DetailFields, detailRows } from './DetailFields';
import { downloadFile } from '../sell/shared';
import { ImportDialog } from './ImportDialog';
import { ItemThumb, PhotoPanel, type Photo } from './ItemPhoto';
import { PacksPanel } from './PacksPanel';

export interface Category { id: string; name: string; productCount?: number; nonReturnable?: boolean }
export type Product = Omit<ProductLite, "wholesalePriceMinor" | "warrantyMonths" | "mrpMinor"> & { photos?: Photo[]; brand?: string; mrpMinor?: number | null; wholesalePriceMinor?: number | null; warrantyMonths?: number | null; reorderQtyMilli?: number; pluCode?: string | null; description?: string; variantGroupId?: string; custom?: Record<string, unknown>; nonReturnable?: boolean; imageUrl?: string | null; details?: ProductDetails | null; minAdvertisedMinor?: number | null; variantCount?: number };

const KIND_LABEL: Record<string, string> = {
  standard: 'Stock item', service: 'Service', menu_item: 'Menu item', ingredient: 'Ingredient', raw_material: 'Raw material', finished_good: 'Finished good', semi_finished: 'Semi-finished', medicine: 'Medicine',
};

function stockTone(p: Product) {
  if (p.kind === 'service' || p.trackInventory === false) return null;
  const s = p.stockMilli ?? 0;
  if (s <= 0) return 'danger' as const;
  if (p.reorderLevelMilli && s <= p.reorderLevelMilli) return 'warning' as const;
  return 'positive' as const;
}

export function ProductsPage() {
  const can = useCan();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('all');
  const [params] = useSearchParams();
  const [categoryId, setCategoryId] = useState(params.get('categoryId') ?? '');
  const [aboveMrp, setAboveMrp] = useState(false);
  const setup = experienceFor(useTenant((s) => s.session?.organization.industry));
  const sized = Boolean(setup?.newItem.variants?.length) && setup?.newItem.details !== 'food';
  const [designs, setDesigns] = useState(sized);
  const [available, setAvailable] = useState(false);
  const [size, setSize] = useState('');
  const [colour, setColour] = useState('');
  const [ds, dc] = [useDebounced(size.trim()), useDebounced(colour.trim())];
  // A size or a colour is looked for among the single items, not among the designs.
  const single = Boolean(ds || dc);
  const [pageNo, setPageNo] = useState(1);
  const [editing, setEditing] = useState<Product | 'new' | null>(null);
  const [importing, setImporting] = useState(params.get('import') === '1' && can('catalog.product.create'));
  const exporting = useMutation({ mutationFn: () => downloadFile('/products/export', {}, 'godevsflow-items.csv'), onError: toast.error });
  const w = useWords();
  const dq = useDebounced(q);
  const cats = useQuery({ queryKey: ['categories'], queryFn: () => tenantApi.get<{ items: Category[] }>('/categories') });
  const listFields = useListFields('product');
  const list = useQuery({
    queryKey: ['products', dq, kind, categoryId, aboveMrp, pageNo, designs && !single, available, ds, dc],
    queryFn: () => tenantApi.get<{ items: Product[]; total: number; limit: number }>('/products', { q: dq, kind: kind === 'all' ? undefined : kind, categoryId, aboveMrp: aboveMrp ? 'true' : undefined, designs: designs && !single ? 'true' : undefined, available: available ? 'true' : undefined, size: ds || undefined, colour: dc || undefined, page: pageNo, limit: 50 }),
    placeholderData: (p) => p,
  });
  const over = useQuery({ queryKey: ['products', 'above-mrp'], queryFn: () => tenantApi.get<{ total: number }>('/products', { aboveMrp: 'true', limit: 1 }) });
  const catName = new Map((cats.data?.items ?? []).map((c) => [c.id, c.name]));

  return (
    <>
      <PageHeader
        title={w.items}
        description="Everything you sell, stock, cook with or produce — with live stock across your warehouses."
        actions={<>
          <Button icon={<Tag className="size-4" />} onClick={() => navigate('/app/products/labels')}>Labels</Button>
          <Button icon={<Download className="size-4" />} loading={exporting.isPending} onClick={() => exporting.mutate()}>Download</Button>
          {can('catalog.product.create') && <Button icon={<FileSpreadsheet className="size-4" />} onClick={() => setImporting(true)}>Import</Button>}
          {can('catalog.product.create') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>New {w.item.toLowerCase()}</Button>}
        </>}
      />
      {(aboveMrp || !!over.data?.total) && (
        <div role="status" className="mb-4 flex flex-wrap items-center gap-3 rounded-panel border border-warning/30 bg-warning-soft px-4 py-3 text-[13.5px]">
          <AlertTriangle className="size-4 shrink-0 text-warning" />
          <p className="min-w-0 flex-1">{over.data?.total ? `${over.data.total} ${over.data.total === 1 ? 'item is' : 'items are'} priced above MRP and cannot be billed until the price or the MRP is corrected.` : 'No item is priced above MRP now.'}</p>
          <Button size="sm" onClick={() => (setAboveMrp(!aboveMrp), setPageNo(1))}>{aboveMrp ? 'Show all items' : 'Show them'}</Button>
        </div>
      )}
      <Panel flush>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <SearchInput value={q} onChange={(v) => (setQ(v), setPageNo(1))} placeholder="Name, SKU, barcode or generic" />
          <Tabs value={kind} onChange={(v) => (setKind(v), setPageNo(1))} items={[
            { value: 'all', label: 'All' },
            { value: 'standard,finished_good,medicine', label: 'Stock items' },
            { value: 'menu_item', label: 'Menu' },
            { value: 'service', label: 'Services' },
            { value: 'raw_material,ingredient,semi_finished', label: 'Materials' },
          ]} />
          <Select aria-label={w.category} value={categoryId} onChange={(e) => (setCategoryId(e.target.value), setPageNo(1))} className="w-44">
            <option value="">All {w.categories.toLowerCase()}</option>
            {cats.data?.items.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
          {sized && <Input aria-label="Size" className="w-20" placeholder="Size" value={size} onChange={(e) => (setSize(e.target.value), setPageNo(1))} />}
          {sized && <Input aria-label="Colour" className="w-28" placeholder="Colour" value={colour} onChange={(e) => (setColour(e.target.value), setPageNo(1))} />}
          {sized && <Checkbox checked={designs && !single} disabled={single} onChange={(e) => (setDesigns(e.target.checked), setPageNo(1))} label={`One line for each ${w.item.toLowerCase()}`} />}
          <Checkbox checked={available} onChange={(e) => (setAvailable(e.target.checked), setPageNo(1))} label="In stock only" />
          <span className="ml-auto text-[12.5px] text-ink-3 tabular">{list.data ? `${list.data.total.toLocaleString('en-IN')} items` : ''}</span>
        </div>
        {list.isLoading ? <TableSkeleton cols={6} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data?.items.length ? (
          <EmptyState icon={<Boxes className="size-6" />} title={q ? `Nothing matches “${q}”` : `No ${w.items.toLowerCase()} yet`} body="Add what you sell one by one, or import your list from a spreadsheet. Barcodes and SKUs are made for you if you leave them blank."
            action={can('catalog.product.create') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>Add the first {w.item.toLowerCase()}</Button>} />
        ) : (
          <Table>
            <thead><tr><Th>{w.item}</Th><Th>{w.category}</Th><Th>Type</Th><Th align="right">Price</Th><Th align="right">GST</Th><Th align="right">In stock</Th><CustomListHeads defs={listFields} /></tr></thead>
            <tbody>
              {list.data.items.map((p, i) => {
                const tone = stockTone(p);
                return (
                  <motion.tr key={p.id} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 15) * 0.015 }}
                    onClick={() => navigate(`/app/products/${p.id}`)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && navigate(`/app/products/${p.id}`)}
                    className="cursor-pointer transition-colors hover:bg-brand-soft/40 focus-visible:bg-brand-soft focus-visible:outline-none">
                    <Td className="max-md:min-w-[190px]">
                      <div className="flex items-center gap-2.5">
                        <ItemThumb url={p.imageUrl} />
                        <div className="min-w-0">
                          <p className="font-medium">{p.name}</p>
                          <p className="font-mono text-2xs text-ink-3">{p.sku}{p.variantCount ? <span className="font-sans"> · {p.variantCount} sizes and colours</span> : p.barcode ? ` · ${p.barcode}` : ''}</p>
                        </div>
                      </div>
                    </Td>
                    <Td className="text-ink-2">{(p.categoryId && catName.get(p.categoryId)) || '—'}</Td>
                    <Td><Badge tone={p.kind === 'service' ? 'info' : p.kind === 'menu_item' ? 'accent' : 'neutral'}>{KIND_LABEL[p.kind] ?? p.kind}</Badge>{p.tracking !== 'none' && <Badge tone="violet" className="ml-1">{p.tracking}</Badge>}</Td>
                    <Td align="right" className="font-medium">{money(p.salePriceMinor)}{p.offer && <span className="block text-2xs text-positive">offer {money(p.offer.priceMinor)}</span>}</Td>
                    <Td align="right" className="text-ink-2">{followsPrice(p) ? <span title={gstByPriceLabel()}>{gstByPriceShort()}</span> : pct(p.taxRate)}</Td>
                    <Td align="right">{tone ? <span className={tone === 'danger' ? 'font-semibold text-danger' : tone === 'warning' ? 'font-semibold text-warning' : ''}>{qty(p.stockMilli, p.unit)}</span> : <span className="text-ink-3">—</span>}</Td>
                    <CustomListCells defs={listFields} values={p.custom} />
                  </motion.tr>
                );
              })}
            </tbody>
          </Table>
        )}
        {list.data && <Pager page={pageNo} total={list.data.total} limit={list.data.limit} onPage={setPageNo} />}
      </Panel>
      {importing && <ImportDialog items={w.items.toLowerCase()} sized={sized} footwear={setup?.newItem.details === 'footwear'} onClose={() => setImporting(false)} />}
      <ProductDrawer product={editing} onClose={() => setEditing(null)} categories={cats.data?.items ?? []} />
    </>
  );
}

// ---------------------------------------------------------------- editor

type Draft = Omit<Partial<Product>, 'menu' | 'drug'> & { menu?: { station?: string; foodType?: string; modifiers?: { name: string; priceMinor: number }[] } | null; drug?: { genericName?: string; schedule?: string; manufacturer?: string } | null };

const blankDraft = (): Draft => ({ name: '', kind: 'standard', unit: 'pcs', taxRate: gstRule('usual').rate, priceIncludesTax: true, salePriceMinor: 0, purchasePriceMinor: 0, trackInventory: true, tracking: 'none', reorderLevelMilli: 0 });

export function ProductDrawer({ product, onClose, categories }: { product: Product | 'new' | null; onClose: () => void; categories: Category[] }) {
  const chargesGst = useChargesGst();
  const qc = useQueryClient();
  const industry = useTenant((s) => s.session?.organization.industry);
  const activeModules = useTenant((s) => s.session?.activeModules ?? []);
  const w = useWords();
  const starts = experienceFor(industry)?.newItem;
  const { sizeSystem } = useTradeRules();
  const [d, setD] = useState<Draft>(blankDraft);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const customDefs = useCustomFieldDefs('product');
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const key = product === 'new' ? 'new' : product?.id ?? null;
  if (key !== loadedFor) {
    setLoadedFor(key);
    setErrors({});
    setD(product && product !== 'new' ? { ...product } : { ...blankDraft(), ...(starts?.details === 'footwear' ? chooseGst(BY_PRICE, null) : {}), unit: starts?.unit ?? 'pcs', kind: industry === 'restaurant' ? 'menu_item' : 'standard', tracking: starts?.tracking ?? (industry === 'pharmacy' ? 'batch' : 'none') });
  }
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }));
  const save = useMutation({
    mutationFn: () => {
      const body = {
        name: d.name, sku: d.sku || undefined, barcode: d.barcode ?? undefined, kind: d.kind, categoryId: d.categoryId || null, brand: d.brand ?? undefined, description: d.description ?? undefined, unit: d.unit, hsn: d.hsn ?? undefined,
        taxRate: d.taxRate, priceIncludesTax: d.priceIncludesTax, salePriceMinor: d.salePriceMinor ?? 0, mrpMinor: d.mrpMinor ?? null, mrpExempt: d.mrpExempt ?? false, wholesalePriceMinor: d.wholesalePriceMinor ?? null,
        purchasePriceMinor: d.purchasePriceMinor, trackInventory: d.kind === 'service' ? false : d.trackInventory, tracking: d.tracking, reorderLevelMilli: d.reorderLevelMilli ?? 0,
        isWeighed: d.isWeighed ?? false, pluCode: d.isWeighed ? d.pluCode || null : null, warrantyMonths: d.warrantyMonths ?? null, nonReturnable: d.nonReturnable ?? false,
        menu: d.kind === 'menu_item' ? { station: d.menu?.station || undefined, foodType: d.menu?.foodType || undefined, modifiers: d.menu?.modifiers ?? [] } : null,
        drug: activeModules.includes('pharmacy') && d.drug?.genericName ? { genericName: d.drug.genericName, schedule: d.drug.schedule || undefined, manufacturer: d.drug.manufacturer || undefined } : null,
        minAdvertisedMinor: d.minAdvertisedMinor ?? null, details: cleanDetails(d.details), custom: customPayload(customDefs.data, d.custom),
      };
      return product === 'new' ? tenantApi.post<Product>('/products', body) : tenantApi.patch<Product>(`/products/${(product as Product).id}`, body);
    },
    onSuccess: async (p) => {
      void qc.invalidateQueries({ queryKey: ['products'] });
      // Before the form closes: opened again with the old details, saving would undo this change.
      await qc.invalidateQueries({ queryKey: ['product', p.id] });
      toast.success(product === 'new' ? `${p.name} added` : 'Item updated');
      onClose();
    },
    onError: (e) => (e instanceof ApiError && e.details?.fields ? setErrors(e.details.fields) : toast.error(e)),
  });
  const isService = d.kind === 'service';
  /** The server leaves the cost out for people who may not see it. Saving must not set it to nothing. */
  const costHidden = product !== 'new' && d.purchasePriceMinor === undefined;
  return (
    <Drawer open={product !== null} onClose={onClose} width={560} title={product === 'new' ? `New ${w.item.toLowerCase()}` : `Edit ${d.name}`} subtitle="Prices are in rupees; tax is worked out by the server on every bill."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Save item</Button></>}>
      <form className="grid grid-cols-2 gap-x-4 gap-y-3.5" onSubmit={(e) => (e.preventDefault(), save.mutate())}>
        <Field label="Name" error={errors.name} className="col-span-2">{(f) => <Input {...f} data-autofocus value={d.name ?? ''} onChange={(e) => set({ name: e.target.value })} />}</Field>
        <Field label="Type">{(f) => (
          <Select {...f} value={d.kind} onChange={(e) => set({ kind: e.target.value })}>
            {Object.entries(KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        )}</Field>
        <Field label={w.category} optional>{(f) => (
          <Select {...f} value={d.categoryId ?? ''} onChange={(e) => set({ categoryId: e.target.value })}>
            <option value="">—</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        )}</Field>
        <Field label="SKU" optional hint="Blank = auto" error={errors.sku}>{(f) => <Input {...f} className="font-mono uppercase" value={d.sku ?? ''} onChange={(e) => set({ sku: e.target.value })} />}</Field>
        <Field label="Barcode" optional hint={isService ? undefined : 'Blank = auto EAN-13'} error={errors.barcode}>{(f) => <Input {...f} className="font-mono" value={d.barcode ?? ''} onChange={(e) => set({ barcode: e.target.value })} />}</Field>
        <Field label="Brand" optional error={errors.brand}>{(f) => <Input {...f} value={d.brand ?? ''} onChange={(e) => set({ brand: e.target.value })} />}</Field>
        <Field label="Description" optional error={errors.description}>{(f) => <Input {...f} value={d.description ?? ''} onChange={(e) => set({ description: e.target.value })} />}</Field>
        <Field label="Selling price" error={errors.salePriceMinor}>{(f) => <MoneyInput {...f} value={d.salePriceMinor} onChange={(v) => set({ salePriceMinor: v ?? 0 })} />}</Field>
        <Field label="GST rate" hint={!chargesGst ? 'Kept for later: a business without a GSTIN charges no GST' : followsPrice(d) ? 'By the price of one pair or piece before GST, after any discount' : undefined}>{(f) => (
          <Select {...f} value={gstChoice(d)} onChange={(e) => set(chooseGst(e.target.value, d.details))}>
            {slabsWith(followsPrice(d) ? null : d.taxRate).map((r) => <option key={r} value={r}>{pct(r)}</option>)}
            <option value={BY_PRICE}>{gstByPriceLabel()} (shoes, clothes)</option>
          </Select>
        )}</Field>
        {byPriceNotices(d, { chargesGst }).map((text) => <p key={text} role="status" className="col-span-2 rounded-control bg-warning-soft px-3 py-2 text-[12.5px] text-ink-2">{text}</p>)}
        <Checkbox className="col-span-2" checked={d.priceIncludesTax ?? true} onChange={(e) => set({ priceIncludesTax: e.target.checked })} label="Selling price includes GST" description="Typical for retail counters. Turn off for B2B price lists quoted before tax." />
        <Field label="MRP" optional error={errors.mrpMinor} hint={d.mrpExempt ? 'Not used while MRP does not apply' : 'Bills above this are refused'}>{(f) => <MoneyInput {...f} value={d.mrpMinor} onChange={(v) => set({ mrpMinor: v })} />}</Field>
        <Field label="Wholesale price" optional>{(f) => <MoneyInput {...f} value={d.wholesalePriceMinor} onChange={(v) => set({ wholesalePriceMinor: v })} />}</Field>
        {!isService && d.kind !== 'menu_item' && <Checkbox className="col-span-2" checked={d.mrpExempt ?? false} onChange={(e) => set({ mrpExempt: e.target.checked })} label="MRP does not apply to this item" description="Only for goods the law does not require an MRP on, such as loose produce or made-to-order goods. Every change is recorded." />}
        {(starts?.details === 'footwear' || d.minAdvertisedMinor) && <Field label="Lowest advertised price" optional error={errors.minAdvertisedMinor} hint="Agreed with the brand. A lower selling price is refused.">{(f) => <MoneyInput {...f} value={d.minAdvertisedMinor} onChange={(v) => set({ minAdvertisedMinor: v })} />}</Field>}
        {!costHidden && <Field label="Purchase price" hint="Used until real purchase cost is known">{(f) => <MoneyInput {...f} value={d.purchasePriceMinor} onChange={(v) => set({ purchasePriceMinor: v ?? 0 })} />}</Field>}
        <Field label="HSN / SAC" optional error={errors.hsn}>{(f) => <Input {...f} className="font-mono" value={d.hsn ?? ''} onChange={(e) => set({ hsn: e.target.value })} />}</Field>
        <Field label="Unit">{(f) => <Input {...f} value={d.unit ?? ''} onChange={(e) => set({ unit: e.target.value })} placeholder="pcs, kg, ltr, plate" />}</Field>
        {!isService && (
          <Field label="Reorder level" hint="Low-stock alert below this">{(f) => <QtyInput {...f} unit={d.unit} value={d.reorderLevelMilli} onChange={(v) => set({ reorderLevelMilli: v ?? 0 })} />}</Field>
        )}
        {!isService && (
          <>
            <Field label="Track by">{(f) => (
              <Select {...f} value={d.tracking} onChange={(e) => set({ tracking: e.target.value as Product['tracking'] })}>
                <option value="none">Quantity only</option>
                <option value="batch">Batch & expiry</option>
                <option value="serial">Serial / IMEI</option>
              </Select>
            )}</Field>
            {d.tracking === 'serial' ? (
              <Field label="Warranty (months)" optional>{(f) => <Input {...f} type="number" min={0} value={d.warrantyMonths ?? ''} onChange={(e) => set({ warrantyMonths: e.target.value ? Number(e.target.value) : null })} />}</Field>
            ) : (
              <Checkbox className="self-end pb-2" checked={d.trackInventory ?? true} onChange={(e) => set({ trackInventory: e.target.checked })} label="Keep stock count" />
            )}
            <Checkbox className="col-span-2" checked={d.isWeighed ?? false} onChange={(e) => set({ isWeighed: e.target.checked })} label="Sold by weight from a label scale" description="The scale prints barcodes starting with 2 + 6-digit PLU + weight in grams." />
            {d.isWeighed && <Field label="PLU code" error={errors.pluCode}>{(f) => <Input {...f} className="font-mono" maxLength={6} value={d.pluCode ?? ''} onChange={(e) => set({ pluCode: e.target.value })} />}</Field>}
          </>
        )}
        {d.kind === 'menu_item' && (
          <>
            <Field label="Kitchen station" hint="Routes KOTs, e.g. Tandoor, Bar">{(f) => <Input {...f} value={d.menu?.station ?? ''} onChange={(e) => set({ menu: { ...d.menu, station: e.target.value } })} />}</Field>
            <Field label="Food type">{(f) => (
              <Select {...f} value={d.menu?.foodType ?? ''} onChange={(e) => set({ menu: { ...d.menu, foodType: e.target.value } })}>
                <option value="">—</option><option value="veg">Veg</option><option value="non_veg">Non-veg</option><option value="egg">Egg</option>
              </Select>
            )}</Field>
          </>
        )}
        {activeModules.includes('pharmacy') && !isService && (
          <>
            <Field label="Generic name" optional>{(f) => <Input {...f} value={d.drug?.genericName ?? ''} onChange={(e) => set({ drug: { ...d.drug, genericName: e.target.value } })} />}</Field>
            <Field label="Schedule" optional hint="H, H1 and X need a prescription">{(f) => (
              <Select {...f} value={d.drug?.schedule ?? ''} onChange={(e) => set({ drug: { ...d.drug, schedule: e.target.value } })}>
                <option value="">—</option>{['OTC', 'G', 'H', 'H1', 'X'].map((s) => <option key={s}>{s}</option>)}
              </Select>
            )}</Field>
          </>
        )}
        <DetailFields kind={starts?.details} value={d.details} onChange={(details) => set({ details })} errors={errors} sizeSystem={sizeSystem} has={!d.variantGroupId ? undefined : d.variantGroupId === d.id ? 'sizes' : 'style'} />
        <Checkbox className="col-span-2" checked={d.nonReturnable ?? false} onChange={(e) => set({ nonReturnable: e.target.checked })} label="Non-returnable" description="Returns are refused and bills name the item in their terms (e.g. innerwear, cut fabric, opened software). Applies to bills raised after the change." />
        <CustomFieldsEditor entity="product" value={d.custom} onChange={(custom) => set({ custom })} errors={errors} />
        <button type="submit" hidden />
      </form>
    </Drawer>
  );
}

// ---------------------------------------------------------------- detail

interface ProductDetail {
  product: Product;
  stock: { warehouseId: string; qtyMilli: number; reservedMilli?: number }[];
  serials: { serialNo: string }[];
  variants: { id: string; name: string; sku: string; unit: string; attributes?: Record<string, string>; salePriceMinor: number; stockMilli?: number; trackInventory?: boolean; imageUrl?: string | null }[];
}

export function ProductDetailPage() {
  const { id } = useParams();
  const can = useCan();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);
  const [variantOpen, setVariantOpen] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [copying, setCopying] = useState(false);
  const setup = experienceFor(useTenant((s) => s.session?.organization.industry))?.newItem;
  const { sizeSystem } = useTradeRules();
  const detail = useQuery({ queryKey: ['product', id], queryFn: () => tenantApi.get<ProductDetail>(`/products/${id}`) });
  const cats = useQuery({ queryKey: ['categories'], queryFn: () => tenantApi.get<{ items: Category[] }>('/categories') });
  const whs = useQuery({ queryKey: ['warehouses'], queryFn: () => tenantApi.get<{ items: { id: string; name: string; code: string }[] }>('/warehouses') });
  const batchStock = useBatches(detail.data?.product.tracking === 'batch');
  const archive = useMutation({
    mutationFn: () => tenantApi.post(`/products/${id}/archive`, { variants: true }),
    onSuccess: () => (toast.success('Item archived'), qc.invalidateQueries({ queryKey: ['products'] }), navigate('/app/products')),
    onError: toast.error,
  });
  if (detail.isLoading) return <Panel><TableSkeleton rows={4} /></Panel>;
  if (detail.isError) return <ErrorState error={detail.error} onRetry={() => detail.refetch()} />;
  const { product: p, stock, serials, variants } = detail.data!;
  // One line for a location, however many batches lie there.
  const places = [...stock.reduce((m, x) => m.set(x.warehouseId, (m.get(x.warehouseId) ?? 0) + x.qtyMilli), new Map<string, number>())].map(([warehouseId, qtyMilli]) => ({ warehouseId, qtyMilli }));
  const batches = (batchStock.data?.items ?? []).filter((b) => b.product?.id === p.id);
  const whName = new Map((whs.data?.items ?? []).map((w) => [w.id, `${w.name}`]));
  const total = stock.reduce((a, s) => a + s.qtyMilli, 0);
  return (
    <>
      <PageHeader title={p.name} description={`${KIND_LABEL[p.kind] ?? p.kind} · ${p.sku}${p.barcode ? ` · ${p.barcode}` : ''}`}
        actions={<>
          {can('catalog.product.create') && p.kind !== 'service' && !p.attributes && <Button icon={<Tag className="size-4" />} onClick={() => setVariantOpen(true)}>Make variants</Button>}
          {p.kind !== 'service' && <Button icon={<Barcode className="size-4" />} onClick={() => navigate('/app/products/labels', { state: { labels: variants.length ? variants.map((v) => ({ productId: v.id, count: 1 })) : [{ productId: p.id, count: 1 }] } })}>Labels</Button>}
          {can('catalog.product.create') && !p.attributes && <Button icon={<Copy className="size-4" />} onClick={() => setCopying(true)}>Copy</Button>}
          {can('catalog.product.edit') && <Button icon={<Pencil className="size-4" />} onClick={() => setEditing(true)}>Edit</Button>}
          {can('catalog.product.delete') && <Button variant="danger" icon={<Archive className="size-4" />} onClick={() => setConfirmArchive(true)}>Archive</Button>}
        </>} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-4">
          {(!!stock.length || !variants.length || !!p.attributes) && <Panel title="Stock by location" flush>
            {!stock.length ? <EmptyState icon={<PackagePlus className="size-6" />} title="No stock recorded" body="Receive a purchase or post an opening-stock adjustment." /> : (
              <Table><thead><tr><Th>Warehouse</Th><Th align="right">On hand</Th></tr></thead>
                <tbody>{places.map((s) => <Tr key={s.warehouseId}><Td>{whName.get(s.warehouseId) ?? '…'}</Td><Td align="right" className="font-medium">{qty(s.qtyMilli, p.unit)}</Td></Tr>)}
                  <Tr><Td className="font-semibold">Total</Td><Td align="right" className="font-semibold">{qty(total, p.unit)}</Td></Tr></tbody></Table>
            )}
          </Panel>}
          {!!variants.length && !p.attributes && <DesignPanel id={p.id} />}
          {p.kind !== 'service' && p.kind !== 'menu_item' && <PacksPanel product={p} />}
          {p.tracking === 'batch' && (
            <Panel title="Batches in stock" flush>
              {batchStock.isLoading ? <TableSkeleton rows={2} cols={3} /> : !batches.length ? <EmptyState title="No batch in stock" /> : (
                <Table><thead><tr><Th>Batch</Th><Th>Expiry</Th><Th align="right">Qty</Th></tr></thead>
                  <tbody>{batches.map((b) => {
                    const days = b.expiryDate ? Math.ceil((new Date(b.expiryDate).getTime() - Date.now()) / 86_400_000) : null;
                    return <Tr key={`${b.batchId}-${b.warehouseId}`}><Td className="font-mono whitespace-nowrap">{b.batchNo}<span className="ml-2 font-sans text-2xs text-ink-3">{b.warehouseName}</span></Td><Td>{b.expiryDate ? (p.drug ? new Date(b.expiryDate).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }) : date(b.expiryDate)) : '—'} {days !== null && days < 90 && <Badge tone={days < 0 ? 'danger' : 'warning'}>{days < 0 ? 'expired' : `${days} d`}</Badge>}</Td><Td align="right">{qty(b.qtyMilli, p.unit)}</Td></Tr>;
                  })}</tbody></Table>
              )}
            </Panel>
          )}
          {p.tracking === 'serial' && (
            <Panel title={`Serials in stock (${serials.length})`}>
              {!serials.length ? <p className="text-[13px] text-ink-3">None in stock.</p> : <div className="flex flex-wrap gap-1.5">{serials.map((s) => <Badge key={s.serialNo} className="font-mono"><Barcode className="size-3" />{s.serialNo}</Badge>)}</div>}
            </Panel>
          )}
          {!!variants.length && !!p.attributes && (
            <Panel title="Other sizes and colours" flush>
              <Table><thead><tr><Th>Variant</Th><Th>SKU</Th><Th align="right">In stock</Th><Th align="right">Price</Th></tr></thead>
                <tbody>{variants.map((v) => <Tr key={v.id} onClick={() => navigate(`/app/products/${v.id}`)}><Td>{variantLabel(v)}</Td><Td className="font-mono whitespace-nowrap text-ink-2">{v.sku}</Td><Td align="right">{v.trackInventory === false ? '—' : qty(v.stockMilli ?? 0, v.unit)}</Td><Td align="right">{money(v.salePriceMinor)}</Td></Tr>)}</tbody></Table>
            </Panel>
          )}
        </div>
        <div className="space-y-4">
        <Panel title="Pricing & tax">
          <Meta items={[
            ['Selling price', <b key="s">{money(p.salePriceMinor)} {p.priceIncludesTax ? <span className="font-normal text-ink-3">incl. GST</span> : <span className="font-normal text-ink-3">+ GST</span>}</b>],
            ['GST', followsPrice(p) ? gstByPriceLabel() : pct(p.taxRate)],
            ['MRP', p.mrpExempt ? 'Does not apply' : money(p.mrpMinor ?? undefined)],
            ['Wholesale', money(p.wholesalePriceMinor ?? undefined)],
            ...((p.avgCostMinor ?? p.purchasePriceMinor) !== undefined && (!!p.avgCostMinor || !variants.length || !!p.attributes) ? [['Average cost', money(p.avgCostMinor ?? p.purchasePriceMinor)] as [string, React.ReactNode]] : []),
            ['HSN / SAC', p.hsn || '—'],
            ['Unit', p.unit],
            ['Reorder at', p.reorderLevelMilli ? qty(p.reorderLevelMilli, p.unit) : '—'],
            ['Returns', p.nonReturnable ? 'Non-returnable' : 'Returnable'],
            ...(p.attributes ? Object.entries(p.attributes).map(([k, v]) => [k, v] as [string, React.ReactNode]) : []),
            ...(p.minAdvertisedMinor ? [['Lowest advertised', money(p.minAdvertisedMinor)] as [string, React.ReactNode]] : []),
            ...detailRows(p.details, p.salePriceMinor),
            ...(p.drug?.genericName ? [['Generic', p.drug.genericName] as [string, React.ReactNode], ['Schedule', p.drug.schedule ?? '—'] as [string, React.ReactNode]] : []),
            ...(p.menu?.station ? [['Station', p.menu.station] as [string, React.ReactNode]] : []),
          ]} />
        </Panel>
        <PhotoPanel id={p.id} name={p.name} photos={p.photos ?? []} />
        <CustomFieldsPanel entity="product" values={p.custom} />
        <Attachments entityType="product" entityId={p.id} title="Files (spec sheets, photos, certificates)" />
        </div>
      </div>
      <ProductDrawer product={editing ? p : null} onClose={() => setEditing(false)} categories={cats.data?.items ?? []} />
      {variantOpen && <VariantDialog open onClose={() => setVariantOpen(false)} productId={p.id} priceMinor={p.salePriceMinor} axes={setup?.variants} footwear={setup?.details === 'footwear' || p.details?.footwear ? p.details?.footwear ?? {} : null} sizeSystem={sizeSystem} />}
      {copying && <CopyDialog product={p} articleNo={Boolean(p.details?.footwear || setup?.details === 'footwear')} onClose={() => setCopying(false)} />}
      <Dialog open={confirmArchive} onClose={() => setConfirmArchive(false)} title={`Archive ${p.name}?`} tone="danger"
        footer={<><Button onClick={() => setConfirmArchive(false)}>Keep</Button><Button variant="danger" loading={archive.isPending} onClick={() => archive.mutate()}>Archive</Button></>}>
        {variants.length && !p.attributes ? `It disappears from billing and search with its ${variants.length} sizes and colours.` : 'It disappears from billing and search.'} Past bills, stock history and reports keep it.
      </Dialog>
    </>
  );
}
