import { Link } from 'react-router';
import { useCustomFieldDefs } from '../../customize/api';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowDown, ArrowUp, ChevronDown, Copy, FileText, GripVertical, History, Plus, Printer, RotateCcw, Save, Star, Trash2, ZoomIn, ZoomOut } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { COLUMN_KEYS, defaultSettings, FONT_FAMILIES, moveColumn, normalizeColumnOrder, pageSize, PAPER_PRESETS, templateSettingsSchema, type OrderableColumn, type Paper, type PaperPreset, type TemplateSettings } from '@godevsflow/shared/printing';
import { ApiError, tenantApi } from '../../../../lib/api';
import { cn } from '../../../../lib/cn';
import { dateTime } from '../../../../lib/format';
import { useCan, useTenant } from '../../../../lib/session';
import { Badge, Button, Checkbox, Dialog, EmptyState, ErrorState, Field, Input, PageHeader, Panel, Select, Skeleton, Tabs, toast } from '../../../../ui';
import type { Organization } from '../../../types';
import { InvoiceDocument, samplePayload, type PrintPayload } from './InvoiceDocument';

interface Template { id: string; name: string; docType: string; paper: Paper; settings: TemplateSettings; version: number; isDefault?: boolean; branchIds?: string[]; updatedAt?: string }
interface Profile { id: string; name: string; kind: 'thermal_58' | 'thermal_80' | 'laser_a4' | 'laser_a5' | 'custom'; widthMm?: number; charsPerLine?: number; connection?: string; isDefault?: boolean }

const DOC_LABEL: Record<string, string> = { sales_invoice: 'Sales invoice / receipt', credit_note: 'Credit note', quotation: 'Quotation', purchase_order: 'Purchase order', delivery_challan: 'Delivery challan', receipt: 'Payment receipt', kot: 'Kitchen ticket', job_card: 'Job card', payslip: 'Payslip' };
/** Document types the preview has its own sample for; the rest preview with a sales bill. */
const SAMPLED_DOCS = ['sales_invoice', 'credit_note', 'quotation', 'purchase_order', 'delivery_challan', 'kot', 'receipt'];
const PROFILE_PAPER: Record<Profile['kind'], PaperPreset> = { thermal_58: '58mm', thermal_80: '80mm', laser_a4: 'A4', laser_a5: 'A5', custom: 'custom' };
const COLUMN_LABEL: Record<(typeof COLUMN_KEYS)[number], string> = { sno: 'Serial no.', sku: 'SKU', hsn: 'HSN / SAC', qty: 'Quantity', unit: 'Unit', mrp: 'MRP', rate: 'Rate', discount: 'Discount', taxRate: 'GST rate', taxAmount: 'Tax amount', amount: 'Amount' };
const PRESET_LABEL: Record<PaperPreset, string> = { '58mm': '58 mm thermal roll', '80mm': '80 mm thermal roll', A4: 'A4 (210 × 297 mm)', A5: 'A5 (148 × 210 mm)', letter: 'US Letter', custom: 'Custom size' };

type Draft = Pick<Template, 'name' | 'paper' | 'settings' | 'isDefault' | 'branchIds'>;
const draftOf = (t: Template): Draft => ({ name: t.name, paper: { ...t.paper }, settings: templateSettingsSchema.parse(t.settings ?? {}), isDefault: !!t.isDefault, branchIds: t.branchIds ?? [] });

export function PrintDesignerPage() {
  const can = useCan();
  const qc = useQueryClient();
  const editable = can('pos.template.configure');
  const list = useQuery({ queryKey: ['print-templates', 'all'], queryFn: () => tenantApi.get<{ items: Template[]; profiles: Profile[] }>('/print/templates') });
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const items = useMemo(() => list.data?.items ?? [], [list.data]);
  useEffect(() => {
    if (!selected && items.length) setSelected((items.find((t) => t.docType === 'sales_invoice' && t.isDefault) ?? items[0]!).id);
  }, [items, selected]);
  const grouped = useMemo(() => {
    const m = new Map<string, Template[]>();
    for (const t of items) m.set(t.docType, [...(m.get(t.docType) ?? []), t]);
    return [...m.entries()];
  }, [items]);

  return (
    <>
      <PageHeader title="Invoice designer" description="Lay out invoices, receipts and tickets for each printer. Bills keep the layout version they were printed with."
        actions={editable && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>New layout</Button>} />
      {list.isLoading ? <div className="grid gap-4 lg:grid-cols-[250px_1fr]"><Skeleton className="h-96 rounded-panel" /><Skeleton className="h-[600px] rounded-panel" /></div> : list.isError ? <Panel><ErrorState error={list.error} onRetry={() => list.refetch()} /></Panel> : (
        <div className="grid gap-4 xl:grid-cols-[250px_1fr]">
          <div className="space-y-4">
            <Panel flush title="Layouts">
              {!items.length ? <EmptyState title="No layouts" /> : (
                <nav className="p-2">
                  {grouped.map(([doc, ts]) => (
                    <div key={doc} className="mb-2">
                      <p className="px-2 pt-1 pb-1 text-[10.5px] font-semibold tracking-[0.08em] text-ink-3 uppercase">{DOC_LABEL[doc] ?? doc}</p>
                      {ts.map((t) => (
                        <button key={t.id} onClick={() => setSelected(t.id)} className={cn('relative flex w-full items-center gap-2 rounded-[9px] px-2.5 py-2 text-left text-[13px] transition-colors', selected === t.id ? 'text-brand-strong' : 'text-ink-2 hover:bg-brand-soft/40')}>
                          {selected === t.id && <motion.span layoutId="tpl-active" className="absolute inset-0 rounded-[9px] bg-brand-soft" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
                          <FileText className="relative size-4 shrink-0" />
                          <span className="relative min-w-0 flex-1 truncate font-medium">{t.name}</span>
                          {t.isDefault && <Star className="relative size-3.5 fill-current text-warning" aria-label="Default" />}
                          <span className="relative text-2xs text-ink-3">v{t.version}</span>
                        </button>
                      ))}
                    </div>
                  ))}
                </nav>
              )}
            </Panel>
            <ProfilesPanel profiles={list.data?.profiles ?? []} editable={editable} />
          </div>
          {selected ? <Editor key={selected} id={selected} profiles={list.data?.profiles ?? []} editable={editable} onDeleted={() => setSelected(null)} /> : <Panel><EmptyState title="Pick a layout" /></Panel>}
        </div>
      )}
      {creating && <NewTemplateDialog onClose={() => setCreating(false)} onCreated={(t) => { void qc.invalidateQueries({ queryKey: ['print-templates'] }); setSelected(t.id); setCreating(false); }} />}
    </>
  );
}

// ---------------------------------------------------------------- editor

function Editor({ id, profiles, editable, onDeleted }: { id: string; profiles: Profile[]; editable: boolean; onDeleted: () => void }) {
  const qc = useQueryClient();
  const branches = useTenant((s) => s.session?.branches ?? []);
  const detail = useQuery({ queryKey: ['print-template', id], queryFn: () => tenantApi.get<{ template: Template; versions: { version: number; createdAt: string }[] }>(`/print/templates/${id}`) });
  const org = useQuery({ queryKey: ['organization'], queryFn: () => tenantApi.get<Organization & { logoUrl?: string }>('/organization') });
  const biz = useQuery({ queryKey: ['business-settings'], queryFn: () => tenantApi.get<{ upiId?: string; invoiceTerms?: string }>('/settings/business') });
  const latest = useQuery({ queryKey: ['sales', 'latest-for-designer'], queryFn: () => tenantApi.get<{ items: { id: string; number: string }[] }>('/sales', { limit: 1, kind: 'invoice' }) });
  const [source, setSource] = useState<'sample' | 'real'>('sample');
  const realId = latest.data?.items[0]?.id;
  const real = useQuery({ queryKey: ['print-sale', realId, 'designer'], queryFn: () => tenantApi.get<PrintPayload>(`/print/sales/${realId}`), enabled: source === 'real' && !!realId });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [zoom, setZoom] = useState(0.8);
  const [printing, setPrinting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const t = detail.data?.template;
  useEffect(() => { if (t && !draft) setDraft(draftOf(t)); }, [t, draft]);
  const dirty = !!t && !!draft && JSON.stringify(draftOf(t)) !== JSON.stringify(draft);

  const save = useMutation({
    mutationFn: () => tenantApi.put<Template>(`/print/templates/${id}`, draft),
    onSuccess: (saved) => {
      toast.success(`Saved as version ${saved.version}. New bills use it; earlier bills keep theirs.`);
      setDraft(draftOf(saved));
      void qc.invalidateQueries({ queryKey: ['print-templates'] });
      void qc.invalidateQueries({ queryKey: ['print-template', id] });
    },
    onError: toast.error,
  });
  const remove = useMutation({
    mutationFn: () => tenantApi.del(`/print/templates/${id}`),
    onSuccess: () => (toast.success('Layout archived'), qc.invalidateQueries({ queryKey: ['print-templates'] }), onDeleted()),
    onError: (e) => (toast.error(e), setConfirmDelete(false)),
  });

  const invFields = useCustomFieldDefs('sales_invoice');
  const custFields = useCustomFieldDefs('customer');
  useEffect(() => {
    if (!printing) return;
    const done = () => setPrinting(false);
    window.addEventListener('afterprint', done);
    const timer = setTimeout(() => window.print(), 350);
    return () => { clearTimeout(timer); window.removeEventListener('afterprint', done); };
  }, [printing]);

  if (detail.isLoading || !draft) return <Skeleton className="h-[640px] rounded-panel" />;
  if (detail.isError) return <Panel><ErrorState error={detail.error} onRetry={() => detail.refetch()} /></Panel>;
  const s = draft.settings;
  const setS = (patch: Partial<TemplateSettings>) => setDraft({ ...draft, settings: { ...s, ...patch } });
  const setP = (patch: Partial<Paper>) => setDraft({ ...draft, paper: { ...draft.paper, ...patch } });
  const size = pageSize(draft.paper);
  const seller = { name: org.data?.legalName ?? org.data?.name, tradeName: org.data?.name, gstin: org.data?.gstin, composition: org.data?.gstScheme === 'composition', phone: org.data?.phone, email: org.data?.email, address: org.data?.address, logoUrl: org.data?.logoUrl };
  const sample = samplePayload(seller, biz.data?.upiId || 'yourshop@upi', t!.docType);
  if (t!.docType === 'sales_invoice' || t!.docType === 'credit_note') sample.terms = biz.data?.invoiceTerms;
  const realAllowed = t!.docType === 'sales_invoice';
  const customDefs = [
    ...(invFields.data ?? []).map((d) => ({ ...d, ref: `sales_invoice.${d.key}`, group: 'Bill' })),
    ...(custFields.data ?? []).map((d) => ({ ...d, ref: `customer.${d.key}`, group: 'Customer' })),
  ];
  sample.customFields = customDefs.map((d) => ({ ref: d.ref, label: d.label, printOnInvoice: d.printOnInvoice, value: d.type === 'dropdown' || d.type === 'multiselect' ? d.options?.[0] ?? 'Sample' : d.type === 'checkbox' ? 'Yes' : d.type === 'number' ? '12' : d.type === 'date' ? new Date().toLocaleDateString('en-IN') : `Sample ${d.label.toLowerCase()}` }));
  const cf = s.customFields ?? { show: true, keys: [] };
  const payload = realAllowed && source === 'real' && real.data ? real.data : sample;
  const tplForPreview = { paper: draft.paper, settings: s };
  const matchingProfile = profiles.find((p) => PROFILE_PAPER[p.kind] === draft.paper.preset && (p.kind !== 'custom' || p.widthMm === draft.paper.widthMm));

  return (
    <div className="grid gap-4 2xl:grid-cols-[370px_1fr] lg:grid-cols-[340px_1fr]">
      <Panel flush className="self-start">
        <div className="space-y-3 border-b border-line p-4">
          <Field label="Layout name">{(f) => <Input {...f} disabled={!editable} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />}</Field>
          <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-ink-3">
            <Badge tone="brand">{DOC_LABEL[t!.docType] ?? t!.docType}</Badge>
            <Badge>v{t!.version}</Badge>
            {dirty && <Badge tone="warning">Unsaved changes</Badge>}
          </div>
        </div>
        <fieldset disabled={!editable} className="max-h-[calc(100vh-290px)] overflow-y-auto">
          <Section title="Printer & paper" defaultOpen>
            <Field label="Printer profile" hint="Picks the paper for that printer">{(f) => (
              <Select {...f} value={matchingProfile?.id ?? ''} onChange={(e) => {
                const p = profiles.find((x) => x.id === e.target.value);
                if (!p) return;
                const preset = PROFILE_PAPER[p.kind];
                const thermal = PAPER_PRESETS[preset].thermal;
                setDraft({ ...draft, paper: { ...draft.paper, preset, widthMm: p.kind === 'custom' ? p.widthMm : undefined, marginMm: thermal ? 3 : draft.paper.marginMm > 5 ? draft.paper.marginMm : 10 } });
              }}>
                <option value="">{matchingProfile ? '' : 'No matching profile'}</option>
                {profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
            )}</Field>
            <Field label="Paper">{(f) => (
              <Select {...f} value={draft.paper.preset} onChange={(e) => setP({ preset: e.target.value as PaperPreset, widthMm: e.target.value === 'custom' ? draft.paper.widthMm ?? 100 : undefined })}>
                {(Object.keys(PAPER_PRESETS) as PaperPreset[]).map((p) => <option key={p} value={p}>{PRESET_LABEL[p]}</option>)}
              </Select>
            )}</Field>
            {draft.paper.preset === 'custom' && (
              <div className="grid grid-cols-2 gap-2">
                <Field label="Width (mm)">{(f) => <Input {...f} type="number" min={40} max={420} value={draft.paper.widthMm ?? ''} onChange={(e) => setP({ widthMm: Number(e.target.value) || undefined })} />}</Field>
                <Field label="Height (mm)" optional hint="Blank = continuous roll">{(f) => <Input {...f} type="number" min={40} max={600} value={draft.paper.heightMm ?? ''} onChange={(e) => setP({ heightMm: e.target.value ? Number(e.target.value) : null })} />}</Field>
              </div>
            )}
            {!size.thermal && (
              <Field label="Orientation">{(f) => <Select {...f} value={draft.paper.orientation} onChange={(e) => setP({ orientation: e.target.value as Paper['orientation'] })}><option value="portrait">Portrait</option><option value="landscape">Landscape</option></Select>}</Field>
            )}
            <Range label="Page margin" unit="mm" min={0} max={30} step={1} value={draft.paper.marginMm} onChange={(v) => setP({ marginMm: v })} />
          </Section>
          <Section title="Typography">
            <Field label="Font">{(f) => <Select {...f} value={s.fontFamily} onChange={(e) => setS({ fontFamily: e.target.value as TemplateSettings['fontFamily'] })}>{FONT_FAMILIES.map((x) => <option key={x}>{x}</option>)}</Select>}</Field>
            <Range label="Base size" unit="pt" min={6} max={14} step={0.5} value={s.baseFontPt} onChange={(v) => setS({ baseFontPt: v })} />
            <Range label="Line height" min={1} max={2} step={0.05} value={s.lineHeight} onChange={(v) => setS({ lineHeight: v })} />
            <label className="flex items-center justify-between gap-3 text-[13px]">
              <span className="text-ink-2">Accent colour <span className="block text-2xs text-ink-3">Headings and rules; thermal prints it black</span></span>
              <input type="color" value={s.accent} onChange={(e) => setS({ accent: e.target.value })} className="h-8 w-12 cursor-pointer rounded-control border border-line-strong bg-solid p-0.5" />
            </label>
          </Section>
          <Section title="Header">
            <Field label="Document title">{(f) => <Input {...f} value={s.header.title} maxLength={40} onChange={(e) => setS({ header: { ...s.header, title: e.target.value } })} />}</Field>
            <Field label="Alignment">{(f) => <Select {...f} value={s.header.align} onChange={(e) => setS({ header: { ...s.header, align: e.target.value as TemplateSettings['header']['align'] } })}><option value="split">Business left, details right</option><option value="left">Left</option><option value="center">Centred</option></Select>}</Field>
            <Checkbox label="Logo" description={seller.logoUrl ? undefined : 'Upload one in Organisation settings'} checked={s.header.showLogo} onChange={(e) => setS({ header: { ...s.header, showLogo: e.target.checked } })} />
            {s.header.showLogo && <Range label="Logo height" unit="mm" min={5} max={40} step={1} value={s.header.logoHeightMm} onChange={(v) => setS({ header: { ...s.header, logoHeightMm: v } })} />}
            <Toggles value={s.header} onChange={(h) => setS({ header: { ...s.header, ...h } })} items={[['showAddress', 'Address'], ['showGstin', 'GSTIN'], ['showPhone', 'Phone'], ['showEmail', 'Email']]} />
          </Section>
          <Section title="Customer block">
            <Toggles value={s.customer} onChange={(c) => setS({ customer: { ...s.customer, ...c } })} items={[['show', 'Show customer'], ['showGstin', 'Customer GSTIN'], ['showPhone', 'Phone'], ['showPlaceOfSupply', 'Place of supply']]} />
          </Section>
          <Section title="Item columns">
            <p className="text-2xs text-ink-3">Item name is always printed. On thermal rolls columns collapse into one line per item.</p>
            <Toggles value={s.columns} onChange={(c) => setS({ columns: { ...s.columns, ...c } })} items={COLUMN_KEYS.map((k) => [k, COLUMN_LABEL[k]])} />
            <ColumnOrder order={s.columnOrder} columns={s.columns} onChange={(columnOrder) => setS({ columnOrder })} />
          </Section>
          <Section title="Totals">
            <Toggles value={s.totals} onChange={(x) => setS({ totals: { ...s.totals, ...x } })} items={[['showTaxBreakup', 'GST rate-wise breakup'], ['showAmountInWords', 'Amount in words'], ['showSavings', '“You saved” vs MRP'], ['showPayments', 'Payments & change'], ['showLoyalty', 'Loyalty points']]} />
          </Section>
          <Section title="Custom fields">
            {!customDefs.length ? <p className="text-[12.5px] text-ink-3">No custom fields on bills or customers yet. Add them under <Link to="/app/customization?tab=fields" className="text-brand hover:underline">Customisation → Fields</Link>.</p> : (
              <>
                <Checkbox label="Print custom fields" checked={cf.show} onChange={(e) => setS({ customFields: { ...cf, show: e.target.checked } })} />
                {cf.show && customDefs.map((d) => (
                  <Checkbox key={d.ref} label={`${d.group}: ${d.label}`} description={d.printOnInvoice ? 'Always printed — flagged in Customisation' : undefined} disabled={d.printOnInvoice}
                    checked={d.printOnInvoice || cf.keys.includes(d.ref)} onChange={(e) => setS({ customFields: { ...cf, keys: e.target.checked ? [...cf.keys, d.ref] : cf.keys.filter((k) => k !== d.ref) } })} />
                ))}
              </>
            )}
          </Section>
          <Section title="Footer">
            <Toggles value={s.footer} onChange={(x) => setS({ footer: { ...s.footer, ...x } })} items={[['showUpiQr', 'UPI payment QR'], ['showInvoiceBarcode', 'Bill number barcode'], ['showSignature', 'Signature block (A4/A5)']]} />
            {s.footer.showUpiQr && !biz.data?.upiId && <p className="rounded-control bg-warning-soft px-2.5 py-1.5 text-[12px] text-warning">No UPI ID saved — the QR only prints once you add one in Organisation settings.</p>}
            <Field label="Terms" optional hint="Blank uses the terms from Organisation settings">{(f) => <textarea id={f.id} aria-describedby={f["aria-describedby"]} aria-invalid={f.invalid || undefined} rows={3} maxLength={1200} value={s.footer.terms} onChange={(e) => setS({ footer: { ...s.footer, terms: e.target.value } })} className="w-full rounded-control border border-line-strong bg-solid/90 px-3 py-2 text-[13px] focus:border-brand focus:ring-4 focus:ring-brand/15 focus:outline-none" />}</Field>
            <Field label="Closing note" optional>{(f) => <Input {...f} maxLength={200} value={s.footer.note} onChange={(e) => setS({ footer: { ...s.footer, note: e.target.value } })} />}</Field>
          </Section>
          <Section title="Layout & copies">
            <Field label="Table lines">{(f) => <Select {...f} value={s.border} onChange={(e) => setS({ border: e.target.value as TemplateSettings['border'] })}><option value="lines">Row lines</option><option value="grid">Full grid</option><option value="none">No lines</option></Select>}</Field>
            <Range label="Inner padding" unit="mm" min={0} max={20} step={1} value={s.paddingMm} onChange={(v) => setS({ paddingMm: v })} />
            <Range label="Print scale" unit="%" min={50} max={150} step={5} value={s.scalePercent} onChange={(v) => setS({ scalePercent: v })} />
            <Field label="Copies per print">{(f) => <Select {...f} value={s.copies} onChange={(e) => setS({ copies: Number(e.target.value) })}><option value={1}>1 — original</option><option value={2}>2 — original + duplicate</option><option value={3}>3 — triplicate</option></Select>}</Field>
          </Section>
          <Section title="Use">
            <Checkbox label={`Default for ${(DOC_LABEL[t!.docType] ?? t!.docType).toLowerCase()}`} description="New documents of this type print with it" checked={!!draft.isDefault} onChange={(e) => setDraft({ ...draft, isDefault: e.target.checked })} />
            {branches.length > 1 && (
              <div>
                <p className="mb-1 text-[12.5px] font-medium text-ink-2">Branches</p>
                <p className="mb-1.5 text-2xs text-ink-3">None ticked = available to every branch.</p>
                {branches.map((b) => <Checkbox key={b.id} label={b.name} checked={draft.branchIds?.includes(b.id) ?? false} onChange={(e) => setDraft({ ...draft, branchIds: e.target.checked ? [...(draft.branchIds ?? []), b.id] : (draft.branchIds ?? []).filter((x) => x !== b.id) })} />)}
              </div>
            )}
          </Section>
          <Section title="Version history" icon={<History className="size-3.5" />}>
            <ul className="space-y-1 text-[12.5px]">
              {detail.data!.versions.map((v) => <li key={v.version} className="flex justify-between"><span className="font-medium">Version {v.version}</span><span className="text-ink-3">{dateTime(v.createdAt)}</span></li>)}
            </ul>
          </Section>
        </fieldset>
        {editable && (
          <div className="flex flex-wrap items-center gap-2 border-t border-line bg-sunken/50 p-3">
            <Button size="sm" variant="ghost" icon={<Trash2 className="size-3.5" />} disabled={t!.isDefault} title={t!.isDefault ? 'Make another layout the default first' : undefined} onClick={() => setConfirmDelete(true)}>Archive</Button>
            <Button size="sm" variant="ghost" icon={<RotateCcw className="size-3.5" />} disabled={!dirty} onClick={() => setDraft(draftOf(t!))}>Discard</Button>
            <Button size="sm" variant="ghost" icon={<Copy className="size-3.5" />} onClick={() => setS(defaultSettings(draft.paper.preset, t!.docType))}>Reset to defaults</Button>
            <Button className="ml-auto" variant="primary" icon={<Save className="size-4" />} disabled={!dirty || draft.name.trim().length < 2} loading={save.isPending} onClick={() => save.mutate()}>Save v{t!.version + 1}</Button>
          </div>
        )}
      </Panel>

      <div className="glass flex min-h-[640px] flex-col overflow-hidden rounded-panel">
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5">
          {realAllowed ? <Tabs value={source} onChange={setSource} items={[{ value: 'sample', label: 'Sample bill' }, { value: 'real', label: realId ? `Last bill ${latest.data?.items[0]?.number ?? ''}` : 'Last bill (none yet)' }]} />
            : <span className="text-[12.5px] font-medium text-ink-2">Sample {(DOC_LABEL[t!.docType] ?? t!.docType).toLowerCase()}</span>}
          <span className="text-[12px] text-ink-3">{size.thermal ? `${size.widthMm} mm roll` : `${size.widthMm} × ${size.heightMm ?? '∞'} mm`}</span>
          <div className="ml-auto flex items-center gap-2">
            <div className="flex items-center rounded-control border border-line-strong/70 bg-solid/80">
              <button aria-label="Zoom out" className="p-2 text-ink-2 hover:text-ink" onClick={() => setZoom((z) => Math.max(0.4, +(z - 0.1).toFixed(1)))}><ZoomOut className="size-4" /></button>
              <span className="w-11 text-center text-[12px] tabular">{Math.round(zoom * 100)}%</span>
              <button aria-label="Zoom in" className="p-2 text-ink-2 hover:text-ink" onClick={() => setZoom((z) => Math.min(2, +(z + 0.1).toFixed(1)))}><ZoomIn className="size-4" /></button>
            </div>
            <Button icon={<Printer className="size-4" />} onClick={() => setPrinting(true)}>Print test</Button>
          </div>
        </div>
        {!SAMPLED_DOCS.includes(t!.docType) && <p className="border-b border-line bg-info-soft/70 px-4 py-2 text-[12.5px] text-info">Preview uses a sample sales bill to show paper, fonts and spacing. {DOC_LABEL[t!.docType]} content comes from its own screen when printed.</p>}
        {realAllowed && source === 'real' && !realId && <p className="border-b border-line bg-warning-soft/70 px-4 py-2 text-[12.5px] text-warning">There are no bills yet — showing the sample.</p>}
        <div className="flex-1 overflow-auto bg-[repeating-linear-gradient(45deg,rgb(20_24_50/0.025)_0_10px,transparent_10px_20px)] p-8">
          <motion.div layout className="mx-auto w-fit" style={{ zoom }} transition={{ type: 'spring', stiffness: 260, damping: 30 }}>
            <AnimatePresence mode="popLayout">
              <motion.div key={`${draft.paper.preset}-${draft.paper.orientation}`} initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}
                className="bg-white shadow-[0_24px_60px_-24px_rgb(20_24_50/0.5)] ring-1 ring-black/5">
                <InvoiceDocument data={payload} template={tplForPreview} sample={payload === sample} />
              </motion.div>
            </AnimatePresence>
          </motion.div>
        </div>
      </div>

      {printing && createPortal(
        <div className="gdf-print-root">
          <style>{`@page { size: ${size.widthMm}mm ${size.heightMm ?? 297}mm; margin: 0; } @media screen { .gdf-print-root { display: none; } } @media print { body > *:not(.gdf-print-root) { display: none !important; } }`}</style>
          <InvoiceDocument data={payload} template={tplForPreview} sample={payload === sample} />
        </div>,
        document.body,
      )}
      <Dialog open={confirmDelete} onClose={() => setConfirmDelete(false)} title={`Archive “${t!.name}”?`} tone="danger"
        footer={<><Button onClick={() => setConfirmDelete(false)}>Keep</Button><Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate()}>Archive</Button></>}>
        It is removed from the list. Bills already printed with it still reprint exactly as issued.
      </Dialog>
    </div>
  );
}

function Section({ title, children, defaultOpen, icon }: { title: string; children: ReactNode; defaultOpen?: boolean; icon?: ReactNode }) {
  const [open, setOpen] = useState(!!defaultOpen);
  return (
    <div className="border-b border-line last:border-0">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 px-4 py-3 text-left text-[13px] font-semibold hover:bg-brand-soft/30">
        {icon}{title}
        <ChevronDown className={cn('ml-auto size-4 text-ink-3 transition-transform duration-200', open && 'rotate-180')} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }} className="overflow-hidden">
            <div className="space-y-3 px-4 pb-4">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Range({ label, value, onChange, min, max, step, unit }: { label: string; value: number; onChange: (v: number) => void; min: number; max: number; step: number; unit?: string }) {
  return (
    <label className="block text-[13px]">
      <span className="flex justify-between text-ink-2">{label}<span className="font-medium text-ink tabular">{value}{unit ? ` ${unit}` : ''}</span></span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="mt-1 w-full accent-brand" />
    </label>
  );
}

const ORDER_LABEL: Record<OrderableColumn, string> = { sno: '#', item: 'Item', hsn: 'HSN / SAC', qty: 'Quantity', mrp: 'MRP', rate: 'Rate', discount: 'Discount', taxRate: 'GST rate', taxAmount: 'Tax amount', amount: 'Amount' };

/**
 * Left-to-right order of the item table on A4/A5. Drag a column, or focus it and press Alt+↑/↓
 * (the arrow buttons do the same). Hidden columns keep their place for when they are switched on.
 */
function ColumnOrder({ order, columns, onChange }: { order: readonly string[]; columns: TemplateSettings['columns']; onChange: (o: OrderableColumn[]) => void }) {
  const list = normalizeColumnOrder(order);
  const [dragging, setDragging] = useState<OrderableColumn | null>(null);
  const [announce, setAnnounce] = useState('');
  const shown = (k: OrderableColumn) => k === 'item' || Boolean((columns as Record<string, boolean>)[k]);
  const move = (k: OrderableColumn, dir: -1 | 1) => {
    const next = moveColumn(list, k, dir);
    if (next.join() === list.join()) return;
    onChange(next);
    setAnnounce(`${ORDER_LABEL[k]} moved to position ${next.indexOf(k) + 1} of ${next.length}`);
    requestAnimationFrame(() => document.getElementById(`col-order-${k}`)?.focus());
  };
  const dropOn = (target: OrderableColumn) => {
    if (!dragging || dragging === target) return;
    const next = list.filter((k) => k !== dragging);
    next.splice(next.indexOf(target) + (list.indexOf(dragging) < list.indexOf(target) ? 1 : 0), 0, dragging);
    onChange(next);
    setAnnounce(`${ORDER_LABEL[dragging]} moved to position ${next.indexOf(dragging) + 1}`);
  };
  return (
    <div>
      <p id="col-order-help" className="mb-1.5 text-2xs text-ink-3">Column order (A4 / A5): drag, or focus a column and press Alt + ↑ / ↓.</p>
      <ol aria-describedby="col-order-help" className="space-y-1">
        {list.map((k, i) => (
          <li key={k} id={`col-order-${k}`} tabIndex={0} draggable aria-label={`${ORDER_LABEL[k]}, position ${i + 1} of ${list.length}${shown(k) ? '' : ', hidden'}`}
            onDragStart={(e) => { setDragging(k); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', k); }}
            onDragEnd={() => setDragging(null)}
            onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; }}
            onDrop={(e) => { e.preventDefault(); dropOn(k); setDragging(null); }}
            onKeyDown={(e) => { if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); move(k, e.key === 'ArrowUp' ? -1 : 1); } }}
            className={cn('flex cursor-grab items-center gap-2 rounded-[8px] border border-line bg-solid/80 px-2 py-1 text-[12.5px] focus-visible:ring-4 focus-visible:ring-brand/20 focus-visible:outline-none', dragging === k && 'opacity-50', !shown(k) && 'text-ink-3')}>
            <GripVertical className="size-3.5 text-ink-3" aria-hidden />
            <span className="flex-1">{ORDER_LABEL[k]}{!shown(k) && <span className="ml-1 text-2xs">(hidden)</span>}</span>
            <button type="button" tabIndex={-1} aria-label={`Move ${ORDER_LABEL[k]} up`} disabled={i === 0} onClick={() => move(k, -1)} className="rounded p-0.5 hover:bg-brand-soft disabled:opacity-30"><ArrowUp className="size-3.5" /></button>
            <button type="button" tabIndex={-1} aria-label={`Move ${ORDER_LABEL[k]} down`} disabled={i === list.length - 1} onClick={() => move(k, 1)} className="rounded p-0.5 hover:bg-brand-soft disabled:opacity-30"><ArrowDown className="size-3.5" /></button>
          </li>
        ))}
      </ol>
      <p aria-live="polite" className="sr-only">{announce}</p>
    </div>
  );
}

function Toggles<T extends Record<string, unknown>>({ value, onChange, items }: { value: T; onChange: (patch: Partial<T>) => void; items: readonly (readonly [string, string])[] }) {
  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-2">
      {items.map(([k, label]) => <Checkbox key={k} label={label} checked={Boolean(value[k])} onChange={(e) => onChange({ [k]: e.target.checked } as Partial<T>)} />)}
    </div>
  );
}

// ---------------------------------------------------------------- create & profiles

function NewTemplateDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (t: Template) => void }) {
  const [name, setName] = useState('');
  const [docType, setDocType] = useState('sales_invoice');
  const [preset, setPreset] = useState<PaperPreset>('A4');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const create = useMutation({
    mutationFn: () => tenantApi.post<Template>('/print/templates', { name, docType, paper: { preset, orientation: 'portrait', marginMm: PAPER_PRESETS[preset].thermal ? 3 : 10, ...(preset === 'custom' ? { widthMm: 100 } : {}) }, settings: defaultSettings(preset, docType) }),
    onSuccess: (t) => (toast.success(`${t.name} created`), onCreated(t)),
    onError: (e) => (e instanceof ApiError && e.details?.fields ? setErrors(e.details.fields) : toast.error(e)),
  });
  return (
    <Dialog open onClose={onClose} title="New layout"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={name.trim().length < 2} loading={create.isPending} onClick={() => create.mutate()}>Create</Button></>}>
      <div className="grid gap-3">
        <Field label="Name" error={errors.name}>{(f) => <Input {...f} autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Wholesale A4 with HSN" />}</Field>
        <Field label="Document">{(f) => <Select {...f} value={docType} onChange={(e) => setDocType(e.target.value)}>{Object.entries(DOC_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>}</Field>
        <Field label="Paper" hint="Starts with sensible defaults for this paper">{(f) => <Select {...f} value={preset} onChange={(e) => setPreset(e.target.value as PaperPreset)}>{(Object.keys(PAPER_PRESETS) as PaperPreset[]).map((p) => <option key={p} value={p}>{PRESET_LABEL[p]}</option>)}</Select>}</Field>
      </div>
    </Dialog>
  );
}

function ProfilesPanel({ profiles, editable }: { profiles: Profile[]; editable: boolean }) {
  const qc = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<Profile['kind']>('thermal_80');
  const [widthMm, setWidthMm] = useState(100);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const add = useMutation({
    mutationFn: () => tenantApi.post('/print/profiles', { name, kind, ...(kind === 'custom' ? { widthMm } : {}) }),
    onSuccess: () => (toast.success('Printer profile added'), qc.invalidateQueries({ queryKey: ['print-templates'] }), setAdding(false), setName('')),
    onError: (e) => (e instanceof ApiError && e.details?.fields ? setErrors(e.details.fields) : toast.error(e)),
  });
  const del = useMutation({ mutationFn: (id: string) => tenantApi.del(`/print/profiles/${id}`), onSuccess: () => qc.invalidateQueries({ queryKey: ['print-templates'] }), onError: toast.error });
  return (
    <Panel flush title="Printer profiles" actions={editable && <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => setAdding(true)}>Add</Button>}>
      <ul className="divide-y divide-line">
        {profiles.map((p) => (
          <li key={p.id} className="group flex items-center gap-2 px-4 py-2.5 text-[13px]">
            <Printer className="size-4 text-ink-3" />
            <span className="min-w-0 flex-1"><span className="block truncate font-medium">{p.name}</span><span className="block text-2xs text-ink-3">{p.kind === 'custom' ? `${p.widthMm} mm` : PRESET_LABEL[PROFILE_PAPER[p.kind]]}{p.charsPerLine ? ` · ${p.charsPerLine} chars` : ''}</span></span>
            {p.isDefault && <Badge tone="brand">Default</Badge>}
            {editable && !p.isDefault && <button aria-label={`Remove ${p.name}`} onClick={() => del.mutate(p.id)} className="rounded p-1 text-ink-3 opacity-0 transition group-hover:opacity-100 hover:text-danger focus:opacity-100"><Trash2 className="size-3.5" /></button>}
          </li>
        ))}
      </ul>
      <p className="border-t border-line px-4 py-2.5 text-2xs leading-4 text-ink-3">Browser printing works with any installed printer. Silent printing and cash-drawer kick need the local print connector with an ESC/POS-compatible device.</p>
      <Dialog open={adding} onClose={() => setAdding(false)} title="Add printer profile"
        footer={<><Button onClick={() => setAdding(false)}>Cancel</Button><Button variant="primary" disabled={name.trim().length < 2} loading={add.isPending} onClick={() => add.mutate()}>Add</Button></>}>
        <div className="grid gap-3">
          <Field label="Name" error={errors.name}>{(f) => <Input {...f} autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Billing counter 2" />}</Field>
          <Field label="Printer type">{(f) => <Select {...f} value={kind} onChange={(e) => setKind(e.target.value as Profile['kind'])}><option value="thermal_80">80 mm thermal</option><option value="thermal_58">58 mm thermal</option><option value="laser_a4">A4 laser / inkjet</option><option value="laser_a5">A5</option><option value="custom">Custom width</option></Select>}</Field>
          {kind === 'custom' && <Field label="Paper width (mm)" error={errors.widthMm}>{(f) => <Input {...f} type="number" min={40} max={420} value={widthMm} onChange={(e) => setWidthMm(Number(e.target.value))} />}</Field>}
        </div>
      </Dialog>
    </Panel>
  );
}
