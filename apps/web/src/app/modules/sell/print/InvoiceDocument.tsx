import JsBarcode from 'jsbarcode';
import QRCode from 'qrcode';
import { Fragment, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { amountInWords, billTitle, COMPOSITION_WORDS, INDIAN_STATES } from '@godevsflow/shared/billing';
import { formatMoney } from '@godevsflow/shared/money';
import { normalizeColumnOrder, pageSize, templateSettingsSchema, type Paper, type TemplateSettings } from '@godevsflow/shared/printing';
import type { Address } from '../../../types';
import type { Invoice } from '../shared';

/**
 * Print renderer for sales documents. Output is deliberately print-safe: black on white, no
 * translucency or shadows, sizes in mm/pt so that what is previewed is what the printer gets.
 * All amounts come from the server; this component only lays them out.
 */

export interface Seller { name?: string; tradeName?: string; gstin?: string; /** Under the composition scheme: a bill of supply, with the words the law asks for. */ composition?: boolean; phone?: string; email?: string; address?: Address; branchName?: string; logoUrl?: string }
export interface PrintTemplate { templateId?: string; name?: string; version?: number; paper: Paper; settings: TemplateSettings }
/** Org custom fields resolved by the server (`ref` is `sales_invoice.<key>` or `customer.<key>`). */
export interface PrintableCustomField { ref: string; label: string; value: string; printOnInvoice: boolean }
export interface PrintPayload {
  invoice: Invoice; template: PrintTemplate | null; seller: Seller; upiId?: string; terms?: string; customFields?: PrintableCustomField[];
  /** Layout family when it is not a sales document (designer previews of other document types). */
  docType?: string;
  /** Extra facts for non-sales layouts: kitchen ticket table/server, receipt mode and the bills it settles, challan transport. */
  extra?: { table?: string; orderType?: string; server?: string; covers?: number; station?: string; receivedVia?: string; against?: { number: string; amountMinor: number }[]; vehicle?: string; purpose?: string; deliverBy?: string };
}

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

export function Barcode({ value, heightMm }: { value: string; heightMm: number }) {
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
            {data.docType === 'kot' ? <KotBody data={data} s={s} /> : data.docType === 'receipt' ? <ReceiptBody data={data} s={s} narrow={narrow} /> : <Body data={data} s={s} narrow={narrow} qr={qr} />}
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
  const isPo = data.docType === 'purchase_order';
  const isChallan = data.docType === 'delivery_challan';
  const isQuote = inv.kind === 'quotation' && !isPo && !isChallan;
  // Rule 49 of the CGST Rules says what a bill of supply shows. No template may leave any of it out.
  const supply = Boolean(seller.composition) && (inv.kind === 'invoice' || isCn);
  const title = isCn && /invoice/i.test(s.header.title) ? 'Credit Note' : isQuote && /invoice/i.test(s.header.title) ? 'Quotation'
    // Only a seller who charges GST may head a bill "Tax Invoice". Under composition the law names the heading.
    : inv.kind === 'invoice' && seller.composition ? billTitle(seller) : !seller.gstin && /^tax invoice$/i.test(s.header.title.trim()) ? 'Invoice' : s.header.title;
  // Without a GSTIN no GST is collected, so none is named. An old bill that carried it still shows it.
  const gst = (Boolean(seller.gstin) && !seller.composition) || (inv.cgstMinor ?? 0) + (inv.sgstMinor ?? 0) + (inv.igstMinor ?? 0) + (inv.cessMinor ?? 0) > 0;
  const partyLabel = isPo ? 'Supplier' : isChallan ? 'Deliver to' : 'Bill to';
  const rule = s.border === 'none' ? 'none' : `0.3mm solid ${s.accent}`;
  const hair = s.border === 'none' ? 'none' : '0.15mm solid #000';
  const dash = '0.2mm dashed #000';
  const align = s.header.align === 'center' || narrow ? 'center' : 'left';

  const sellerBlock = (
    <div style={{ textAlign: align }}>
      {s.header.showLogo && seller.logoUrl && <img src={seller.logoUrl} alt="" style={{ height: `${s.header.logoHeightMm}mm`, maxWidth: '100%', objectFit: 'contain', display: 'inline-block', marginBottom: '1mm' }} />}
      <div style={{ fontWeight: 700, fontSize: '1.35em', color: s.accent, letterSpacing: '-0.01em' }}>{seller.tradeName ?? seller.name}</div>
      {seller.name && seller.tradeName && seller.name !== seller.tradeName && <div style={{ fontSize: '0.9em' }}>{seller.name}</div>}
      {(s.header.showAddress || supply) && addressLines(seller.address).map((l) => <div key={l} style={{ fontSize: '0.9em' }}>{l}</div>)}
      {s.header.showPhone && seller.phone && <div style={{ fontSize: '0.9em' }}>Ph: {seller.phone}</div>}
      {s.header.showEmail && seller.email && <div style={{ fontSize: '0.9em' }}>{seller.email}</div>}
      {(s.header.showGstin || supply) && seller.gstin && <div style={{ fontSize: '0.9em', fontWeight: 600 }}>GSTIN: {seller.gstin}</div>}
    </div>
  );
  const docMeta = (
    <div style={{ textAlign: narrow ? 'center' : 'right' }}>
      <div style={{ fontWeight: 700, fontSize: narrow ? '1.1em' : '1.4em', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{title}</div>
      <div>No: <b>{inv.number}</b></div>
      <div>Date: {new Date(inv.date).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', ...(narrow ? { hour: '2-digit', minute: '2-digit' } : {}) })}</div>
      {isCn && inv.originalNumber && <div>Against: {inv.originalNumber}{inv.originalDate && ` of ${new Date(inv.originalDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}`}</div>}
      {(isQuote || isPo) && inv.validUntil && <div>{isPo ? 'Deliver by' : 'Valid until'}: {new Date(inv.validUntil).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</div>}
      {isChallan && data.extra?.vehicle && <div>Vehicle: {data.extra.vehicle}</div>}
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
  const customerBlock = (c.show || (supply && inv.customer?.gstin)) && (inv.customer?.name || inv.customer?.gstin) ? (
    <div style={{ marginTop: '2mm', fontSize: '0.95em' }}>
      <div style={{ fontSize: '0.8em', textTransform: 'uppercase', letterSpacing: '0.06em' }}>{partyLabel}</div>
      <div style={{ fontWeight: 600 }}>{inv.customer?.name ?? 'Walk-in customer'}</div>
      {inv.customer?.address && <div>{inv.customer.address}</div>}
      {c.showPhone && inv.customer?.phone && <div>Ph: {inv.customer.phone}</div>}
      {(c.showGstin || supply) && inv.customer?.gstin && <div>GSTIN: {inv.customer.gstin}</div>}
      {c.showPlaceOfSupply && pos && <div>Place of supply: {stateName(pos) ?? pos} ({pos})</div>}
    </div>
  ) : null;

  const col = { ...s.columns, ...(gst ? {} : { taxRate: false, taxAmount: false }), ...(supply ? { hsn: true, amount: true } : {}) };
  const cols: { key: string; label: string; right?: boolean; render: (l: Invoice['lines'][number], i: number) => ReactNode }[] = [
    ...(col.sno ? [{ key: 'sno', label: '#', render: (_: unknown, i: number) => i + 1 }] : []),
    { key: 'item', label: 'Item', render: (l) => (
      <>
        <div style={{ fontWeight: 500 }}>{l.name}</div>
        {col.sku && l.sku && <div style={{ fontSize: '0.85em' }}>{l.sku}</div>}
        {!!l.batches?.length && <div style={{ fontSize: '0.85em' }}>{l.batches.map((b) => `B:${b.batchNo}${b.expiryDate ? ` Exp ${new Date(b.expiryDate).toLocaleDateString('en-IN', { month: '2-digit', year: '2-digit' })}` : ''}`).join(', ')}</div>}
        {!!l.serialNos?.length && <div style={{ fontSize: '0.85em' }}>S/N: {l.serialNos.join(', ')}</div>}
        {l.note && <div style={{ fontSize: '0.85em', fontStyle: 'italic' }}>{l.note}</div>}
      </>
    ) },
    ...(col.hsn ? [{ key: 'hsn', label: 'HSN', render: (l: Invoice['lines'][number]) => l.hsn ?? '' }] : []),
    ...(col.qty ? [{ key: 'qty', label: 'Qty', right: true, render: (l: Invoice['lines'][number]) => (l.packName && l.packQtyMilli != null ? <>{q(l.packQtyMilli)} {l.packName}<div style={{ fontSize: '0.85em' }}>({q(l.qtyMilli)}{l.unit ? ` ${l.unit}` : ''})</div></> : `${q(l.qtyMilli)}${col.unit && l.unit ? ` ${l.unit}` : ''}`) }] : []),
    ...(col.mrp ? [{ key: 'mrp', label: 'MRP', right: true, render: (l: Invoice['lines'][number]) => (l.mrpMinor ? num(l.mrpMinor) : '') }] : []),
    ...(col.rate ? [{ key: 'rate', label: 'Rate', right: true, render: (l: Invoice['lines'][number]) => num(l.packPriceMinor ?? l.unitPriceMinor) }] : []),
    ...(col.discount ? [{ key: 'discount', label: 'Disc', right: true, render: (l: Invoice['lines'][number]) => (l.discountMinor ? num(l.discountMinor) : '') }] : []),
    ...(col.taxRate ? [{ key: 'taxRate', label: 'GST', right: true, render: (l: Invoice['lines'][number]) => rate(l.taxRate) }] : []),
    ...(col.taxAmount ? [{ key: 'taxAmount', label: 'Tax', right: true, render: (l: Invoice['lines'][number]) => num((l.cgstMinor ?? 0) + (l.sgstMinor ?? 0) + (l.igstMinor ?? 0) + (l.cessMinor ?? 0)) }] : []),
    ...(col.amount ? [{ key: 'amount', label: 'Amount', right: true, render: (l: Invoice['lines'][number]) => num(l.totalMinor) }] : []),
  ];
  // The template decides the left-to-right order of the item table.
  const order: string[] = normalizeColumnOrder(s.columnOrder);
  cols.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  const cell = (right?: boolean): CSSProperties => ({ padding: '0.8mm 1mm', textAlign: right ? 'right' : 'left', verticalAlign: 'top', border: s.border === 'grid' ? hair : undefined, borderBottom: s.border === 'lines' ? '0.1mm solid #bbb' : s.border === 'grid' ? hair : undefined, fontVariantNumeric: 'tabular-nums' });

  const lineTable = narrow ? (
    <div style={{ borderTop: dash, borderBottom: dash, padding: '1mm 0', marginTop: '2mm' }}>
      {inv.lines.map((l, i) => (
        <div key={i} style={{ padding: '0.6mm 0' }}>
          <div style={{ fontWeight: 500 }}>{col.sno ? `${i + 1}. ` : ''}{l.name}</div>
          {(l.batches?.length || l.serialNos?.length) ? <div style={{ fontSize: '0.85em' }}>{[...(l.batches ?? []).map((b) => `B:${b.batchNo}`), ...(l.serialNos ?? [])].join(', ')}</div> : null}
          {supply && l.hsn && <div style={{ fontSize: '0.85em' }}>HSN {l.hsn}</div>}
          {l.note && <div style={{ fontSize: '0.85em', fontStyle: 'italic' }}>{l.note}</div>}
          <div style={{ display: 'flex', justifyContent: 'space-between', fontVariantNumeric: 'tabular-nums' }}>
            <span>{l.packName && l.packQtyMilli != null ? `${q(l.packQtyMilli)} ${l.packName} (${q(l.qtyMilli)}${l.unit ? ` ${l.unit}` : ''})` : q(l.qtyMilli)}{col.rate ? ` × ${num(l.packPriceMinor ?? l.unitPriceMinor)}` : ''}{col.taxRate ? ` @${rate(l.taxRate)}` : ''}{col.discount && l.discountMinor ? ` −${num(l.discountMinor)}` : ''}</span>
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
  const totalQty = inv.lines.reduce((a, l) => a + l.qtyMilli, 0);
  const totals = isChallan ? (
    <div style={{ minWidth: narrow ? undefined : '65mm' }}>
      {row('Items', String(inv.lines.length))}
      {row('Total quantity', q(totalQty), true)}
      {inv.totalMinor > 0 && row('Approx. value (for transport)', rs(inv.totalMinor))}
    </div>
  ) : (
    <div style={{ minWidth: narrow ? undefined : '65mm' }}>
      {row('Subtotal', num(inv.subtotalMinor))}
      {inv.discountMinor > 0 && row('Discount', `−${num(inv.discountMinor)}`)}
      {inv.offers?.map((o, i) => <div key={i} style={{ fontSize: '0.85em' }}>{row(`Offer: ${o.name}`, num(o.savingMinor))}</div>)}
      {gst && row('Taxable value', num(inv.taxableMinor))}
      {!gst ? null : inv.interState ? row('IGST', num(inv.igstMinor)) : <>{row('CGST', num(inv.cgstMinor))}{row('SGST', num(inv.sgstMinor))}</>}
      {inv.cessMinor > 0 && row('Cess', num(inv.cessMinor))}
      {inv.roundOffMinor !== 0 && row('Round off', num(inv.roundOffMinor))}
      {row(isCn ? 'Credit total' : 'Grand total', rs(inv.totalMinor), true)}
    </div>
  );
  const taxBreakup = gst && s.totals.showTaxBreakup && !!inv.taxSummary?.length && (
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
      {inv.kind === 'invoice' && seller.composition && <div style={{ textAlign: 'center', fontSize: '0.85em', marginBottom: '1.5mm' }}>{COMPOSITION_WORDS}</div>}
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
      {isChallan && data.extra?.purpose && <div style={{ marginTop: '2mm', fontSize: '0.92em' }}><span style={{ fontWeight: 600 }}>Purpose:</span> {data.extra.purpose}. Not a tax invoice; goods are not sold under this challan.</div>}
      {s.totals.showAmountInWords && !isChallan && <div style={{ marginTop: '2mm', fontSize: '0.92em' }}><span style={{ fontWeight: 600 }}>In words:</span> {amountInWords(inv.totalMinor)}</div>}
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
        {((s.footer.showSignature && !narrow) || supply) && (
          <div style={{ textAlign: 'center', minWidth: '50mm' }}>
            <div style={{ fontSize: '0.9em' }}>For {seller.name ?? seller.tradeName}</div>
            <div style={{ height: '12mm' }} />
            <div style={{ borderTop: '0.2mm solid #000', fontSize: '0.85em', paddingTop: '0.5mm' }}>Authorised signatory</div>
          </div>
        )}
        {isChallan && !narrow && (
          <div style={{ textAlign: 'center', minWidth: '50mm' }}>
            <div style={{ fontSize: '0.9em' }}>Received the goods in good condition</div>
            <div style={{ height: '12mm' }} />
            <div style={{ borderTop: '0.2mm solid #000', fontSize: '0.85em', paddingTop: '0.5mm' }}>Receiver’s signature</div>
          </div>
        )}
      </div>
      {s.footer.showInvoiceBarcode && <div style={{ textAlign: 'center', marginTop: '2mm' }}><Barcode value={inv.number} heightMm={narrow ? 9 : 8} /></div>}
      {!narrow && <div style={{ marginTop: '3mm', fontSize: '0.75em', textAlign: 'center', color: '#333' }}>This is a computer generated {isCn ? 'credit note' : isQuote ? 'quotation and not a tax invoice' : isPo ? 'purchase order' : isChallan ? 'delivery challan' : supply ? 'bill of supply' : 'invoice'}.</div>}
    </div>
  );
}

/** A kitchen ticket: table, server and items with quantities and notes; no prices. */
function KotBody({ data, s }: { data: PrintPayload; s: TemplateSettings }) {
  const inv = data.invoice;
  const x = data.extra ?? {};
  const dash = '0.3mm dashed #000';
  return (
    <div style={{ textAlign: 'center' }}>
      <div style={{ fontWeight: 800, fontSize: '1.5em', letterSpacing: '0.08em' }}>{s.header.title || 'KOT'}</div>
      {x.station && <div style={{ fontWeight: 700, textTransform: 'uppercase' }}>{x.station}</div>}
      <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: dash, borderBottom: dash, margin: '1.5mm 0', padding: '1mm 0', fontWeight: 600 }}>
        <span>{x.table ? `Table ${x.table}` : x.orderType}</span><span>{inv.number}</span>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.9em' }}>
        <span>{new Date(inv.date).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</span>
        <span>{[x.server, x.covers ? `${x.covers} covers` : null].filter(Boolean).join(' · ')}</span>
      </div>
      <div style={{ textAlign: 'left', marginTop: '2mm' }}>
        {inv.lines.map((l, i) => (
          <div key={i} style={{ display: 'flex', gap: '2mm', padding: '0.8mm 0', borderBottom: '0.1mm dotted #000' }}>
            <span style={{ fontWeight: 800, minWidth: '8mm', fontSize: '1.2em' }}>{q(l.qtyMilli)}×</span>
            <span style={{ flex: 1 }}><span style={{ fontWeight: 700, fontSize: '1.1em' }}>{l.name}</span>{l.note && <div style={{ fontStyle: 'italic' }}>» {l.note}</div>}</span>
          </div>
        ))}
      </div>
      {s.footer.note && <div style={{ marginTop: '2mm' }}>{s.footer.note}</div>}
    </div>
  );
}

/** A payment receipt: who paid, how much, how, and which bills it settles. */
function ReceiptBody({ data, s, narrow }: { data: PrintPayload; s: TemplateSettings; narrow: boolean }) {
  const inv = data.invoice;
  const seller = data.seller;
  const x = data.extra ?? {};
  const dash = '0.2mm dashed #000';
  const align = narrow || s.header.align === 'center' ? 'center' : 'left';
  return (
    <div>
      <div style={{ textAlign: align }}>
        <div style={{ fontWeight: 700, fontSize: '1.3em', color: s.accent }}>{seller.tradeName ?? seller.name}</div>
        {s.header.showAddress && addressLines(seller.address).map((l) => <div key={l} style={{ fontSize: '0.9em' }}>{l}</div>)}
        {s.header.showPhone && seller.phone && <div style={{ fontSize: '0.9em' }}>Ph: {seller.phone}</div>}
        {s.header.showGstin && seller.gstin && <div style={{ fontSize: '0.9em', fontWeight: 600 }}>GSTIN: {seller.gstin}</div>}
      </div>
      <div style={{ borderTop: dash, borderBottom: dash, margin: '2mm 0', padding: '1mm 0', textAlign: 'center' }}>
        <div style={{ fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>{s.header.title || 'Payment Receipt'}</div>
        <div>No: <b>{inv.number}</b> · {new Date(inv.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</div>
      </div>
      <p style={{ margin: '1mm 0' }}>Received with thanks from <b>{inv.customer?.name ?? 'the customer'}</b>{inv.customer?.phone ? ` (${inv.customer.phone})` : ''} the sum of <b>{rs(inv.totalMinor)}</b>{s.totals.showAmountInWords ? ` (${amountInWords(inv.totalMinor)})` : ''} by {x.receivedVia ?? inv.payments.map((p) => `${p.method.toUpperCase()}${p.reference ? ` ${p.reference}` : ''}`).join(', ')}.</p>
      {!!x.against?.length && (
        <div style={{ marginTop: '1.5mm', fontSize: '0.92em' }}>
          <div style={{ fontWeight: 600 }}>Against</div>
          {x.against.map((a) => <div key={a.number} style={{ display: 'flex', justifyContent: 'space-between', fontVariantNumeric: 'tabular-nums' }}><span>{a.number}</span><span>{num(a.amountMinor)}</span></div>)}
        </div>
      )}
      {inv.balanceMinor > 0 && <div style={{ marginTop: '1mm', fontWeight: 600 }}>Balance still due: {rs(inv.balanceMinor)}</div>}
      {s.footer.note && <div style={{ marginTop: '2mm', textAlign: 'center' }}>{s.footer.note}</div>}
      {s.footer.showSignature && !narrow && <div style={{ marginTop: '12mm', textAlign: 'right', fontSize: '0.85em' }}>For {seller.name ?? seller.tradeName} — authorised signatory</div>}
    </div>
  );
}

type SampleLine = Invoice['lines'][number];
const line = (name: string, sku: string, hsn: string, unit: string, qtyMilli: number, unitPriceMinor: number, taxRate: number, extra: Partial<SampleLine> = {}): SampleLine => {
  const taxable = Math.round((unitPriceMinor * qtyMilli) / 1000) - (extra.discountMinor ?? 0);
  const half = Math.round((taxable * taxRate) / 20_000);
  return { name, sku, hsn, unit, qtyMilli, unitPriceMinor, taxRate, discountMinor: 0, taxableMinor: taxable, cgstMinor: half, sgstMinor: half, totalMinor: taxable + 2 * half, ...extra };
};

function summarise(lines: SampleLine[]) {
  const rates = [...new Set(lines.map((l) => l.taxRate))];
  const sum = (ls: SampleLine[], k: 'taxableMinor' | 'cgstMinor' | 'sgstMinor' | 'totalMinor' | 'discountMinor') => ls.reduce((a, l) => a + (l[k] ?? 0), 0);
  return {
    subtotalMinor: sum(lines, 'totalMinor') + sum(lines, 'discountMinor'), discountMinor: sum(lines, 'discountMinor'), taxableMinor: sum(lines, 'taxableMinor'),
    cgstMinor: sum(lines, 'cgstMinor'), sgstMinor: sum(lines, 'sgstMinor'), igstMinor: 0, cessMinor: 0, taxMinor: sum(lines, 'cgstMinor') + sum(lines, 'sgstMinor'), roundOffMinor: 0, totalMinor: sum(lines, 'totalMinor'),
    taxSummary: rates.map((r) => { const ls = lines.filter((l) => l.taxRate === r); return { taxRate: r, taxableMinor: sum(ls, 'taxableMinor'), cgstMinor: sum(ls, 'cgstMinor'), sgstMinor: sum(ls, 'sgstMinor'), igstMinor: 0, cessMinor: 0 }; }),
  };
}

const SALE_LINES: SampleLine[] = [
  { name: 'Cotton kurta — Indigo / M', sku: 'KUR-IND-M', hsn: '6204', unit: 'pcs', qtyMilli: 2000, unitPriceMinor: 89900, mrpMinor: 99900, taxRate: 500, discountMinor: 0, taxableMinor: 171238, cgstMinor: 4281, sgstMinor: 4281, totalMinor: 179800 },
  { name: 'Silk dupatta', sku: 'DUP-SLK-01', hsn: '6214', unit: 'pcs', qtyMilli: 1000, unitPriceMinor: 145000, mrpMinor: 145000, taxRate: 1200, discountMinor: 14500, taxableMinor: 116518, cgstMinor: 6991, sgstMinor: 6991, totalMinor: 130500 },
  { name: 'Alteration — sleeve shortening', sku: 'SRV-00002', hsn: '998821', unit: 'job', qtyMilli: 1000, unitPriceMinor: 15000, taxRate: 1800, discountMinor: 0, taxableMinor: 12712, cgstMinor: 1144, sgstMinor: 1144, totalMinor: 15000 },
];

/**
 * Realistic, clearly-labelled sample for the designer preview (never stored, never reported).
 * Each document type gets content of its own kind: a supplier and bulk lines on a purchase order,
 * quantities without prices on a challan, a table order on a kitchen ticket, a receipt against bills.
 */
export function samplePayload(seller: Seller, upiId?: string, docType = 'sales_invoice'): PrintPayload {
  const now = new Date();
  const inDays = (n: number) => new Date(now.getTime() + n * 86_400_000).toISOString();
  const customer = { name: 'Lakshmi Narayanan', phone: '98400 12345', gstin: '33ABCDE1234F1Z5', stateCode: '33' };
  const base = (number: string, kind: Invoice['kind'], lines: SampleLine[], more: Partial<Invoice> = {}): Invoice => ({
    id: 'sample', number, kind, date: now.toISOString(), branchId: '', customer, placeOfSupply: '33', interState: false, lines, ...summarise(lines),
    payments: [], paidMinor: 0, balanceMinor: 0, status: 'unpaid', ...more,
  });
  switch (docType) {
    case 'credit_note': {
      const lines = [SALE_LINES[0]!, SALE_LINES[1]!].map((l) => ({ ...l }));
      const inv = base('CN/26-27/00007', 'credit_note', lines, { originalNumber: 'INV/26-27/00118', originalDate: now.toISOString(), status: 'store_credit' });
      return { seller, upiId, template: null, docType, invoice: { ...inv, payments: [{ method: 'cash', amountMinor: 100_000 }], paidMinor: 100_000, balanceMinor: inv.totalMinor - 100_000 } };
    }
    case 'quotation': {
      const lines = [line('Split AC 1.5 ton 5-star', 'AC-15-5S', '8415', 'pcs', 2000, 4_250_000, 1800), line('Copper piping & installation', 'SRV-INST', '995461', 'job', 2000, 350_000, 1800), line('Stabiliser 4 kVA', 'STB-4K', '8504', 'pcs', 2000, 280_000, 1800)];
      return { seller, upiId, template: null, docType, invoice: base('QT/MAIN/26-27/00042', 'quotation', lines, { validUntil: inDays(15) }), terms: 'Prices valid for 15 days. 50% advance with order. Installation within 3 working days of delivery.' };
    }
    case 'purchase_order': {
      const lines = [line('Toor dal (25 kg bag)', 'RM-TOOR-25', '0713', 'bag', 20_000, 345_000, 0), line('Sunflower oil 15 L tin', 'RM-OIL-15', '1512', 'tin', 12_000, 198_000, 500), line('Basmati rice 25 kg', 'RM-BAS-25', '1006', 'bag', 10_000, 260_000, 500)];
      const inv = base('PO/MAIN/26-27/00031', 'quotation', lines, { validUntil: inDays(5), customer: { name: 'Sri Murugan Traders', phone: '0422 2391122', gstin: '33AAKFS4410C1ZP', stateCode: '33', address: '14 Raja Street, Town Hall, Coimbatore 641001' } });
      return { seller, upiId, template: null, docType, invoice: inv, terms: 'Deliver to our main store between 8 am and 11 am. Quote this PO number on the invoice.' };
    }
    case 'delivery_challan': {
      const lines = [line('Steel almirah 2-door', 'FUR-ALM-2D', '9403', 'pcs', 3000, 1_450_000, 1800), line('Office chair, mesh back', 'FUR-CHR-MB', '9401', 'pcs', 12_000, 520_000, 1800)];
      const inv = base('DC/MAIN/26-27/00018', 'quotation', lines, { customer: { name: 'Kovai Engineering Works — Unit 2', phone: '98430 55511', stateCode: '33', address: 'SIDCO Industrial Estate, Kurichi, Coimbatore 641021' } });
      return { seller, upiId, template: null, docType, invoice: inv, extra: { vehicle: 'TN 38 BX 4471', purpose: 'Supply on approval, to be invoiced after inspection' } };
    }
    case 'kot': {
      const lines = [line('Chicken biryani', 'MN-BIR-CH', '', 'plate', 2000, 0, 0, { note: 'Less spicy' }), line('Paneer butter masala', 'MN-PBM', '', 'plate', 1000, 0, 0), line('Butter naan', 'MN-NAAN-B', '', 'pcs', 4000, 0, 0, { note: '2 without butter' })];
      return { seller, upiId, template: null, docType, invoice: base('KOT-0147', 'invoice', lines), extra: { table: 'T4', orderType: 'Dine-in', server: 'Ravi', covers: 3, station: 'Main kitchen' } };
    }
    case 'receipt': {
      const inv = base('RCT/MAIN/26-27/00211', 'invoice', [], { totalMinor: 1_250_000, payments: [{ method: 'upi', amountMinor: 1_250_000, reference: 'UTR 6021 4410' }], paidMinor: 1_250_000, balanceMinor: 180_000, status: 'paid' });
      return { seller, upiId, template: null, docType, invoice: inv, extra: { receivedVia: 'UPI (UTR 6021 4410)', against: [{ number: 'INV/26-27/00102', amountMinor: 830_000 }, { number: 'INV/26-27/00109', amountMinor: 420_000 }] } };
    }
    default: {
      const charges = Boolean(seller.gstin) && !seller.composition;
      const lines = SALE_LINES.map((l) => (charges ? { ...l } : { ...l, taxRate: 0, taxableMinor: l.totalMinor, cgstMinor: 0, sgstMinor: 0 }));
      const sum = summarise(lines);
      const inv = base('INV/26-27/00123', 'invoice', lines, {
        ...sum, subtotalMinor: sum.totalMinor + 14500,
        payments: [{ method: 'upi', amountMinor: 200000, reference: 'UTR 4021' }, { method: 'cash', amountMinor: sum.totalMinor - 200000 }],
        paidMinor: sum.totalMinor, balanceMinor: 0, tenderedMinor: sum.totalMinor - 200000 + 3000, changeMinor: 3000, status: 'paid', loyaltyEarned: 32,
      });
      return { seller, upiId, template: null, invoice: inv };
    }
  }
}
