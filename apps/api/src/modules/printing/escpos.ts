/**
 * Minimal ESC/POS encoder for 58 mm (32 col) and 80 mm (48 col) receipt printers that accept the
 * common Epson command subset. Output is raw bytes for the optional local print connector. Not every
 * printer model implements every command; tested only against the command set documented here.
 */
import { billTitle, COMPOSITION_WORDS } from '@godevsflow/shared/billing';

const ESC = 0x1b;
const GS = 0x1d;

export class EscPos {
  private out: number[] = [ESC, 0x40]; // initialise
  constructor(private cols: number) {}
  private text(s: string) {
    // Printers default to code page 437; replace characters it lacks.
    for (const ch of s.replace(/₹/g, 'Rs.').normalize('NFKD').replace(/[^\x20-\x7e\n]/g, '')) this.out.push(ch.charCodeAt(0));
  }
  align(a: 'left' | 'center' | 'right') { this.out.push(ESC, 0x61, a === 'left' ? 0 : a === 'center' ? 1 : 2); return this; }
  bold(on: boolean) { this.out.push(ESC, 0x45, on ? 1 : 0); return this; }
  size(double: boolean) { this.out.push(GS, 0x21, double ? 0x11 : 0x00); return this; }
  line(s = '') { this.text(s); this.out.push(0x0a); return this; }
  rule(ch = '-') { return this.line(ch.repeat(this.cols)); }
  /** Left and right text on one line, truncating the left side if needed. */
  pair(left: string, right: string) {
    const room = this.cols - right.length - 1;
    const l = left.length > room ? left.slice(0, room) : left;
    return this.line(l + ' '.repeat(this.cols - l.length - right.length) + right);
  }
  wrap(s: string) {
    const words = s.split(/\s+/);
    let cur = '';
    for (const w of words) {
      if ((cur + ' ' + w).trim().length > this.cols) { this.line(cur); cur = w; } else cur = (cur + ' ' + w).trim();
    }
    if (cur) this.line(cur);
    return this;
  }
  qr(data: string) {
    const d = Buffer.from(data, 'utf8');
    const len = d.length + 3;
    this.out.push(GS, 0x28, 0x6b, 4, 0, 0x31, 0x41, 0x32, 0x00); // model 2
    this.out.push(GS, 0x28, 0x6b, 3, 0, 0x31, 0x43, 0x06); // module size
    this.out.push(GS, 0x28, 0x6b, 3, 0, 0x31, 0x45, 0x31); // error correction M
    this.out.push(GS, 0x28, 0x6b, len & 0xff, len >> 8, 0x31, 0x50, 0x30, ...d);
    this.out.push(GS, 0x28, 0x6b, 3, 0, 0x31, 0x51, 0x30);
    return this;
  }
  cut() { this.out.push(0x0a, 0x0a, 0x0a, GS, 0x56, 0x42, 0x00); return this; }
  drawer() { this.out.push(ESC, 0x70, 0x00, 0x19, 0xfa); return this; }
  bytes() { return Buffer.from(this.out); }
}

const rs = (minor: number) => (minor / 100).toFixed(2);
const qty = (milli: number) => (milli % 1000 === 0 ? String(milli / 1000) : (milli / 1000).toFixed(3).replace(/0+$/, ''));

export interface ReceiptData {
  org: { name: string; gstin?: string; composition?: boolean; address?: string; phone?: string };
  invoice: {
    number: string; date: Date | string; kind: string;
    customer?: { name?: string | null; phone?: string | null; gstin?: string | null; address?: string | null };
    originalNumber?: string; originalDate?: Date;
    lines: { name: string; hsn?: string; qtyMilli: number; unitPriceMinor: number; totalMinor: number; note?: string }[];
    subtotalMinor: number; discountMinor: number; cgstMinor: number; sgstMinor: number; igstMinor: number; cessMinor: number; roundOffMinor: number; totalMinor: number;
    payments: { method: string; amountMinor: number }[]; changeMinor?: number;
  };
  upi?: string;
  note?: string;
}

export function receiptBytes(d: ReceiptData, cols: 32 | 48, opts: { openDrawer?: boolean } = {}) {
  const p = new EscPos(cols);
  p.align('center');
  // Rule 5(1)(f) of the CGST Rules wants these words at the top.
  if (d.org.composition && d.invoice.kind !== 'credit_note') p.wrap(COMPOSITION_WORDS);
  p.bold(true).size(true).line(d.org.name.slice(0, cols / 2)).size(false).bold(false);
  if (d.org.address) p.wrap(d.org.address);
  if (d.org.phone) p.line(`Ph: ${d.org.phone}`);
  if (d.org.gstin) p.line(`GSTIN: ${d.org.gstin}`);
  p.bold(true).line(d.invoice.kind === 'credit_note' ? 'CREDIT NOTE' : billTitle(d.org).toUpperCase()).bold(false);
  p.align('left').rule();
  p.line(`No: ${d.invoice.number}`.slice(0, cols));
  p.line(`Date: ${new Date(d.invoice.date).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })}`.slice(0, cols));
  if (d.invoice.originalNumber) p.wrap(`Against: ${d.invoice.originalNumber}${d.invoice.originalDate ? ` of ${d.invoice.originalDate.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })}` : ''}`);
  if (d.invoice.customer?.name) p.line(`To: ${d.invoice.customer.name}${d.invoice.customer.phone ? ` (${d.invoice.customer.phone})` : ''}`);
  // Under composition the paper shows all that rule 49 of the CGST Rules asks for.
  if (d.org.composition && d.invoice.customer?.address) p.wrap(d.invoice.customer.address);
  if (d.invoice.customer?.gstin) p.line(`GSTIN: ${d.invoice.customer.gstin}`);
  p.rule();
  for (const l of d.invoice.lines) {
    p.line(l.name.slice(0, cols));
    p.pair(`  ${qty(l.qtyMilli)} x ${rs(l.unitPriceMinor)}`, rs(l.totalMinor));
    if (d.org.composition && l.hsn) p.line(`  HSN ${l.hsn}`);
    if (l.note) p.line(`  * ${l.note}`.slice(0, cols));
  }
  p.rule();
  p.pair('Subtotal', rs(d.invoice.subtotalMinor));
  if (d.invoice.discountMinor) p.pair('Discount', `-${rs(d.invoice.discountMinor)}`);
  if (d.invoice.cgstMinor) p.pair('CGST', rs(d.invoice.cgstMinor));
  if (d.invoice.sgstMinor) p.pair('SGST', rs(d.invoice.sgstMinor));
  if (d.invoice.igstMinor) p.pair('IGST', rs(d.invoice.igstMinor));
  if (d.invoice.cessMinor) p.pair('Cess', rs(d.invoice.cessMinor));
  if (d.invoice.roundOffMinor) p.pair('Round off', rs(d.invoice.roundOffMinor));
  p.bold(true).size(cols === 48).pair('TOTAL', `Rs.${rs(d.invoice.totalMinor)}`.slice(0, cols === 48 ? 24 : cols)).size(false).bold(false);
  for (const pay of d.invoice.payments) p.pair(`  ${pay.method.toUpperCase()}`, rs(pay.amountMinor));
  if (d.invoice.changeMinor) p.pair('  Change', rs(d.invoice.changeMinor));
  p.rule();
  if (d.upi && d.invoice.kind === 'invoice') {
    p.align('center').line('Scan to pay').qr(`upi://pay?pa=${encodeURIComponent(d.upi)}&pn=${encodeURIComponent(d.org.name)}&am=${rs(d.invoice.totalMinor)}&tn=${encodeURIComponent(d.invoice.number)}&cu=INR`).line();
  }
  if (d.org.composition) p.line().line().line('Signature: '.padEnd(cols, '_')).line(`For ${d.org.name}`.slice(0, cols)).line();
  p.align('center').line(d.note ?? 'Thank you. Visit again.');
  if (opts.openDrawer) p.drawer();
  return p.cut().bytes();
}

export function kotBytes(d: { org: string; kotNo: string; table?: string; orderType: string; at: Date; items: { name: string; qtyMilli: number; note?: string }[]; station?: string }, cols: 32 | 48) {
  const p = new EscPos(cols);
  p.align('center').bold(true).size(true).line(`KOT ${d.kotNo}`).size(false).line(d.station ? d.station.toUpperCase() : '').bold(false).align('left');
  p.pair(d.table ? `Table ${d.table}` : d.orderType.toUpperCase(), d.at.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })).rule();
  for (const i of d.items) {
    p.bold(true).size(true).line(`${qty(i.qtyMilli)} x ${i.name}`.slice(0, cols / 2)).size(false).bold(false);
    if (i.note) p.line(`   >> ${i.note}`);
  }
  return p.rule().cut().bytes();
}
