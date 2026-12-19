import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Globe, ImagePlus, Plus, Settings2, Store, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ApiError, tenantApi } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { money } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import { Badge, Button, Checkbox, Drawer, EmptyState, ErrorState, Field, Input, MoneyInput, PageHeader, Pager, Panel, SearchInput, Select, Tabs, Table, TableSkeleton, Td, Th, toast, useDebounced } from '../../../ui';

interface Listing { _id: string; publicId: string; published: boolean; title: string; description?: string; images: string[]; sort: number; variants: { productId: string; key: string; label?: string; published: boolean }[] }
interface Row {
  product: { _id: string; name: string; sku: string; salePriceMinor: number; mrpMinor?: number; category?: string; serial: boolean };
  listing: Listing | null;
  variants: { productId: string; label: string; sku: string; published: boolean; onHandMilli: number; reservedMilli: number; availableMilli: number }[];
}
interface Storefront { _id: string; slug: string; enabled: boolean; displayName: string; tagline?: string; branchId: string; warehouseId: string; codEnabled: boolean; codMaxMinor: number; onlinePayEnabled: boolean; shippingFeeMinor: number; freeShippingAboveMinor: number; supportPhone?: string; supportEmail?: string; returnPolicy?: string; accent: string }

const units = (m: number) => (m / 1000).toLocaleString('en-IN');

export function OnlineCataloguePage() {
  const can = useCan();
  const [q, setQ] = useState('');
  const [tab, setTab] = useState<'all' | 'true' | 'false'>('all');
  const [pageNo, setPageNo] = useState(1);
  const [editing, setEditing] = useState<Row | null>(null);
  const [settings, setSettings] = useState(false);
  const dq = useDebounced(q);
  const list = useQuery({
    queryKey: ['online-listings', dq, tab, pageNo],
    queryFn: () => tenantApi.get<{ items: Row[]; total: number; limit: number; publishedCount: number; storefront: { slug: string; enabled: boolean } | null }>('/online-listings', { q: dq, published: tab === 'all' ? undefined : tab, page: pageNo, limit: 50 }),
    placeholderData: (p) => p,
  });
  const sf = list.data?.storefront;
  const manage = can('ecommerce.listing.manage');
  return (
    <>
      <PageHeader title="Online catalogue" description="Choose what sells online, with its own title, description and photos. Prices and variants come from Products; availability is the online warehouse's stock minus reservations."
        actions={<>
          {sf?.enabled && <a href={`/shop/${sf.slug}`} target="_blank" rel="noreferrer"><Button icon={<ExternalLink className="size-4" />}>View store</Button></a>}
          {manage && <Button variant={sf ? 'secondary' : 'primary'} icon={<Settings2 className="size-4" />} onClick={() => setSettings(true)}>{sf ? 'Store settings' : 'Set up storefront'}</Button>}
        </>}
        meta={sf ? <><Badge tone={sf.enabled ? 'positive' : 'neutral'}>{sf.enabled ? 'Store open' : 'Store closed'}</Badge><span className="font-mono text-[12.5px] text-ink-3">/shop/{sf.slug}</span><span className="text-[12.5px] text-ink-3">· {list.data?.publishedCount ?? 0} items published</span></> : undefined} />
      {list.data && !sf && (
        <Panel className="mb-4"><EmptyState icon={<Store className="size-6" />} title="Your storefront is not set up" body="Pick the store address, the branch that issues invoices and the warehouse whose stock sells online." action={manage && <Button variant="primary" onClick={() => setSettings(true)}>Set up storefront</Button>} /></Panel>
      )}
      <Panel flush>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <Tabs value={tab} onChange={(v) => (setTab(v), setPageNo(1))} items={[{ value: 'all', label: 'All items' }, { value: 'true', label: 'Published', count: list.data?.publishedCount }, { value: 'false', label: 'Not online' }]} />
          <SearchInput value={q} onChange={(v) => (setQ(v), setPageNo(1))} placeholder="Item or SKU" />
        </div>
        {list.isLoading ? <TableSkeleton cols={5} />
          : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} />
          : !list.data?.items.length ? <EmptyState icon={<Globe className="size-6" />} title={q ? `No item matches “${q}”` : 'No items here'} body="Stocked items from Products appear here to publish online." />
          : (
            <Table>
              <thead><tr><Th>Item</Th><Th>Online</Th><Th>Variants · available online</Th><Th align="right">Price</Th><Th align="right" className="w-28" /></tr></thead>
              <tbody>
                {list.data.items.map((r) => {
                  const avail = r.variants.reduce((a, v) => a + (v.published ? v.availableMilli : 0), 0);
                  return (
                    <tr key={r.product._id} className="hover:bg-brand-soft/30">
                      <Td>
                        <span className="flex items-center gap-2.5">
                          {r.listing?.images?.[0] ? <img src={r.listing.images[0]} alt="" className="size-10 rounded-[9px] object-cover" loading="lazy" referrerPolicy="no-referrer" /> : <span className="grid size-10 place-items-center rounded-[9px] bg-sunken text-ink-3"><ImagePlus className="size-4" /></span>}
                          <span className="min-w-0"><span className="block truncate font-medium">{r.listing?.title ?? r.product.name}</span><span className="block text-2xs text-ink-3">{r.product.sku}{r.product.category ? ` · ${r.product.category}` : ''}</span></span>
                        </span>
                      </Td>
                      <Td>{r.listing?.published ? <Badge tone="positive">Published</Badge> : r.listing ? <Badge>Hidden</Badge> : <span className="text-ink-3">—</span>}</Td>
                      <Td>
                        <div className="flex max-w-md flex-wrap gap-1">
                          {r.variants.map((v) => (
                            <span key={v.productId} title={`On hand ${units(v.onHandMilli)} · reserved ${units(v.reservedMilli)}`}
                              className={cn('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-2xs', !v.published ? 'border-dashed border-line text-ink-3 line-through' : v.availableMilli <= 0 ? 'border-danger/30 bg-danger-soft text-danger' : v.availableMilli < 3000 ? 'border-warning/30 bg-warning-soft text-warning' : 'border-line bg-solid text-ink-2')}>
                              {v.label || 'Stock'} <b className="tabular">{units(v.availableMilli)}</b>{v.reservedMilli > 0 && <span className="text-violet">+{units(v.reservedMilli)} held</span>}
                            </span>
                          ))}
                        </div>
                        {r.listing?.published && avail <= 0 && <p className="mt-0.5 text-2xs text-danger">Shows as sold out</p>}
                      </Td>
                      <Td align="right">{money(r.product.salePriceMinor)}{r.product.mrpMinor && r.product.mrpMinor > r.product.salePriceMinor ? <span className="block text-2xs text-ink-3 line-through">{money(r.product.mrpMinor)}</span> : null}</Td>
                      <Td align="right">{manage && !r.product.serial && <Button size="sm" onClick={() => setEditing(r)}>{r.listing ? 'Edit' : 'Publish'}</Button>}{r.product.serial && <span className="text-2xs text-ink-3">Serial items: store only</span>}</Td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          )}
        {list.data && <Pager page={pageNo} total={list.data.total} limit={list.data.limit} onPage={setPageNo} />}
      </Panel>
      {editing && <ListingDrawer row={editing} onClose={() => setEditing(null)} />}
      {settings && <StorefrontDrawer onClose={() => setSettings(false)} />}
    </>
  );
}

function ListingDrawer({ row, onClose }: { row: Row; onClose: () => void }) {
  const qc = useQueryClient();
  const l = row.listing;
  const [published, setPublished] = useState(l?.published ?? true);
  const [title, setTitle] = useState(l?.title ?? row.product.name);
  const [description, setDescription] = useState(l?.description ?? '');
  const [images, setImages] = useState<string[]>(l?.images?.length ? l.images : ['']);
  const [sort, setSort] = useState(l?.sort ?? 0);
  const [variants, setVariants] = useState(row.variants.map((v) => ({ productId: v.productId, label: v.label, published: v.published })));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: () => tenantApi.put(`/online-listings/${row.product._id}`, { published, title, description: description || undefined, images: images.map((x) => x.trim()).filter(Boolean), sort, variants: variants.map(({ productId, published: p }) => ({ productId, published: p })) }),
    onSuccess: () => (toast.success(published ? `${title} is live online` : `${title} saved (hidden)`), qc.invalidateQueries({ queryKey: ['online-listings'] }), onClose()),
    onError: (e) => (e instanceof ApiError && e.details?.fields ? setErrors(e.details.fields) : undefined, toast.error(e)),
  });
  return (
    <Drawer open onClose={onClose} width={560} title={l ? `Edit online listing` : `Publish ${row.product.name}`} subtitle="Price, GST and stock come from the catalogue item."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={title.trim().length < 2} onClick={() => save.mutate()}>{published ? 'Save & publish' : 'Save hidden'}</Button></>}>
      <div className="space-y-4">
        <Checkbox checked={published} onChange={(e) => setPublished(e.target.checked)} label="Published on the storefront" description="Unpublish to hide it without losing the text and photos." />
        <Field label="Online title" error={errors.title}>{(f) => <Input {...f} value={title} onChange={(e) => setTitle(e.target.value)} />}</Field>
        <Field label="Description" optional error={errors.description}>{(f) => <textarea id={f.id} aria-describedby={f['aria-describedby']} rows={5} value={description} onChange={(e) => setDescription(e.target.value)} className="w-full rounded-control border border-line-strong bg-solid/90 px-3 py-2 text-[14px] focus:border-brand focus:ring-4 focus:ring-brand/15 focus:outline-none" placeholder="Weave, fabric, length, care instructions…" />}</Field>
        <fieldset className="space-y-2">
          <legend className="text-[13px] font-medium text-ink-2">Photos (image links)</legend>
          {images.map((src, i) => (
            <div key={i} className="flex items-center gap-2">
              {src.startsWith('http') ? <img src={src} alt="" className="size-9 rounded-[8px] object-cover" referrerPolicy="no-referrer" /> : <span className="grid size-9 place-items-center rounded-[8px] bg-sunken text-ink-3"><ImagePlus className="size-4" /></span>}
              <Input aria-label={`Photo ${i + 1} link`} value={src} invalid={Boolean(errors[`images.${i}`])} onChange={(e) => setImages(images.map((x, j) => (j === i ? e.target.value : x)))} placeholder="https://…/photo.jpg" />
              {images.length > 1 && <button type="button" aria-label="Remove photo" onClick={() => setImages(images.filter((_, j) => j !== i))} className="rounded p-1 text-ink-3 hover:text-danger"><Trash2 className="size-4" /></button>}
            </div>
          ))}
          {images.length < 8 && <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => setImages([...images, ''])}>Add photo</Button>}
        </fieldset>
        {variants.length > 1 && (
          <fieldset>
            <legend className="mb-1 text-[13px] font-medium text-ink-2">Variants sold online</legend>
            <div className="grid grid-cols-2 gap-1.5">
              {variants.map((v, i) => {
                const s = row.variants[i]!;
                return <Checkbox key={v.productId} checked={v.published} onChange={(e) => setVariants(variants.map((x, j) => (j === i ? { ...x, published: e.target.checked } : x)))} label={v.label} description={`${units(s.availableMilli)} available online`} />;
              })}
            </div>
            {errors.variants && <p className="mt-1 text-[12px] text-danger">{errors.variants}</p>}
          </fieldset>
        )}
        <Field label="Sort order" hint="Lower numbers show first on the storefront.">{(f) => <Input {...f} type="number" min={0} value={sort} onChange={(e) => setSort(Math.max(0, Math.floor(Number(e.target.value) || 0)))} className="w-28" />}</Field>
      </div>
    </Drawer>
  );
}

function StorefrontDrawer({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const branches = useTenant((s) => s.session?.branches ?? []);
  const cur = useQuery({ queryKey: ['storefront'], queryFn: () => tenantApi.get<{ storefront: Storefront | null }>('/storefront') });
  const whs = useQuery({ queryKey: ['warehouses'], queryFn: () => tenantApi.get<{ items: { _id: string; name: string; code: string; branchId: string }[] }>('/warehouses') });
  const [f, setF] = useState<Partial<Storefront>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    if (cur.data) setF(cur.data.storefront ?? { enabled: true, codEnabled: true, onlinePayEnabled: false, codMaxMinor: 0, shippingFeeMinor: 0, freeShippingAboveMinor: 0, accent: '#7c3aed', branchId: branches.find((b) => b.isDefault)?.id ?? branches[0]?.id });
  }, [cur.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (patch: Partial<Storefront>) => setF((x) => ({ ...x, ...patch }));
  const save = useMutation({
    mutationFn: () => tenantApi.put('/storefront', {
      slug: f.slug ?? '', enabled: f.enabled ?? false, displayName: f.displayName ?? '', tagline: f.tagline || undefined, branchId: f.branchId, warehouseId: f.warehouseId,
      codEnabled: f.codEnabled ?? true, codMaxMinor: f.codMaxMinor ?? 0, onlinePayEnabled: f.onlinePayEnabled ?? false, shippingFeeMinor: f.shippingFeeMinor ?? 0, freeShippingAboveMinor: f.freeShippingAboveMinor ?? 0,
      supportPhone: f.supportPhone || undefined, supportEmail: f.supportEmail || undefined, returnPolicy: f.returnPolicy || undefined, accent: f.accent ?? '#7c3aed',
    }),
    onSuccess: () => (toast.success('Storefront saved'), qc.invalidateQueries({ queryKey: ['online-listings'] }), qc.invalidateQueries({ queryKey: ['storefront'] }), onClose()),
    onError: (e) => (e instanceof ApiError && e.details?.fields ? setErrors(e.details.fields) : undefined, toast.error(e)),
  });
  const branchWhs = (whs.data?.items ?? []).filter((w) => w.branchId === f.branchId);
  return (
    <Drawer open onClose={onClose} width={560} title="Storefront settings" subtitle="Your public store lives at /shop/<address>. Orders are invoiced from the branch below."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={cur.isLoading} onClick={() => save.mutate()}>Save</Button></>}>
      {cur.isError ? <ErrorState error={cur.error} onRetry={() => cur.refetch()} /> : (
        <div className="space-y-4">
          <Checkbox checked={f.enabled ?? false} onChange={(e) => set({ enabled: e.target.checked })} label="Store open" description="When closed, the store link shows “not found” and no orders can be placed." />
          <div className="grid grid-cols-2 gap-3">
            <Field label="Store address" error={errors.slug} hint={`/shop/${f.slug || 'your-store'}`}>{(p) => <Input {...p} value={f.slug ?? ''} onChange={(e) => set({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') })} placeholder="kanchi-handlooms" />}</Field>
            <Field label="Store name" error={errors.displayName}>{(p) => <Input {...p} value={f.displayName ?? ''} onChange={(e) => set({ displayName: e.target.value })} />}</Field>
            <Field label="Tagline" optional className="col-span-2">{(p) => <Input {...p} value={f.tagline ?? ''} onChange={(e) => set({ tagline: e.target.value })} placeholder="Handwoven in Kanchipuram since 1962" />}</Field>
            <Field label="Invoicing branch" error={errors.branchId}>{(p) => <Select {...p} value={f.branchId ?? ''} onChange={(e) => set({ branchId: e.target.value, warehouseId: undefined })}>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select>}</Field>
            <Field label="Online stock location" error={errors.warehouseId} hint="Keep a dedicated location so counter sales do not sell reserved stock.">{(p) => <Select {...p} value={f.warehouseId ?? ''} onChange={(e) => set({ warehouseId: e.target.value })}><option value="">Choose…</option>{branchWhs.map((w) => <option key={w._id} value={w._id}>{w.name} ({w.code})</option>)}</Select>}</Field>
          </div>
          <fieldset className="space-y-2 rounded-[12px] border border-line p-3">
            <legend className="px-1 text-[13px] font-medium text-ink-2">Payment</legend>
            <Checkbox checked={f.codEnabled ?? true} onChange={(e) => set({ codEnabled: e.target.checked })} label="Cash on delivery" />
            {f.codEnabled && <Field label="COD limit per order" optional hint="Leave empty for no limit.">{(p) => <MoneyInput {...p} value={f.codMaxMinor || null} onChange={(v) => set({ codMaxMinor: v ?? 0 })} className="w-40" />}</Field>}
            <Checkbox checked={f.onlinePayEnabled ?? false} onChange={(e) => set({ onlinePayEnabled: e.target.checked })} label="Accept online payment (confirmed manually)" description="No payment gateway is connected yet: online orders wait as “payment pending” until you confirm the UPI/bank receipt." />
            {errors.codEnabled && <p className="text-[12px] text-danger">{errors.codEnabled}</p>}
          </fieldset>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Shipping charge" optional hint="GST-inclusive, billed as a service line.">{(p) => <MoneyInput {...p} value={f.shippingFeeMinor || null} onChange={(v) => set({ shippingFeeMinor: v ?? 0 })} />}</Field>
            <Field label="Free shipping above" optional>{(p) => <MoneyInput {...p} value={f.freeShippingAboveMinor || null} onChange={(v) => set({ freeShippingAboveMinor: v ?? 0 })} />}</Field>
            <Field label="Support phone" optional>{(p) => <Input {...p} value={f.supportPhone ?? ''} onChange={(e) => set({ supportPhone: e.target.value })} />}</Field>
            <Field label="Support email" optional error={errors.supportEmail}>{(p) => <Input {...p} type="email" value={f.supportEmail ?? ''} onChange={(e) => set({ supportEmail: e.target.value })} />}</Field>
            <Field label="Accent colour">{(p) => <Input {...p} type="color" value={f.accent ?? '#7c3aed'} onChange={(e) => set({ accent: e.target.value })} className="h-9 w-20 p-1" />}</Field>
          </div>
          <Field label="Returns & exchange policy" optional>{(p) => <textarea id={p.id} aria-describedby={p['aria-describedby']} rows={3} value={f.returnPolicy ?? ''} onChange={(e) => set({ returnPolicy: e.target.value })} className="w-full rounded-control border border-line-strong bg-solid/90 px-3 py-2 text-[14px] focus:border-brand focus:ring-4 focus:ring-brand/15 focus:outline-none" />}</Field>
        </div>
      )}
    </Drawer>
  );
}
