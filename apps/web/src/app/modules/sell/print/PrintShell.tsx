import type { UseQueryResult } from '@tanstack/react-query';
import { ArrowLeft, Printer } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router';
import { Button, ErrorState, Skeleton } from '../../../../ui';
import type { Seller } from './InvoiceDocument';

/** Paper sizes the operational documents print on. */
export type DocPaper = 'a4' | 'thermal80';

/**
 * Screen + print frame shared by the operational documents (job card, estimate, lorry receipt, guest
 * registration card): a toolbar, an on-screen preview and a print-only copy rendered into <body>, so
 * the browser prints just the document (or saves it as PDF).
 */
export function PrintShell<T>({ query, title, back, paper = 'a4', toolbar, children }: {
  query: UseQueryResult<T>; title: (d: T) => string; back: string; paper?: DocPaper; toolbar?: ReactNode; children: (d: T) => ReactNode;
}) {
  const navigate = useNavigate();
  const page = paper === 'a4' ? '@page { size: 210mm 297mm; margin: 0; }' : '@page { size: 80mm auto; margin: 0; }';
  if (query.isError) return <div className="p-6"><ErrorState error={query.error} onRetry={() => void query.refetch()} /></div>;
  const d = query.data;
  return (
    <div className="flex h-full flex-col">
      <style>{`${page} @media screen { .gdf-print-root { display: none; } } @media print { body > *:not(.gdf-print-root) { display: none !important; } html, body { background: #fff !important; } }`}</style>
      <div className="no-print flex flex-wrap items-center gap-2 border-b border-white/60 bg-white/60 px-5 py-3 backdrop-blur-xl">
        <Button variant="ghost" icon={<ArrowLeft className="size-4" />} onClick={() => (window.history.length > 1 ? void navigate(-1) : void navigate(back))}>Back</Button>
        <p className="text-[14px] font-semibold">{d ? title(d) : 'Loading…'}</p>
        <div className="ml-auto flex items-center gap-2">
          {toolbar}
          <Button variant="primary" icon={<Printer className="size-4" />} disabled={!d} onClick={() => window.print()}>Print / Save PDF</Button>
        </div>
      </div>
      <div className="flex-1 overflow-auto bg-[#e9ebf3]/70 p-8">
        {!d ? <Skeleton className="mx-auto h-[600px] w-[560px]" /> : <div className="mx-auto w-fit shadow-[0_18px_50px_-20px_rgb(20_24_50/0.45)] ring-1 ring-black/5">{children(d)}</div>}
      </div>
      {d && createPortal(<div className="gdf-print-root">{children(d)}</div>, document.body)}
    </div>
  );
}

export const a4Page: CSSProperties = { width: '210mm', minHeight: '297mm', padding: '12mm 14mm', fontFamily: 'Inter, Arial, sans-serif', fontSize: '10pt', color: '#111', background: '#fff', boxSizing: 'border-box' };
export const cell: CSSProperties = { padding: '4px 6px', borderBottom: '1px solid #ddd', verticalAlign: 'top' };
export const label: CSSProperties = { fontSize: '7.5pt', letterSpacing: '0.08em', color: '#555', textTransform: 'uppercase' };
export const box: CSSProperties = { border: '1px solid #bbb', borderRadius: '4px', padding: '6px 8px' };

export function sellerLines(s: Seller) {
  return [s.address?.line1, s.address?.line2, [s.address?.city, s.address?.state, s.address?.postalCode].filter(Boolean).join(', ')].filter(Boolean) as string[];
}

/** Letterhead: the issuing business on the left, the document title and numbers on the right. */
export function DocHeader({ seller: s, title, right }: { seller: Seller; title: string; right: ReactNode }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', borderBottom: '1.5px solid #111', paddingBottom: '8px' }}>
      <div style={{ display: 'flex', gap: '10px' }}>
        {s.logoUrl && <img src={s.logoUrl} alt="" style={{ height: '44px', objectFit: 'contain' }} />}
        <div>
          <div style={{ fontSize: '14pt', fontWeight: 700 }}>{s.tradeName ?? s.name}</div>
          {s.tradeName && s.name && s.tradeName !== s.name && <div>{s.name}</div>}
          {sellerLines(s).map((l) => <div key={l}>{l}</div>)}
          {(s.phone || s.email) && <div>{[s.phone && `Ph: ${s.phone}`, s.email].filter(Boolean).join(' · ')}</div>}
          {s.gstin && <div style={{ fontWeight: 600 }}>GSTIN: {s.gstin}</div>}
        </div>
      </div>
      <div style={{ textAlign: 'right' }}>
        <div style={{ fontSize: '13pt', fontWeight: 700, letterSpacing: '0.04em' }}>{title}</div>
        {right}
      </div>
    </div>
  );
}

/** Two signature boxes at the foot of a document. */
export function Signatures({ left, right }: { left: string; right: string }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '34px' }}>
      <div style={{ width: '45%' }}><div style={{ borderTop: '1px solid #111', paddingTop: '4px' }}>{left}</div></div>
      <div style={{ width: '40%', textAlign: 'right' }}><div style={{ borderTop: '1px solid #111', paddingTop: '4px' }}>{right}</div></div>
    </div>
  );
}
