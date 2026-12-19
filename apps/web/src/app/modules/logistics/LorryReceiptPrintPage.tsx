import { useQuery } from '@tanstack/react-query';
import { amountInWords } from '@godevsflow/shared/billing';
import { Fragment } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { tenantApi } from '../../../lib/api';
import { date, money } from '../../../lib/format';
import { Tabs } from '../../../ui';
import type { Seller } from '../sell/print/InvoiceDocument';
import { a4Page, box, cell, DocHeader, label, PrintShell, Signatures } from '../sell/print/PrintShell';

interface Party { name?: string; phone?: string; gstin?: string; address?: string; city?: string }
interface Payload {
  seller: Seller; terms?: string;
  shipment: {
    number: string; date: string; consignor?: Party; consignee?: Party; origin: string; destination: string; packages: number; packaging?: string; description?: string;
    weightGrams: number; chargedWeightGrams: number; declaredValueMinor: number; invoiceRef?: string; ewayBillNo?: string; freightTerms: 'paid' | 'to_pay' | 'billed';
    billToName?: string; freightMinor: number; otherChargesMinor: number; expectedBy?: string; status: string; tripNumber?: string;
  };
  trip?: { number: string; vehicleNo?: string; driverName?: string; plannedStart?: string; startedAt?: string } | null;
  tax: { sac: string; freightTaxRate: number; reverseCharge: boolean; note?: string };
}

type Copy = 'consignor' | 'consignee' | 'driver' | 'all';
const COPY_LABEL: Record<Exclude<Copy, 'all'>, string> = { consignor: 'CONSIGNOR COPY', consignee: 'CONSIGNEE COPY', driver: 'DRIVER / TRUCK COPY' };
const TERMS: Record<string, string> = { paid: 'PAID', to_pay: 'TO PAY', billed: 'TO BE BILLED' };
const kg = (g: number) => `${(g / 1000).toLocaleString('en-IN', { maximumFractionDigits: 3 })} kg`;

/** Lorry receipt / consignment note (A4): consignor, consignee, goods, weights, freight terms and the vehicle. */
export function LorryReceiptPrintPage() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const copy = (['consignor', 'consignee', 'driver', 'all'].includes(params.get('copy') ?? '') ? params.get('copy') : 'all') as Copy;
  const query = useQuery({ queryKey: ['logistics', 'lr', id], queryFn: () => tenantApi.get<Payload>(`/logistics/shipments/${id}/print`) });
  const copies = copy === 'all' ? (['consignor', 'consignee', 'driver'] as const) : [copy];
  return (
    <PrintShell query={query} back="/app/logistics/shipments" title={(d) => `Lorry receipt ${d.shipment.number}`}
      toolbar={<Tabs<Copy> value={copy} onChange={(v) => setParams({ copy: v }, { replace: true })} items={[{ value: 'all', label: 'All 3 copies' }, { value: 'consignor', label: 'Consignor' }, { value: 'consignee', label: 'Consignee' }, { value: 'driver', label: 'Driver' }]} />}>
      {(d) => <>{copies.map((c, i) => <Fragment key={c}><LorryReceipt d={d} copy={COPY_LABEL[c]} />{i < copies.length - 1 && <div style={{ breakAfter: 'page', height: 0 }} />}</Fragment>)}</>}
    </PrintShell>
  );
}

function PartyBox({ title, p }: { title: string; p?: Party }) {
  return (
    <div style={box}>
      <div style={label}>{title}</div>
      <div style={{ fontWeight: 600 }}>{p?.name ?? '—'}</div>
      {(p?.address || p?.city) && <div>{[p.address, p.city].filter(Boolean).join(', ')}</div>}
      {p?.phone && <div>Ph: {p.phone}</div>}
      {p?.gstin && <div>GSTIN: {p.gstin}</div>}
    </div>
  );
}

function LorryReceipt({ d, copy }: { d: Payload; copy: string }) {
  const { shipment: s, trip: t, tax, seller } = d;
  const total = s.freightMinor + s.otherChargesMinor;
  return (
    <div style={a4Page}>
      <div style={{ textAlign: 'right', fontSize: '8pt', fontWeight: 700, letterSpacing: '0.1em' }}>{copy}</div>
      <DocHeader seller={seller} title="LORRY RECEIPT" right={<>
        <div style={{ fontSize: '8.5pt' }}>Consignment note</div>
        <div>LR No: <b>{s.number}</b></div>
        <div>Date: {date(s.date)}</div>
        <div>{s.origin} → <b>{s.destination}</b></div>
      </>} />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', margin: '10px 0' }}>
        <PartyBox title="Consignor" p={s.consignor} />
        <PartyBox title="Consignee" p={s.consignee} />
      </div>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead><tr style={{ borderTop: '1px solid #111', borderBottom: '1px solid #111', fontSize: '8.5pt', textAlign: 'left' }}>
          <th style={cell}>Packages</th><th style={cell}>Said to contain</th><th style={{ ...cell, textAlign: 'right' }}>Actual weight</th><th style={{ ...cell, textAlign: 'right' }}>Charged weight</th><th style={{ ...cell, textAlign: 'right' }}>Declared value</th>
        </tr></thead>
        <tbody><tr>
          <td style={cell}>{s.packages} {s.packaging ?? ''}</td>
          <td style={cell}>{s.description ?? '—'}{s.invoiceRef && <div style={{ fontSize: '8.5pt' }}>Invoice: {s.invoiceRef}</div>}</td>
          <td style={{ ...cell, textAlign: 'right' }}>{kg(s.weightGrams)}</td>
          <td style={{ ...cell, textAlign: 'right' }}>{kg(s.chargedWeightGrams || s.weightGrams)}</td>
          <td style={{ ...cell, textAlign: 'right' }}>{money(s.declaredValueMinor)}</td>
        </tr></tbody>
      </table>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginTop: '10px' }}>
        <div style={box}>
          <div style={label}>Transport</div>
          <div>Vehicle: <b>{t?.vehicleNo ?? '—'}</b>{t?.number ? ` · Trip ${t.number}` : ''}</div>
          <div>Driver: {t?.driverName ?? '—'}</div>
          <div>E-way bill: <b>{s.ewayBillNo ?? '—'}</b></div>
          {s.expectedBy && <div>Expected delivery: {date(s.expectedBy)}</div>}
        </div>
        <div style={box}>
          <div style={label}>Freight — {TERMS[s.freightTerms]}</div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Freight</span><span>{money(s.freightMinor)}</span></div>
          {!!s.otherChargesMinor && <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Other charges</span><span>{money(s.otherChargesMinor)}</span></div>}
          <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, borderTop: '1px solid #ccc', marginTop: '2px' }}><span>Total (before GST)</span><span>{money(total)}</span></div>
          <div style={{ fontSize: '8.5pt' }}>{amountInWords(total)}</div>
          <div style={{ fontSize: '8.5pt', marginTop: '2px' }}>Billed to: {s.billToName ?? '—'}</div>
        </div>
      </div>
      <div style={{ marginTop: '8px', fontSize: '8.5pt' }}>
        <div>GST on freight (SAC {tax.sac}): {tax.reverseCharge ? 'payable by the recipient under reverse charge.' : `${tax.freightTaxRate / 100}% charged on the freight invoice.`}{tax.note ? ` ${tax.note}` : ''}</div>
        <div>Goods are carried at owner's risk. The company is not responsible for leakage, breakage or damage due to inadequate packing. Delivery against this receipt only.</div>
        {d.terms && <div style={{ whiteSpace: 'pre-line' }}>{d.terms}</div>}
      </div>
      <div style={{ ...box, marginTop: '10px' }}>
        <div style={label}>Proof of delivery</div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px', marginTop: '14px', fontSize: '8.5pt' }}>
          <div style={{ borderTop: '1px solid #111' }}>Received by (name)</div>
          <div style={{ borderTop: '1px solid #111' }}>Packages received / date</div>
          <div style={{ borderTop: '1px solid #111' }}>Signature and seal</div>
        </div>
      </div>
      <Signatures left="Consignor's signature" right={`For ${seller.tradeName ?? seller.name ?? ''} — booking clerk`} />
    </div>
  );
}
