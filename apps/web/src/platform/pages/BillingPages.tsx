import { experienceFor, PILOT_INDUSTRIES } from '@godevsflow/shared/industry';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CreditCard, ReceiptIndianRupee, RefreshCw, ShoppingCart } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { getModule } from '@godevsflow/shared/modules';
import { ApiError, platformApi } from '../../lib/api';
import { date, money } from '../../lib/format';
import { usePlatform } from '../../lib/session';
import {
  Badge, Button, Checkbox, Dialog, EmptyState, ErrorState, Field, Input, PageHeader, Panel, Select, Skeleton, StatTile, Table, TableSkeleton, Tabs, Td, Th, toast, Tr, useDebounced, type Tone,
} from '../../ui';
import { InvoicePrintView, InvoiceStatusBadge, paidHow, PaymentBadge, paymentMoney, PaymentsList, REASON_LABEL, type SaasInvoice, type SaasPayment } from '../saas-invoice';

interface InvoiceList {
  items: SaasInvoice[];
  total: number;
  page: number;
  pageSize: number;
  summary: Partial<Record<'due' | 'overdue' | 'paid', { count: number; totalMinor: number }>>;
}

export interface MarketplaceOrderRow {
  id: string;
  number: string;
  organizationId: string;
  organization?: { name: string; slug: string } | null;
  moduleIds: string[];
  requestedModuleId: string | null;
  /** Set when the order is for an add-on instead of modules. */
  addon?: { name: string } | null;
  addonQuantity: number;
  status: 'awaiting_payment' | 'payment_submitted' | 'paid' | 'cancelled';
  requestedBy?: { name?: string };
  createdAt: string;
  activatedAt?: string;
  cancelReason?: string;
  invoiceId?: string;
  invoice?: Pick<SaasInvoice, 'id' | 'number' | 'totalMinor' | 'status' | 'payments' | 'dueDate'> | null;
}

export const ORDER_STATUS: Record<MarketplaceOrderRow['status'], { label: string; tone: Tone }> = {
  awaiting_payment: { label: 'Awaiting payment', tone: 'warning' },
  payment_submitted: { label: 'Payment on its way', tone: 'info' },
  paid: { label: 'Paid · activated', tone: 'positive' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
};

export const orderedWhat = (o: MarketplaceOrderRow) =>
  o.addon ? `${o.addonQuantity > 1 ? `${o.addonQuantity} × ` : ''}${o.addon.name}` : o.moduleIds.map((m) => getModule(m)?.name ?? m).join(', ');
const canOperate = (role?: string) => role === 'super_admin' || role === 'operator';

type Tab = 'invoices' | 'online' | 'orders' | 'settings';

const invoices = (count: number) => `${count} ${count === 1 ? 'invoice' : 'invoices'}`;

export function BillingPage() {
  const [tab, setTab] = useState<Tab>('invoices');
  const role = usePlatform((s) => s.user?.role);
  const qc = useQueryClient();
  const online = useQuery({ queryKey: ['p', 'billing', 'online', 'attention', 1], queryFn: () => onlinePayments('attention', 1) });
  const run = useMutation({
    mutationFn: () => platformApi.post<{ checked: number; renewed: number; pastDue: number; suspended: number; cancelled: number; errors: unknown[] }>('/billing/run-renewals'),
    onSuccess: async (r) => {
      await qc.invalidateQueries({ queryKey: ['p', 'billing'] });
      toast.success(`Checked ${r.checked}: ${r.renewed} renewed, ${r.pastDue} past due, ${r.suspended} suspended, ${r.cancelled} cancelled${r.errors.length ? `, ${r.errors.length} failed` : ''}`);
    },
    onError: (e) => toast.error(e),
  });
  return (
    <div>
      <PageHeader
        title="Billing"
        description="TeamGoDevs’ subscription invoices to tenants. Kept separate from every tenant’s own books."
        actions={canOperate(role) && <Button icon={<RefreshCw className="size-4" />} loading={run.isPending} onClick={() => run.mutate()} title="Renews ended periods, marks overdue invoices and suspends after the grace period. Also runs automatically on the server.">Run renewals now</Button>}
      />
      <Tabs value={tab} onChange={setTab} className="mb-4" items={[{ value: 'invoices', label: 'Invoices' }, { value: 'online', label: `Online payments${online.data?.attention ? ` (${online.data.attention})` : ''}` }, { value: 'orders', label: 'Marketplace orders' }, { value: 'settings', label: 'Seller settings' }]} />
      {tab === 'invoices' && <InvoicesTab />}
      {tab === 'online' && <OnlineTab />}
      {tab === 'orders' && <OrdersTab />}
      {tab === 'settings' && <SettingsTab />}
    </div>
  );
}

function InvoicesTab() {
  const navigate = useNavigate();
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const search = useDebounced(q);
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [search, status]);
  const list = useQuery({
    queryKey: ['p', 'billing', 'invoices', { status, search, page }],
    queryFn: () => platformApi.get<InvoiceList>('/billing/invoices', { status, q: search, page, pageSize: 25 }),
    placeholderData: keepPreviousData,
  });
  const s = list.data?.summary;
  const pages = list.data ? Math.max(1, Math.ceil(list.data.total / list.data.pageSize)) : 1;
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatTile label="Due (not yet overdue)" value={money(s?.due?.totalMinor ?? 0)} sub={invoices(s?.due?.count ?? 0)} tone="warning" />
        <StatTile label="Overdue" value={money(s?.overdue?.totalMinor ?? 0)} sub={invoices(s?.overdue?.count ?? 0)} tone="danger" />
        <StatTile label="Collected" value={money(s?.paid?.totalMinor ?? 0)} sub={invoices(s?.paid?.count ?? 0)} tone="accent" />
      </div>
      <Panel flush>
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Invoice number or tenant" aria-label="Search invoices" className="w-full max-w-xs" />
          <Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-52" aria-label="Status">
            <option value="">All invoices</option>
            <option value="awaiting_confirmation">Payment on its way</option>
            <option value="overdue">Overdue</option>
            <option value="due">Unpaid</option>
            <option value="paid">Paid</option>
            <option value="void">Void</option>
          </Select>
        </div>
        {list.isLoading ? <TableSkeleton cols={6} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : list.data!.items.length === 0 ? (
          <EmptyState icon={<ReceiptIndianRupee className="size-5" />} title="No invoices match" body="Invoices appear when tenants subscribe, renew, change plan or buy modules." />
        ) : (
          <Table>
            <thead><tr><Th>Invoice</Th><Th>Tenant</Th><Th>For</Th><Th>Issued</Th><Th>Due</Th><Th align="right">Total</Th><Th>Status</Th></tr></thead>
            <tbody>
              {list.data!.items.map((i) => (
                <Tr key={i.id} onClick={() => navigate(`/platform-admin/billing/invoices/${i.id}`)}>
                  <Td className="font-mono text-[12.5px]">{i.number}</Td>
                  <Td>{i.organization?.name ?? '—'}</Td>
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
        {pages > 1 && (
          <div className="flex items-center justify-end gap-2 border-t border-line px-3 py-2 text-[13px]">
            <span className="text-ink-3 tabular">Page {page} of {pages}</span>
            <Button size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
            <Button size="sm" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Next</Button>
          </div>
        )}
      </Panel>
    </div>
  );
}

type OnlineRow = SaasPayment & { organizationId: string; organization?: { name: string } | null; invoice: { id: string; number: string; status: SaasInvoice['status']; totalMinor: number }; onlineOrder?: { testMode: boolean } | null };
interface OnlineList { items: OnlineRow[]; total: number; page: number; pageSize: number; attention: number; stuckEvents: number; gateway: { ready: boolean; test: boolean; problem?: string } }
type Show = 'attention' | 'refunded' | 'pending' | 'failed' | 'all';
const onlinePayments = (show: Show, page: number) => platformApi.get<OnlineList>('/billing/online-payments', { show, page, pageSize: 25 });

const TO_DO: Record<NonNullable<SaasPayment['attention']>, string> = {
  invoice_void: 'The invoice was cancelled before the money arrived. Refund it at Razorpay.',
  invoice_paid: 'The invoice was already paid. Refund this one at Razorpay.',
  wrong_amount: 'Not the amount of the invoice, so nothing was started. Refund it at Razorpay.',
  refunded_unused: 'Refunded before it was used. Nothing was started.',
  waiting: 'The money has arrived but cannot be used yet. It is tried again by itself.',
  refunded: 'Refunded after it had started something. Decide whether access goes on: nothing was switched off.',
  disputed: 'The customer’s bank asks for the money back. Answer it in the Razorpay dashboard before the date shown there, or the money is lost.',
  dispute_lost: 'The bank decided for the customer and took the money back. Decide whether access goes on: nothing was switched off.',
};
/** Access may have to end: staff set that on the page of the business. */
const DECIDE_ACCESS: SaasPayment['attention'][] = ['refunded', 'dispute_lost'];
const needsPerson = (p: SaasPayment) => Boolean(p.attention) && !p.attentionDoneAt;

/** What staff should do about a payment, and the button that says it is done. */
function Attention({ p, organizationId }: { p: SaasPayment; organizationId: string }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const role = usePlatform((s) => s.user?.role);
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const settle = useMutation({
    mutationFn: () => platformApi.post(`/billing/online-payments/${p.id}/settle`, { note: note.trim() }),
    onSuccess: async () => (setOpen(false), setNote(''), await qc.invalidateQueries({ queryKey: ['p', 'billing'] }), toast.success('Marked as settled')),
    onError: (e) => toast.error(e),
  });
  if (!p.attention) return null;
  return (
    <div className="mt-2 text-[12.5px]" onClick={(e) => e.stopPropagation()}>
      {needsPerson(p) ? <p className="text-warning">{TO_DO[p.attention]}{p.attentionNote ? ` Reason: ${p.attentionNote}` : ''}</p> : <p className="text-ink-3">Settled by {p.attentionDoneBy?.name ?? '—'} on {date(p.attentionDoneAt)}{p.attentionDoneBy?.note ? `: ${p.attentionDoneBy.note}` : ''}</p>}
      {needsPerson(p) && p.attention !== 'waiting' && canOperate(role) && <Button size="sm" className="mt-2" onClick={() => setOpen(true)}>Mark as settled</Button>}
      {needsPerson(p) && DECIDE_ACCESS.includes(p.attention) && <Button size="sm" className="mt-2 ml-2" onClick={() => navigate(`/platform-admin/tenants/${organizationId}`)}>Open the business</Button>}
      <Dialog open={open} onClose={() => setOpen(false)} title="What was done?"
        footer={<><Button onClick={() => setOpen(false)}>Cancel</Button><Button variant="primary" disabled={note.trim().length < 3} loading={settle.isPending} onClick={() => settle.mutate()}>Mark as settled</Button></>}>
        <p className="mb-3">This only takes the payment off the list. It moves no money: refunds are made in the Razorpay dashboard and appear here by themselves.</p>
        <Field label="Note for your team">{(f) => <Input {...f} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} data-autofocus />}</Field>
      </Dialog>
    </div>
  );
}

function OnlineTab() {
  const navigate = useNavigate();
  const [show, setShow] = useState<Show>('attention');
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [show]);
  const list = useQuery({ queryKey: ['p', 'billing', 'online', show, page], queryFn: () => onlinePayments(show, page), placeholderData: keepPreviousData });
  const d = list.data;
  const pages = d ? Math.max(1, Math.ceil(d.total / d.pageSize)) : 1;
  return (
    <div className="flex flex-col gap-4">
      {d && !d.gateway.ready && <div role="alert" className="rounded-panel border border-warning/25 bg-warning-soft px-4 py-3 text-[13px] text-warning"><p className="font-semibold">Customers cannot pay at the moment.</p><p>{d.gateway.problem}</p></div>}
      {d?.gateway.ready && d.gateway.test && <div role="status" className="rounded-panel border border-warning/25 bg-warning-soft px-4 py-3 text-[13px] text-warning">Razorpay runs in test mode: payments start plans, but bring no real money.</div>}
      {d && d.stuckEvents > 0 && <div role="alert" className="rounded-panel border border-danger/25 bg-danger-soft px-4 py-3 text-[13px] text-danger">{d.stuckEvents} {d.stuckEvents === 1 ? 'message' : 'messages'} from Razorpay could not be worked on for more than 15 minutes. They are tried again by themselves; if the number grows, look at the server log.</div>}
      <Panel flush>
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          <Select value={show} onChange={(e) => setShow(e.target.value as Show)} className="w-56" aria-label="Which payments">
            <option value="attention">Needs attention</option>
            <option value="pending">On their way</option>
            <option value="failed">Failed</option>
            <option value="refunded">With refunds</option>
            <option value="all">All online payments</option>
          </Select>
          <p className="ml-auto text-[12px] text-ink-3">Refunds are made in the Razorpay dashboard and appear here by themselves.</p>
        </div>
        {list.isLoading ? <TableSkeleton cols={6} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : d!.items.length === 0 ? (
          <EmptyState icon={<CreditCard className="size-5" />} title={show === 'attention' ? 'Nothing needs attention' : 'No payments here'} body={show === 'attention' ? 'Money that could not be used, refunds and disputes, appear here.' : 'Payments appear when customers pay an invoice online.'} />
        ) : (
          <Table>
            <thead><tr><Th>Date</Th><Th>Tenant</Th><Th>Invoice</Th><Th>Payment</Th><Th align="right">Amount</Th><Th align="right">Refunded</Th><Th>Status</Th></tr></thead>
            <tbody>
              {d!.items.map((p) => (
                <Tr key={p.id} onClick={() => navigate(`/platform-admin/billing/invoices/${p.invoice.id}`)}>
                  <Td className="tabular text-ink-2">{date(p.submittedAt)}</Td>
                  <Td>{p.organization?.name ?? '—'}</Td>
                  <Td className="font-mono text-[12.5px]">{p.invoice.number}</Td>
                  <Td className="py-2">{paidHow(p)}{p.onlineOrder?.testMode ? ' · test' : ''}<span className="block font-mono text-[12px] text-ink-3">{p.reference}</span><Attention p={p} organizationId={p.organizationId} /></Td>
                  <Td align="right">{paymentMoney(p.amountMinor, p.currency)}</Td>
                  <Td align="right">{p.refundedMinor ? paymentMoney(p.refundedMinor, p.currency) : '—'}</Td>
                  <Td><PaymentBadge p={p} /></Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
        {pages > 1 && (
          <div className="flex items-center justify-end gap-2 border-t border-line px-3 py-2 text-[13px]">
            <span className="text-ink-3 tabular">Page {page} of {pages}</span>
            <Button size="sm" disabled={page <= 1} onClick={() => setPage((x) => x - 1)}>Previous</Button>
            <Button size="sm" disabled={page >= pages} onClick={() => setPage((x) => x + 1)}>Next</Button>
          </div>
        )}
      </Panel>
    </div>
  );
}

function OrdersTab() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const role = usePlatform((s) => s.user?.role);
  const [status, setStatus] = useState('');
  const [cancel, setCancel] = useState<MarketplaceOrderRow | null>(null);
  const [reason, setReason] = useState('');
  const orders = useQuery({ queryKey: ['p', 'billing', 'orders', status], queryFn: () => platformApi.get<{ items: MarketplaceOrderRow[] }>('/billing/orders', { status }) });
  const doCancel = useMutation({
    mutationFn: () => platformApi.post(`/billing/orders/${cancel!.id}/cancel`, { reason }),
    onSuccess: async () => (setCancel(null), setReason(''), await qc.invalidateQueries({ queryKey: ['p', 'billing'] }), toast.success('Order cancelled and its invoice voided')),
    onError: (e) => toast.error(e),
  });
  return (
    <Panel flush>
      <div className="flex items-center gap-2 border-b border-line p-3">
        <Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-56" aria-label="Order status">
          <option value="">All orders</option>
          {Object.entries(ORDER_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </Select>
        <p className="ml-auto text-[12px] text-ink-3">An order is delivered by itself as soon as its online payment has arrived.</p>
      </div>
      {orders.isLoading ? <TableSkeleton cols={6} /> : orders.isError ? <ErrorState error={orders.error} onRetry={() => orders.refetch()} /> : orders.data!.items.length === 0 ? (
        <EmptyState icon={<ShoppingCart className="size-5" />} title="No marketplace orders" body="Orders appear when a tenant buys a module from Administration → Modules." />
      ) : (
        <Table>
          <thead><tr><Th>Order</Th><Th>Tenant</Th><Th>Modules</Th><Th>Placed</Th><Th align="right">Invoice total</Th><Th>Status</Th><Th align="right">Actions</Th></tr></thead>
          <tbody>
            {orders.data!.items.map((o) => (
              <Tr key={o.id}>
                <Td className="font-mono text-[12.5px]">{o.number}</Td>
                <Td>{o.organization?.name ?? '—'}<span className="block text-[12px] text-ink-3">by {o.requestedBy?.name ?? '—'}</span></Td>
                <Td className="text-ink-2">{orderedWhat(o)}</Td>
                <Td className="tabular text-ink-2">{date(o.createdAt)}</Td>
                <Td align="right">{o.invoice ? money(o.invoice.totalMinor) : '—'}</Td>
                <Td><Badge tone={ORDER_STATUS[o.status].tone}>{ORDER_STATUS[o.status].label}</Badge></Td>
                <Td align="right">
                  <div className="flex justify-end gap-1.5">
                    {o.invoiceId && <Button size="sm" onClick={() => navigate(`/platform-admin/billing/invoices/${o.invoiceId}`)}>Invoice</Button>}
                    {canOperate(role) && o.status === 'awaiting_payment' && <Button size="sm" variant="ghost" onClick={() => setCancel(o)}>Cancel</Button>}
                  </div>
                </Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      )}
      <Dialog open={cancel !== null} onClose={() => setCancel(null)} title={`Cancel ${cancel?.number}?`} tone="danger"
        footer={<><Button onClick={() => setCancel(null)}>Keep order</Button><Button variant="danger" disabled={reason.trim().length < 3} loading={doCancel.isPending} onClick={() => doCancel.mutate()}>Cancel order</Button></>}>
        <p className="mb-3">The invoice is voided and the tenant sees the reason in their audit log.</p>
        <Field label="Reason">{(p) => <Input {...p} value={reason} onChange={(e) => setReason(e.target.value)} data-autofocus />}</Field>
      </Dialog>
    </Panel>
  );
}

interface BillingSettings {
  legalName: string; gstin?: string | null; pan?: string | null; state: string; email?: string | null; phone?: string | null; sac: string; gstRate: number; invoicePrefix: string; paymentTermsDays: number; graceDays: number; industryChangeMonths: number; industryChangeExtra: 'never' | 'granted' | 'always'; openIndustries?: string[];
  address?: { line1?: string; line2?: string; city?: string; state?: string; postalCode?: string } | null;
  bank?: object | null;
}

/** 18%, in basis points: the rate offered when the seller becomes registered. */
const GST_18 = 1800;

export function SettingsTab() {
  const role = usePlatform((s) => s.user?.role);
  const editable = role === 'super_admin';
  const qc = useQueryClient();
  const settings = useQuery({ queryKey: ['p', 'billing', 'settings'], queryFn: () => platformApi.get<BillingSettings>('/billing/settings') });
  const [d, setD] = useState<BillingSettings | null>(null);
  const [registered, setRegistered] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!settings.data) return;
    setD(settings.data);
    setRegistered(Boolean(settings.data.gstin));
  }, [settings.data]);
  const save = useMutation({
    // Given the values on screen: the ones known here are a moment older just after the form appears.
    mutationFn: ({ d, registered }: { d: BillingSettings; registered: boolean }) => {
      const { legalName, gstin, pan, state, email, phone, sac, gstRate, invoicePrefix, paymentTermsDays, graceDays, industryChangeMonths, industryChangeExtra, openIndustries, address, bank } = d; // Bank details from before online payment are kept, but shown to nobody.
      return platformApi.put('/billing/settings', { legalName, gstin: (registered && gstin) || '', pan: pan ?? '', state, email: email ?? '', phone: phone ?? '', sac, gstRate: registered ? Number(gstRate) : 0, invoicePrefix, paymentTermsDays: Number(paymentTermsDays), graceDays: Number(graceDays), industryChangeMonths: Number(industryChangeMonths), industryChangeExtra, openIndustries, address: address ?? undefined, bank: bank ?? undefined });
    },
    onSuccess: async () => (setErrors({}), await qc.invalidateQueries({ queryKey: ['p', 'billing', 'settings'] }), toast.success('Billing settings saved. New invoices use them.')),
    onError: (e) => (e instanceof ApiError && e.details?.fields ? setErrors(e.details.fields) : toast.error(e)),
  });
  if (settings.isLoading || !d) return settings.isError ? <Panel><ErrorState error={settings.error} onRetry={() => settings.refetch()} /></Panel> : <Skeleton className="h-64 w-full" />;
  // Without a GSTIN the server charges no GST, so a forgotten number would quietly switch GST off.
  const submit = () => (registered && !d.gstin?.trim() ? setErrors({ gstin: 'Enter the GSTIN, or switch GST off' }) : save.mutate({ d, registered }));
  const set = (k: keyof BillingSettings) => (e: React.ChangeEvent<HTMLInputElement>) => setD({ ...d, [k]: e.target.value });
  const setAddr = (k: keyof NonNullable<BillingSettings['address']>) => (e: React.ChangeEvent<HTMLInputElement>) => setD({ ...d, address: { ...d.address, [k]: e.target.value } });
  return (
    <Panel title="TeamGoDevs as the seller" actions={editable ? <Button variant="primary" loading={save.isPending} onClick={submit}>Save settings</Button> : <span className="text-[12px] text-ink-3">Only super admins can edit</span>}>
      <fieldset disabled={!editable} className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Field label="Legal name" error={errors.legalName}>{(p) => <Input {...p} value={d.legalName} onChange={set('legalName')} />}</Field>
        <Field label="Registered state" hint="With GST: same-state tenants get CGST + SGST; others get IGST." error={errors.state}>{(p) => <Input {...p} value={d.state} onChange={set('state')} />}</Field>
        <div className="flex flex-col gap-3 rounded-lg border border-line p-3 md:col-span-2">
          <Checkbox checked={registered} onChange={(e) => (setRegistered(e.target.checked), setErrors({}), e.target.checked && !d.gstRate && setD({ ...d, gstRate: GST_18 }))}
            label="Registered under GST" description={registered ? 'New invoices are tax invoices, and GST comes on top of the prices. Invoices made before stay as they are.' : 'No GST is charged, and no invoice shows any. Switch this on when you have your GSTIN.'} />
          {registered && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Field label="GSTIN" error={errors.gstin}>{(p) => <Input {...p} value={d.gstin ?? ''} onChange={set('gstin')} className="font-mono" />}</Field>
              <Field label="GST rate (basis points)" hint={`${d.gstRate / 100}% on every plan and add-on. 1800 = 18%.`} error={errors.gstRate}>{(p) => <Input {...p} value={String(d.gstRate)} onChange={(e) => setD({ ...d, gstRate: Number(e.target.value.replace(/\D/g, '') || 0) })} inputMode="numeric" />}</Field>
            </div>
          )}
        </div>
        <Field label="PAN" optional error={errors.pan}>{(p) => <Input {...p} value={d.pan ?? ''} onChange={set('pan')} className="font-mono" />}</Field>
        <Field label="Address line" optional>{(p) => <Input {...p} value={d.address?.line1 ?? ''} onChange={setAddr('line1')} />}</Field>
        <Field label="City" optional>{(p) => <Input {...p} value={d.address?.city ?? ''} onChange={setAddr('city')} />}</Field>
        <Field label="Billing email" optional hint="Also gets a mail when a payment needs a person." error={errors.email}>{(p) => <Input {...p} value={d.email ?? ''} onChange={set('email')} type="email" />}</Field>
        <Field label="Phone" optional>{(p) => <Input {...p} value={d.phone ?? ''} onChange={set('phone')} />}</Field>
        <div className="grid grid-cols-3 gap-3 md:col-span-2">
          <Field label="SAC" error={errors.sac}>{(p) => <Input {...p} value={d.sac} onChange={set('sac')} className="font-mono" />}</Field>
          <Field label="Invoice prefix" error={errors.invoicePrefix}>{(p) => <Input {...p} value={d.invoicePrefix} onChange={set('invoicePrefix')} className="font-mono" />}</Field>
          <Field label="Payment terms (days)" error={errors.paymentTermsDays}>{(p) => <Input {...p} value={String(d.paymentTermsDays)} onChange={(e) => setD({ ...d, paymentTermsDays: Number(e.target.value.replace(/\D/g, '') || 0) })} inputMode="numeric" />}</Field>
          <Field label="Grace period (days)" hint="After the due date, before suspension" error={errors.graceDays}>{(p) => <Input {...p} value={String(d.graceDays)} onChange={(e) => setD({ ...d, graceDays: Number(e.target.value.replace(/\D/g, '') || 0) })} inputMode="numeric" />}</Field>
        </div>
        <Field label="Free change of industry every (months)" hint="After the trial. During the trial changes are free." error={errors.industryChangeMonths}>{(p) => <Input {...p} value={String(d.industryChangeMonths)} onChange={(e) => setD({ ...d, industryChangeMonths: Number(e.target.value.replace(/\D/g, '') || 0) })} inputMode="numeric" />}</Field>
        <Field label="More changes than that">{(p) => <Select {...p} value={d.industryChangeExtra} onChange={(e) => setD({ ...d, industryChangeExtra: e.target.value as BillingSettings['industryChangeExtra'] })}><option value="granted">Only when allowed for the tenant</option><option value="never">Never</option><option value="always">Always</option></Select>}</Field>
        <fieldset className="flex flex-col gap-2 rounded-lg border border-line p-3 md:col-span-2">
          <legend className="px-1 text-[13px] font-medium">Trades being tried</legend>
          <p className="text-[13px] text-ink-3">Tick a trade to let businesses choose it at sign-up and in their settings. Businesses already using it are not affected.</p>
          {PILOT_INDUSTRIES.map((k) => <Checkbox key={k} checked={d.openIndustries?.includes(k) ?? false} onChange={(e) => setD({ ...d, openIndustries: e.target.checked ? [...(d.openIndustries ?? []), k] : (d.openIndustries ?? []).filter((x) => x !== k) })} label={experienceFor(k)!.name} description={experienceFor(k)!.about} />)}
        </fieldset>
      </fieldset>
      {editable && <InviteToTrade closed={PILOT_INDUSTRIES.filter((k) => !settings.data?.openIndustries?.includes(k))} />}
    </Panel>
  );
}

/** For a trial in a real shop, while the trade stays closed for everybody else. */
function InviteToTrade({ closed }: { closed: (typeof PILOT_INDUSTRIES)[number][] }) {
  const [chosen, setChosen] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [days, setDays] = useState('7');
  const industry = closed.find((k) => k === chosen) ?? closed[0];
  const invite = useMutation({ mutationFn: () => platformApi.post<{ path: string; until: string }>('/trade-invitations', { industry, email, days: Number(days) }) });
  if (!industry) return null;
  const wrong = invite.error instanceof ApiError ? invite.error.details?.fields ?? {} : {};
  const link = invite.data && `${window.location.origin}${invite.data.path}`;
  return (
    <form className="mt-4 flex flex-col gap-3 rounded-lg border border-line p-3" onSubmit={(e) => (e.preventDefault(), invite.mutate())}>
      <h3 className="text-[13px] font-medium">Invite one business to a closed trade</h3>
      <p className="text-[13px] text-ink-3">Makes a link for one owner. The trade stays closed for everybody else. Plan and price are those of any other sign-up.</p>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <Field label="Trade">{(p) => <Select {...p} value={industry} onChange={(e) => (setChosen(e.target.value), invite.reset())}>{closed.map((k) => <option key={k} value={k}>{experienceFor(k)!.name}</option>)}</Select>}</Field>
        <Field label="Email of the owner" error={wrong.email}>{(p) => <Input {...p} type="email" value={email} onChange={(e) => (setEmail(e.target.value), invite.reset())} />}</Field>
        <Field label="Days it can be used" hint="1 to 30" error={wrong.days}>{(p) => <Input {...p} inputMode="numeric" value={days} onChange={(e) => (setDays(e.target.value.replace(/\D/g, '').slice(0, 2)), invite.reset())} />}</Field>
      </div>
      {invite.isError && !Object.keys(wrong).length && <p role="alert" className="text-[13px] text-danger">{(invite.error as Error).message}</p>}
      {link ? (
        <div className="flex flex-wrap items-end gap-2" role="status">
          <div className="min-w-0 flex-1"><Field label="Link for the owner" hint="Shown only now. Send it yourself; no mail goes out.">{(p) => <Input {...p} readOnly value={link} onFocus={(e) => e.target.select()} className="font-mono" />}</Field></div>
          <Button onClick={() => void navigator.clipboard.writeText(link).then(() => toast.success('Link copied'), () => toast.error('Select the link and copy it'))}>Copy</Button>
        </div>
      ) : <Button type="submit" className="self-start" disabled={!email.trim() || !Number(days)} loading={invite.isPending}>Make link</Button>}
    </form>
  );
}

// ---- invoice detail ---------------------------------------------------------

export function InvoiceDetailPage() {
  const { id } = useParams();
  const qc = useQueryClient();
  const role = usePlatform((s) => s.user?.role);
  const navigate = useNavigate();
  const inv = useQuery({ queryKey: ['p', 'billing', 'invoice', id], queryFn: () => platformApi.get<SaasInvoice & { order: MarketplaceOrderRow | null }>(`/billing/invoices/${id}`) });
  const [reject, setReject] = useState<string | null>(null);
  const [voiding, setVoiding] = useState(false);
  const [reason, setReason] = useState('');
  const refresh = () => qc.invalidateQueries({ queryKey: ['p', 'billing'] });

  const check = useMutation({
    mutationFn: () => platformApi.post<{ orders: number }>(`/billing/invoices/${id}/check-online`),
    onSuccess: async (r) => (await refresh(), toast.success(r.orders ? 'Razorpay was asked. The page shows what it says.' : 'Nobody has opened this invoice for online payment yet')),
    onError: (e) => toast.error(e),
  });
  const doReject = useMutation({
    mutationFn: () => platformApi.post(`/billing/invoices/${id}/reject-payment`, { paymentId: reject, reason }),
    onSuccess: async () => (setReject(null), setReason(''), await refresh(), toast.success('Closed. The customer can pay online now.')),
    onError: (e) => toast.error(e),
  });
  const doVoid = useMutation({
    mutationFn: () => platformApi.post(`/billing/invoices/${id}/void`, { reason }),
    onSuccess: async () => (setVoiding(false), setReason(''), await refresh(), toast.success('Invoice voided')),
    onError: (e) => toast.error(e),
  });

  const data = inv.data;
  return (
    <>
      <InvoicePrintView
        query={inv}
        backTo="/platform-admin/billing"
        actions={<>
          {canOperate(role) && <Button icon={<RefreshCw className="size-4" />} loading={check.isPending} onClick={() => check.mutate()} title="Asks Razorpay about every payment and refund for this invoice">Check again</Button>}
          {role === 'super_admin' && data?.status === 'due' && <Button variant="danger" onClick={() => setVoiding(true)}>Void</Button>}
        </>}
        aside={data && (
          <>
            <Panel title="Payments">
              <PaymentsList
                payments={data.payments}
                render={(p) => (p.gatewayPaymentId ? <Attention p={p} organizationId={data.organizationId} /> : p.status === 'submitted' && canOperate(role) && (
                  <div className="mt-2 text-[12.5px]">
                    <p className="text-ink-3">Reported before online payment came. A transfer can no longer start a plan: close it, so that the customer can pay online.</p>
                    <Button size="sm" className="mt-2" onClick={() => setReject(p.id)}>Close</Button>
                  </div>
                ))}
              />
            </Panel>
            {data.order && (
              <Panel title={`Order ${data.order.number}`}>
                <p className="text-[13px]">{orderedWhat(data.order)}</p>
                <Badge className="mt-2" tone={ORDER_STATUS[data.order.status].tone}>{ORDER_STATUS[data.order.status].label}</Badge>
                <p className="mt-2 text-[12px] text-ink-3">{data.order.addon ? 'The add-on starts when the payment has arrived.' : 'The modules are switched on when the payment has arrived.'}</p>
              </Panel>
            )}
            <Panel title="Tenant">
              <Button size="sm" onClick={() => navigate(`/platform-admin/tenants/${data.organizationId}`)}>Open {data.organization?.name ?? 'tenant'}</Button>
            </Panel>
          </>
        )}
      />
      <Dialog open={reject !== null} onClose={() => setReject(null)} title="Close this reported transfer?" tone="danger"
        footer={<><Button onClick={() => setReject(null)}>Back</Button><Button variant="danger" disabled={reason.trim().length < 3} loading={doReject.isPending} onClick={() => doReject.mutate()}>Close transfer</Button></>}>
        <p className="mb-3">If the money did reach the bank account, give it back by hand first.</p>
        <Field label="Reason shown to the tenant">{(p) => <Input {...p} value={reason} onChange={(e) => setReason(e.target.value)} data-autofocus />}</Field>
      </Dialog>
      <Dialog open={voiding} onClose={() => setVoiding(false)} title={`Void ${data?.number}?`} tone="danger"
        footer={<><Button onClick={() => setVoiding(false)}>Keep invoice</Button><Button variant="danger" disabled={reason.trim().length < 3} loading={doVoid.isPending} onClick={() => doVoid.mutate()}>Void invoice</Button></>}>
        <p className="mb-3">The number stays used. Any credit applied returns to the tenant’s balance; a linked marketplace order is cancelled.</p>
        <Field label="Reason">{(p) => <Input {...p} value={reason} onChange={(e) => setReason(e.target.value)} data-autofocus />}</Field>
      </Dialog>
    </>
  );
}
