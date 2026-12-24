import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CreditCard, ReceiptIndianRupee } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { ApiError, refresh, tenantApi } from '../../lib/api';
import { date, money } from '../../lib/format';
import { useCan } from '../../lib/session';
import { Badge, Button, Dialog, EmptyState, ErrorState, Field, Input, Meta, PageHeader, Panel, Select, Skeleton, Table, Tabs, Td, Th, toast, Tr } from '../../ui';
import { ExtrasPanel, PlanNotes, UsagePanel } from './plan-usage';
import { InvoicePrintView, InvoiceStatusBadge, PaymentsList, REASON_LABEL, type SaasInvoice } from '../../platform/saas-invoice';

type Interval = 'monthly' | 'annual';

const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
interface PlanOption { id: string; code: string; name: string; description?: string; priceMonthlyMinor: number; priceAnnualMinor: number; setupFeeMinor?: number; includedModules: string[]; limits: { users: number; branches: number; warehouses: number } }

interface Overview {
  subscription: { id: string; planId: string; planCode: string; status: 'trialing' | 'active' | 'past_due' | 'suspended' | 'cancelled'; interval: Interval; currentPeriodStart: string; currentPeriodEnd: string; trialEndsAt?: string; graceEndsAt?: string } | null;
  plan: PlanOption | null;
  standing: 'good' | 'grace' | 'lapsed';
  account: { creditMinor: number; cancelAtPeriodEnd: boolean; cancelRequestedAt?: string; suspendedForNonPaymentAt?: string; addons: { moduleId: string; name: string; since?: string; removeAtPeriodEnd: boolean; priceMinor: number }[] };
  plans: PlanOption[];
  invoices: SaasInvoice[];
  outstanding: { id: string; number: string; totalMinor: number; dueDate: string; overdue: boolean }[];
  /** A plan that starts when its payment is confirmed. */
  waitingChange: { invoiceId: string; number: string; totalMinor: number; interval: Interval; planName: string; paymentReported: boolean } | null;
  nextRenewal: { on: string; periodEnd: string; charges: { description: string; amountMinor: number }[]; totalMinor: number; creditAppliedMinor: number } | null;
  graceDays: number;
  paymentMethods: { id: 'manual' | 'razorpay'; label: string; configured: boolean }[];
}

interface Quote {
  mode: 'subscribe' | 'switch_trial' | 'change';
  charges: { description: string; amountMinor: number }[];
  creditToAddMinor: number;
  periodStart: string;
  periodEnd: string;
  totals: { taxableMinor: number; taxMinor: number; totalMinor: number; creditAppliedMinor: number };
  conflicts: { code: string; message: string }[];
  gains: string[];
  losses: string[];
}

const STATUS: Record<NonNullable<Overview['subscription']>['status'], { label: string; tone: 'info' | 'positive' | 'warning' | 'danger' | 'neutral' }> = {
  trialing: { label: 'Free trial', tone: 'info' },
  active: { label: 'Active', tone: 'positive' },
  past_due: { label: 'Payment overdue', tone: 'warning' },
  suspended: { label: 'Suspended', tone: 'danger' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
};

const priceOf = (p: Pick<PlanOption, 'priceMonthlyMinor' | 'priceAnnualMinor'>, i: Interval) => (i === 'annual' ? p.priceAnnualMinor : p.priceMonthlyMinor);

export function SubscriptionPage() {
  const can = useCan();
  const manage = can('core.subscription.manage');
  const qc = useQueryClient();
  const navigate = useNavigate();
  const ov = useQuery({ queryKey: ['billing', 'overview'], queryFn: () => tenantApi.get<Overview>('/billing/overview') });
  const [interval, setBillingInterval] = useState<Interval | null>(null);
  const [change, setChange] = useState<{ plan: PlanOption; convert: boolean } | null>(null);
  const [pay, setPay] = useState<string | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');

  const invalidate = async () => {
    await qc.invalidateQueries({ queryKey: ['billing'] });
    await refresh('tenant'); // plan, standing and navigation may have changed
  };
  const cancel = useMutation({
    mutationFn: (on: boolean) => (on ? tenantApi.post('/billing/cancel', { reason: cancelReason || undefined }) : tenantApi.post('/billing/resume')),
    onSuccess: async (_r, on) => (setCancelOpen(false), await invalidate(), toast.success(on ? 'Your subscription will end with the current period. Your data is kept.' : 'Cancellation withdrawn')),
    onError: (e) => toast.error(e),
  });
  const withdraw = useMutation({
    mutationFn: () => tenantApi.post('/billing/change-plan/withdraw'),
    onSuccess: async () => (await invalidate(), toast.success('Withdrawn. Your plan stays as it is.')),
    onError: (e) => toast.error(e),
  });
  const addon = useMutation({
    mutationFn: ({ moduleId, remove }: { moduleId: string; remove: boolean }) => tenantApi.post(`/billing/addons/${moduleId}/${remove ? 'remove' : 'keep'}`),
    onSuccess: async (_r, v) => (await invalidate(), toast.success(v.remove ? 'The add-on ends with the current period' : 'Add-on kept')),
    onError: (e) => toast.error(e),
  });

  if (ov.isLoading) return <div className="space-y-3"><Skeleton className="h-7 w-64" /><Skeleton className="h-40 w-full" /></div>;
  if (ov.isError) return <Panel><ErrorState error={ov.error} onRetry={() => ov.refetch()} /></Panel>;
  const d = ov.data!;
  const sub = d.subscription;
  const iv: Interval = interval ?? sub?.interval ?? 'monthly';
  const paid = sub?.status === 'active' || sub?.status === 'past_due';
  const st = sub ? STATUS[sub.status] : null;

  return (
    <div>
      <PageHeader
        title="Subscription & billing"
        description="Your GoDevsFlow plan, add-ons and TeamGoDevs’ invoices to you. These invoices are not part of your own books."
        meta={st && <Badge tone={st.tone}>{st.label}</Badge>}
      />

      {sub?.status === 'suspended' && (
        <div role="alert" className="mb-4 rounded-panel border border-danger/25 bg-danger-soft px-4 py-3 text-[13px] text-danger">
          <p className="font-semibold">Your subscription is suspended for non-payment.</p>
          <p>Paid modules are paused; every record is kept. Pay the overdue invoice below — access returns as soon as TeamGoDevs confirms the payment.</p>
        </div>
      )}
      {sub?.status === 'past_due' && (
        <div role="status" className="mb-4 rounded-panel border border-warning/25 bg-warning-soft px-4 py-3 text-[13px] text-warning">
          Payment is overdue. Pay by {date(sub.graceEndsAt)} to avoid suspension.
        </div>
      )}

      {d.waitingChange && (
        <div role="status" className="mb-4 flex flex-wrap items-center gap-3 rounded-panel border border-line bg-solid px-4 py-3 text-[13px]">
          <p className="min-w-60 flex-1">
            <span className="font-semibold">{d.waitingChange.planName} ({d.waitingChange.interval}) starts when your payment is confirmed.</span>{' '}
            {d.waitingChange.paymentReported
              ? `TeamGoDevs is checking your payment for ${d.waitingChange.number}.`
              : `Pay invoice ${d.waitingChange.number} by bank transfer or UPI and enter the reference.`}{' '}
            {sub?.status === 'trialing' ? 'Until then your free trial goes on unchanged.' : 'Until then your subscription stays as it is.'}
          </p>
          {manage && !d.waitingChange.paymentReported && <Button size="sm" variant="ghost" loading={withdraw.isPending} onClick={() => withdraw.mutate()}>Withdraw</Button>}
        </div>
      )}

      <PlanNotes link={false} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex flex-col gap-4">
          {d.outstanding.length > 0 && (
            <Panel flush title="To pay">
              <ul className="divide-y divide-line">
                {d.outstanding.map((o) => (
                  <li key={o.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                    <span className="font-mono text-[13px]">{o.number}</span>
                    <span className="tabular font-semibold">{money(o.totalMinor)}</span>
                    <span className={o.overdue ? 'text-[13px] text-danger' : 'text-[13px] text-ink-3'}>{o.overdue ? 'Overdue since' : 'Due'} {date(o.dueDate)}</span>
                    <div className="ml-auto flex gap-2">
                      <Button size="sm" onClick={() => navigate(`/app/subscription/invoices/${o.id}`)}>View</Button>
                      {manage && <Button size="sm" variant="primary" onClick={() => setPay(o.id)}>Pay</Button>}
                    </div>
                  </li>
                ))}
              </ul>
            </Panel>
          )}

          <Panel title="Plans" actions={<Tabs value={iv} onChange={setBillingInterval} items={[{ value: 'monthly', label: 'Monthly' }, { value: 'annual', label: 'Annual' }]} />}>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {d.plans.map((p) => {
                const current = sub?.planId === p.id && (sub?.status === 'trialing' || sub?.interval === iv);
                const subscribeMode = !paid;
                return (
                  <div key={p.id} className={`rounded-panel border p-4 ${current ? 'border-brand/50 bg-brand-soft/40' : 'border-line bg-solid/60'}`}>
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="text-[15px] font-semibold">{p.name}</p>
                      {current && <Badge tone="brand">{sub?.status === 'trialing' ? 'Trialling' : 'Current'}</Badge>}
                    </div>
                    <p className="mt-1 text-[20px] font-semibold tabular">{money(priceOf(p, iv))}<span className="text-[12px] font-normal text-ink-3"> /{iv === 'annual' ? 'year' : 'month'} + GST</span></p>
                    {p.description && <p className="text-[13px] text-ink-3">{p.description}</p>}
                    <p className="mt-1 text-[12px] text-ink-3">{n(p.limits.users, 'user')} · {n(p.limits.branches, 'branch', 'branches')} · {n(p.limits.warehouses, 'warehouse')}{p.setupFeeMinor ? ` · one-time setup ${money(p.setupFeeMinor)}` : ''}</p>
                    {manage && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {subscribeMode && <Button size="sm" variant="primary" onClick={() => setChange({ plan: p, convert: true })}>Subscribe</Button>}
                        {sub?.status === 'trialing' && sub.planId !== p.id && <Button size="sm" onClick={() => setChange({ plan: p, convert: false })}>Try this plan instead</Button>}
                        {paid && !current && <Button size="sm" variant="primary" onClick={() => setChange({ plan: p, convert: false })}>{priceOf(p, iv) >= (d.plan ? priceOf(d.plan, iv) : 0) ? 'Upgrade' : 'Switch'}</Button>}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </Panel>

          <Panel flush title="Invoices">
            {d.invoices.length === 0 ? (
              <EmptyState icon={<ReceiptIndianRupee className="size-5" />} title="No invoices yet" body={sub?.status === 'trialing' ? 'Your free trial costs nothing. The first invoice is issued when you subscribe.' : 'Invoices appear here when TeamGoDevs bills your next renewal or a module you buy.'} />
            ) : (
              <Table>
                <thead><tr><Th>Invoice</Th><Th>For</Th><Th>Issued</Th><Th>Due</Th><Th align="right">Total</Th><Th>Status</Th></tr></thead>
                <tbody>
                  {d.invoices.map((i) => (
                    <Tr key={i.id} onClick={() => navigate(`/app/subscription/invoices/${i.id}`)}>
                      <Td className="font-mono text-[12.5px]">{i.number}</Td>
                      <Td className="text-ink-2">{REASON_LABEL[i.reason]}</Td>
                      <Td className="tabular text-ink-2">{date(i.issueDate)}</Td>
                      <Td className="tabular text-ink-2">{date(i.dueDate)}</Td>
                      <Td align="right">{money(i.totalMinor)}</Td>
                      <Td><InvoiceStatusBadge inv={i} /></Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Panel>
        </div>

        <div className="flex flex-col gap-4">
          <Panel title="Current subscription">
            {!sub ? <p className="text-ink-3">No subscription record. Contact TeamGoDevs.</p> : (
              <Meta items={[
                ['Plan', <span className="capitalize">{d.plan?.name ?? sub.planCode} · {sub.interval}</span>],
                ...(sub.status === 'trialing'
                  ? [['Trial ends', date(sub.trialEndsAt)] as [string, string]]
                  : [['Current period', `${date(sub.currentPeriodStart)} – ${date(sub.currentPeriodEnd)}`] as [string, string]]),
                ['Credit balance', money(d.account.creditMinor)],
                ...(d.account.cancelAtPeriodEnd ? [['Ends on', date(sub.currentPeriodEnd)] as [string, string]] : []),
              ]} />
            )}
            {manage && paid && (
              <div className="mt-4 border-t border-line pt-3">
                {d.account.cancelAtPeriodEnd
                  ? <Button size="sm" loading={cancel.isPending} onClick={() => cancel.mutate(false)}>Keep my subscription</Button>
                  : <Button size="sm" variant="ghost" onClick={() => setCancelOpen(true)}>Cancel at period end</Button>}
              </div>
            )}
          </Panel>

          <UsagePanel />
          <ExtrasPanel interval={sub?.interval ?? 'monthly'} canBuy={paid} onDone={invalidate} />

          {d.nextRenewal && (
            <Panel title="Next renewal">
              <p className="text-[13px] text-ink-3">On {date(d.nextRenewal.on)}, for {date(d.nextRenewal.on)} – {date(d.nextRenewal.periodEnd)}</p>
              <ul className="mt-2 flex flex-col gap-1 text-[13px]">
                {d.nextRenewal.charges.map((c, i) => <li key={i} className="flex justify-between gap-3"><span>{c.description}</span><span className="tabular">{money(c.amountMinor)}</span></li>)}
              </ul>
              {d.nextRenewal.creditAppliedMinor > 0 && <p className="mt-1 text-[13px] text-positive">Credit applied − {money(d.nextRenewal.creditAppliedMinor)}</p>}
              <p className="mt-2 flex justify-between border-t border-line pt-2 text-[13px] font-semibold"><span>Total incl. GST</span><span className="tabular">{money(d.nextRenewal.totalMinor)}</span></p>
            </Panel>
          )}

          <Panel title="Add-on modules">
            {d.account.addons.length === 0 ? <p className="text-[13px] text-ink-3">None. Buy extra modules from Administration → Modules.</p> : (
              <ul className="flex flex-col gap-2 text-[13px]">
                {d.account.addons.map((a) => (
                  <li key={a.moduleId} className="flex items-center gap-2">
                    <span className="flex-1">{a.name}<span className="block text-[12px] text-ink-3">{money(a.priceMinor)} per {iv === 'annual' ? 'year' : 'month'}{a.removeAtPeriodEnd ? ' · ends with this period' : ''}</span></span>
                    {manage && (a.removeAtPeriodEnd
                      ? <Button size="sm" loading={addon.isPending && addon.variables?.moduleId === a.moduleId} onClick={() => addon.mutate({ moduleId: a.moduleId, remove: false })}>Keep</Button>
                      : <Button size="sm" variant="ghost" loading={addon.isPending && addon.variables?.moduleId === a.moduleId} onClick={() => addon.mutate({ moduleId: a.moduleId, remove: true })}>Remove</Button>)}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>

      {change && <ChangePlanDialog plan={change.plan} interval={iv} current={paid ? sub.interval : null} convert={change.convert} onClose={() => setChange(null)} onDone={invalidate} />}
      {pay && <PayDialog invoiceId={pay} methods={d.paymentMethods} onClose={() => setPay(null)} onDone={invalidate} />}
      <Dialog open={cancelOpen} onClose={() => setCancelOpen(false)} title="Cancel at the end of this period?" tone="danger"
        footer={<><Button onClick={() => setCancelOpen(false)}>Keep subscription</Button><Button variant="danger" loading={cancel.isPending} onClick={() => cancel.mutate(true)}>Schedule cancellation</Button></>}>
        <p className="mb-3">You keep full access until {date(sub?.currentPeriodEnd)}. After that paid modules pause and no renewal invoice is issued. Your data is kept and you can subscribe again at any time.</p>
        <Field label="Reason" optional>{(p) => <Input {...p} value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} maxLength={300} />}</Field>
      </Dialog>
    </div>
  );
}

function ChangePlanDialog({ plan, interval, current, convert, onClose, onDone }: { plan: PlanOption; interval: Interval; current: Interval | null; convert: boolean; onClose: () => void; onDone: () => Promise<void> }) {
  const body = { planId: plan.id, interval };
  const quote = useQuery({ queryKey: ['billing', 'quote', body, convert], queryFn: () => tenantApi.post<Quote>('/billing/quote', { ...body, convert }), retry: false });
  const apply = useMutation({
    mutationFn: () => tenantApi.post<{ invoice: SaasInvoice | null; waiting: boolean }>(convert ? '/billing/subscribe' : '/billing/change-plan', body),
    onSuccess: async (r) => {
      onClose();
      await onDone();
      toast.success(r.waiting && r.invoice ? `Invoice ${r.invoice.number} for ${money(r.invoice.totalMinor)} is ready to pay. ${plan.name} starts when the payment is confirmed.` : `You are now on ${plan.name}.`);
    },
    onError: (e) => toast.error(e),
  });
  const q = quote.data;
  const title = convert ? `Subscribe to ${plan.name}` : q?.mode === 'switch_trial' ? `Try ${plan.name} instead` : `Move to ${plan.name}`;
  return (
    <Dialog open onClose={onClose} title={title} wide
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!q || q.conflicts.length > 0} loading={apply.isPending} onClick={() => apply.mutate()}>{q && q.totals.totalMinor > 0 ? `Confirm · ${money(q.totals.totalMinor)}` : 'Confirm'}</Button></>}>
      {quote.isLoading ? <Skeleton className="h-24 w-full" /> : quote.isError ? (
        <p role="alert" className="text-danger">{quote.error instanceof ApiError ? quote.error.message : 'This change is not possible right now.'}</p>
      ) : q && (
        <div className="text-[13px]">
          {q.conflicts.length > 0 && (
            <div role="alert" className="mb-3 rounded-control border border-warning/25 bg-warning-soft p-3 text-warning">
              <p className="font-semibold">Before you can move:</p>
              <ul className="mt-1 list-disc pl-5">{q.conflicts.map((c) => <li key={c.message}>{c.message}</li>)}</ul>
            </div>
          )}
          {q.gains.length > 0 && <p className="mb-1">You get: {q.gains.join(', ')}.</p>}
          {q.losses.length > 0 && <p className="mb-3">You will no longer have: {q.losses.join(', ')}. Your records stay and can be seen on the web.</p>}
          {q.mode === 'switch_trial' && <p>Your free trial continues on {plan.name} with its limits and modules. Nothing is charged now.</p>}
          {q.mode === 'subscribe' && <p>Your paid {interval === 'annual' ? 'year' : 'month'} starts on the day the payment is confirmed. Until then nothing changes. The invoice is payable by bank transfer or UPI.</p>}
          {q.mode === 'change' && <p>{q.totals.totalMinor === 0 ? 'The change is made at once. An unused difference becomes credit on your next invoice.' : interval === current ? 'You pay only the difference for the rest of the current period. The plan changes when the payment is confirmed.' : 'What is left of your present period is taken off. The new period starts when the payment is confirmed.'}</p>}
          {q.charges.length > 0 && (
            <ul className="mt-3 flex flex-col gap-1 rounded-control border border-line p-3">
              {q.charges.map((c, i) => <li key={i} className="flex justify-between gap-4"><span>{q.totals.totalMinor > 0 && interval !== current ? c.description.split(' · ')[0] : c.description}</span><span className="tabular">{money(c.amountMinor)}</span></li>)}
              {q.totals.creditAppliedMinor > 0 && <li className="flex justify-between text-positive"><span>Credit applied</span><span className="tabular">− {money(q.totals.creditAppliedMinor)}</span></li>}
              <li className="flex justify-between"><span>GST</span><span className="tabular">{money(q.totals.taxMinor)}</span></li>
              <li className="mt-1 flex justify-between border-t border-line pt-1 font-semibold"><span>Total</span><span className="tabular">{money(q.totals.totalMinor)}</span></li>
            </ul>
          )}
          {q.creditToAddMinor > 0 && <p className="mt-2 text-positive">{money(q.creditToAddMinor)} credit will be added for the unused part of your current plan.</p>}
        </div>
      )}
    </Dialog>
  );
}

function PayDialog({ invoiceId, methods, onClose, onDone }: { invoiceId: string; methods: Overview['paymentMethods']; onClose: () => void; onDone: () => Promise<void> }) {
  const [method, setMethod] = useState<'bank_transfer' | 'upi'>('upi');
  const [reference, setReference] = useState('');
  const [paidOn, setPaidOn] = useState(new Date().toISOString().slice(0, 10));
  const [error, setError] = useState<string | undefined>();
  const checkout = useQuery({
    queryKey: ['billing', 'checkout', invoiceId],
    queryFn: () => tenantApi.post<{ amountMinor: number; reference: string; instructions: string; bank?: { accountName?: string; bankName?: string; accountNumber?: string; ifsc?: string; upiId?: string } | null }>(`/billing/invoices/${invoiceId}/checkout`, { provider: 'manual' }),
  });
  const razorpay = methods.find((m) => m.id === 'razorpay');
  const online = useMutation({
    mutationFn: () => tenantApi.post(`/billing/invoices/${invoiceId}/checkout`, { provider: 'razorpay' }),
    onError: (e) => toast.error(e),
  });
  const submit = useMutation({
    mutationFn: () => tenantApi.post(`/billing/invoices/${invoiceId}/payments`, { method, reference: reference.trim(), paidOn }),
    onSuccess: async () => (onClose(), await onDone(), toast.success('Thank you. TeamGoDevs will confirm the payment against the bank statement.')),
    onError: (e) => (e instanceof ApiError && e.details?.fields ? setError(e.details.fields.reference ?? e.details.fields.paidOn) : toast.error(e)),
  });
  const c = checkout.data;
  return (
    <Dialog open onClose={onClose} title="Pay invoice" wide
      footer={<><Button onClick={onClose}>Close</Button><Button variant="primary" disabled={reference.trim().length < 6} loading={submit.isPending} onClick={() => submit.mutate()}>Submit payment reference</Button></>}>
      {checkout.isLoading ? <Skeleton className="h-20 w-full" /> : checkout.isError ? <ErrorState error={checkout.error} onRetry={() => checkout.refetch()} /> : c && (
        <div className="flex flex-col gap-3 text-[13px]">
          <p className="text-[18px] font-semibold tabular">{money(c.amountMinor)}</p>
          <p>{c.instructions}</p>
          {c.bank && (c.bank.accountNumber || c.bank.upiId) ? (
            <div className="rounded-control border border-line p-3">
              {c.bank.accountNumber && <p>{c.bank.accountName} · {c.bank.bankName}<br />A/c <span className="font-mono">{c.bank.accountNumber}</span> · IFSC <span className="font-mono">{c.bank.ifsc}</span></p>}
              {c.bank.upiId && <p className="mt-1">UPI <span className="font-mono">{c.bank.upiId}</span></p>}
              <p className="mt-1 text-ink-3">Quote <span className="font-mono">{c.reference}</span> in the remarks.</p>
            </div>
          ) : <p className="text-warning">TeamGoDevs has not published bank details yet. Contact TeamGoDevs billing for them.</p>}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[150px_1fr_160px]">
            <Field label="Paid by">{(p) => <Select {...p} value={method} onChange={(e) => setMethod(e.target.value as 'bank_transfer' | 'upi')}><option value="upi">UPI</option><option value="bank_transfer">Bank transfer</option></Select>}</Field>
            <Field label={method === 'upi' ? 'UPI reference (UTR)' : 'UTR / transaction reference'} error={error}>{(p) => <Input {...p} value={reference} onChange={(e) => (setReference(e.target.value), setError(undefined))} className="font-mono" data-autofocus />}</Field>
            <Field label="Paid on">{(p) => <Input {...p} type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} max={new Date().toISOString().slice(0, 10)} />}</Field>
          </div>
          {razorpay && (
            <div className="flex items-center gap-2 border-t border-line pt-3">
              <Button size="sm" icon={<CreditCard className="size-3.5" />} disabled={!razorpay.configured} loading={online.isPending} onClick={() => online.mutate()}>Pay online</Button>
              <span className="text-[12px] text-ink-3">{razorpay.configured ? razorpay.label : 'Online payment (Razorpay) is not set up yet.'}</span>
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}

export function TenantInvoicePage() {
  const { id } = useParams();
  const can = useCan();
  const qc = useQueryClient();
  const inv = useQuery({ queryKey: ['billing', 'invoice', id], queryFn: () => tenantApi.get<SaasInvoice>(`/billing/invoices/${id}`) });
  const [pay, setPay] = useState(false);
  const canPay = can('core.subscription.manage') && inv.data?.status === 'due' && !inv.data.payments.some((p) => p.status === 'submitted');
  const methods = useQuery({ queryKey: ['billing', 'overview'], queryFn: () => tenantApi.get<Overview>('/billing/overview'), enabled: Boolean(canPay) });
  return (
    <>
      <InvoicePrintView
        query={inv}
        backTo="/app/subscription"
        actions={canPay && <Button variant="primary" disabled={!methods.data} onClick={() => setPay(true)}>Pay</Button>}
        aside={inv.data && <Panel title="Payments"><PaymentsList payments={inv.data.payments} /></Panel>}
      />
      {pay && methods.data && <PayDialog invoiceId={id!} methods={methods.data.paymentMethods} onClose={() => setPay(false)} onDone={() => qc.invalidateQueries({ queryKey: ['billing'] })} />}
    </>
  );
}
