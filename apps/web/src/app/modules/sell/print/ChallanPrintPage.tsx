import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Printer } from 'lucide-react';
import { createPortal } from 'react-dom';
import { useNavigate, useParams } from 'react-router';
import { tenantApi } from '../../../../lib/api';
import { date, money } from '../../../../lib/format';
import { Button, ErrorState, Skeleton, qty } from '../../../../ui';
import type { Seller } from './InvoiceDocument';

interface Payload {
  seller: Seller;
  challan: {
    number: string; date: string; invoiceNumber: string; customer?: { name?: string; phone?: string; gstin?: string }; shipTo?: string; valueMinor: number;
    lines: { lineIndex: number; name: string; sku?: string; hsn?: string; unit?: string; qtyMilli: number; valueMinor: number }[];
    packages?: number; weightKg?: number; transporter?: string; vehicleNo?: string; driverName?: string; driverPhone?: string; lrNumber?: string; ewayBillNo?: string; ewayExemptReason?: string; note?: string; status: string;
  };
}

/** A4 delivery challan: what is on the vehicle, with a space for the receiver's signature. */
function ChallanDocument({ data }: { data: Payload }) {
  const { seller: s, challan: c } = data;
  const addr = [s.address?.line1, s.address?.line2, [s.address?.city, s.address?.state, s.address?.postalCode].filter(Boolean).join(', ')].filter(Boolean);
  const cell = { padding: '5px 6px', borderBottom: '1px solid #ddd' } as const;
  return (
    <div className="gdf-doc" style={{ width: '210mm', minHeight: '297mm', padding: '14mm', fontFamily: 'Inter, Arial, sans-serif', fontSize: '10.5pt', color: '#111', background: '#fff', boxSizing: 'border-box' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1.5px solid #111', paddingBottom: '8px' }}>
        <div>
          <div style={{ fontSize: '15pt', fontWeight: 700 }}>{s.tradeName ?? s.name}</div>
          {addr.map((l) => <div key={l}>{l}</div>)}
          {s.phone && <div>Ph: {s.phone}</div>}
          {s.gstin && <div style={{ fontWeight: 600 }}>GSTIN: {s.gstin}</div>}
        </div>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: '14pt', fontWeight: 700, letterSpacing: '0.04em' }}>DELIVERY CHALLAN</div>
          <div>No: <b>{c.number}</b></div>
          <div>Date: {date(c.date)}</div>
          <div>Against invoice: {c.invoiceNumber}</div>
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', margin: '10px 0' }}>
        <div>
          <div style={{ fontSize: '8pt', letterSpacing: '0.08em', color: '#555' }}>CONSIGNEE</div>
          <div style={{ fontWeight: 600 }}>{c.customer?.name}</div>
          {c.shipTo && <div>{c.shipTo}</div>}
          {c.customer?.phone && <div>Ph: {c.customer.phone}</div>}
          {c.customer?.gstin && <div>GSTIN: {c.customer.gstin}</div>}
        </div>
        <div>
          <div style={{ fontSize: '8pt', letterSpacing: '0.08em', color: '#555' }}>TRANSPORT</div>
          <div>Vehicle: <b>{c.vehicleNo ?? '—'}</b>{c.transporter ? ` · ${c.transporter}` : ''}</div>
          <div>Driver: {[c.driverName, c.driverPhone].filter(Boolean).join(', ') || '—'}</div>
          <div>E-way bill: <b>{c.ewayBillNo ?? (c.ewayExemptReason ? `not required (${c.ewayExemptReason})` : '—')}</b></div>
          {c.lrNumber && <div>LR no: {c.lrNumber}</div>}
          {(c.packages || c.weightKg) && <div>Packages: {c.packages ?? '—'}{c.weightKg ? ` · ${c.weightKg} kg` : ''}</div>}
        </div>
      </div>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead><tr style={{ borderTop: '1px solid #111', borderBottom: '1px solid #111', fontSize: '9pt', textAlign: 'left' }}>
          <th style={cell}>#</th><th style={cell}>Item</th><th style={cell}>HSN</th><th style={{ ...cell, textAlign: 'right' }}>Quantity</th><th style={{ ...cell, textAlign: 'right' }}>Value</th>
        </tr></thead>
        <tbody>{c.lines.map((l, i) => (
          <tr key={l.lineIndex}><td style={cell}>{i + 1}</td><td style={cell}>{l.name}</td><td style={cell}>{l.hsn ?? ''}</td><td style={{ ...cell, textAlign: 'right' }}>{qty(l.qtyMilli, l.unit)}</td><td style={{ ...cell, textAlign: 'right' }}>{money(l.valueMinor)}</td></tr>
        ))}</tbody>
        <tfoot><tr><td style={cell} colSpan={4}><b>Consignment value (incl. GST)</b></td><td style={{ ...cell, textAlign: 'right', fontWeight: 700 }}>{money(c.valueMinor)}</td></tr></tfoot>
      </table>
      {c.note && <p style={{ marginTop: '8px' }}>Note: {c.note}</p>}
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '40px' }}>
        <div style={{ width: '45%' }}><div style={{ borderTop: '1px solid #111', paddingTop: '4px' }}>Received the above goods in good condition</div><div style={{ color: '#555', fontSize: '9pt' }}>Name, signature, date and seal</div></div>
        <div style={{ width: '40%', textAlign: 'right' }}><div style={{ borderTop: '1px solid #111', paddingTop: '4px' }}>For {s.name}</div><div style={{ color: '#555', fontSize: '9pt' }}>Authorised signatory</div></div>
      </div>
      <p style={{ marginTop: '18px', textAlign: 'center', fontSize: '8.5pt', color: '#555' }}>This challan accompanies goods already invoiced under {c.invoiceNumber}. It is not a tax invoice.</p>
    </div>
  );
}

export function ChallanPrintPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const data = useQuery({ queryKey: ['dispatch', 'print', id], queryFn: () => tenantApi.get<Payload>(`/print/challans/${id}`) });
  if (data.isError) return <div className="p-6"><ErrorState error={data.error} onRetry={() => data.refetch()} /></div>;
  return (
    <div className="flex h-full flex-col">
      <style>{`@page { size: 210mm 297mm; margin: 0; } @media screen { .gdf-print-root { display: none; } } @media print { body > *:not(.gdf-print-root) { display: none !important; } html, body { background: #fff !important; } }`}</style>
      <div className="no-print flex items-center gap-2 border-b border-white/60 bg-white/60 px-5 py-3 backdrop-blur-xl">
        <Button variant="ghost" icon={<ArrowLeft className="size-4" />} onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/app/dispatch'))}>Back</Button>
        <p className="text-[14px] font-semibold">{data.data ? `Delivery challan ${data.data.challan.number}` : 'Loading…'}</p>
        <Button variant="primary" className="ml-auto" icon={<Printer className="size-4" />} disabled={!data.data} onClick={() => window.print()}>Print / Save PDF</Button>
      </div>
      <div className="flex-1 overflow-auto bg-[#e9ebf3]/70 p-8">
        {!data.data ? <Skeleton className="mx-auto h-[600px] w-[560px]" /> : <div className="mx-auto w-fit shadow-[0_18px_50px_-20px_rgb(20_24_50/0.45)] ring-1 ring-black/5"><ChallanDocument data={data.data} /></div>}
      </div>
      {data.data && createPortal(<div className="gdf-print-root"><ChallanDocument data={data.data} /></div>, document.body)}
    </div>
  );
}
