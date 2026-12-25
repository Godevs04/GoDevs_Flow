import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ReceiptIndianRupee } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ApiError, refresh, tenantApi } from '../../lib/api';
import { date, money, plusGst } from '../../lib/format';
import { useCan } from '../../lib/session';
import { Badge, Button, Dialog, EmptyState, ErrorState, Field, Input, Meta, PageHeader, Panel, Skeleton, Table, Tabs, Td, Th, toast, Tr } from '../../ui';
import { PaymentNote, useOnlinePayment, type OnlinePayment } from '../online-payment';
import { ExtrasPanel, PlanNotes, UsagePanel } from './plan-usage';
import { InvoicePrintView, InvoiceStatusBadge, paidHow, PaymentBadge, paymentMoney, PaymentsList, REASON_LABEL, type SaasInvoice } from '../../platform/saas-invoice';

type Interval = 'monthly' | 'annual';

const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
interface PlanOption { id: string; code: string; name: string; description?: string; priceMonthlyMinor: number; priceAnnualMinor: number; setupFeeMinor?: number; includedModules: string[]; limits: { users: number; branches: number; warehouses: number } }

interface Overview {
  subscription: { id: string; planId: string; planCode: string; status: 'trialing' | 'active' | 'past_due' | 'suspended' | 'cancelled'; interval: Interval; priceMonthlyMinor?: number | null; priceAnnualMinor?: number | null; currentPeriodStart: string; currentPeriodEnd: string; trialEndsAt?: string; graceEndsAt?: string } | null;
  plan: PlanOption | null;
  standing: 'good' | 'grace' | 'lapsed';
  account: { creditMinor: number; cancelAtPeriodEnd: boolean; cancelRequestedAt?: string; suspendedForNonPaymentAt?: string; addons: { moduleId: string; name: string; since?: string; removeAtPeriodEnd: boolean; priceMinor: number }[] };
  plans: PlanOption[];
  invoices: SaasInvoice[];
  outstanding: { id: string; number: string; totalMinor: number; dueDate: string; overdue: boolean }[];
  /** A plan that starts when its payment has arrived. */
  waitingChange: { invoiceId: string; number: string; totalMinor: number; interval: Interval; planName: string; paymentOnItsWay: boolean } | null;
  nextRenewal: { on: string; periodEnd: string; charges: { description: string; amountMinor: number }[]; totalMinor: number; creditAppliedMinor: number } | null;
  graceDays: number;
  /** GST that comes on top of the prices, in basis points. 0: none is charged. */
  gstRate: number;
  onlinePayment: OnlinePayment;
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
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');

  const invalidate = async () => {
    await qc.invalidateQueries({ queryKey: ['billing'] });
    await refresh('tenant'); // plan, standing and navigation may have changed
  };
  const online = useOnlinePayment(invalidate);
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
  // A running subscription keeps the price it was agreed at, whatever the plan costs today.
  const priceHere = (p: PlanOption) => (paid && sub.planId === p.id && sub.interval === iv ? (iv === 'annual' ? sub.priceAnnualMinor : sub.priceMonthlyMinor) : null) ?? priceOf(p, iv);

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
          <p>Paid modules are paused; every record is kept. Pay the overdue invoice below: access returns as soon as the payment has arrived.</p>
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
            <span className="font-semibold">{d.waitingChange.planName} ({d.waitingChange.interval}) starts when your payment has arrived.</span>{' '}
            {d.waitingChange.paymentOnItsWay ? `Your payment for ${d.waitingChange.number} is on its way. Please do not pay again.` : `Pay invoice ${d.waitingChange.number} online below.`}{' '}
            {sub?.status === 'trialing' ? 'Until then your free trial goes on unchanged.' : 'Until then your subscription stays as it is.'}
          </p>
          {manage && !d.waitingChange.paymentOnItsWay && <Button size="sm" variant="ghost" loading={withdraw.isPending} onClick={() => withdraw.mutate()}>Withdraw</Button>}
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
                      {manage && !d.invoices.some((i) => i.id === o.id && i.payments.some((p) => p.status === 'submitted')) && <Button size="sm" variant="primary" disabled={!d.onlinePayment.ready || online.busy} onClick={() => void online.pay(o.id)}>Pay online</Button>}
                    </div>
                  </li>
                ))}
              </ul>
              {manage && (!d.onlinePayment.ready || d.onlinePayment.test) && <div className="border-t border-line px-4 py-3"><PaymentNote online={d.onlinePayment} /></div>}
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
                    <p className="mt-1 text-[20px] font-semibold tabular">{money(priceHere(p))}<span className="text-[12px] font-normal text-ink-3"> /{iv === 'annual' ? 'year' : 'month'}{plusGst(d.gstRate)}</span></p>
                    {p.description && <p className="text-[13px] text-ink-3">{p.description}</p>}
                    <p className="mt-1 text-[12px] text-ink-3">{n(p.limits.users, 'user')} · {n(p.limits.branches, 'branch', 'branches')} · {n(p.limits.warehouses, 'warehouse')}{p.setupFeeMinor ? ` · one-time setup ${money(p.setupFeeMinor)}` : ''}</p>
                    {manage && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {subscribeMode && <Button size="sm" variant="primary" onClick={() => setChange({ plan: p, convert: true })}>Subscribe</Button>}
                        {sub?.status === 'trialing' && sub.planId !== p.id && <Button size="sm" onClick={() => setChange({ plan: p, convert: false })}>Try this plan instead</Button>}
                        {paid && !current && <Button size="sm" variant="primary" onClick={() => setChange({ plan: p, convert: false })}>{priceOf(p, iv) >= (d.plan ? priceHere(d.plan) : 0) ? 'Upgrade' : 'Switch'}</Button>}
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

          <PaymentHistory invoices={d.invoices} />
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
          <ExtrasPanel interval={sub?.interval ?? 'monthly'} canBuy={paid} gstRate={d.gstRate} onDone={invalidate} />

          {d.nextRenewal && (
            <Panel title="Next renewal">
              <p className="text-[13px] text-ink-3">On {date(d.nextRenewal.on)}, for {date(d.nextRenewal.on)} – {date(d.nextRenewal.periodEnd)}</p>
              <ul className="mt-2 flex flex-col gap-1 text-[13px]">
                {d.nextRenewal.charges.map((c, i) => <li key={i} className="flex justify-between gap-3"><span>{c.description}</span><span className="tabular">{money(c.amountMinor)}</span></li>)}
              </ul>
              {d.nextRenewal.creditAppliedMinor > 0 && <p className="mt-1 text-[13px] text-positive">Credit applied − {money(d.nextRenewal.creditAppliedMinor)}</p>}
              <p className="mt-2 flex justify-between border-t border-line pt-2 text-[13px] font-semibold"><span>{d.gstRate ? 'Total incl. GST' : 'Total'}</span><span className="tabular">{money(d.nextRenewal.totalMinor)}</span></p>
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
      {online.view}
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
      toast.success(r.waiting && r.invoice ? `Invoice ${r.invoice.number} for ${money(r.invoice.totalMinor)} is ready to pay. ${plan.name} starts when the payment has arrived.` : `You are now on ${plan.name}.`);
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
          {q.mode === 'subscribe' && <p>Your paid {interval === 'annual' ? 'year' : 'month'} starts on the day your payment arrives. Until then nothing changes. You pay the invoice online, by UPI, card or netbanking.</p>}
          {q.mode === 'change' && <p>{q.totals.totalMinor === 0 ? 'The change is made at once. An unused difference becomes credit on your next invoice.' : interval === current ? 'You pay only the difference for the rest of the current period. The plan changes when the payment has arrived.' : 'What is left of your present period is taken off. The new period starts when the payment has arrived.'}</p>}
          {q.charges.length > 0 && (
            <ul className="mt-3 flex flex-col gap-1 rounded-control border border-line p-3">
              {q.charges.map((c, i) => <li key={i} className="flex justify-between gap-4"><span>{q.totals.totalMinor > 0 && interval !== current ? c.description.split(' · ')[0] : c.description}</span><span className="tabular">{money(c.amountMinor)}</span></li>)}
              {q.totals.creditAppliedMinor > 0 && <li className="flex justify-between text-positive"><span>Credit applied</span><span className="tabular">− {money(q.totals.creditAppliedMinor)}</span></li>}
              {q.totals.taxMinor > 0 && <li className="flex justify-between"><span>GST</span><span className="tabular">{money(q.totals.taxMinor)}</span></li>}
              <li className="mt-1 flex justify-between border-t border-line pt-1 font-semibold"><span>Total</span><span className="tabular">{money(q.totals.totalMinor)}</span></li>
            </ul>
          )}
          {q.creditToAddMinor > 0 && <p className="mt-2 text-positive">{money(q.creditToAddMinor)} credit will be added for the unused part of your current plan.</p>}
        </div>
      )}
    </Dialog>
  );
}

/** What was paid, tried and given back, over the invoices shown on this page. */
function PaymentHistory({ invoices }: { invoices: SaasInvoice[] }) {
  const rows = invoices.flatMap((inv) => inv.payments.map((p) => ({ inv, p }))).sort((a, b) => (b.p.submittedAt ?? '').localeCompare(a.p.submittedAt ?? ''));
  if (!rows.length) return null;
  return (
    <Panel flush title="Payments">
      <Table>
        <thead><tr><Th>Date</Th><Th>Invoice</Th><Th>How</Th><Th align="right">Amount</Th><Th align="right">Refunded</Th><Th>Status</Th></tr></thead>
        <tbody>
          {rows.map(({ inv, p }) => (
            <Tr key={p.id}>
              <Td className="tabular text-ink-2">{date(p.paidOn ?? p.submittedAt)}</Td>
              <Td><Link className="font-mono text-[12.5px] underline-offset-2 hover:underline" to={`/app/subscription/invoices/${inv.id}`}>{inv.number}</Link></Td>
              <Td className="text-ink-2">{paidHow(p)}</Td>
              <Td align="right">{paymentMoney(p.amountMinor, p.currency)}</Td>
              <Td align="right">{p.refundedMinor ? paymentMoney(p.refundedMinor, p.currency) : '—'}</Td>
              <Td><PaymentBadge p={p} /></Td>
            </Tr>
          ))}
        </tbody>
      </Table>
    </Panel>
  );
}

export function TenantInvoicePage() {
  const { id } = useParams();
  const can = useCan();
  const qc = useQueryClient();
  const inv = useQuery({ queryKey: ['billing', 'invoice', id], queryFn: () => tenantApi.get<SaasInvoice>(`/billing/invoices/${id}`) });
  const payable = can('core.subscription.manage') && inv.data?.status === 'due' && !inv.data.payments.some((p) => p.status === 'submitted');
  const overview = useQuery({ queryKey: ['billing', 'overview'], queryFn: () => tenantApi.get<Overview>('/billing/overview'), enabled: Boolean(payable) });
  const online = useOnlinePayment(async () => {
    await qc.invalidateQueries({ queryKey: ['billing'] });
    await refresh('tenant'); // plan, standing and navigation may have changed
  });
  const ready = overview.data?.onlinePayment;
  return (
    <>
      <InvoicePrintView
        query={inv}
        backTo="/app/subscription"
        actions={payable && <Button variant="primary" disabled={!ready?.ready || online.busy} onClick={() => void online.pay(id!)}>Pay online</Button>}
        aside={inv.data && <Panel title="Payments">{payable && ready && (!ready.ready || ready.test) && <div className="mb-3"><PaymentNote online={ready} /></div>}<PaymentsList payments={inv.data.payments} /></Panel>}
      />
      {online.view}
    </>
  );
}
