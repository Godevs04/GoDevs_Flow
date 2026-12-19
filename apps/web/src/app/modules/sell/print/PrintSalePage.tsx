import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowLeft, Cpu, Printer, ZoomIn, ZoomOut } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { pageSize } from '@godevsflow/shared/printing';
import { tenantApi } from '../../../../lib/api';
import { useCan } from '../../../../lib/session';
import { Badge, Button, ErrorState, Select, Skeleton, toast } from '../../../../ui';
import { saveBlob } from '../shared';
import { InvoiceDocument, resolveTemplate, type PrintPayload, type PrintTemplate } from './InvoiceDocument';

interface TemplateRow { _id: string; name: string; docType: string; version: number; isDefault?: boolean }

/**
 * Print-ready view of an issued invoice / credit note. On screen it shows a toolbar and a true-size
 * preview; when printing only the document (portalled to <body>) reaches the printer, with
 * @page sized to the template's paper. "Save as PDF" in the browser dialog produces the PDF.
 */
export function PrintSalePage({ source = 'sale' }: { source?: 'sale' | 'quotation' }) {
  const { id } = useParams();
  const isQuote = source === 'quotation';
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const can = useCan();
  const templateId = params.get('template') ?? undefined;
  const [zoom, setZoom] = useState(1);
  const data = useQuery({ queryKey: ['print-sale', source, id, templateId], queryFn: () => tenantApi.get<PrintPayload>(`/print/${isQuote ? 'quotations' : 'sales'}/${id}`, { templateId }) });
  const templates = useQuery({
    queryKey: ['print-templates', data.data?.invoice.kind],
    queryFn: () => tenantApi.get<{ items: TemplateRow[] }>('/print/templates', { docType: isQuote ? 'quotation' : data.data?.invoice.kind === 'credit_note' ? 'credit_note' : 'sales_invoice' }),
    enabled: can('pos.template.view') && !!data.data && !isQuote,
  });
  const previewRef = useRef<HTMLDivElement>(null);
  const [heightMm, setHeightMm] = useState<number | null>(null);
  const tpl: PrintTemplate | null = data.data ? resolveTemplate(data.data.template) : null;
  const size = tpl ? pageSize(tpl.paper) : null;

  // Thermal rolls have no page height: size the page to the rendered receipt so nothing is cut or padded.
  useLayoutEffect(() => {
    if (!size?.thermal || !previewRef.current) return;
    const measure = () => previewRef.current && setHeightMm(Math.ceil((previewRef.current.scrollHeight / zoom) * (25.4 / 96)) + 4);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(previewRef.current);
    return () => ro.disconnect();
  }, [size?.thermal, zoom, data.data]);

  const autoPrinted = useRef(false);
  useEffect(() => {
    if (!data.data || params.get('auto') !== '1' || autoPrinted.current) return;
    autoPrinted.current = true;
    const t = setTimeout(() => window.print(), 600); // let fonts, logo and QR settle
    return () => clearTimeout(t);
  }, [data.data, params]);

  const escpos = useMutation({
    mutationFn: (width: '58' | '80') => tenantApi.get<{ bytes: string; length: number }>(`/print/sales/${id}/escpos`, { width }),
    onSuccess: (r, width) => {
      const bin = Uint8Array.from(atob(r.bytes), (c) => c.charCodeAt(0));
      saveBlob(new Blob([bin], { type: 'application/octet-stream' }), `${data.data?.invoice.number.replace(/\//g, '-') ?? 'receipt'}-${width}mm.bin`);
      toast.success(`ESC/POS file ready (${r.length} bytes). Send it through the GoDevsFlow print connector.`);
    },
    onError: toast.error,
  });

  if (data.isError) return <div className="p-6"><ErrorState error={data.error} onRetry={() => data.refetch()} /></div>;
  const pageCss = size ? `@page { size: ${size.widthMm}mm ${size.heightMm ?? heightMm ?? 297}mm; margin: 0; }` : '';
  return (
    <div className="flex h-full flex-col">
      <style>{`
        ${pageCss}
        @media screen { .gdf-print-root { display: none; } }
        @media print { body > *:not(.gdf-print-root) { display: none !important; } html, body { background: #fff !important; } .gdf-print-root .gdf-doc { box-shadow: none !important; } }
      `}</style>
      <div className="no-print flex flex-wrap items-center gap-2 border-b border-white/60 bg-white/60 px-5 py-3 backdrop-blur-xl">
        <Button variant="ghost" icon={<ArrowLeft className="size-4" />} onClick={() => (window.history.length > 1 ? navigate(-1) : navigate(isQuote ? '/app/quotations' : `/app/sales/${id}`))}>Back</Button>
        <div className="min-w-0">
          <p className="truncate text-[14px] font-semibold">{data.data ? `${isQuote ? 'Quotation' : data.data.invoice.kind === 'credit_note' ? 'Credit note' : 'Invoice'} ${data.data.invoice.number}` : 'Loading…'}</p>
          {tpl && <p className="text-[12px] text-ink-3">{data.data?.template?.name ?? 'Default layout'}{data.data?.template?.version ? ` · version ${data.data.template.version}` : ''} · {size?.thermal ? `${size.widthMm} mm roll` : `${tpl.paper.preset} ${tpl.paper.orientation}`}</p>}
        </div>
        {!isQuote && data.data?.invoice.template?.version && !templateId && <Badge tone="info" className="ml-1">As issued</Badge>}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {!!templates.data?.items.length && (
            <Select aria-label="Layout" className="w-64" value={templateId ?? ''} onChange={(e) => { const p = new URLSearchParams(params); if (e.target.value) p.set('template', e.target.value); else p.delete('template'); p.delete('auto'); setParams(p, { replace: true }); }}>
              <option value="">Layout used when issued</option>
              {templates.data.items.map((t) => <option key={t._id} value={t._id}>{t.name} (v{t.version})</option>)}
            </Select>
          )}
          <div className="flex items-center rounded-control border border-line-strong/70 bg-solid/80">
            <button aria-label="Zoom out" className="p-2 text-ink-2 hover:text-ink" onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.1).toFixed(1)))}><ZoomOut className="size-4" /></button>
            <span className="w-11 text-center text-[12px] tabular">{Math.round(zoom * 100)}%</span>
            <button aria-label="Zoom in" className="p-2 text-ink-2 hover:text-ink" onClick={() => setZoom((z) => Math.min(2, +(z + 0.1).toFixed(1)))}><ZoomIn className="size-4" /></button>
          </div>
          {isQuote && can('pos.quotation.print') && <Button variant="primary" icon={<Printer className="size-4" />} disabled={!data.data} onClick={() => window.print()}>Print / Save PDF</Button>}
          {!isQuote && can('pos.sale.print') && (
            <>
              <Button icon={<Cpu className="size-4" />} loading={escpos.isPending} onClick={() => escpos.mutate(size?.widthMm === 58 ? '58' : '80')} title="Raw ESC/POS bytes for thermal printers. Needs the local GoDevsFlow print connector; the browser cannot send them to a printer directly.">ESC/POS file</Button>
              <Button variant="primary" icon={<Printer className="size-4" />} disabled={!data.data} onClick={() => window.print()}>Print / Save PDF</Button>
            </>
          )}
        </div>
      </div>
      <div className="flex-1 overflow-auto bg-[#e9ebf3]/70 p-8">
        {!data.data ? <Skeleton className="mx-auto h-[600px] w-[420px]" /> : (
          <div className="mx-auto w-fit" style={{ zoom }}>
            <div ref={previewRef} className="bg-white shadow-[0_18px_50px_-20px_rgb(20_24_50/0.45)] ring-1 ring-black/5">
              <InvoiceDocument data={data.data} />
            </div>
          </div>
        )}
        {size?.thermal && <p className="no-print mt-4 text-center text-[12px] text-ink-3">Thermal printers: choose the receipt printer, set margins to “None” and scale to 100%. For silent printing or cash-drawer kick, use the ESC/POS file with the local print connector.</p>}
        {!can(isQuote ? 'pos.quotation.print' : 'pos.sale.print') && <p className="no-print mt-4 text-center text-[12px] text-ink-3">Your role can view but not print these documents.</p>}
        {!isQuote && <p className="no-print mt-2 text-center text-[12px] text-ink-3"><Link className="text-brand hover:underline" to={`/app/sales/${id}`}>Open the bill</Link></p>}
      </div>
      {data.data && createPortal(<div className="gdf-print-root"><InvoiceDocument data={data.data} /></div>, document.body)}
    </div>
  );
}
