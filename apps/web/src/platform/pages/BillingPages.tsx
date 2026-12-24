import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ReceiptIndianRupee, RefreshCw, ShoppingCart } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { getModule } from '@godevsflow/shared/modules';
import { ApiError, platformApi } from '../../lib/api';
import { date, money } from '../../lib/format';
import { usePlatform } from '../../lib/session';
import {
  Badge, Button, Dialog, EmptyState, ErrorState, Field, Input, PageHeader, Panel, Select, Skeleton, StatTile, Table, TableSkeleton, Tabs, Td, Th, toast, Tr, useDebounced, type Tone,
} from '../../ui';
import { InvoicePrintView, InvoiceStatusBadge, PaymentsList, REASON_LABEL, type SaasInvoice } from '../saas-invoice';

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
  payment_submitted: { label: 'Payment to confirm', tone: 'info' },
  paid: { label: 'Paid · activated', tone: 'positive' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
};

export const orderedWhat = (o: MarketplaceOrderRow) =>
  o.addon ? `${o.addonQuantity > 1 ? `${o.addonQuantity} × ` : ''}${o.addon.name}` : o.moduleIds.map((m) => getModule(m)?.name ?? m).join(', ');
const canOperate = (role?: string) => role === 'super_admin' || role === 'operator';

type Tab = 'invoices' | 'orders' | 'settings';

const invoices = (count: number) => `${count} ${count === 1 ? 'invoice' : 'invoices'}`;

export function BillingPage() {
  const [tab, setTab] = useState<Tab>('invoices');
  const role = usePlatform((s) => s.user?.role);
  const qc = useQueryClient();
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
      <Tabs value={tab} onChange={setTab} className="mb-4" items={[{ value: 'invoices', label: 'Invoices' }, { value: 'orders', label: 'Marketplace orders' }, { value: 'settings', label: 'Seller settings' }]} />
      {tab === 'invoices' && <InvoicesTab />}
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
            <option value="awaiting_confirmation">Payment to confirm</option>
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
        <p className="ml-auto text-[12px] text-ink-3">Confirm a payment from its invoice; modules activate the moment it is confirmed.</p>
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
                    {o.invoiceId && <Button size="sm" onClick={() => navigate(`/platform-admin/billing/invoices/${o.invoiceId}`)}>{o.status === 'payment_submitted' ? 'Review payment' : 'Invoice'}</Button>}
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
  legalName: string; gstin?: string; pan?: string; state: string; email?: string; phone?: string; sac: string; gstRate: number; invoicePrefix: string; paymentTermsDays: number; graceDays: number; industryChangeMonths: number; industryChangeExtra: 'never' | 'granted' | 'always';
  address?: { line1?: string; line2?: string; city?: string; state?: string; postalCode?: string };
  bank?: { accountName?: string; bankName?: string; accountNumber?: string; ifsc?: string; upiId?: string };
}

function SettingsTab() {
  const role = usePlatform((s) => s.user?.role);
  const editable = role === 'super_admin';
  const qc = useQueryClient();
  const settings = useQuery({ queryKey: ['p', 'billing', 'settings'], queryFn: () => platformApi.get<BillingSettings>('/billing/settings') });
  const [d, setD] = useState<BillingSettings | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    if (settings.data) setD(settings.data);
  }, [settings.data]);
  const save = useMutation({
    mutationFn: () => {
      const { legalName, gstin, pan, state, email, phone, sac, gstRate, invoicePrefix, paymentTermsDays, graceDays, industryChangeMonths, industryChangeExtra, address, bank } = d!;
      return platformApi.put('/billing/settings', { legalName, gstin: gstin ?? '', pan: pan ?? '', state, email: email ?? '', phone, sac, gstRate: Number(gstRate), invoicePrefix, paymentTermsDays: Number(paymentTermsDays), graceDays: Number(graceDays), industryChangeMonths: Number(industryChangeMonths), industryChangeExtra, address, bank });
    },
    onSuccess: async () => (setErrors({}), await qc.invalidateQueries({ queryKey: ['p', 'billing', 'settings'] }), toast.success('Billing settings saved. New invoices use them.')),
    onError: (e) => (e instanceof ApiError && e.details?.fields ? setErrors(e.details.fields) : toast.error(e)),
  });
  if (settings.isLoading || !d) return settings.isError ? <Panel><ErrorState error={settings.error} onRetry={() => settings.refetch()} /></Panel> : <Skeleton className="h-64 w-full" />;
  const set = (k: keyof BillingSettings) => (e: React.ChangeEvent<HTMLInputElement>) => setD({ ...d, [k]: e.target.value });
  const setBank = (k: keyof NonNullable<BillingSettings['bank']>) => (e: React.ChangeEvent<HTMLInputElement>) => setD({ ...d, bank: { ...d.bank, [k]: e.target.value } });
  const setAddr = (k: keyof NonNullable<BillingSettings['address']>) => (e: React.ChangeEvent<HTMLInputElement>) => setD({ ...d, address: { ...d.address, [k]: e.target.value } });
  return (
    <Panel title="TeamGoDevs as the seller" actions={editable ? <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Save settings</Button> : <span className="text-[12px] text-ink-3">Only super admins can edit</span>}>
      <fieldset disabled={!editable} className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Field label="Legal name" error={errors.legalName}>{(p) => <Input {...p} value={d.legalName} onChange={set('legalName')} />}</Field>
        <Field label="Registered state" hint="Same-state tenants get CGST + SGST; others get IGST." error={errors.state}>{(p) => <Input {...p} value={d.state} onChange={set('state')} />}</Field>
        <Field label="GSTIN" optional error={errors.gstin}>{(p) => <Input {...p} value={d.gstin ?? ''} onChange={set('gstin')} className="font-mono" />}</Field>
        <Field label="PAN" optional error={errors.pan}>{(p) => <Input {...p} value={d.pan ?? ''} onChange={set('pan')} className="font-mono" />}</Field>
        <Field label="Address line" optional>{(p) => <Input {...p} value={d.address?.line1 ?? ''} onChange={setAddr('line1')} />}</Field>
        <Field label="City" optional>{(p) => <Input {...p} value={d.address?.city ?? ''} onChange={setAddr('city')} />}</Field>
        <Field label="Billing email" optional error={errors.email}>{(p) => <Input {...p} value={d.email ?? ''} onChange={set('email')} type="email" />}</Field>
        <Field label="Phone" optional>{(p) => <Input {...p} value={d.phone ?? ''} onChange={set('phone')} />}</Field>
        <div className="grid grid-cols-3 gap-3 md:col-span-2">
          <Field label="SAC" error={errors.sac}>{(p) => <Input {...p} value={d.sac} onChange={set('sac')} className="font-mono" />}</Field>
          <Field label="GST rate (basis points)" hint="1800 = 18%" error={errors.gstRate}>{(p) => <Input {...p} value={String(d.gstRate)} onChange={(e) => setD({ ...d, gstRate: Number(e.target.value.replace(/\D/g, '') || 0) })} inputMode="numeric" />}</Field>
          <Field label="Invoice prefix" error={errors.invoicePrefix}>{(p) => <Input {...p} value={d.invoicePrefix} onChange={set('invoicePrefix')} className="font-mono" />}</Field>
          <Field label="Payment terms (days)" error={errors.paymentTermsDays}>{(p) => <Input {...p} value={String(d.paymentTermsDays)} onChange={(e) => setD({ ...d, paymentTermsDays: Number(e.target.value.replace(/\D/g, '') || 0) })} inputMode="numeric" />}</Field>
          <Field label="Grace period (days)" hint="After the due date, before suspension" error={errors.graceDays}>{(p) => <Input {...p} value={String(d.graceDays)} onChange={(e) => setD({ ...d, graceDays: Number(e.target.value.replace(/\D/g, '') || 0) })} inputMode="numeric" />}</Field>
        </div>
        <Field label="Free change of industry every (months)" hint="After the trial. During the trial changes are free." error={errors.industryChangeMonths}>{(p) => <Input {...p} value={String(d.industryChangeMonths)} onChange={(e) => setD({ ...d, industryChangeMonths: Number(e.target.value.replace(/\D/g, '') || 0) })} inputMode="numeric" />}</Field>
        <Field label="More changes than that">{(p) => <Select {...p} value={d.industryChangeExtra} onChange={(e) => setD({ ...d, industryChangeExtra: e.target.value as BillingSettings['industryChangeExtra'] })}><option value="granted">Only when allowed for the tenant</option><option value="never">Never</option><option value="always">Always</option></Select>}</Field>
        <Field label="Bank account name" optional>{(p) => <Input {...p} value={d.bank?.accountName ?? ''} onChange={setBank('accountName')} />}</Field>
        <Field label="Bank" optional>{(p) => <Input {...p} value={d.bank?.bankName ?? ''} onChange={setBank('bankName')} />}</Field>
        <Field label="Account number" optional error={errors['bank.accountNumber']}>{(p) => <Input {...p} value={d.bank?.accountNumber ?? ''} onChange={setBank('accountNumber')} className="font-mono" />}</Field>
        <Field label="IFSC" optional error={errors['bank.ifsc']}>{(p) => <Input {...p} value={d.bank?.ifsc ?? ''} onChange={setBank('ifsc')} className="font-mono" />}</Field>
        <Field label="UPI ID" optional error={errors['bank.upiId']}>{(p) => <Input {...p} value={d.bank?.upiId ?? ''} onChange={setBank('upiId')} className="font-mono" />}</Field>
      </fieldset>
    </Panel>
  );
}

// ---- invoice detail ---------------------------------------------------------

export function InvoiceDetailPage() {
  const { id } = useParams();
  const qc = useQueryClient();
  const role = usePlatform((s) => s.user?.role);
  const navigate = useNavigate();
  const inv = useQuery({ queryKey: ['p', 'billing', 'invoice', id], queryFn: () => platformApi.get<SaasInvoice & { order: MarketplaceOrderRow | null }>(`/billing/invoices/${id}`) });
  const [record, setRecord] = useState(false);
  const [method, setMethod] = useState<'bank_transfer' | 'upi' | 'other'>('bank_transfer');
  const [reference, setReference] = useState('');
  const [reject, setReject] = useState<string | null>(null);
  const [voiding, setVoiding] = useState(false);
  const [reason, setReason] = useState('');
  const refresh = () => qc.invalidateQueries({ queryKey: ['p', 'billing'] });

  const confirm = useMutation({
    mutationFn: (body: Record<string, unknown>) => platformApi.post<{ activated: string[] }>(`/billing/invoices/${id}/confirm-payment`, body),
    onSuccess: async (r) => {
      setRecord(false);
      setReference('');
      await refresh();
      toast.success(r.activated.length ? `Payment confirmed. Activated ${r.activated.map((m) => getModule(m)?.name ?? m).join(', ')}.` : 'Payment confirmed');
    },
    onError: (e) => toast.error(e),
  });
  const doReject = useMutation({
    mutationFn: () => platformApi.post(`/billing/invoices/${id}/reject-payment`, { paymentId: reject, reason }),
    onSuccess: async () => (setReject(null), setReason(''), await refresh(), toast.success('Payment reference rejected; the tenant can submit another')),
    onError: (e) => toast.error(e),
  });
  const doVoid = useMutation({
    mutationFn: () => platformApi.post(`/billing/invoices/${id}/void`, { reason }),
    onSuccess: async () => (setVoiding(false), setReason(''), await refresh(), toast.success('Invoice voided')),
    onError: (e) => toast.error(e),
  });

  const data = inv.data;
  const operate = canOperate(role) && data?.status === 'due';
  return (
    <>
      <InvoicePrintView
        query={inv}
        backTo="/platform-admin/billing"
        actions={<>
          {operate && <Button onClick={() => setRecord(true)}>Record payment</Button>}
          {role === 'super_admin' && data?.status === 'due' && <Button variant="danger" onClick={() => setVoiding(true)}>Void</Button>}
        </>}
        aside={data && (
          <>
            <Panel title="Payments">
              <PaymentsList
                payments={data.payments}
                render={(p) => operate && p.status === 'submitted' && (
                  <div className="mt-2 flex gap-2">
                    <Button size="sm" variant="primary" loading={confirm.isPending} onClick={() => confirm.mutate({ paymentId: p.id })}>Confirm received</Button>
                    <Button size="sm" variant="ghost" onClick={() => setReject(p.id)}>Not received</Button>
                  </div>
                )}
              />
            </Panel>
            {data.order && (
              <Panel title={`Order ${data.order.number}`}>
                <p className="text-[13px]">{orderedWhat(data.order)}</p>
                <Badge className="mt-2" tone={ORDER_STATUS[data.order.status].tone}>{ORDER_STATUS[data.order.status].label}</Badge>
                <p className="mt-2 text-[12px] text-ink-3">{data.order.addon ? 'Confirming the payment starts this add-on.' : 'Confirming payment activates these modules for the tenant in dependency order.'}</p>
              </Panel>
            )}
            <Panel title="Tenant">
              <Button size="sm" onClick={() => navigate(`/platform-admin/tenants/${data.organizationId}`)}>Open {data.organization?.name ?? 'tenant'}</Button>
            </Panel>
          </>
        )}
      />
      <Dialog open={record} onClose={() => setRecord(false)} title="Record a payment received"
        footer={<><Button onClick={() => setRecord(false)}>Cancel</Button><Button variant="primary" disabled={reference.trim().length < 4} loading={confirm.isPending} onClick={() => confirm.mutate({ method, reference: reference.trim() })}>Mark paid</Button></>}>
        <p className="mb-3">Only record money that is in TeamGoDevs’ bank account. The full invoice amount ({money(data?.totalMinor)}) is marked paid.</p>
        <div className="flex flex-col gap-3">
          <Field label="Method">{(p) => <Select {...p} value={method} onChange={(e) => setMethod(e.target.value as typeof method)}><option value="bank_transfer">Bank transfer (NEFT/RTGS/IMPS)</option><option value="upi">UPI</option><option value="other">Other</option></Select>}</Field>
          <Field label="UTR / reference">{(p) => <Input {...p} value={reference} onChange={(e) => setReference(e.target.value)} className="font-mono" data-autofocus />}</Field>
        </div>
      </Dialog>
      <Dialog open={reject !== null} onClose={() => setReject(null)} title="Payment not found in the bank statement?" tone="danger"
        footer={<><Button onClick={() => setReject(null)}>Back</Button><Button variant="danger" disabled={reason.trim().length < 3} loading={doReject.isPending} onClick={() => doReject.mutate()}>Reject reference</Button></>}>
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
