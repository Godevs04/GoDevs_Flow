import { CircleCheck, Clock, CreditCard } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { ApiError, tenantApi } from '../lib/api';
import type { SaasInvoice } from '../platform/saas-invoice';
import { Button, Dialog } from '../ui';

/**
 * Pays an invoice of GoDevsFlow in Razorpay's own window. The browser only opens that window and passes on what it says:
 * the server asks Razorpay before anything counts as paid.
 */

export interface OnlinePayment { ready: boolean; test: boolean }

type Checkout =
  | { state: 'open'; keyId: string; orderId: string; amountMinor: number; currency: string; invoiceNumber: string; test: boolean; prefill: { name: string; email: string } }
  | { state: 'paid' | 'pending' };
interface Answer { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }
interface RazorpayWindow { open(): void; on(event: 'payment.failed', fn: (r: { error?: { description?: string } }) => void): void }
type Razorpay = new (options: object) => RazorpayWindow;

export type PayStep =
  /** `window`: Razorpay's window is in front, so ours is not there. */
  | { at: 'opening' | 'window' | 'checking' | 'paid' | 'pending' | 'closed' | 'unused' }
  | { at: 'failed' | 'stopped'; why: string };

const SCRIPT = 'https://checkout.razorpay.com/v1/checkout.js';
let script: Promise<Razorpay> | null = null;

/** Razorpay's script is loaded when somebody pays, never before. */
function loadRazorpay() {
  script ??= new Promise<Razorpay>((resolve, reject) => {
    const fail = (el?: HTMLElement) => { el?.remove(); script = null; reject(new Error('The payment window could not be loaded. Check your internet connection, or whether something in your browser blocks checkout.razorpay.com.')); };
    const el = document.createElement('script');
    el.src = SCRIPT;
    el.onload = () => { const R = (window as { Razorpay?: Razorpay }).Razorpay; if (R) resolve(R); else fail(el); };
    el.onerror = () => fail(el);
    document.head.append(el);
  });
  return script;
}

const text = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : 'Something went wrong. Please try again.');
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function useOnlinePayment(onDone: () => unknown, waitMs = 4_000) {
  const [step, setStep] = useState<PayStep | null>(null);
  const invoice = useRef('');

  const show = async (s: PayStep) => {
    setStep(s);
    if (s.at === 'paid' || s.at === 'pending' || s.at === 'unused') await onDone();
  };

  /** Looks for about a minute whether the money has arrived. It goes on arriving when nobody looks. */
  const watch = async (id: string) => {
    for (let i = 0; i < 15; i++) {
      await pause(waitMs);
      const inv = await tenantApi.get<SaasInvoice>(`/billing/invoices/${id}`).catch(() => null);
      if (inv?.status === 'paid') return show({ at: 'paid' });
      const last = inv?.payments.filter((p) => p.method === 'razorpay').at(-1);
      if (last?.status === 'rejected') return show({ at: 'failed', why: last.rejectReason ?? '' });
      if (last?.status === 'confirmed') return show({ at: 'unused' });
    }
    return show({ at: 'pending' });
  };

  const pay = async (invoiceId: string) => {
    invoice.current = invoiceId;
    setStep({ at: 'opening' });
    const path = `/billing/invoices/${invoiceId}/checkout`;
    let c: Checkout;
    let Window: Razorpay;
    try {
      [c, Window] = await Promise.all([tenantApi.post<Checkout>(path), loadRazorpay()]);
    } catch (e) {
      return show({ at: 'stopped', why: text(e) });
    }
    if (c.state !== 'open') return show({ at: c.state });
    let failed = '';
    let answered = false;
    const w = new Window({
      key: c.keyId, order_id: c.orderId, amount: c.amountMinor, currency: c.currency, name: 'GoDevsFlow', description: `Invoice ${c.invoiceNumber}`, prefill: c.prefill,
      handler: async (a: Answer) => {
        answered = true;
        setStep({ at: 'checking' });
        const r = await tenantApi.post<{ state: 'paid' | 'pending' | 'failed' | 'unused' }>(`${path}/verify`, { razorpay_order_id: a.razorpay_order_id, razorpay_payment_id: a.razorpay_payment_id, razorpay_signature: a.razorpay_signature })
          // Not reached: the server hears of the payment from Razorpay too.
          .catch((e: unknown) => (e instanceof ApiError && e.status === 422 ? { state: 'stopped' as const, why: e.message } : { state: 'pending' as const }));
        if (r.state === 'pending') return watch(invoiceId);
        return show(r.state === 'failed' ? { at: 'failed', why: failed } : r.state === 'stopped' ? { at: 'stopped', why: r.why } : { at: r.state });
      },
      modal: {
        ondismiss: async () => {
          if (answered) return;
          setStep({ at: 'checking' });
          // A payment by UPI may have gone through although the window was closed: the server asks Razorpay.
          const now = await tenantApi.post<Checkout>(path).catch(() => null);
          return show(now && now.state !== 'open' ? { at: now.state } : failed ? { at: 'failed', why: failed } : { at: 'closed' });
        },
      },
    });
    w.on('payment.failed', (r) => { failed = r.error?.description ?? 'The payment failed.'; });
    setStep({ at: 'window' });
    w.open();
  };

  return { pay, busy: step !== null, view: step && step.at !== 'window' ? <PaymentStep step={step} onClose={() => setStep(null)} onRetry={() => void pay(invoice.current)} /> : null };
}

const Line = ({ icon, children }: { icon: ReactNode; children: ReactNode }) => <div className="flex items-start gap-3 text-[13px]"><span className="mt-0.5 shrink-0">{icon}</span><div className="flex flex-col gap-2">{children}</div></div>;

export function PaymentStep({ step, onClose, onRetry }: { step: PayStep; onClose: () => void; onRetry: () => void }) {
  const waiting = step.at === 'opening' || step.at === 'checking';
  const again = step.at === 'failed' || step.at === 'closed' || step.at === 'stopped';
  const title = {
    opening: 'Opening the payment window', window: '', checking: 'Waiting for confirmation', paid: 'Payment received', pending: 'Your payment is on its way',
    closed: 'You closed the payment window', unused: 'Your payment needs a look', failed: 'The payment did not go through', stopped: 'Payment could not be opened',
  }[step.at];
  return (
    <Dialog open onClose={waiting ? () => undefined : onClose} title={title}
      footer={waiting ? undefined : <><Button variant={again ? undefined : 'primary'} onClick={onClose}>Close</Button>{again && <Button variant="primary" onClick={onRetry}>Try again</Button>}</>}>
      <div role="status" aria-live="polite">
        {step.at === 'opening' && <Line icon={<CreditCard className="size-4" />}><p>One moment. You pay in the secure window of Razorpay, by UPI, card or netbanking.</p></Line>}
        {step.at === 'checking' && <Line icon={<Clock className="size-4" />}><p>We are asking Razorpay about your payment. This can take a minute. Please do not pay again.</p></Line>}
        {step.at === 'paid' && <Line icon={<CircleCheck className="size-4 text-positive" />}><p>Thank you. The invoice is paid, and what you ordered is switched on.</p></Line>}
        {step.at === 'pending' && <Line icon={<Clock className="size-4" />}><p>Your bank has not finished the payment yet. Please do not pay again.</p><p>We keep checking. As soon as the money has arrived, the invoice is marked paid by itself. You can close this window.</p></Line>}
        {step.at === 'closed' && <p className="text-[13px]">No payment has reached us. The invoice stays open, and you can pay whenever you like.</p>}
        {step.at === 'unused' && <p className="text-[13px]">Your money has arrived, but it could not be used for this invoice. Our team has been told and looks at the refund. You find the payment on the invoice.</p>}
        {step.at === 'failed' && <div className="flex flex-col gap-2 text-[13px]">{step.why && <p>{step.why}</p>}<p>The invoice is still open. If money has left your account, your bank gives it back by itself.</p></div>}
        {step.at === 'stopped' && <p className="text-[13px]">{step.why}</p>}
      </div>
    </Dialog>
  );
}

/** Beside the Pay button: why it cannot be pressed, or that no real money is used. */
export function PaymentNote({ online }: { online: OnlinePayment }) {
  if (!online.ready) return <p className="text-[13px] text-ink-3">Online payment is not available yet. Nothing is charged and your present plan stays as it is. The invoice waits for you here.</p>;
  return online.test ? <p className="text-[13px] text-warning">Test mode: payments here use no real money.</p> : null;
}
