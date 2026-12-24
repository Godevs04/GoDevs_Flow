import { ArrowLeft, Printer } from 'lucide-react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router';
import { amountInWords, INDIAN_STATES } from '@godevsflow/shared/billing';
import { date, money } from '../lib/format';
import { Badge, Button, ErrorState, Skeleton, type Tone } from '../ui';

/** TeamGoDevs' subscription invoice, shared by the platform console and the tenant's billing screen. */

export interface SaasLine {
  kind: 'plan' | 'module' | 'setup_fee' | 'proration';
  code?: string;
  description: string;
  periodStart?: string;
  periodEnd?: string;
  sac?: string;
  amountMinor: number;
  discountMinor: number;
  taxableMinor: number;
  taxRate: number;
  cgstMinor: number;
  sgstMinor: number;
  igstMinor: number;
  totalMinor: number;
}

export interface SaasPayment {
  id: string;
  method: 'bank_transfer' | 'upi' | 'razorpay' | 'other';
  reference: string;
  amountMinor: number;
  paidOn?: string;
  submittedBy?: { kind: 'tenant' | 'platform'; name?: string };
  submittedAt?: string;
  status: 'submitted' | 'confirmed' | 'rejected';
  confirmedBy?: { name?: string };
  confirmedAt?: string;
  rejectReason?: string;
}

interface Party {
  name?: string;
  legalName?: string;
  gstin?: string;
  pan?: string;
  state?: string;
  stateCode?: string;
  email?: string;
  phone?: string;
  address?: { line1?: string; line2?: string; city?: string; state?: string; postalCode?: string };
}

export interface SaasInvoice {
  id: string;
  organizationId: string;
  number: string;
  reason: 'conversion' | 'renewal' | 'plan_change' | 'module_purchase' | 'manual';
  affectsStanding: boolean;
  status: 'due' | 'paid' | 'void';
  issueDate: string;
  dueDate: string;
  periodStart?: string;
  periodEnd?: string;
  planCode?: string;
  interval?: 'monthly' | 'annual';
  seller?: Party;
  billTo?: Party;
  placeOfSupply?: string;
  interState?: boolean;
  lines?: SaasLine[];
  creditAppliedMinor: number;
  subtotalMinor: number;
  taxableMinor: number;
  cgstMinor: number;
  sgstMinor: number;
  igstMinor: number;
  taxMinor: number;
  roundOffMinor: number;
  totalMinor: number;
  amountPaidMinor: number;
  paidAt?: string;
  payments: SaasPayment[];
  /** Set when a plan starts with the payment of this invoice; the dates are known from then on. */
  planChange?: { periodStart?: string; periodEnd?: string } | null;
  orderId?: string;
  voidReason?: string;
  bank?: { accountName?: string; bankName?: string; accountNumber?: string; ifsc?: string; upiId?: string };
  organization?: { name: string; slug: string } | null;
}

export const REASON_LABEL: Record<SaasInvoice['reason'], string> = {
  conversion: 'New subscription', renewal: 'Renewal', plan_change: 'Plan change', module_purchase: 'Module purchase', manual: 'Manual',
};

export const METHOD_LABEL: Record<SaasPayment['method'], string> = { bank_transfer: 'Bank transfer', upi: 'UPI', razorpay: 'Razorpay', other: 'Other' };

export function invoiceStatus(inv: Pick<SaasInvoice, 'status' | 'dueDate' | 'payments' | 'affectsStanding'>): { label: string; tone: Tone } {
  if (inv.status === 'void') return { label: 'Void', tone: 'neutral' };
  if (inv.status === 'paid') return { label: 'Paid', tone: 'positive' };
  if (inv.payments?.some((p) => p.status === 'submitted')) return { label: 'Awaiting confirmation', tone: 'info' };
  // What waits for a payment to start is not a debt.
  if (inv.affectsStanding && new Date(inv.dueDate).getTime() < Date.now()) return { label: 'Overdue', tone: 'danger' };
  return { label: 'Due', tone: 'warning' };
}

export function InvoiceStatusBadge({ inv }: { inv: Parameters<typeof invoiceStatus>[0] }) {
  const s = invoiceStatus(inv);
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

const stateName = (code?: string) => INDIAN_STATES.find((s) => s.code === code)?.name ?? code ?? '—';
const pct = (rate: number) => `${(rate / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}%`;
const addr = (a?: Party['address']) => [a?.line1, a?.line2, [a?.city, a?.postalCode].filter(Boolean).join(' '), a?.state].filter(Boolean).join(', ');

/** Printable A4 tax invoice. Plain colours so it prints and saves to PDF cleanly. */
export function SaasInvoiceDocument({ inv }: { inv: SaasInvoice }) {
  const s = inv.seller ?? {};
  const b = inv.billTo ?? {};
  const [from, to] = [inv.periodStart ?? inv.planChange?.periodStart, inv.periodEnd ?? inv.planChange?.periodEnd];
  return (
    <article className="gdf-doc mx-auto w-[210mm] max-w-full bg-white p-[12mm] text-[12px] leading-relaxed text-[#1b1f33]" aria-label={`Invoice ${inv.number}`}>
      <header className="flex items-start justify-between gap-6 border-b border-[#d8dbe8] pb-4">
        <div>
          <p className="text-[16px] font-semibold">{s.legalName ?? 'TeamGoDevs'}</p>
          {addr(s.address) && <p className="text-[#5a6078]">{addr(s.address)}</p>}
          {s.gstin && <p>GSTIN <span className="font-mono">{s.gstin}</span>{s.pan && <> · PAN <span className="font-mono">{s.pan}</span></>}</p>}
          {(s.email || s.phone) && <p className="text-[#5a6078]">{[s.email, s.phone].filter(Boolean).join(' · ')}</p>}
        </div>
        <div className="text-right">
          <p className="text-[18px] font-semibold tracking-wide">TAX INVOICE</p>
          <p className="font-mono">{inv.number}</p>
          <p>Issued {date(inv.issueDate)}</p>
          <p>Due {date(inv.dueDate)}</p>
          {inv.status !== 'due' && <p className="mt-1 font-semibold uppercase">{inv.status === 'paid' ? `Paid ${date(inv.paidAt)}` : 'Void'}</p>}
        </div>
      </header>
      <section className="grid grid-cols-2 gap-6 py-4">
        <div>
          <p className="text-[10px] font-semibold tracking-[0.08em] text-[#5a6078] uppercase">Bill to</p>
          <p className="font-semibold">{b.legalName || b.name}</p>
          {b.legalName && b.name && b.legalName !== b.name && <p>{b.name}</p>}
          {addr(b.address) && <p className="text-[#5a6078]">{addr(b.address)}</p>}
          <p>GSTIN {b.gstin ? <span className="font-mono">{b.gstin}</span> : 'Unregistered'}</p>
        </div>
        <div className="text-right">
          <p className="text-[10px] font-semibold tracking-[0.08em] text-[#5a6078] uppercase">Supply</p>
          <p>Place of supply: {stateName(inv.placeOfSupply)}{inv.placeOfSupply ? ` (${inv.placeOfSupply})` : ''}</p>
          <p>{inv.interState ? 'Inter-state supply — IGST' : 'Intra-state supply — CGST + SGST'}</p>
          <p>{REASON_LABEL[inv.reason]}{from && to ? ` · ${date(from)} – ${date(to)}` : ''}</p>
        </div>
      </section>
      <table className="w-full border-collapse">
        <thead>
          <tr className="border-y border-[#d8dbe8] text-left text-[10.5px] tracking-[0.04em] text-[#5a6078] uppercase">
            <th className="py-2 pr-2 font-semibold">#</th>
            <th className="py-2 pr-2 font-semibold">Description</th>
            <th className="py-2 pr-2 font-semibold">SAC</th>
            <th className="py-2 pr-2 text-right font-semibold">Taxable</th>
            <th className="py-2 pr-2 text-right font-semibold">GST</th>
            <th className="py-2 text-right font-semibold">Amount</th>
          </tr>
        </thead>
        <tbody>
          {(inv.lines ?? []).map((l, i) => (
            <tr key={i} className="border-b border-[#eceef5] align-top">
              <td className="py-2 pr-2">{i + 1}</td>
              <td className="py-2 pr-2">{l.description}{l.discountMinor > 0 && <span className="block text-[10.5px] text-[#5a6078]">Credit applied {money(l.discountMinor)}</span>}</td>
              <td className="py-2 pr-2 font-mono">{l.sac}</td>
              <td className="py-2 pr-2 text-right tabular-nums">{money(l.taxableMinor)}</td>
              <td className="py-2 pr-2 text-right tabular-nums">{pct(l.taxRate)}<span className="block text-[10.5px] text-[#5a6078]">{money(l.cgstMinor + l.sgstMinor + l.igstMinor)}</span></td>
              <td className="py-2 text-right tabular-nums">{money(l.totalMinor)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <section className="mt-3 flex justify-end">
        <dl className="grid w-[80mm] grid-cols-[1fr_auto] gap-x-4 gap-y-1 tabular-nums">
          <dt>Subtotal</dt><dd className="text-right">{money(inv.subtotalMinor)}</dd>
          {inv.creditAppliedMinor > 0 && <><dt>Credit applied</dt><dd className="text-right">− {money(inv.creditAppliedMinor)}</dd></>}
          <dt>Taxable value</dt><dd className="text-right">{money(inv.taxableMinor)}</dd>
          {inv.interState
            ? <><dt>IGST</dt><dd className="text-right">{money(inv.igstMinor)}</dd></>
            : <><dt>CGST</dt><dd className="text-right">{money(inv.cgstMinor)}</dd><dt>SGST</dt><dd className="text-right">{money(inv.sgstMinor)}</dd></>}
          {inv.roundOffMinor !== 0 && <><dt>Round off</dt><dd className="text-right">{money(inv.roundOffMinor)}</dd></>}
          <dt className="border-t border-[#d8dbe8] pt-1 font-semibold">Total</dt><dd className="border-t border-[#d8dbe8] pt-1 text-right font-semibold">{money(inv.totalMinor)}</dd>
        </dl>
      </section>
      <p className="mt-2"><span className="font-semibold">In words:</span> {amountInWords(inv.totalMinor)}</p>
      {inv.status === 'due' && inv.bank && (inv.bank.accountNumber || inv.bank.upiId) && (
        <section className="mt-4 rounded border border-[#d8dbe8] p-3">
          <p className="font-semibold">Pay by bank transfer or UPI, quoting {inv.number}</p>
          {inv.bank.accountNumber && <p>{inv.bank.accountName} · {inv.bank.bankName} · A/c <span className="font-mono">{inv.bank.accountNumber}</span> · IFSC <span className="font-mono">{inv.bank.ifsc}</span></p>}
          {inv.bank.upiId && <p>UPI <span className="font-mono">{inv.bank.upiId}</span></p>}
        </section>
      )}
      {inv.status === 'void' && inv.voidReason && <p className="mt-3">Void: {inv.voidReason}</p>}
      <footer className="mt-6 border-t border-[#d8dbe8] pt-3 text-[10.5px] text-[#5a6078]">
        GoDevsFlow subscription services supplied by {s.legalName ?? 'TeamGoDevs'}. This is TeamGoDevs’ invoice to you; it is not recorded in your organisation’s own books.
      </footer>
    </article>
  );
}

/** Screen preview + print/PDF of one SaaS invoice, with optional actions beside the print button. */
export function InvoicePrintView({ query, backTo, actions, aside }: {
  query: { data?: SaasInvoice; isLoading: boolean; isError: boolean; error: unknown; refetch: () => unknown };
  backTo: string;
  actions?: ReactNode;
  aside?: ReactNode;
}) {
  const navigate = useNavigate();
  const inv = query.data;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  return (
    <div>
      <style>{`
        @page { size: A4; margin: 0; }
        @media screen { .gdf-print-root { display: none; } }
        @media print { body > *:not(.gdf-print-root) { display: none !important; } html, body { background: #fff !important; } }
      `}</style>
      <div className="no-print mb-4 flex flex-wrap items-center gap-2">
        <Button variant="ghost" icon={<ArrowLeft className="size-4" />} onClick={() => (window.history.length > 1 ? navigate(-1) : navigate(backTo))}>Back</Button>
        <div className="min-w-0">
          <p className="truncate text-[15px] font-semibold">{inv ? `Invoice ${inv.number}` : 'Loading…'}</p>
          {inv && <p className="text-[12px] text-ink-3">{inv.organization?.name ?? inv.billTo?.name} · {REASON_LABEL[inv.reason]}</p>}
        </div>
        {inv && <InvoiceStatusBadge inv={inv} />}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {actions}
          <Button variant="primary" icon={<Printer className="size-4" />} disabled={!inv} onClick={() => window.print()}>Print / Save PDF</Button>
        </div>
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="overflow-auto rounded-panel bg-sunken p-6">
          {query.isLoading || !inv ? <Skeleton className="mx-auto h-[600px] w-[560px] max-w-full" /> : <div className="shadow-[0_18px_50px_-20px_rgb(20_24_50/0.45)] ring-1 ring-black/5"><SaasInvoiceDocument inv={inv} /></div>}
        </div>
        {aside && <div className="no-print flex flex-col gap-4">{aside}</div>}
      </div>
      {inv && createPortal(<div className="gdf-print-root"><SaasInvoiceDocument inv={inv} /></div>, document.body)}
    </div>
  );
}

export function PaymentsList({ payments, render }: { payments: SaasPayment[]; render?: (p: SaasPayment) => ReactNode }) {
  if (!payments.length) return <p className="text-[13px] text-ink-3">No payments recorded yet.</p>;
  return (
    <ul className="flex flex-col gap-3">
      {payments.map((p) => (
        <li key={p.id} className="rounded-control border border-line p-3 text-[13px]">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium">{METHOD_LABEL[p.method]} · <span className="font-mono">{p.reference}</span></span>
            <Badge tone={p.status === 'confirmed' ? 'positive' : p.status === 'rejected' ? 'danger' : 'info'}>{p.status}</Badge>
          </div>
          <p className="text-ink-3">{money(p.amountMinor)} · paid on {date(p.paidOn)} · by {p.submittedBy?.name ?? '—'}</p>
          {p.status === 'confirmed' && <p className="text-ink-3">Confirmed by {p.confirmedBy?.name ?? 'TeamGoDevs'} on {date(p.confirmedAt)}</p>}
          {p.status === 'rejected' && <p className="text-danger">Not matched: {p.rejectReason}</p>}
          {render?.(p)}
        </li>
      ))}
    </ul>
  );
}
