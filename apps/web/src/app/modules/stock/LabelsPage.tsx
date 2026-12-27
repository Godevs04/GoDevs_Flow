import { useQueries } from '@tanstack/react-query';
import { ArrowLeft, Plus, Printer, Tag, Trash2 } from 'lucide-react';
import { useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router';
import { tenantApi } from '../../../lib/api';
import { money } from '../../../lib/format';
import { useTenant } from '../../../lib/session';
import { Button, Checkbox, EmptyState, Field, Input, PageHeader, Panel, ProductPicker, Select } from '../../../ui';
import { Barcode } from '../sell/print/InvoiceDocument';
import { contentLabel, pricePerUnit } from '@godevsflow/shared/industry';
import { SizeQtyDialog, isDesign } from './sizes';
import type { Product } from './ProductsPage';

/** Common label stock in India: A4 sheets and 50 x 25 mm rolls. Sizes in millimetres. */
const PAPER = {
  a4_24: { label: 'A4 sheet, 24 labels (64 x 34 mm)', page: '210mm 297mm', pad: '12.5mm 7mm', cols: 3, perPage: 24, w: 64, h: 34, gapX: 2, gapY: 0 },
  a4_65: { label: 'A4 sheet, 65 labels (38 x 21 mm)', page: '210mm 297mm', pad: '11mm 5mm', cols: 5, perPage: 65, w: 38, h: 21, gapX: 2.5, gapY: 0 },
  roll: { label: 'Label roll (50 x 25 mm)', page: '50mm 25mm', pad: '0', cols: 1, perPage: 1, w: 50, h: 25, gapX: 0, gapY: 0 },
} as const;
const MAX = 2000;

/** Price of a kg or a litre, so that packs of different size can be compared. */
const eachOf = (x: Product) => { const e = pricePerUnit(x.salePriceMinor, x.details?.food); return e && e.unit !== 'pcs' && e.minor !== x.salePriceMinor ? `${money(e.minor)}/${e.unit}` : ''; };

export function LabelsPage() {
  const navigate = useNavigate();
  const start = (useLocation().state as { labels?: { productId: string; count: number }[] } | null)?.labels ?? [];
  const shop = useTenant((s) => s.session?.organization.name ?? '');
  const [rows, setRows] = useState(start);
  const [paper, setPaper] = useState<keyof typeof PAPER>('a4_24');
  const [withShop, setWithShop] = useState(true);
  const [withMrp, setWithMrp] = useState(false);
  const [design, setDesign] = useState<string | null>(null);
  const add = (more: { productId: string; count: number }[]) => setRows((all) => [...all.map((r) => ({ ...r, count: r.count + (more.find((m) => m.productId === r.productId)?.count ?? 0) })), ...more.filter((m) => !all.some((r) => r.productId === m.productId))]);
  const items = useQueries({ queries: rows.map((r) => ({ queryKey: ['product', r.productId], queryFn: () => tenantApi.get<{ product: Product }>(`/products/${r.productId}`), staleTime: 60_000 })) });
  const p = PAPER[paper];
  const labels = rows.flatMap((r, i) => { const x = items[i]?.data?.product; return x ? Array.from({ length: Math.min(MAX, r.count) }, () => x) : []; }).slice(0, MAX);
  const pages = Array.from({ length: Math.ceil(labels.length / p.perPage) }, (_, i) => labels.slice(i * p.perPage, (i + 1) * p.perPage));
  const small = p.h < 24;
  const text: CSSProperties = { overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis', maxWidth: '100%' };
  const sheet = (list: Product[], key: number) => (
    <div key={key} style={{ width: p.page.split(' ')[0], height: p.page.split(' ')[1], padding: p.pad, boxSizing: 'border-box', background: '#fff', color: '#000', display: 'grid', gridTemplateColumns: `repeat(${p.cols}, ${p.w}mm)`, gridAutoRows: `${p.h}mm`, columnGap: `${p.gapX}mm`, rowGap: `${p.gapY}mm`, alignContent: 'start', justifyContent: 'center', breakAfter: 'page', overflow: 'hidden', fontFamily: 'Inter, Arial, sans-serif' }}>
      {list.map((x, i) => (
        <div key={i} style={{ padding: '1.2mm 2mm', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', overflow: 'hidden', lineHeight: 1.15 }}>
          {withShop && !small && <div style={{ ...text, fontSize: '6.5pt' }}>{shop}</div>}
          <div style={{ ...text, fontSize: small ? '6pt' : '7.5pt', fontWeight: 600 }}>{x.attributes ? x.name.split(' — ')[0] : x.name}{contentLabel(x.details?.food) && !x.name.includes(contentLabel(x.details?.food)) ? `, ${contentLabel(x.details?.food)}` : ''}</div>
          {x.attributes && <div style={{ ...text, fontSize: small ? '7pt' : '9pt', fontWeight: 700 }}>{Object.values(x.attributes).join(' / ')}</div>}
          <Barcode value={x.barcode || x.sku} heightMm={small ? 7 : p.h > 30 ? 12 : 8.5} />
          <div style={{ fontSize: small ? '5.5pt' : '6.5pt', fontFamily: 'monospace' }}>{x.barcode || x.sku}</div>
          <div style={{ fontSize: small ? '7pt' : '9pt', fontWeight: 700 }}>{withMrp && x.mrpMinor ? <span style={{ fontWeight: 400, fontSize: '0.8em' }}>MRP {money(x.mrpMinor)} · </span> : null}{money(x.salePriceMinor)}{eachOf(x) && <span style={{ fontWeight: 400, fontSize: '0.75em' }}> · {eachOf(x)}</span>}</div>
        </div>
      ))}
    </div>
  );
  return (
    <>
      <style>{`@media print { @page { size: ${p.page}; margin: 0; } body > *:not(.gdf-print-root) { display: none !important; } html, body { background: #fff !important; } } @media screen { .gdf-print-root { display: none; } }`}</style>
      <PageHeader title="Price labels" description="Barcode, name and price for your shelves or tags. Print at 100% size, without fitting to the page."
        actions={<><Button variant="ghost" icon={<ArrowLeft className="size-4" />} onClick={() => navigate(-1)}>Back</Button><Button variant="primary" icon={<Printer className="size-4" />} disabled={!labels.length || items.some((i) => i.isLoading)} onClick={() => window.print()}>Print {labels.length ? labels.length.toLocaleString('en-IN') : ''} labels</Button></>} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[380px_minmax(0,1fr)]">
        <Panel title="What to print">
          <div className="space-y-3">
            <Field label="Label size">{(f) => <Select {...f} value={paper} onChange={(e) => setPaper(e.target.value as keyof typeof PAPER)}>{Object.entries(PAPER).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</Select>}</Field>
            <Checkbox checked={withShop} onChange={(e) => setWithShop(e.target.checked)} label="Shop name" description="Left out on the smallest label." />
            <Checkbox checked={withMrp} onChange={(e) => setWithMrp(e.target.checked)} label="MRP next to the price" />
            <ProductPicker value={null} placeholder="Add an item" onChange={(x) => x && (isDesign(x) ? setDesign(x.id) : add(rows.some((r) => r.productId === x.id) ? [] : [{ productId: x.id, count: 1 }]))} />
            <ul className="divide-y divide-line">
              {rows.map((r, i) => (
                <li key={r.productId} className="flex items-center gap-2 py-2 text-[13.5px]">
                  <span className="min-w-0 flex-1 truncate">{items[i]?.data?.product.name ?? (items[i]?.isError ? 'Not found' : '…')}</span>
                  <Input type="number" min={1} max={MAX} className="w-20" aria-label="Number of labels" value={r.count || ''} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, count: Math.max(0, Math.min(MAX, Number(e.target.value) || 0)) } : x)))} />
                  <Button size="sm" variant="ghost" aria-label="Remove" icon={<Trash2 className="size-3.5" />} onClick={() => setRows(rows.filter((_, j) => j !== i))} />
                </li>
              ))}
            </ul>
          </div>
        </Panel>
        <Panel title={pages.length > 1 ? `Preview, page 1 of ${pages.length}` : 'Preview'}>
          {!pages.length ? <EmptyState icon={rows.length ? <Tag className="size-6" /> : <Plus className="size-6" />} title="Add an item to see its label" /> : <div className="max-h-[70vh] overflow-auto bg-sunken p-4"><div className="mx-auto w-fit shadow-md">{sheet(pages[0]!, 0)}</div></div>}
        </Panel>
      </div>
      {design && <SizeQtyDialog productId={design} action="Add these labels" onClose={() => setDesign(null)} onDone={(picks) => (add(picks.map((p) => ({ productId: p.product.id, count: Math.min(MAX, Math.max(1, Math.round(p.qtyMilli / 1000))) }))), setDesign(null))} />}
      {createPortal(<div className="gdf-print-root">{pages.map(sheet)}</div>, document.body)}
    </>
  );
}
