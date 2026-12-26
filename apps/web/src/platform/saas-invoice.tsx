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
  /** Set for online payments. */
  gatewayPaymentId?: string | null;
  currency?: string;
  channel?: string | null;
  capturedAt?: string | null;
  refundedMinor?: number;
  refunds?: { id: string; gatewayRefundId: string; amountMinor: number; status: 'pending' | 'processed' | 'failed'; startedAt: string }[];
  /** Why a person has to look at it. */
  attention?: 'invoice_void' | 'invoice_paid' | 'wrong_amount' | 'refunded_unused' | 'waiting' | 'refunded' | 'disputed' | 'dispute_lost' | null;
  /** For staff only. */
  attentionNote?: string | null;
  attentionDoneAt?: string | null;
  attentionDoneBy?: { name?: string; note?: string } | null;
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
  organization?: { name: string; slug: string } | null;
}

export const REASON_LABEL: Record<SaasInvoice['reason'], string> = {
  conversion: 'New subscription', renewal: 'Renewal', plan_change: 'Plan change', module_purchase: 'Module or add-on', manual: 'Manual',
};

export const METHOD_LABEL: Record<SaasPayment['method'], string> = { bank_transfer: 'Bank transfer', upi: 'UPI', razorpay: 'Razorpay', other: 'Other' };

export function invoiceStatus(inv: Pick<SaasInvoice, 'status' | 'dueDate' | 'payments' | 'affectsStanding'>): { label: string; tone: Tone } {
  if (inv.status === 'void') return { label: 'Void', tone: 'neutral' };
  if (inv.status === 'paid') return { label: 'Paid', tone: 'positive' };
  if (inv.payments?.some((p) => p.status === 'submitted')) return { label: 'Payment on its way', tone: 'info' };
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

/** Printable A4 invoice; a tax invoice only when the seller has a GSTIN. Plain colours so it prints and saves to PDF cleanly. */
export function SaasInvoiceDocument({ inv }: { inv: SaasInvoice }) {
  const s = inv.seller ?? {};
  const b = inv.billTo ?? {};
  // Nobody without a GSTIN may show GST, not even as 0 %. An old invoice that charged it shows what it charged.
  const gst = Boolean(s.gstin) || inv.taxMinor > 0;
  const [from, to] = [inv.periodStart ?? inv.planChange?.periodStart, inv.periodEnd ?? inv.planChange?.periodEnd];
  return (
    <article className="gdf-doc mx-auto w-[210mm] max-w-full bg-white p-[12mm] text-[12px] leading-relaxed text-[#1b1f33]" aria-label={`Invoice ${inv.number}`}>
      <header className="flex items-start justify-between gap-6 border-b border-[#d8dbe8] pb-4">
        <div>
          <p className="text-[16px] font-semibold">{s.legalName ?? 'TeamGoDevs'}</p>
          {addr(s.address) && <p className="text-[#5a6078]">{addr(s.address)}</p>}
          {(s.gstin || s.pan) && <p>{s.gstin && <>GSTIN <span className="font-mono">{s.gstin}</span></>}{s.gstin && s.pan && ' · '}{s.pan && <>PAN <span className="font-mono">{s.pan}</span></>}</p>}
          {(s.email || s.phone) && <p className="text-[#5a6078]">{[s.email, s.phone].filter(Boolean).join(' · ')}</p>}
        </div>
        <div className="text-right">
          <p className="text-[18px] font-semibold tracking-wide">{s.gstin ? 'TAX INVOICE' : 'INVOICE'}</p>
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
          {(gst || b.gstin) && <p>GSTIN {b.gstin ? <span className="font-mono">{b.gstin}</span> : 'Unregistered'}</p>}
        </div>
        <div className="text-right">
          <p className="text-[10px] font-semibold tracking-[0.08em] text-[#5a6078] uppercase">{gst ? 'Supply' : 'For'}</p>
          {gst && <p>Place of supply: {stateName(inv.placeOfSupply)}{inv.placeOfSupply ? ` (${inv.placeOfSupply})` : ''}</p>}
          {gst && <p>{inv.interState ? 'Inter-state supply — IGST' : 'Intra-state supply — CGST + SGST'}</p>}
          <p>{REASON_LABEL[inv.reason]}{from && to ? ` · ${date(from)} – ${date(to)}` : ''}</p>
        </div>
      </section>
      <table className="w-full border-collapse">
        <thead>
          <tr className="border-y border-[#d8dbe8] text-left text-[10.5px] tracking-[0.04em] text-[#5a6078] uppercase">
            <th className="py-2 pr-2 font-semibold">#</th>
            <th className="py-2 pr-2 font-semibold">Description</th>
            {gst && <><th className="py-2 pr-2 font-semibold">SAC</th><th className="py-2 pr-2 text-right font-semibold">Taxable</th><th className="py-2 pr-2 text-right font-semibold">GST</th></>}
            <th className="py-2 text-right font-semibold">Amount</th>
          </tr>
        </thead>
        <tbody>
          {(inv.lines ?? []).map((l, i) => (
            <tr key={i} className="border-b border-[#eceef5] align-top">
              <td className="py-2 pr-2">{i + 1}</td>
              <td className="py-2 pr-2">{l.description}{l.discountMinor > 0 && <span className="block text-[10.5px] text-[#5a6078]">Credit applied {money(l.discountMinor)}</span>}</td>
              {gst && (
                <>
                  <td className="py-2 pr-2 font-mono">{l.sac}</td>
                  <td className="py-2 pr-2 text-right tabular-nums">{money(l.taxableMinor)}</td>
                  <td className="py-2 pr-2 text-right tabular-nums">{pct(l.taxRate)}<span className="block text-[10.5px] text-[#5a6078]">{money(l.cgstMinor + l.sgstMinor + l.igstMinor)}</span></td>
                </>
              )}
              <td className="py-2 text-right tabular-nums">{money(l.totalMinor)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <section className="mt-3 flex justify-end">
        <dl className="grid w-[80mm] grid-cols-[1fr_auto] gap-x-4 gap-y-1 tabular-nums">
          <dt>Subtotal</dt><dd className="text-right">{money(inv.subtotalMinor)}</dd>
          {inv.creditAppliedMinor > 0 && <><dt>Credit applied</dt><dd className="text-right">− {money(inv.creditAppliedMinor)}</dd></>}
          {gst && <><dt>Taxable value</dt><dd className="text-right">{money(inv.taxableMinor)}</dd></>}
          {gst && (inv.interState
            ? <><dt>IGST</dt><dd className="text-right">{money(inv.igstMinor)}</dd></>
            : <><dt>CGST</dt><dd className="text-right">{money(inv.cgstMinor)}</dd><dt>SGST</dt><dd className="text-right">{money(inv.sgstMinor)}</dd></>)}
          {inv.roundOffMinor !== 0 && <><dt>Round off</dt><dd className="text-right">{money(inv.roundOffMinor)}</dd></>}
          <dt className="border-t border-[#d8dbe8] pt-1 font-semibold">Total</dt><dd className="border-t border-[#d8dbe8] pt-1 text-right font-semibold">{money(inv.totalMinor)}</dd>
        </dl>
      </section>
      <p className="mt-2"><span className="font-semibold">In words:</span> {amountInWords(inv.totalMinor)}</p>
      {inv.status === 'due' && <p className="mt-4">Pay online in GoDevsFlow, under Subscription &amp; billing.</p>}
      {inv.status === 'void' && inv.voidReason && <p className="mt-3">Void: {inv.voidReason}</p>}
      <footer className="mt-6 border-t border-[#d8dbe8] pt-3 text-[10.5px] text-[#5a6078]">
        GoDevsFlow subscription services supplied by {s.legalName ?? 'TeamGoDevs'}. This is TeamGoDevs’ invoice to you; it is not recorded in your organisation’s own books.
        {!gst && ' The seller is not registered under GST, and no GST is charged.'}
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

type Unused = Exclude<NonNullable<SaasPayment['attention']>, 'refunded' | 'disputed' | 'dispute_lost'>;
const NOT_USED: Record<Unused, string> = {
  invoice_void: 'Not used: the invoice was cancelled before the money arrived.',
  invoice_paid: 'Not used: the invoice was already paid.',
  wrong_amount: 'Not used: it is not the amount of the invoice.',
  refunded_unused: 'Not used: the money goes back.',
  waiting: 'The money has arrived and waits to be used.',
};
const CHANNEL: Record<string, string> = { upi: 'UPI', card: 'Card', netbanking: 'Netbanking', wallet: 'Wallet', emi: 'EMI', paylater: 'Pay later' };
const unused = (a: SaasPayment['attention']): a is Unused => !!a && a in NOT_USED;
export const paidHow = (p: SaasPayment) => (p.method === 'razorpay' ? `Online${p.channel ? ` · ${CHANNEL[p.channel] ?? p.channel}` : ''}` : METHOD_LABEL[p.method]);
export const paymentMoney = (minor: number, currency = 'INR') => (currency === 'INR' ? money(minor) : `${currency} ${(minor / 100).toFixed(2)}`);

export function PaymentBadge({ p }: { p: SaasPayment }) {
  const [label, tone]: [string, Tone] =
    p.status === 'submitted' ? [p.capturedAt ? 'Received · being used' : p.gatewayPaymentId ? 'On its way' : 'Bank transfer reported', 'info']
      : p.status === 'rejected' ? [p.gatewayPaymentId ? 'Failed' : 'Not found', 'danger']
        : p.refundedMinor ? [p.refundedMinor >= p.amountMinor ? 'Refunded' : 'Partly refunded', 'neutral']
          : unused(p.attention) ? ['Received · not used', 'warning'] : ['Received', 'positive'];
  return <Badge tone={tone}>{label}</Badge>;
}

const REFUND = { pending: 'Refund started', processed: 'Refunded', failed: 'Refund failed' };

export function PaymentsList({ payments, render }: { payments: SaasPayment[]; render?: (p: SaasPayment) => ReactNode }) {
  if (!payments.length) return <p className="text-[13px] text-ink-3">No payments yet.</p>;
  return (
    <ul className="flex flex-col gap-3">
      {payments.map((p) => (
        <li key={p.id} className="rounded-control border border-line p-3 text-[13px]">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium">{paidHow(p)}</span>
            <PaymentBadge p={p} />
          </div>
          <p className="font-mono text-[12px] break-all text-ink-2">{p.reference}</p>
          <p className="text-ink-3">{paymentMoney(p.amountMinor, p.currency)} · {date(p.paidOn ?? p.submittedAt)}{p.submittedBy?.name ? ` · by ${p.submittedBy.name}` : ''}</p>
          {p.status === 'confirmed' && !p.gatewayPaymentId && <p className="text-ink-3">Confirmed by {p.confirmedBy?.name ?? 'TeamGoDevs'} on {date(p.confirmedAt)}</p>}
          {unused(p.attention) && <p className="text-warning">{NOT_USED[p.attention]}</p>}
          {p.status === 'rejected' && <p className="text-danger">{p.rejectReason}</p>}
          {p.refunds?.map((r) => <p key={r.id} className={r.status === 'failed' ? 'text-danger' : 'text-ink-2'}>{REFUND[r.status]}: {paymentMoney(r.amountMinor, p.currency)} · {date(r.startedAt)}</p>)}
          {render?.(p)}
        </li>
      ))}
    </ul>
  );
}
