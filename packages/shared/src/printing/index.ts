/**
 * Document template settings: a declarative, validated description of a printed document.
 * Rendered by the web app (HTML + print CSS, browser print / save as PDF) and by the API's
 * ESC/POS encoder for thermal printers. Never contains code.
 */
import { z } from 'zod';

export const PAPER_PRESETS = {
  '58mm': { widthMm: 58, heightMm: null, thermal: true, charsPerLine: 32 },
  '80mm': { widthMm: 80, heightMm: null, thermal: true, charsPerLine: 48 },
  A4: { widthMm: 210, heightMm: 297, thermal: false, charsPerLine: 0 },
  A5: { widthMm: 148, heightMm: 210, thermal: false, charsPerLine: 0 },
  letter: { widthMm: 216, heightMm: 279, thermal: false, charsPerLine: 0 },
  custom: { widthMm: 0, heightMm: null, thermal: false, charsPerLine: 0 },
} as const;
export type PaperPreset = keyof typeof PAPER_PRESETS;

export const FONT_FAMILIES = ['Inter', 'Source Serif', 'IBM Plex Mono', 'Noto Sans', 'System'] as const;

export const COLUMN_KEYS = ['sno', 'sku', 'hsn', 'qty', 'unit', 'mrp', 'rate', 'discount', 'taxRate', 'taxAmount', 'amount'] as const;

/**
 * Item-table columns that can be reordered. `item` (the name, always printed) is placed like any
 * other column; SKU prints under the item name and the unit next to the quantity, so they follow those.
 */
export const ORDERABLE_COLUMNS = ['sno', 'item', 'hsn', 'qty', 'mrp', 'rate', 'discount', 'taxRate', 'taxAmount', 'amount'] as const;
export type OrderableColumn = (typeof ORDERABLE_COLUMNS)[number];

/** Keeps a saved order valid: drops unknown and repeated keys and appends any column missing from it. */
export function normalizeColumnOrder(order: readonly string[] | undefined | null): OrderableColumn[] {
  const known = new Set<string>(ORDERABLE_COLUMNS);
  const out: OrderableColumn[] = [];
  for (const k of order ?? []) if (known.has(k) && !out.includes(k as OrderableColumn)) out.push(k as OrderableColumn);
  for (const k of ORDERABLE_COLUMNS) if (!out.includes(k)) out.push(k);
  return out;
}

/** Moves one column up (-1) or down (+1); returns a new array. */
export function moveColumn(order: readonly OrderableColumn[], key: OrderableColumn, by: -1 | 1): OrderableColumn[] {
  const list = normalizeColumnOrder(order);
  const i = list.indexOf(key);
  const j = i + by;
  if (i < 0 || j < 0 || j >= list.length) return list;
  [list[i], list[j]] = [list[j]!, list[i]!];
  return list;
}

export const templateSettingsSchema = z.object({
  fontFamily: z.enum(FONT_FAMILIES).default('Inter'),
  baseFontPt: z.number().min(6).max(14).default(9),
  lineHeight: z.number().min(1).max(2).default(1.35),
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#1f2937'),
  header: z.object({
    title: z.string().max(40).default('Tax Invoice'),
    align: z.enum(['left', 'center', 'split']).default('split'),
    showLogo: z.boolean().default(true),
    logoHeightMm: z.number().min(5).max(40).default(14),
    showAddress: z.boolean().default(true),
    showGstin: z.boolean().default(true),
    showPhone: z.boolean().default(true),
    showEmail: z.boolean().default(false),
  }).default({ title: 'Tax Invoice', align: 'split', showLogo: true, logoHeightMm: 14, showAddress: true, showGstin: true, showPhone: true, showEmail: false }),
  customer: z.object({ show: z.boolean().default(true), showGstin: z.boolean().default(true), showPhone: z.boolean().default(true), showPlaceOfSupply: z.boolean().default(true) })
    .default({ show: true, showGstin: true, showPhone: true, showPlaceOfSupply: true }),
  columns: z.object(Object.fromEntries(COLUMN_KEYS.map((k) => [k, z.boolean().default(!['sku', 'unit', 'mrp', 'taxAmount'].includes(k))])) as Record<(typeof COLUMN_KEYS)[number], z.ZodDefault<z.ZodBoolean>>)
    .default(Object.fromEntries(COLUMN_KEYS.map((k) => [k, !['sku', 'unit', 'mrp', 'taxAmount'].includes(k)])) as Record<(typeof COLUMN_KEYS)[number], boolean>),
  totals: z.object({
    showTaxBreakup: z.boolean().default(true),
    showAmountInWords: z.boolean().default(true),
    showSavings: z.boolean().default(true),
    showPayments: z.boolean().default(true),
    showLoyalty: z.boolean().default(true),
  }).default({ showTaxBreakup: true, showAmountInWords: true, showSavings: true, showPayments: true, showLoyalty: true }),
  footer: z.object({
    showUpiQr: z.boolean().default(true),
    showInvoiceBarcode: z.boolean().default(false),
    showSignature: z.boolean().default(true),
    terms: z.string().max(1200).default(''),
    note: z.string().max(200).default('Thank you. Visit again.'),
  }).default({ showUpiQr: true, showInvoiceBarcode: false, showSignature: true, terms: '', note: 'Thank you. Visit again.' }),
  /** Org custom fields printed under the customer block. `keys` empty = fields flagged "print on invoice". Refs look like `sales_invoice.po_ref`. */
  /** Left-to-right order of the item table columns (saved with each template version). */
  columnOrder: z.array(z.string().max(20)).max(30).default([...ORDERABLE_COLUMNS]).transform((v) => normalizeColumnOrder(v)),
  customFields: z.object({ show: z.boolean().default(true), keys: z.array(z.string().regex(/^(sales_invoice|customer)\.[a-z][a-z0-9_]{1,39}$/)).max(20).default([]) }).default({ show: true, keys: [] }),
  border: z.enum(['none', 'lines', 'grid']).default('lines'),
  paddingMm: z.number().min(0).max(20).default(0),
  copies: z.number().int().min(1).max(3).default(1),
  scalePercent: z.number().int().min(50).max(150).default(100),
});
export type TemplateSettings = z.infer<typeof templateSettingsSchema>;

export const paperSchema = z.object({
  preset: z.enum(['58mm', '80mm', 'A4', 'A5', 'letter', 'custom']),
  widthMm: z.number().min(40).max(420).optional(),
  heightMm: z.number().min(40).max(600).optional().nullable(),
  orientation: z.enum(['portrait', 'landscape']).default('portrait'),
  marginMm: z.number().min(0).max(30).default(8),
});
export type Paper = z.infer<typeof paperSchema>;

/** Resolved page size in mm; thermal rolls have no fixed height. */
export function pageSize(p: Paper): { widthMm: number; heightMm: number | null; thermal: boolean } {
  const preset = PAPER_PRESETS[p.preset];
  let w = p.preset === 'custom' ? p.widthMm ?? 100 : preset.widthMm;
  let h = p.preset === 'custom' ? p.heightMm ?? null : preset.heightMm;
  if (p.orientation === 'landscape' && h) [w, h] = [h, w];
  return { widthMm: w, heightMm: h, thermal: preset.thermal };
}

/** Default printed title for each document type. */
export const DOC_TITLES: Record<string, string> = {
  sales_invoice: 'Tax Invoice', credit_note: 'Credit Note', purchase_order: 'Purchase Order', quotation: 'Quotation',
  delivery_challan: 'Delivery Challan', receipt: 'Payment Receipt', kot: 'KOT', job_card: 'Job Card', payslip: 'Payslip',
};

/** Sensible starting templates per paper; thermal drops columns that cannot fit. */
export function defaultSettings(preset: PaperPreset, docType = 'sales_invoice'): TemplateSettings {
  const base = templateSettingsSchema.parse({});
  const thermal = PAPER_PRESETS[preset].thermal;
  if (docType === 'kot') {
    return { ...base, baseFontPt: 11, header: { ...base.header, title: 'KOT', showLogo: false, showAddress: false, showGstin: false, showPhone: false, align: 'center' }, customer: { ...base.customer, show: false }, columns: Object.fromEntries(COLUMN_KEYS.map((k) => [k, k === 'qty'])) as TemplateSettings['columns'], totals: { showTaxBreakup: false, showAmountInWords: false, showSavings: false, showPayments: false, showLoyalty: false }, footer: { ...base.footer, showUpiQr: false, showSignature: false, note: '' } };
  }
  const title = DOC_TITLES[docType] ?? 'Tax Invoice';
  if (docType === 'delivery_challan') return { ...base, header: { ...base.header, title }, columns: { ...base.columns, rate: false, discount: false, taxRate: false, unit: true }, totals: { ...base.totals, showTaxBreakup: false, showSavings: false, showPayments: false, showLoyalty: false }, footer: { ...base.footer, showUpiQr: false, note: '' } };
  if (!thermal) return { ...base, header: { ...base.header, title } };
  if (docType === 'receipt') return { ...base, baseFontPt: preset === '58mm' ? 8 : 9, border: 'none', header: { ...base.header, title, align: 'center', logoHeightMm: 10 }, footer: { ...base.footer, showUpiQr: false, showSignature: false } };
  return {
    ...base,
    baseFontPt: preset === '58mm' ? 8 : 9,
    border: 'none',
    header: { ...base.header, align: 'center', logoHeightMm: 10, showEmail: false },
    columns: { ...base.columns, sno: false, hsn: false, discount: false, taxRate: false, rate: true },
    footer: { ...base.footer, showSignature: false },
  };
}
