import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { getModule } from '@godevsflow/shared/modules';
import { platformApi } from '../../lib/api';
import { date, dateTime, money } from '../../lib/format';
import { usePlatform } from '../../lib/session';
import { Badge, Button, Checkbox, Dialog, ErrorState, Field, Input, Panel, Select, Skeleton, Table, Td, Th, toast, Tr } from '../../ui';
import { InvoiceStatusBadge, REASON_LABEL, type SaasInvoice } from '../saas-invoice';
import type { Plan } from '../types';
import { ORDER_STATUS, orderedWhat, type MarketplaceOrderRow } from './BillingPages';
import type { SupportGrantRow } from './OpsPages';

interface TenantBilling {
  account: { creditMinor: number; cancelAtPeriodEnd: boolean; cancelRequestedAt?: string; addons: { moduleId: string; since?: string; removeAtPeriodEnd: boolean }[]; suspendedForNonPaymentAt?: string };
  invoices: SaasInvoice[];
  orders: MarketplaceOrderRow[];
  supportGrant: SupportGrantRow | null;
  supportGrants: SupportGrantRow[];
}

interface Quote {
  mode: 'subscribe' | 'switch_trial' | 'change';
  charges: { description: string; amountMinor: number }[];
  creditToAddMinor: number;
  totals: { taxableMinor: number; taxMinor: number; totalMinor: number; creditAppliedMinor: number };
}

const useTenantBilling = (id: string) => useQuery({ queryKey: ['p', 'tenant', id, 'billing'], queryFn: () => platformApi.get<TenantBilling>(`/tenants/${id}/billing`) });

/** Invoices, add-ons, credit and orders for one tenant, plus an invoiced plan change. */
export function TenantBillingPanel({ id, plans, canOperate, subscriptionStatus }: { id: string; plans?: Plan[]; canOperate: boolean; subscriptionStatus?: string }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const billing = useTenantBilling(id);
  const [open, setOpen] = useState(false);
  const [planId, setPlanId] = useState('');
  const [interval, setBillingInterval] = useState<'monthly' | 'annual'>('monthly');
  const [convert, setConvert] = useState(false);
  const isSuper = usePlatform((s) => s.user!.role) === 'super_admin';
  const [contract, setContract] = useState('');
  const body = { planId, interval, convert };
  const quote = useQuery({
    queryKey: ['p', 'tenant', id, 'quote', body],
    queryFn: () => platformApi.post<Quote>(`/tenants/${id}/billing/quote`, body),
    enabled: open && Boolean(planId),
    retry: false,
  });
  const apply = useMutation({
    mutationFn: () => platformApi.post<{ invoice: SaasInvoice | null; waiting: boolean }>(`/tenants/${id}/billing/change-plan`, { ...body, contract: contract.trim() || undefined }),
    onSuccess: async (r) => {
      setOpen(false);
      setContract('');
      await qc.invalidateQueries({ queryKey: ['p', 'tenant', id] });
      await qc.invalidateQueries({ queryKey: ['p', 'billing'] });
      toast.success(r.waiting && r.invoice ? `Invoice ${r.invoice.number} issued. The plan starts when the customer has paid it online.` : r.invoice ? `Plan started; invoice ${r.invoice.number} issued` : 'Plan updated');
    },
    onError: (e) => toast.error(e),
  });

  if (billing.isLoading) return <Panel title="Billing"><Skeleton className="h-24 w-full" /></Panel>;
  if (billing.isError) return <Panel title="Billing"><ErrorState error={billing.error} onRetry={() => billing.refetch()} /></Panel>;
  const b = billing.data!;
  return (
    <Panel
      flush
      title="Billing"
      actions={canOperate && plans && <Button size="sm" onClick={() => (setPlanId(plans[0]?.id ?? ''), setConvert(subscriptionStatus === 'trialing'), setOpen(true))}>Change plan (invoiced)</Button>}
    >
      <div className="flex flex-wrap gap-x-6 gap-y-1 border-b border-line px-4 py-3 text-[13px]">
        <span>Credit balance <span className="font-medium tabular">{money(b.account.creditMinor)}</span></span>
        <span>Add-ons {b.account.addons.length ? b.account.addons.map((a) => `${getModule(a.moduleId)?.name ?? a.moduleId}${a.removeAtPeriodEnd ? ' (ending)' : ''}`).join(', ') : 'none'}</span>
        {b.account.cancelAtPeriodEnd && <Badge tone="warning">Cancels at period end</Badge>}
        {b.account.suspendedForNonPaymentAt && <Badge tone="danger">Suspended for non-payment {date(b.account.suspendedForNonPaymentAt)}</Badge>}
      </div>
      {b.invoices.length === 0 ? <p className="px-4 py-5 text-[13px] text-ink-3">No invoices yet. Trials are free; the first invoice is issued when the tenant subscribes.</p> : (
        <Table>
          <thead><tr><Th>Invoice</Th><Th>For</Th><Th>Issued</Th><Th align="right">Total</Th><Th>Status</Th></tr></thead>
          <tbody>
            {b.invoices.map((i) => (
              <Tr key={i.id} onClick={() => navigate(`/platform-admin/billing/invoices/${i.id}`)}>
                <Td className="font-mono text-[12.5px]">{i.number}</Td>
                <Td className="text-ink-2">{REASON_LABEL[i.reason]}</Td>
                <Td className="tabular text-ink-2">{date(i.issueDate)}</Td>
                <Td align="right">{money(i.totalMinor)}</Td>
                <Td><InvoiceStatusBadge inv={i} /></Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      )}
      {b.orders.length > 0 && (
        <div className="border-t border-line px-4 py-3">
          <p className="mb-2 text-[12px] font-semibold text-ink-3 uppercase">Marketplace orders</p>
          <ul className="flex flex-col gap-1.5 text-[13px]">
            {b.orders.map((o) => (
              <li key={o.id} className="flex items-center gap-2">
                <span className="font-mono text-[12px]">{o.number}</span>
                <span className="text-ink-2">{orderedWhat(o)}</span>
                <Badge tone={ORDER_STATUS[o.status].tone}>{ORDER_STATUS[o.status].label}</Badge>
              </li>
            ))}
          </ul>
        </div>
      )}
      <Dialog open={open} onClose={() => setOpen(false)} title="Change plan with an invoice" wide
        footer={<><Button onClick={() => setOpen(false)}>Cancel</Button><Button variant="primary" disabled={!quote.data} loading={apply.isPending} onClick={() => apply.mutate()}>Apply change</Button></>}>
        <p className="mb-3">When there is something to pay, the plan starts once the customer has paid online; until then the customer keeps the trial or present plan. Upgrades cost the rest of the period; downgrades become credit at once.</p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_160px]">
          <Field label="Plan">{(p) => <Select {...p} value={planId} onChange={(e) => setPlanId(e.target.value)}>{(plans ?? []).map((x) => <option key={x.id} value={x.id}>{x.name} — {money(x.priceMonthlyMinor)}/mo</option>)}</Select>}</Field>
          <Field label="Billing">{(p) => <Select {...p} value={interval} onChange={(e) => setBillingInterval(e.target.value as 'monthly' | 'annual')}><option value="monthly">Monthly</option><option value="annual">Annual</option></Select>}</Field>
        </div>
        {subscriptionStatus === 'trialing' && <Checkbox className="mt-3" checked={convert} onChange={(e) => setConvert(e.target.checked)} label="Convert the trial to a paid subscription now" description="Unticked: only switches the plan being trialled, with no charge." />}
        {isSuper && <div className="mt-3"><Field label="Contract reference" optional hint="For a signed contract only: the plan starts now and the invoice is payable on terms. Shown to the customer and kept in the audit logs.">{(p) => <Input {...p} value={contract} onChange={(e) => setContract(e.target.value)} maxLength={100} />}</Field></div>}
        <div className="mt-4 rounded-control border border-line p-3 text-[13px]">
          {quote.isLoading ? <Skeleton className="h-12 w-full" /> : quote.isError ? <p className="text-danger">{quote.error instanceof Error ? quote.error.message : 'Not possible'}</p> : quote.data && (
            <>
              {quote.data.charges.length === 0 ? <p>No charge.</p> : quote.data.charges.map((c, i) => <p key={i} className="flex justify-between gap-4"><span>{c.description}</span><span className="tabular">{money(c.amountMinor)}</span></p>)}
              {quote.data.creditToAddMinor > 0 && <p className="text-positive">Credit added: {money(quote.data.creditToAddMinor)}</p>}
              {quote.data.charges.length > 0 && <p className="mt-2 flex justify-between border-t border-line pt-2 font-semibold"><span>Invoice total{quote.data.totals.taxMinor ? ' incl. GST' : ''}{quote.data.totals.creditAppliedMinor ? ` (after ${money(quote.data.totals.creditAppliedMinor)} credit)` : ''}</span><span className="tabular">{money(quote.data.totals.totalMinor)}</span></p>}
            </>
          )}
        </div>
      </Dialog>
    </Panel>
  );
}

export function TenantSupportCard({ id }: { id: string }) {
  const billing = useTenantBilling(id);
  const g = billing.data?.supportGrant;
  return (
    <Panel title="Support access">
      {billing.isLoading ? <Skeleton className="h-10 w-full" /> : billing.isError ? <ErrorState error={billing.error} /> : g ? (
        <div className="flex flex-col gap-2 text-[13px]">
          <Badge tone="info">Granted until {dateTime(g.expiresAt)}</Badge>
          <p className="text-ink-2">{g.reason}</p>
          <p className="text-[12px] text-ink-3">By {g.grantedBy?.name ?? 'the owner'} · {g.accessCount} reads so far</p>
          <Link to={`/platform-admin/tenants/${id}/support`} className="font-medium text-brand hover:underline">Open read-only support view</Link>
        </div>
      ) : (
        <p className="text-[13px] text-ink-3">No active grant. The owner can grant read-only access for up to 72 hours from Administration → Support access.{billing.data?.supportGrants.length ? ` Last grant ended ${date(billing.data.supportGrants[0]!.revokedAt ?? billing.data.supportGrants[0]!.expiresAt)}.` : ''}</p>
      )}
    </Panel>
  );
}
