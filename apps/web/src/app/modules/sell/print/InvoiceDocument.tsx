import JsBarcode from 'jsbarcode';
import QRCode from 'qrcode';
import { Fragment, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { amountInWords, INDIAN_STATES } from '@godevsflow/shared/billing';
import { formatMoney } from '@godevsflow/shared/money';
import { pageSize, templateSettingsSchema, type Paper, type TemplateSettings } from '@godevsflow/shared/printing';
import type { Address } from '../../../types';
import type { Invoice } from '../shared';

/**
 * Print renderer for sales documents. Output is deliberately print-safe: black on white, no
 * translucency or shadows, sizes in mm/pt so that what is previewed is what the printer gets.
 * All amounts come from the server; this component only lays them out.
 */

export interface Seller { name?: string; tradeName?: string; gstin?: string; phone?: string; email?: string; address?: Address; branchName?: string; logoUrl?: string }
export interface PrintTemplate { templateId?: string; name?: string; version?: number; paper: Paper; settings: TemplateSettings }
/** Org custom fields resolved by the server (`ref` is `sales_invoice.<key>` or `customer.<key>`). */
export interface PrintableCustomField { ref: string; label: string; value: string; printOnInvoice: boolean }
export interface PrintPayload { invoice: Invoice; template: PrintTemplate | null; seller: Seller; upiId?: string; terms?: string; customFields?: PrintableCustomField[] }

const FONT_STACK: Record<TemplateSettings['fontFamily'], string> = {
  Inter: "'Inter Variable', Inter, 'Helvetica Neue', Arial, sans-serif",
  'Source Serif': "'Source Serif 4', 'Source Serif Pro', Georgia, 'Times New Roman', serif",
  'IBM Plex Mono': "'IBM Plex Mono', 'JetBrains Mono Variable', 'Courier New', monospace",
  'Noto Sans': "'Noto Sans', 'Noto Sans Tamil', 'Noto Sans Devanagari', Arial, sans-serif",
  System: "system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif",
};

const COPY_LABELS = ['Original for recipient', 'Duplicate for transporter', 'Triplicate for supplier'];

const num = (minor: number | undefined) => formatMoney(minor ?? 0).replace('₹', '');
const rs = (minor: number | undefined) => formatMoney(minor ?? 0);
const q = (milli: number) => (milli / 1000).toLocaleString('en-IN', { maximumFractionDigits: 3 });
const rate = (r?: number) => `${((r ?? 0) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}%`;
const stateName = (code?: string) => INDIAN_STATES.find((s) => s.code === code)?.name;
const addressLines = (a?: Address) => [a?.line1, a?.line2, [a?.city, a?.state, a?.postalCode].filter(Boolean).join(', ')].filter(Boolean) as string[];

export function resolveTemplate(t: PrintTemplate | null): PrintTemplate {
  return t ? { ...t, settings: templateSettingsSchema.parse(t.settings ?? {}) } : { paper: { preset: 'A4', orientation: 'portrait', marginMm: 10 }, settings: templateSettingsSchema.parse({}) };
}

function useQr(text: string | null) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    if (!text) return setUrl(null);
    QRCode.toDataURL(text, { margin: 0, errorCorrectionLevel: 'M', width: 240, color: { dark: '#000000', light: '#ffffff' } }).then((u) => live && setUrl(u), () => live && setUrl(null));
    return () => { live = false; };
  }, [text]);
  return url;
}

function Barcode({ value, heightMm }: { value: string; heightMm: number }) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    try {
      JsBarcode(ref.current, value, { format: 'CODE128', displayValue: false, margin: 0, height: 40, width: 1.4, background: '#ffffff', lineColor: '#000000' });
    } catch { /* unencodable value: leave blank */ }
  }, [value]);
  return <svg ref={ref} style={{ height: `${heightMm}mm`, maxWidth: '100%' }} aria-label={`Barcode ${value}`} />;
}

export function InvoiceDocument({ data, template: tpl, sample }: { data: PrintPayload; template?: PrintTemplate | null; sample?: boolean }) {
  const t = resolveTemplate(tpl ?? data.template);
  const s = t.settings;
  const { widthMm, heightMm, thermal } = pageSize(t.paper);
  const narrow = thermal || widthMm < 120;
  const inv = data.invoice;
  const upiAmount = inv.kind === 'invoice' ? (inv.balanceMinor > 0 ? inv.balanceMinor : inv.totalMinor) : 0;
  const upiText = s.footer.showUpiQr && data.upiId && inv.kind === 'invoice' && inv.status !== 'void'
    ? `upi://pay?pa=${encodeURIComponent(data.upiId)}&pn=${encodeURIComponent(data.seller.tradeName ?? data.seller.name ?? '')}&am=${(upiAmount / 100).toFixed(2)}&cu=INR&tn=${encodeURIComponent(inv.number)}`
    : null;
  const qr = useQr(upiText);

  const page: CSSProperties = {
    width: `${widthMm}mm`,
    minHeight: heightMm ? `${heightMm}mm` : undefined,
    padding: `${t.paper.marginMm ?? 0}mm`,
    boxSizing: 'border-box',
    background: '#fff',
    color: '#000',
    fontFamily: FONT_STACK[s.fontFamily],
    fontSize: `${s.baseFontPt}pt`,
    lineHeight: s.lineHeight,
    WebkitPrintColorAdjust: 'exact',
    printColorAdjust: 'exact',
  };
  const copies = Math.max(1, Math.min(3, s.copies));
  return (
    <div className="gdf-doc-set">
      {Array.from({ length: copies }).map((_, i) => (
        <div key={i} className="gdf-doc" style={{ ...page, breakAfter: i < copies - 1 && !thermal ? 'page' : undefined, borderBottom: thermal && i < copies - 1 ? '1px dashed #000' : undefined }}>
          <div style={{ zoom: s.scalePercent / 100, padding: `${s.paddingMm}mm` }}>
            {sample && <div style={{ border: '1px dashed #999', color: '#555', textAlign: 'center', fontSize: '7pt', padding: '1mm', marginBottom: '2mm', letterSpacing: '0.08em' }}>SAMPLE DATA — PREVIEW ONLY</div>}
            {copies > 1 && <div style={{ textAlign: 'right', fontSize: '7pt', fontStyle: 'italic' }}>{COPY_LABELS[i]}</div>}
            <Body data={data} s={s} narrow={narrow} qr={qr} />
          </div>
        </div>
      ))}
    </div>
  );
}

function Body({ data, s, narrow, qr }: { data: PrintPayload; s: TemplateSettings; narrow: boolean; qr: string | null }) {
  const inv = data.invoice;
  const seller = data.seller;
  const isCn = inv.kind === 'credit_note';
  const isQuote = inv.kind === 'quotation';
  const title = isCn && /invoice/i.test(s.header.title) ? 'Credit Note' : isQuote && /invoice/i.test(s.header.title) ? 'Quotation' : s.header.title;
  const rule = s.border === 'none' ? 'none' : `0.3mm solid ${s.accent}`;
  const hair = s.border === 'none' ? 'none' : '0.15mm solid #000';
  const dash = '0.2mm dashed #000';
  const align = s.header.align === 'center' || narrow ? 'center' : 'left';

  const sellerBlock = (
    <div style={{ textAlign: align }}>
      {s.header.showLogo && seller.logoUrl && <img src={seller.logoUrl} alt="" style={{ height: `${s.header.logoHeightMm}mm`, maxWidth: '100%', objectFit: 'contain', display: 'inline-block', marginBottom: '1mm' }} />}
      <div style={{ fontWeight: 700, fontSize: '1.35em', color: s.accent, letterSpacing: '-0.01em' }}>{seller.tradeName ?? seller.name}</div>
      {seller.name && seller.tradeName && seller.name !== seller.tradeName && <div style={{ fontSize: '0.9em' }}>{seller.name}</div>}
      {s.header.showAddress && addressLines(seller.address).map((l) => <div key={l} style={{ fontSize: '0.9em' }}>{l}</div>)}
      {s.header.showPhone && seller.phone && <div style={{ fontSize: '0.9em' }}>Ph: {seller.phone}</div>}
      {s.header.showEmail && seller.email && <div style={{ fontSize: '0.9em' }}>{seller.email}</div>}
      {s.header.showGstin && seller.gstin && <div style={{ fontSize: '0.9em', fontWeight: 600 }}>GSTIN: {seller.gstin}</div>}
    </div>
  );
  const docMeta = (
    <div style={{ textAlign: narrow ? 'center' : 'right' }}>
      <div style={{ fontWeight: 700, fontSize: narrow ? '1.1em' : '1.4em', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{title}</div>
      <div>No: <b>{inv.number}</b></div>
      <div>Date: {new Date(inv.date).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', ...(narrow ? { hour: '2-digit', minute: '2-digit' } : {}) })}</div>
      {isCn && inv.originalNumber && <div>Against: {inv.originalNumber}</div>}
      {isQuote && inv.validUntil && <div>Valid until: {new Date(inv.validUntil).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</div>}
      {inv.status === 'void' && <div style={{ fontWeight: 700, border: '0.3mm solid #000', display: 'inline-block', padding: '0 2mm', marginTop: '1mm' }}>VOID</div>}
    </div>
  );

  // Custom fields: those flagged "print on invoices", plus any the template picks explicitly.
  const picked = new Set(s.customFields?.keys ?? []);
  const shownCustom = s.customFields?.show === false ? [] : (data.customFields ?? []).filter((f) => f.value && (f.printOnInvoice || picked.has(f.ref)));
  const customBlock = shownCustom.length ? (
    <div style={{ marginTop: '1.5mm', fontSize: '0.9em', display: 'grid', gridTemplateColumns: narrow ? '1fr' : 'repeat(3, minmax(0, 1fr))', gap: '0.5mm 4mm', textAlign: narrow ? 'center' : 'left' }}>
      {shownCustom.map((f) => <div key={f.ref}><span style={{ fontWeight: 600 }}>{f.label}:</span> {f.value}</div>)}
    </div>
  ) : null;

  const c = s.customer;
  const pos = inv.placeOfSupply ?? inv.customer?.stateCode;
  const customerBlock = c.show && (inv.customer?.name || inv.customer?.gstin) ? (
    <div style={{ marginTop: '2mm', fontSize: '0.95em' }}>
      <div style={{ fontSize: '0.8em', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Bill to</div>
      <div style={{ fontWeight: 600 }}>{inv.customer?.name ?? 'Walk-in customer'}</div>
      {inv.customer?.address && <div>{inv.customer.address}</div>}
      {c.showPhone && inv.customer?.phone && <div>Ph: {inv.customer.phone}</div>}
      {c.showGstin && inv.customer?.gstin && <div>GSTIN: {inv.customer.gstin}</div>}
      {c.showPlaceOfSupply && pos && <div>Place of supply: {stateName(pos) ?? pos} ({pos})</div>}
    </div>
  ) : null;

  const col = s.columns;
  const cols: { key: string; label: string; right?: boolean; render: (l: Invoice['lines'][number], i: number) => ReactNode }[] = [
    ...(col.sno ? [{ key: 'sno', label: '#', render: (_: unknown, i: number) => i + 1 }] : []),
    { key: 'name', label: 'Item', render: (l) => (
      <>
        <div style={{ fontWeight: 500 }}>{l.name}</div>
        {col.sku && l.sku && <div style={{ fontSize: '0.85em' }}>{l.sku}</div>}
        {!!l.batches?.length && <div style={{ fontSize: '0.85em' }}>{l.batches.map((b) => `B:${b.batchNo}${b.expiryDate ? ` Exp ${new Date(b.expiryDate).toLocaleDateString('en-IN', { month: '2-digit', year: '2-digit' })}` : ''}`).join(', ')}</div>}
        {!!l.serialNos?.length && <div style={{ fontSize: '0.85em' }}>S/N: {l.serialNos.join(', ')}</div>}
        {l.note && <div style={{ fontSize: '0.85em', fontStyle: 'italic' }}>{l.note}</div>}
      </>
    ) },
    ...(col.hsn ? [{ key: 'hsn', label: 'HSN', render: (l: Invoice['lines'][number]) => l.hsn ?? '' }] : []),
    ...(col.qty ? [{ key: 'qty', label: 'Qty', right: true, render: (l: Invoice['lines'][number]) => `${q(l.qtyMilli)}${col.unit && l.unit ? ` ${l.unit}` : ''}` }] : []),
    ...(col.mrp ? [{ key: 'mrp', label: 'MRP', right: true, render: (l: Invoice['lines'][number]) => (l.mrpMinor ? num(l.mrpMinor) : '') }] : []),
    ...(col.rate ? [{ key: 'rate', label: 'Rate', right: true, render: (l: Invoice['lines'][number]) => num(l.unitPriceMinor) }] : []),
    ...(col.discount ? [{ key: 'disc', label: 'Disc', right: true, render: (l: Invoice['lines'][number]) => (l.discountMinor ? num(l.discountMinor) : '') }] : []),
    ...(col.taxRate ? [{ key: 'tax', label: 'GST', right: true, render: (l: Invoice['lines'][number]) => rate(l.taxRate) }] : []),
    ...(col.taxAmount ? [{ key: 'taxamt', label: 'Tax', right: true, render: (l: Invoice['lines'][number]) => num((l.cgstMinor ?? 0) + (l.sgstMinor ?? 0) + (l.igstMinor ?? 0) + (l.cessMinor ?? 0)) }] : []),
    ...(col.amount ? [{ key: 'amount', label: 'Amount', right: true, render: (l: Invoice['lines'][number]) => num(l.totalMinor) }] : []),
  ];
  const cell = (right?: boolean): CSSProperties => ({ padding: '0.8mm 1mm', textAlign: right ? 'right' : 'left', verticalAlign: 'top', border: s.border === 'grid' ? hair : undefined, borderBottom: s.border === 'lines' ? '0.1mm solid #bbb' : s.border === 'grid' ? hair : undefined, fontVariantNumeric: 'tabular-nums' });

  const lineTable = narrow ? (
    <div style={{ borderTop: dash, borderBottom: dash, padding: '1mm 0', marginTop: '2mm' }}>
      {inv.lines.map((l, i) => (
        <div key={i} style={{ padding: '0.6mm 0' }}>
          <div style={{ fontWeight: 500 }}>{col.sno ? `${i + 1}. ` : ''}{l.name}</div>
          {(l.batches?.length || l.serialNos?.length) ? <div style={{ fontSize: '0.85em' }}>{[...(l.batches ?? []).map((b) => `B:${b.batchNo}`), ...(l.serialNos ?? [])].join(', ')}</div> : null}
          {l.note && <div style={{ fontSize: '0.85em', fontStyle: 'italic' }}>{l.note}</div>}
          <div style={{ display: 'flex', justifyContent: 'space-between', fontVariantNumeric: 'tabular-nums' }}>
            <span>{q(l.qtyMilli)}{col.rate ? ` × ${num(l.unitPriceMinor)}` : ''}{col.taxRate ? ` @${rate(l.taxRate)}` : ''}{col.discount && l.discountMinor ? ` −${num(l.discountMinor)}` : ''}</span>
            <span>{num(l.totalMinor)}</span>
          </div>
        </div>
      ))}
    </div>
  ) : (
    <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: '3mm' }}>
      <thead>
        <tr>{cols.map((cl) => <th key={cl.key} style={{ ...cell(cl.right), fontWeight: 700, fontSize: '0.88em', borderTop: rule, borderBottom: rule, color: s.accent, textTransform: 'uppercase', letterSpacing: '0.03em' }}>{cl.label}</th>)}</tr>
      </thead>
      <tbody>
        {inv.lines.map((l, i) => <tr key={i} style={{ breakInside: 'avoid' }}>{cols.map((cl) => <td key={cl.key} style={cell(cl.right)}>{cl.render(l, i)}</td>)}</tr>)}
      </tbody>
    </table>
  );

  const savings = s.totals.showSavings ? inv.lines.reduce((a, l) => a + Math.max(0, Math.round(((l.mrpMinor ?? 0) * l.qtyMilli) / 1000) - l.totalMinor), 0) : 0;
  const row = (label: ReactNode, value: ReactNode, strong?: boolean) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '3mm', fontWeight: strong ? 700 : 400, fontSize: strong ? '1.2em' : undefined, borderTop: strong ? rule === 'none' ? dash : rule : undefined, paddingTop: strong ? '1mm' : undefined, marginTop: strong ? '1mm' : undefined, fontVariantNumeric: 'tabular-nums' }}>
      <span>{label}</span><span>{value}</span>
    </div>
  );
  const totals = (
    <div style={{ minWidth: narrow ? undefined : '65mm' }}>
      {row('Subtotal', num(inv.subtotalMinor))}
      {inv.discountMinor > 0 && row('Discount', `−${num(inv.discountMinor)}`)}
      {row('Taxable value', num(inv.taxableMinor))}
      {inv.interState ? row('IGST', num(inv.igstMinor)) : <>{row('CGST', num(inv.cgstMinor))}{row('SGST', num(inv.sgstMinor))}</>}
      {inv.cessMinor > 0 && row('Cess', num(inv.cessMinor))}
      {inv.roundOffMinor !== 0 && row('Round off', num(inv.roundOffMinor))}
      {row(isCn ? 'Credit total' : 'Grand total', rs(inv.totalMinor), true)}
    </div>
  );
  const taxBreakup = s.totals.showTaxBreakup && !!inv.taxSummary?.length && (
    <table style={{ width: narrow ? '100%' : 'auto', borderCollapse: 'collapse', fontSize: '0.85em', marginTop: '2mm' }}>
      <thead><tr>{['GST', 'Taxable', ...(inv.interState ? ['IGST'] : ['CGST', 'SGST']), ...(inv.cessMinor ? ['Cess'] : [])].map((h, i) => <th key={h} style={{ ...cell(i > 0), fontWeight: 700, borderBottom: hair === 'none' ? dash : hair }}>{h}</th>)}</tr></thead>
      <tbody>
        {inv.taxSummary!.map((r) => (
          <tr key={r.taxRate}>
            <td style={cell()}>{rate(r.taxRate)}</td><td style={cell(true)}>{num(r.taxableMinor)}</td>
            {inv.interState ? <td style={cell(true)}>{num(r.igstMinor)}</td> : <><td style={cell(true)}>{num(r.cgstMinor)}</td><td style={cell(true)}>{num(r.sgstMinor)}</td></>}
            {!!inv.cessMinor && <td style={cell(true)}>{num(r.cessMinor)}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
  const payments = s.totals.showPayments && (inv.payments.length > 0 || inv.balanceMinor > 0) && (
    <div style={{ marginTop: '2mm', fontSize: '0.92em' }}>
      {inv.payments.map((p, i) => <Fragment key={i}>{row(`${isCn ? 'Refund' : 'Paid'} · ${p.method.replace('_', ' ').toUpperCase()}${p.reference ? ` (${p.reference})` : ''}`, num(p.amountMinor))}</Fragment>)}
      {!!inv.tenderedMinor && inv.tenderedMinor > 0 && row('Tendered', num(inv.tenderedMinor))}
      {!!inv.changeMinor && inv.changeMinor > 0 && row('Change returned', num(inv.changeMinor))}
      {inv.kind === 'invoice' && inv.balanceMinor > 0 && row(<b>Balance due</b>, <b>{num(inv.balanceMinor)}</b>)}
      {isCn && inv.balanceMinor > 0 && row(<b>Store credit available</b>, <b>{num(inv.balanceMinor)}</b>)}
    </div>
  );
  const terms = (s.footer.terms || data.terms || '').trim();

  return (
    <div>
      {narrow ? (
        <>{sellerBlock}<div style={{ borderTop: dash, margin: '1.5mm 0', paddingTop: '1mm' }}>{docMeta}</div></>
      ) : s.header.align === 'center' ? (
        <>{sellerBlock}<div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderTop: rule, marginTop: '2mm', paddingTop: '2mm' }}><div>{customerBlock}</div>{docMeta}</div></>
      ) : (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '6mm', borderBottom: rule, paddingBottom: '2mm' }}>{sellerBlock}{docMeta}</div>
          {customerBlock}
        </>
      )}
      {narrow && customerBlock}
      {customBlock}
      {inv.prescription?.rxNo && <div style={{ marginTop: '1.5mm', fontSize: '0.9em' }}>Rx {inv.prescription.rxNo}{inv.prescription.doctorName ? ` · Dr ${inv.prescription.doctorName}` : ''}{inv.prescription.patientName ? ` · ${inv.prescription.patientName}` : ''}</div>}
      {lineTable}
      {narrow ? (
        <div style={{ marginTop: '1.5mm' }}>{totals}{taxBreakup}{payments}</div>
      ) : (
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8mm', marginTop: '3mm', breakInside: 'avoid' }}>
          <div style={{ flex: 1 }}>{taxBreakup}{payments}</div>
          {totals}
        </div>
      )}
      {s.totals.showAmountInWords && <div style={{ marginTop: '2mm', fontSize: '0.92em' }}><span style={{ fontWeight: 600 }}>In words:</span> {amountInWords(inv.totalMinor)}</div>}
      {savings > 0 && <div style={{ marginTop: '1.5mm', textAlign: 'center', fontWeight: 700, border: dash, padding: '0.8mm' }}>You saved {rs(savings)} on MRP</div>}
      {s.totals.showLoyalty && (inv.loyaltyEarned || inv.loyaltyRedeemed) ? <div style={{ marginTop: '1mm', fontSize: '0.9em', textAlign: narrow ? 'center' : 'left' }}>Loyalty: {inv.loyaltyEarned ? `+${inv.loyaltyEarned} earned` : ''}{inv.loyaltyRedeemed ? ` · ${inv.loyaltyRedeemed} redeemed` : ''}</div> : null}
      <div style={{ display: 'flex', flexDirection: narrow ? 'column' : 'row', alignItems: narrow ? 'center' : 'flex-end', justifyContent: 'space-between', gap: '4mm', marginTop: '3mm', breakInside: 'avoid' }}>
        <div style={{ flex: 1, textAlign: narrow ? 'center' : 'left' }}>
          {terms && <div style={{ fontSize: '0.82em', whiteSpace: 'pre-line' }}><div style={{ fontWeight: 600 }}>Terms</div>{terms}</div>}
          {s.footer.note && <div style={{ marginTop: '1.5mm', fontWeight: 500 }}>{s.footer.note}</div>}
        </div>
        {qr && (
          <div style={{ textAlign: 'center' }}>
            <img src={qr} alt="UPI payment QR" style={{ width: narrow ? '28mm' : '24mm', height: narrow ? '28mm' : '24mm', imageRendering: 'pixelated' }} />
            <div style={{ fontSize: '0.75em' }}>Scan to pay via UPI</div>
          </div>
        )}
        {s.footer.showSignature && !narrow && (
          <div style={{ textAlign: 'center', minWidth: '50mm' }}>
            <div style={{ fontSize: '0.9em' }}>For {seller.name ?? seller.tradeName}</div>
            <div style={{ height: '12mm' }} />
            <div style={{ borderTop: '0.2mm solid #000', fontSize: '0.85em', paddingTop: '0.5mm' }}>Authorised signatory</div>
          </div>
        )}
      </div>
      {s.footer.showInvoiceBarcode && <div style={{ textAlign: 'center', marginTop: '2mm' }}><Barcode value={inv.number} heightMm={narrow ? 9 : 8} /></div>}
      {!narrow && <div style={{ marginTop: '3mm', fontSize: '0.75em', textAlign: 'center', color: '#333' }}>This is a computer generated {isCn ? 'credit note' : isQuote ? 'quotation and not a tax invoice' : 'invoice'}.</div>}
    </div>
  );
}

/** Realistic, clearly-labelled sample for the designer preview (never stored, never reported). */
export function samplePayload(seller: Seller, upiId?: string, kind: 'invoice' | 'credit_note' = 'invoice'): PrintPayload {
  const lines = [
    { name: 'Cotton kurta — Indigo / M', sku: 'KUR-IND-M', hsn: '6204', unit: 'pcs', qtyMilli: 2000, unitPriceMinor: 89900, mrpMinor: 99900, taxRate: 500, discountMinor: 0, taxableMinor: 171238, cgstMinor: 4281, sgstMinor: 4281, totalMinor: 179800 },
    { name: 'Silk dupatta', sku: 'DUP-SLK-01', hsn: '6214', unit: 'pcs', qtyMilli: 1000, unitPriceMinor: 145000, mrpMinor: 145000, taxRate: 1200, discountMinor: 14500, taxableMinor: 116518, cgstMinor: 6991, sgstMinor: 6991, totalMinor: 130500 },
    { name: 'Alteration — sleeve shortening', sku: 'SRV-00002', hsn: '998821', unit: 'job', qtyMilli: 1000, unitPriceMinor: 15000, taxRate: 1800, discountMinor: 0, taxableMinor: 12712, cgstMinor: 1144, sgstMinor: 1144, totalMinor: 15000 },
  ];
  const sum = (k: 'taxableMinor' | 'cgstMinor' | 'sgstMinor' | 'totalMinor') => lines.reduce((a, l) => a + l[k], 0);
  const total = sum('totalMinor');
  return {
    seller, upiId,
    template: null,
    invoice: {
      _id: 'sample', number: kind === 'invoice' ? 'INV/MAIN/26-27/00123' : 'CN/MAIN/26-27/00007', kind, date: new Date().toISOString(), branchId: '',
      customer: { name: 'Lakshmi Narayanan', phone: '98400 12345', gstin: '33ABCDE1234F1Z5', stateCode: '33' }, placeOfSupply: '33', interState: false,
      lines, subtotalMinor: total + 14500, discountMinor: 14500, taxableMinor: sum('taxableMinor'), cgstMinor: sum('cgstMinor'), sgstMinor: sum('sgstMinor'), igstMinor: 0, cessMinor: 0,
      taxMinor: sum('cgstMinor') + sum('sgstMinor'), roundOffMinor: 0, totalMinor: total,
      taxSummary: [
        { taxRate: 500, taxableMinor: 171238, cgstMinor: 4281, sgstMinor: 4281, igstMinor: 0, cessMinor: 0 },
        { taxRate: 1200, taxableMinor: 116518, cgstMinor: 6991, sgstMinor: 6991, igstMinor: 0, cessMinor: 0 },
        { taxRate: 1800, taxableMinor: 12712, cgstMinor: 1144, sgstMinor: 1144, igstMinor: 0, cessMinor: 0 },
      ],
      payments: [{ method: 'upi', amountMinor: 200000, reference: 'UTR 4021' }, { method: 'cash', amountMinor: total - 200000 }],
      paidMinor: total, balanceMinor: 0, tenderedMinor: total - 200000 + 3000, changeMinor: 3000, status: 'paid', loyaltyEarned: 32,
      originalNumber: kind === 'credit_note' ? 'INV/MAIN/26-27/00118' : undefined,
    },
  };
}
