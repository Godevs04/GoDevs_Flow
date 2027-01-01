import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { billTitle, COMPOSITION_WORDS } from '@godevsflow/shared/billing';
import { api } from '@/api/client';
import type { InvoicePrint } from '@/api/types';
import { date, money, percent, qty } from '@/lib/format';

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);

/** A plain A4 invoice from the same data the web prints. Every figure is the saved one; nothing is recalculated. */
export function invoiceHtml({ invoice: v, seller, terms }: InvoicePrint) {
  const a = seller.address;
  // Without a GSTIN no GST is collected, so none is named. An old bill that carried it still shows it.
  const gst = (Boolean(seller.gstin) && !seller.composition) || v.cgstMinor + v.sgstMinor + v.igstMinor + v.cessMinor > 0;
  const row = (l: string, n: number, bold = false) => (n || bold ? `<tr class="${bold ? 'b' : ''}"><td>${l}</td><td class="r">${esc(money(n))}</td></tr>` : '');
  return `<!doctype html><html><head><meta charset="utf-8"><style>
@page{size:A4;margin:16mm}body{font:12px -apple-system,Roboto,sans-serif;color:#0f172a;margin:0}h1{font-size:19px;margin:0 0 2px}p{margin:1px 0}
.top{display:flex;justify-content:space-between;gap:24px;border-bottom:2px solid #0f172a;padding-bottom:10px;margin-bottom:12px}.r{text-align:right}
table{width:100%;border-collapse:collapse}th{text-align:left;border-bottom:1px solid #94a3b8;padding:6px 4px}th.r{text-align:right}td{padding:6px 4px;vertical-align:top}.items td{border-bottom:1px solid #e2e8f0}
.sum{width:46%;margin:12px 0 0 auto}.b td{font-weight:700;border-top:1px solid #0f172a;font-size:14px}.m{color:#56647a}.void{color:#c4320a;font-weight:700}tr{break-inside:avoid}</style></head><body>
${seller.composition && v.kind !== 'credit_note' ? `<p style="text-align:center;margin-bottom:8px">${COMPOSITION_WORDS}</p>` : ''}
<div class="top"><div><h1>${esc(seller.tradeName ?? seller.name)}</h1>${[a?.line1, a?.line2, [a?.city, a?.state, a?.postalCode].filter(Boolean).join(', ')].filter(Boolean).map((x) => `<p>${esc(x)}</p>`).join('')}${seller.gstin ? `<p>GSTIN ${esc(seller.gstin)}</p>` : ''}${seller.phone ? `<p>${esc(seller.phone)}</p>` : ''}</div>
<div class="r"><h1>${v.kind === 'credit_note' ? 'Credit note' : billTitle(seller)}</h1><p>${esc(v.number)}</p><p>${esc(date(v.date))}</p>${v.originalNumber ? `<p>Against ${esc(v.originalNumber)}${v.originalDate ? ` of ${esc(date(v.originalDate))}` : ''}</p>` : ''}${v.status === 'void' ? '<p class="void">VOID</p>' : ''}</div></div>
<p class="m">Billed to</p><p><b>${esc(v.customer?.name ?? 'Walk-in customer')}</b></p>${v.customer?.address ? `<p>${esc(v.customer.address)}</p>` : ''}${v.customer?.phone ? `<p>${esc(v.customer.phone)}</p>` : ''}${v.customer?.gstin ? `<p>GSTIN ${esc(v.customer.gstin)}</p>` : ''}
<table class="items" style="margin-top:12px"><tr><th>Item</th><th>HSN</th><th class="r">Qty</th><th class="r">Rate</th>${gst ? '<th class="r">GST</th>' : ''}<th class="r">Amount</th></tr>
${v.lines.map((l) => `<tr><td>${esc(l.name)}${l.serialNos.length ? `<p class="m">${esc(l.serialNos.join(', '))}</p>` : ''}</td><td>${esc(l.hsn)}</td><td class="r">${esc(l.packName && l.packQtyMilli != null ? qty(l.packQtyMilli, l.packName) : qty(l.qtyMilli, l.unit))}${l.packName && l.packQtyMilli != null ? `<p class="m">${esc(qty(l.qtyMilli, l.unit))}</p>` : ''}</td><td class="r">${esc(money(l.packPriceMinor ?? l.unitPriceMinor))}</td>${gst ? `<td class="r">${percent(l.taxRate)}</td>` : ''}<td class="r">${esc(money(l.totalMinor))}</td></tr>`).join('')}</table>
<table class="sum">${(v.offers ?? []).map((o) => row(`Offer: ${esc(o.name)}`, o.savingMinor)).join('')}${gst ? row('Taxable value', v.taxableMinor) : ''}${row('CGST', v.cgstMinor)}${row('SGST', v.sgstMinor)}${row('IGST', v.igstMinor)}${row('Cess', v.cessMinor)}${row('Round-off', v.roundOffMinor)}${row('Total', v.totalMinor, true)}${row('Paid', v.paidMinor)}${row('Balance due', v.balanceMinor)}</table>
${seller.composition ? `<div class="r" style="margin-top:28px"><p>For ${esc(seller.name)}</p><p style="margin-top:44px">Authorised signatory</p></div>` : ''}
${terms ? `<p class="m" style="margin-top:18px;white-space:pre-wrap">${esc(terms)}</p>` : ''}</body></html>`;
}

const safeName = (s: string) => s.replace(/[^\w.-]+/g, '-').replace(/^\.+/, '').slice(0, 80) || 'file';

async function share(file: File, mimeType: string) {
  try {
    if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device');
    await Sharing.shareAsync(file.uri, { mimeType });
  } finally {
    // Customer documents do not stay behind in the app's cache.
    if (file.exists) file.delete();
  }
}

export async function shareInvoice(id: string) {
  const data = await api.get<InvoicePrint>(`/print/sales/${id}`);
  const { uri } = await Print.printToFileAsync({ html: invoiceHtml(data) });
  const named = new File(Paths.cache, `${safeName(data.invoice.number)}.pdf`);
  if (named.exists) named.delete();
  await new File(uri).move(named);
  await share(named, 'application/pdf');
}

export async function printInvoice(id: string) {
  await Print.printAsync({ html: invoiceHtml(await api.get<InvoicePrint>(`/print/sales/${id}`)) });
}

/** Hands a file that is already loaded to the phone, to open, keep or pass on. */
export async function shareBytes(bytes: Uint8Array, name: string, mime: string) {
  const file = new File(Paths.cache, safeName(name));
  if (file.exists) file.delete();
  await file.write(bytes);
  await share(file, mime);
}

/** Asks for a five-minute link only when someone opens the file, downloads it, and hands it to the phone. */
export async function shareDocument(linkPath: string, name: string, mime: string, origin: string) {
  const { url } = await api.post<{ url: string }>(linkPath);
  const target = new File(Paths.cache, safeName(name));
  if (target.exists) target.delete();
  const file = await File.downloadFileAsync(url.startsWith('/') ? `${origin}${url}` : url, target);
  await share(file as File, mime);
}
