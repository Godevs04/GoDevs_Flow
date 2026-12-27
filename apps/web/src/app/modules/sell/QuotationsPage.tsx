import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { packPrice } from '@godevsflow/shared/billing';
import { LineQty, lineRate, PackSelect, type PackedLine } from '../packs';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, Ban, CheckCircle2, Copy, ExternalLink, FilePen, FileText, Plus, Printer, Send, Trash2, XCircle } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { ApiError, tenantApi } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { date, indiaDay, money } from '../../../lib/format';
import { useCan, useChargesGst, useTenant } from '../../../lib/session';
import {
  Badge, Button, Dialog, Drawer, EmptyState, ErrorState, Field, Input, Meta, PageHeader, Pager, Panel, PartyPicker, ProductPicker, QtyInput, RateInput, MoneyInput, SearchInput, Skeleton,
  StatTile, Table, TableSkeleton, Tabs, Td, Th, toast, useDebounced, pct, type PartyLite, type Pack, type ProductLite, type Tone,
} from '../../../ui';
import { CustomFieldsEditor } from '../customize/CustomFields';
import { newKey, PaymentsEditor, QuoteBreakup, toPayments, useBillQuote, type PayRow } from '../restaurant/payments';

type Status = 'draft' | 'sent' | 'accepted' | 'declined' | 'converted' | 'cancelled';
interface QLine extends PackedLine { productId: string; name: string; sku?: string; hsn?: string; unit?: string; qtyMilli: number; unitPriceMinor: number; listPriceMinor?: number; discountRate?: number; discountMinor?: number; taxRate: number; taxableMinor: number; totalMinor: number }
interface Quote {
  id: string; number: string; revision: number; date: string; validUntil: string; branchId: string; customerId: string; customer?: { name?: string; phone?: string; gstin?: string };
  interState: boolean; lines: QLine[]; subtotalMinor: number; discountMinor: number; taxableMinor: number; cgstMinor: number; sgstMinor: number; igstMinor: number; cessMinor: number; taxMinor: number;
  roundOffMinor: number; totalMinor: number; billDiscountMinor?: number; notes?: string; terms?: string; status: Status; expired?: boolean; sentAt?: string; decidedAt?: string; declineReason?: string;
  convertedInvoiceId?: string; convertedInvoiceNumber?: string; convertedOrderId?: string | null; convertedOrderNumber?: string | null; createdByName?: string; copiedFrom?: { id: string; number: string }; cancelledAt?: string;
}
interface RateChange { index: number; name: string; quotedRate: number; currentRate: number }

const STATUS: Record<Status, { label: string; tone: Tone }> = {
  draft: { label: 'Draft', tone: 'neutral' }, sent: { label: 'Sent', tone: 'info' }, accepted: { label: 'Accepted', tone: 'positive' },
  declined: { label: 'Declined', tone: 'danger' }, converted: { label: 'Invoiced', tone: 'violet' }, cancelled: { label: 'Cancelled', tone: 'neutral' },
};
const inDays = (n: number) => indiaDay(new Date(Date.now() + n * 86_400_000));
const invalidate = (qc: ReturnType<typeof useQueryClient>) => ['quotations', 'sales', 'stock', 'customers', 'financials', 'dashboard'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));

export function QuotationsPage() {
  const can = useCan();
  const [status, setStatus] = useState<'open' | Status | 'all'>('open');
  const [q, setQ] = useState('');
  const [pageNo, setPageNo] = useState(1);
  const [editing, setEditing] = useState<Quote | 'new' | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const dq = useDebounced(q);
  const list = useQuery({
    queryKey: ['quotations', status, dq, pageNo],
    queryFn: () => tenantApi.get<{ items: Quote[]; total: number; limit: number; counts: Record<string, { n: number; valueMinor: number }>; openPipelineMinor: number; openCount: number }>('/quotations', {
      status: status === 'all' ? undefined : status === 'open' ? 'draft,sent,accepted' : status, q: dq, page: pageNo, limit: 30,
    }),
    placeholderData: (p) => p,
  });
  const c = list.data?.counts ?? {};
  const won = c.converted?.n ?? 0;
  const lost = c.declined?.n ?? 0;
  return (
    <>
      <PageHeader title="Quotations" description="Price a job or a bulk order, send it, and turn the accepted quote into a GST invoice without retyping."
        actions={can('pos.quotation.create') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>New quotation</Button>} />
      <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-4">
        <StatTile label="Open and valid" icon={<FileText className="size-4" />} value={list.data ? money(list.data.openPipelineMinor) : '…'} sub={list.data ? `${list.data.openCount} quote(s) sent or accepted` : undefined} />
        <StatTile label="Accepted, not invoiced" tone="accent" value={c.accepted ? money(c.accepted.valueMinor) : money(0)} sub={`${c.accepted?.n ?? 0} waiting`} />
        <StatTile label="Won" tone="neutral" value={String(won)} sub={c.converted ? `${money(c.converted.valueMinor)} invoiced` : 'none yet'} />
        <StatTile label="Win rate" tone="warning" value={won + lost ? `${Math.round((won / (won + lost)) * 100)}%` : '—'} sub={`${lost} declined`} />
      </div>
      <Panel flush>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <Tabs value={status} onChange={(v) => (setStatus(v), setPageNo(1))} items={[
            { value: 'open', label: 'Open' }, { value: 'accepted', label: 'Accepted', count: c.accepted?.n }, { value: 'converted', label: 'Invoiced' }, { value: 'declined', label: 'Declined' }, { value: 'cancelled', label: 'Cancelled' }, { value: 'all', label: 'All' },
          ]} />
          <SearchInput className="ml-auto w-72" value={q} onChange={(v) => (setQ(v), setPageNo(1))} placeholder="Number or customer" />
        </div>
        {list.isLoading ? <TableSkeleton cols={6} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data?.items.length ? (
          <EmptyState icon={<FileText className="size-6" />} title={status === 'open' ? 'No open quotations' : 'Nothing here'} body="A quotation reserves nothing and posts nothing. It becomes an invoice only when the customer accepts."
            action={can('pos.quotation.create') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>New quotation</Button>} />
        ) : (
          <Table>
            <thead><tr><Th>Number</Th><Th>Date</Th><Th>Customer</Th><Th>Valid until</Th><Th align="right">Value</Th><Th>Status</Th></tr></thead>
            <tbody>
              {list.data.items.map((x, i) => (
                <motion.tr key={x.id} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 12) * 0.015 }} onClick={() => setOpenId(x.id)}
                  className="cursor-pointer border-b border-line/70 hover:bg-brand-soft/30">
                  <Td className="font-mono whitespace-nowrap text-[12.5px]">{x.number}{x.revision > 1 && <span className="ml-1 text-2xs text-ink-3">R{x.revision}</span>}</Td>
                  <Td className="whitespace-nowrap text-ink-2">{date(x.date)}</Td>
                  <Td><span className="font-medium">{x.customer?.name}</span>{x.customer?.gstin && <span className="block font-mono text-2xs text-ink-3">{x.customer.gstin}</span>}</Td>
                  <Td className={cn('whitespace-nowrap', x.expired ? 'text-danger' : 'text-ink-2')}>{date(x.validUntil)}{x.expired && <Badge tone="danger" className="ml-1.5">expired</Badge>}</Td>
                  <Td align="right" className="font-medium tabular">{money(x.totalMinor)}</Td>
                  <Td><Badge tone={STATUS[x.status].tone}>{labelOf(x)}</Badge>{x.convertedOrderNumber && <span className="ml-1.5 font-mono text-2xs text-ink-3">{x.convertedOrderNumber}</span>}{x.convertedInvoiceNumber && <span className="ml-1.5 font-mono text-2xs text-ink-3">{x.convertedInvoiceNumber}</span>}</Td>
                </motion.tr>
              ))}
            </tbody>
          </Table>
        )}
        {list.data && <Pager page={pageNo} total={list.data.total} limit={list.data.limit} onPage={setPageNo} />}
      </Panel>
      {editing && <QuoteEditor quote={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={(id) => { setEditing(null); setOpenId(id); }} />}
      <QuoteDrawer id={openId} onClose={() => setOpenId(null)} onRevise={(x) => { setOpenId(null); setEditing(x); }} onOpen={setOpenId} />
    </>
  );
}

interface ELine { key: number; product: ProductLite | null; pack?: Pack | null; qtyMilli: number | null; unitPriceMinor: number | null; discountRate: number }
const newLine = (): ELine => ({ key: Math.random(), product: null, qtyMilli: 1000, unitPriceMinor: null, discountRate: 0 });

/** A saved line to edit, in the pack it was quoted in. */
function quotedLine(l: QLine): ELine {
  const pack: Pack | null = l.packUnitId && l.packName && l.packSizeMilli ? { id: l.packUnitId, name: l.packName, sizeMilli: l.packSizeMilli, salePriceMinor: l.packPriceMinor, forSale: true, forPurchase: false } : null;
  return {
    key: Math.random(), pack, qtyMilli: pack ? l.packQtyMilli! : l.qtyMilli, unitPriceMinor: pack ? l.packPriceMinor! : l.unitPriceMinor, discountRate: l.discountRate ?? 0,
    product: { id: l.productId, name: l.name, sku: l.sku ?? '', unit: l.unit ?? 'pcs', salePriceMinor: l.listPriceMinor ?? l.unitPriceMinor, taxRate: l.taxRate, priceIncludesTax: true, kind: 'standard', tracking: 'none', packs: pack ? [pack] : [] },
  };
}

function QuoteEditor({ quote, onClose, onSaved }: { quote: Quote | null; onClose: () => void; onSaved: (id: string) => void }) {
  const gst = useChargesGst();
  const qc = useQueryClient();
  const can = useCan();
  const branchId = useTenant((s) => s.branchId);
  const [customer, setCustomer] = useState<PartyLite | null>(quote ? { id: quote.customerId, name: quote.customer?.name ?? '', phone: quote.customer?.phone, gstin: quote.customer?.gstin } : null);
  const [validUntil, setValidUntil] = useState(quote && !quote.expired ? quote.validUntil.slice(0, 10) : inDays(15));
  const [lines, setLines] = useState<ELine[]>(quote ? quote.lines.map(quotedLine) : [newLine()]);
  const [notes, setNotes] = useState(quote?.notes ?? '');
  const [terms, setTerms] = useState(quote?.terms ?? 'Prices valid until the date shown. Delivery within 7 days of confirmation. Freight extra unless stated.');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const canPrice = can('catalog.price.edit');
  const ready = lines.filter((l) => l.product && l.qtyMilli);
  const body = useMemo(() => ({
    branchId: quote?.branchId ?? branchId, customerId: customer?.id, validUntil,
    lines: ready.map((l) => ({ productId: l.product!.id, unitId: l.pack?.id, qtyMilli: l.qtyMilli!, unitPriceMinor: l.unitPriceMinor ?? undefined, discountRate: l.discountRate || undefined })),
    notes: notes || undefined, terms: terms || undefined,
  }), [quote?.branchId, branchId, customer?.id, validUntil, ready, notes, terms]);
  const previewKey = useDebounced(JSON.stringify(body.lines) + body.customerId, 300);
  const preview = useQuery({
    queryKey: ['quotations', 'preview', previewKey],
    queryFn: () => tenantApi.post<Quote>('/quotations/preview', body),
    enabled: Boolean(body.customerId && body.branchId && body.lines.length),
    placeholderData: (p) => p,
    retry: false,
  });
  const save = useMutation({
    mutationFn: () => (quote ? tenantApi.put<Quote>(`/quotations/${quote.id}`, body) : tenantApi.post<Quote>('/quotations', body)),
    onSuccess: (r) => { toast.success(quote ? `${r.number} revised (R${r.revision})` : `Quotation ${r.number} saved`); invalidate(qc); onSaved(r.id); },
    onError: (e) => (e instanceof ApiError && e.details?.fields ? setErrors(e.details.fields as Record<string, string>) : toast.error(e)),
  });
  const upd = (key: number, patch: Partial<ELine>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const p = preview.data;
  return (
    <Drawer open onClose={onClose} width={860} title={quote ? `Revise ${quote.number}` : 'New quotation'} subtitle="Prices and GST are worked out by the server exactly as they will be on the invoice."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!customer || !ready.length} loading={save.isPending} onClick={() => save.mutate()}>{quote ? 'Save revision' : 'Save quotation'}</Button></>}>
      <div className="grid gap-4">
        <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-4">
          <Field label="Customer" error={errors.customerId}>{(f) => <PartyPicker kind="customers" id={f.id} value={customer} onChange={setCustomer} />}</Field>
          <Field label="Valid until" error={errors.validUntil}>{(f) => <Input {...f} type="date" min={inDays(0)} value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />}</Field>
        </div>
        <div className="rounded-panel border border-line">
          <div className="grid grid-cols-[minmax(0,1fr)_110px_130px_90px_130px_32px] gap-2 border-b border-line bg-sunken/50 px-3 py-2 text-2xs font-semibold tracking-wide text-ink-3 uppercase">
            <span>Item</span><span>Qty</span><span>Rate</span><span>Disc %</span><span className="text-right">Amount</span><span />
          </div>
          <AnimatePresence initial={false}>
            {lines.map((l, i) => {
              const ri = ready.indexOf(l);
              const pl = ri >= 0 ? p?.lines[ri] : undefined;
              return (
                <motion.div key={l.key} layout initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}
                  className="grid grid-cols-[minmax(0,1fr)_110px_130px_90px_130px_32px] items-center gap-2 border-b border-line/60 px-3 py-2 last:border-0">
                  <div><ProductPicker value={l.product} onChange={(prod) => upd(l.key, { product: prod, pack: null, unitPriceMinor: null })} invalid={Boolean(errors[`lines.${i}.productId`])} /><PackSelect product={l.product} value={l.pack} use="forSale" className="mt-1" onChange={(pack) => upd(l.key, { pack, unitPriceMinor: null })} /></div>
                  <QtyInput aria-label="Quantity" value={l.qtyMilli} onChange={(v) => upd(l.key, { qtyMilli: v })} />
                  <MoneyInput aria-label="Rate" value={l.unitPriceMinor ?? pl?.packPriceMinor ?? pl?.unitPriceMinor ?? (l.product ? (l.pack ? packPrice(l.product, l.pack) : l.product.salePriceMinor) : null)} disabled={!canPrice} onChange={(v) => upd(l.key, { unitPriceMinor: v })} />
                  <RateInput value={l.discountRate} onChange={(v) => upd(l.key, { discountRate: v })} />
                  <span className="text-right text-[13px] font-medium tabular">{pl ? money(pl.totalMinor) : '—'}{pl && <span className="block text-2xs font-normal text-ink-3">GST {pct(pl.taxRate)}</span>}</span>
                  <button type="button" aria-label="Remove line" className="rounded p-1 text-ink-3 hover:text-danger" onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((x) => x.key !== l.key) : [newLine()]))}><Trash2 className="size-4" /></button>
                </motion.div>
              );
            })}
          </AnimatePresence>
          <div className="px-3 py-2"><Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => setLines((ls) => [...ls, newLine()])}>Add item</Button></div>
        </div>
        {!canPrice && <p className="-mt-2 text-[12px] text-ink-3">Rates come from the price list for this customer. Changing a rate needs the price-edit permission.</p>}
        <div className="grid grid-cols-[minmax(0,1fr)_280px] gap-4">
          <div className="grid gap-3">
            <Field label="Note to the customer" optional>{(f) => <Input {...f} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Includes installation at site" />}</Field>
            <Field label="Terms" optional>{(f) => <textarea id={f.id} aria-describedby={f['aria-describedby']} rows={3} value={terms} onChange={(e) => setTerms(e.target.value)} className="w-full rounded-control border border-line-strong bg-solid/90 p-2.5 text-[13px] focus:border-brand focus:ring-4 focus:ring-brand/15 focus:outline-none" />}</Field>
          </div>
          <div className="glass rounded-panel p-4 text-[13px]">
            {preview.isError ? <p className="text-danger">{(preview.error as Error).message}</p> : !p ? <p className="text-ink-3">Pick a customer and items to see the total.</p> : (
              <div className="space-y-1">
                {gst && <div className="flex justify-between"><span className="text-ink-3">Taxable value</span><span className="tabular">{money(p.taxableMinor)}</span></div>}
                {!gst ? null : p.interState ? <div className="flex justify-between"><span className="text-ink-3">IGST</span><span className="tabular">{money(p.igstMinor)}</span></div> : <>
                  <div className="flex justify-between"><span className="text-ink-3">CGST</span><span className="tabular">{money(p.cgstMinor)}</span></div>
                  <div className="flex justify-between"><span className="text-ink-3">SGST</span><span className="tabular">{money(p.sgstMinor)}</span></div>
                </>}
                {!!p.roundOffMinor && <div className="flex justify-between"><span className="text-ink-3">Round off</span><span className="tabular">{money(p.roundOffMinor)}</span></div>}
                <div className="flex justify-between border-t border-line pt-1.5 text-[16px] font-semibold"><span>Quotation total</span><span className="tabular">{money(p.totalMinor)}</span></div>
                {gst && <p className="pt-1 text-2xs text-ink-3">{p.interState ? 'Inter-state supply: IGST' : 'Intra-state supply: CGST + SGST'}</p>}
              </div>
            )}
          </div>
        </div>
      </div>
    </Drawer>
  );
}

/** Statuses a quotation can be copied from: it can no longer be edited (or has lapsed). */
const labelOf = (x: Quote) => (x.convertedOrderId ? 'Ordered' : STATUS[x.status].label);
const copyable = (x: Quote) => ['accepted', 'declined', 'cancelled', 'converted'].includes(x.status) || Boolean(x.expired);

function QuoteDrawer({ id, onClose, onRevise, onOpen }: { id: string | null; onClose: () => void; onRevise: (q: Quote) => void; onOpen: (id: string) => void }) {
  const gst = useChargesGst();
  const can = useCan();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['quotations', 'one', id], queryFn: () => tenantApi.get<Quote>(`/quotations/${id}`), enabled: Boolean(id) });
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState('');
  const [converting, setConverting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const x = q.data;
  const act = useMutation({
    mutationFn: (b: { status: string; reason?: string }) => tenantApi.post<Quote>(`/quotations/${id}/status`, b),
    onSuccess: (r) => { toast.success(`${r.number} ${STATUS[r.status].label.toLowerCase()}`); invalidate(qc); setDeclining(false); setCancelling(false); setReason(''); },
    onError: toast.error,
  });
  const copy = useMutation({
    mutationFn: () => tenantApi.post<Quote>(`/quotations/${id}/copy`),
    onSuccess: (r) => { toast.success(`New quotation ${r.number} made from ${x?.number}`); invalidate(qc); onOpen(r.id); },
    onError: toast.error,
  });
  const navigate = useNavigate();
  const order = useMutation({
    mutationFn: () => tenantApi.post<{ id: string; number: string }>(`/quotations/${id}/order`, {}),
    onSuccess: (o) => { toast.success(`Sales order ${o.number} made`); invalidate(qc); void qc.invalidateQueries({ queryKey: ['sales-orders'] }); void navigate(`/app/sales-orders?id=${o.id}`); },
    onError: toast.error,
  });
  const edit = can('pos.quotation.edit');
  return (
    <Drawer open={id !== null} onClose={onClose} width={640} title={x ? `${x.number}${x.revision > 1 ? ` · R${x.revision}` : ''}` : 'Quotation'} subtitle={x?.customer?.name}
      footer={x && (
        <div className="flex w-full flex-wrap items-center gap-2">
          {can('pos.quotation.print') && <Link to={`/app/print/quotation/${x.id}`}><Button icon={<Printer className="size-4" />}>Print / PDF</Button></Link>}
          <span className="flex-1" />
          {edit && ['draft', 'sent'].includes(x.status) && <Button icon={<FilePen className="size-4" />} onClick={() => onRevise(x)}>Revise</Button>}
          {edit && x.status === 'draft' && <Button variant="primary" icon={<Send className="size-4" />} loading={act.isPending} onClick={() => act.mutate({ status: 'sent' })}>Mark sent</Button>}
          {edit && x.status === 'sent' && <>
            <Button variant="danger" icon={<XCircle className="size-4" />} onClick={() => setDeclining(true)}>Declined</Button>
            <Button variant="primary" icon={<CheckCircle2 className="size-4" />} disabled={x.expired} loading={act.isPending} onClick={() => act.mutate({ status: 'accepted' })}>Accepted</Button>
          </>}
          {edit && ['draft', 'sent', 'accepted'].includes(x.status) && <Button variant="ghost" icon={<Ban className="size-4" />} onClick={() => setCancelling(true)}>Cancel quotation</Button>}
          {can('pos.quotation.create') && copyable(x) && <Button icon={<Copy className="size-4" />} loading={copy.isPending} onClick={() => copy.mutate()}>Copy to new quotation</Button>}
          {['sent', 'accepted'].includes(x.status) && !x.expired && x.customer && can('wholesale.dealer.view') && can('wholesale.order.create') && <Button loading={order.isPending} onClick={() => order.mutate()}>Make sales order</Button>}
          {x.convertedOrderId && <Link to={`/app/sales-orders?id=${x.convertedOrderId}`}><Button icon={<ExternalLink className="size-4" />}>Open {x.convertedOrderNumber}</Button></Link>}
          {x.status === 'accepted' && can('pos.sale.create') && <Button variant="primary" onClick={() => setConverting(true)}>Create invoice</Button>}
          {x.convertedInvoiceId && <Link to={`/app/sales/${x.convertedInvoiceId}`}><Button icon={<ExternalLink className="size-4" />}>Open {x.convertedInvoiceNumber}</Button></Link>}
        </div>
      )}>
      {q.isLoading ? <Skeleton className="h-60" /> : q.isError ? <ErrorState error={q.error} /> : x && (
        <div className="grid gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={STATUS[x.status].tone}>{labelOf(x)}</Badge>
            {x.expired && <Badge tone="danger">Expired {date(x.validUntil)}. Revise to extend.</Badge>}
            {x.declineReason && <span className="text-[12.5px] text-ink-3">Reason: {x.declineReason}</span>}
            {x.copiedFrom && <span className="text-[12.5px] text-ink-3">Copied from <span className="font-mono">{x.copiedFrom.number}</span></span>}
          </div>
          <Meta items={[['Date', date(x.date)], ['Valid until', date(x.validUntil)], ['GSTIN', x.customer?.gstin ?? '—'], ['Supply', x.interState ? 'Inter-state (IGST)' : 'Intra-state'], ['Prepared by', x.createdByName ?? '—'], ['Sent', x.sentAt ? date(x.sentAt) : '—']]} />
          <Table>
            <thead><tr><Th>Item</Th><Th align="right">Qty</Th><Th align="right">Rate</Th><Th align="right">Disc</Th><Th align="right">Amount</Th></tr></thead>
            <tbody>{x.lines.map((l, i) => (
              <tr key={i} className="border-b border-line/70">
                <Td><span className="font-medium">{l.name}</span><span className="block text-2xs text-ink-3">{[l.hsn && `HSN ${l.hsn}`, (gst || x.taxMinor > 0) && `GST ${pct(l.taxRate)}`].filter(Boolean).join(' · ')}</span></Td>
                <Td align="right" className="tabular"><LineQty l={l} /></Td>
                <Td align="right" className="tabular">{lineRate(l)}{!l.packName && l.listPriceMinor != null && l.listPriceMinor !== l.unitPriceMinor && <span className="block text-2xs text-ink-3 line-through">{money(l.listPriceMinor)}</span>}</Td>
                <Td align="right" className="tabular text-ink-2">{l.discountRate ? pct(l.discountRate) : '—'}</Td>
                <Td align="right" className="font-medium tabular">{money(l.totalMinor)}</Td>
              </tr>
            ))}</tbody>
          </Table>
          <div className="ml-auto w-72 space-y-1 text-[13px]">
            {(gst || x.taxMinor > 0) && <>
              <div className="flex justify-between"><span className="text-ink-3">Taxable value</span><span className="tabular">{money(x.taxableMinor)}</span></div>
              <div className="flex justify-between"><span className="text-ink-3">GST</span><span className="tabular">{money(x.taxMinor)}</span></div>
            </>}
            <div className="flex justify-between border-t border-line pt-1.5 text-[16px] font-semibold"><span>Total</span><span className="tabular">{money(x.totalMinor)}</span></div>
          </div>
          {x.terms && <p className="rounded-control bg-sunken/60 p-3 text-[12.5px] whitespace-pre-line text-ink-2">{x.terms}</p>}
        </div>
      )}
      <Dialog open={declining} onClose={() => setDeclining(false)} tone="danger" title="Customer declined"
        footer={<><Button onClick={() => setDeclining(false)}>Cancel</Button><Button variant="danger" disabled={!reason.trim()} loading={act.isPending} onClick={() => act.mutate({ status: 'declined', reason })}>Mark declined</Button></>}>
        <Field label="Why?">{(f) => <Input {...f} data-autofocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Price higher than a local dealer" />}</Field>
      </Dialog>
      <Dialog open={cancelling} onClose={() => setCancelling(false)} tone="danger" title={`Cancel ${x?.number ?? 'quotation'}?`}
        footer={<><Button onClick={() => setCancelling(false)}>Keep it</Button><Button variant="danger" loading={act.isPending} onClick={() => act.mutate({ status: 'cancelled', reason: reason.trim() || undefined })}>Cancel quotation</Button></>}>
        <p className="mb-3 text-[13px] text-ink-2">A cancelled quotation cannot be sent, accepted or invoiced. You can still copy it into a new one later.</p>
        <Field label="Reason" optional>{(f) => <Input {...f} data-autofocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Customer postponed the project" />}</Field>
      </Dialog>
      {x && converting && <ConvertDialog quote={x} onClose={() => setConverting(false)} />}
    </Drawer>
  );
}

function ConvertDialog({ quote, onClose }: { quote: Quote; onClose: () => void }) {
  const qc = useQueryClient();
  const [key] = useState(newKey);
  const [rows, setRows] = useState<PayRow[]>([{ method: 'bank', amountMinor: null }]);
  // The invoice must charge the GST in force today, so "current" is the default; the user may keep the quoted rate.
  const [taxRates, setTaxRates] = useState<'current' | 'quoted'>('current');
  const [custom, setCustom] = useState<Record<string, unknown>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const bill = useBillQuote(`/quotations/${quote.id}/convert`, { taxRates });
  const changes = ((bill.data as { rateChanges?: RateChange[] } | undefined)?.rateChanges) ?? [];
  const [touched, setTouched] = useState(false);
  useEffect(() => { if (bill.data && !touched) setRows([{ method: 'bank', amountMinor: bill.data.totalMinor }]); }, [bill.data, touched]);
  const [done, setDone] = useState<{ id: string; number: string } | null>(null);
  const go = useMutation({
    mutationFn: () => tenantApi.post<{ id: string; number: string }>(`/quotations/${quote.id}/convert`, { payments: toPayments(rows).payments, taxRates, custom }, { 'idempotency-key': key }),
    onSuccess: (inv) => { setDone(inv); invalidate(qc); toast.success(`Invoice ${inv.number} raised`); },
    onError: (e) => (e instanceof ApiError && e.details?.fields ? (setErrors(e.details.fields as Record<string, string>), toast.error(e)) : toast.error(e)),
  });
  return (
    <Dialog open onClose={onClose} wide title={done ? 'Invoice raised' : `Invoice ${quote.customer?.name ?? ''}`}
      footer={done ? <><Button onClick={onClose}>Close</Button><Link to={`/app/print/sale/${done.id}`}><Button variant="primary" icon={<Printer className="size-4" />}>Print invoice</Button></Link></> : (
        <><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={go.isPending} disabled={!bill.data} onClick={() => go.mutate()}>Raise invoice</Button></>
      )}>
      {done ? (
        <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="flex items-center gap-3">
          <CheckCircle2 className="size-8 text-positive" />
          <p className="text-[14px]">Invoice <b>{done.number}</b> is posted: stock moved out, the ledger updated, and anything unpaid is on {quote.customer?.name}&apos;s account.</p>
        </motion.div>
      ) : (
        <div className="grid gap-4">
          {!!changes.length && (
            <div role="group" aria-labelledby="gst-change-title" className="rounded-panel border border-warning/40 bg-warning-soft/50 p-3">
              <p id="gst-change-title" className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold"><AlertTriangle className="size-4 text-warning" />GST rate changed since this quotation</p>
              <ul className="mb-3 space-y-0.5 text-[12.5px] text-ink-2">
                {changes.map((c) => <li key={c.index}><b>{c.name}</b>: quoted at {pct(c.quotedRate)}, now {pct(c.currentRate)}</li>)}
              </ul>
              <div className="flex flex-wrap gap-4 text-[13px]">
                <label className="flex cursor-pointer items-center gap-2"><input type="radio" name="taxRates" className="accent-brand" checked={taxRates === 'current'} onChange={() => setTaxRates('current')} />Bill at the current rate <span className="text-ink-3">(the law in force today)</span></label>
                <label className="flex cursor-pointer items-center gap-2"><input type="radio" name="taxRates" className="accent-brand" checked={taxRates === 'quoted'} onChange={() => setTaxRates('quoted')} />Bill at the quoted rate</label>
              </div>
              {errors.taxRates && <p className="mt-1 text-[12px] text-danger">{errors.taxRates}</p>}
            </div>
          )}
          <div className="glass rounded-panel p-4"><QuoteBreakup q={bill.data} label="Invoice total" />{bill.data && bill.data.totalMinor !== quote.totalMinor && <p className="mt-1 text-2xs text-ink-3">Quoted total was {money(quote.totalMinor)}.</p>}</div>
          <div className="grid grid-cols-2 gap-4"><CustomFieldsEditor entity="sales_invoice" value={custom} onChange={setCustom} errors={errors} /></div>
          <div>
            <p className="mb-2 text-[13px] text-ink-2">Record what was received now. Anything less goes on the customer&apos;s credit within their limit.</p>
            <PaymentsEditor rows={rows} onChange={(r) => (setTouched(true), setRows(r))} dueMinor={bill.data?.totalMinor ?? 0} />
          </div>
        </div>
      )}
    </Dialog>
  );
}
