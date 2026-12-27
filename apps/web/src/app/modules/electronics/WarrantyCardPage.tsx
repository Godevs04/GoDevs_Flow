import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { tenantApi } from '../../../lib/api';
import { date } from '../../../lib/format';
import type { Seller } from '../sell/print/InvoiceDocument';
import { a4Page, box, DocHeader, label, PrintShell, Signatures } from '../sell/print/PrintShell';

interface Card { seller: Seller; serialNo: string; warrantyUntil: string; product: { name: string; sku: string; brand?: string | null; warrantyMonths?: number | null }; invoice: { number: string; date: string; customer?: string | null; phone?: string | null; address?: string | null } | null }

export function WarrantyCardPage() {
  const { serial = '' } = useParams();
  const q = useQuery({ queryKey: ['warranty-card', serial], queryFn: () => tenantApi.get<Card>(`/warranty/${encodeURIComponent(serial)}/card`) });
  return (
    <PrintShell query={q} title={(c) => `Warranty card ${c.serialNo}`} back="/app/warranty">
      {(c) => {
        const rows: [string, string][] = [
          ['Product', c.product.brand && !c.product.name.toLowerCase().startsWith(c.product.brand.toLowerCase()) ? `${c.product.brand} ${c.product.name}` : c.product.name], ['Serial / IMEI', c.serialNo], ['Bill', c.invoice ? `${c.invoice.number}, ${date(c.invoice.date)}` : '—'],
          ['Warranty', c.product.warrantyMonths ? `${c.product.warrantyMonths} months` : '—'], ['Valid until', date(c.warrantyUntil)], ['Customer', [c.invoice?.customer ?? 'Walk-in customer', c.invoice?.phone].filter(Boolean).join(', ')], ...(c.invoice?.address ? [['Address', c.invoice.address] as [string, string]] : []),
        ];
        return (
          <div style={a4Page}>
            <DocHeader seller={c.seller} title="WARRANTY CARD" right={<div style={{ fontFamily: 'monospace' }}>{c.serialNo}</div>} />
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginTop: '14px' }}>
              {rows.map(([k, v]) => <div key={k} style={box}><div style={label}>{k}</div><div style={{ fontSize: '11.5pt', fontWeight: 600, overflowWrap: 'anywhere' }}>{v}</div></div>)}
            </div>
            <p style={{ marginTop: '14px' }}>Keep this card with the bill. Show both when you ask for service. The terms of the maker&apos;s own warranty apply.</p>
            <Signatures left="Customer" right={`For ${c.seller.tradeName ?? c.seller.name}`} />
          </div>
        );
      }}
    </PrintShell>
  );
}
