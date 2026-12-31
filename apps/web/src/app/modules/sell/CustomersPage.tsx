import { DealerPanel } from './DealersPage';
import { usePriceLists } from './PriceListsPage';
import { customPayload, useCustomFieldDefs } from '../customize/api';
import { Attachments } from '../documents/Attachments';
import { CustomFieldsEditor, CustomFieldsPanel, CustomListCells, CustomListHeads, useListFields } from '../customize/CustomFields';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { Archive, Contact, IndianRupee, Pencil, Plus, ShoppingBag, Wallet } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { INDIAN_STATES } from '@godevsflow/shared/billing';
import { ApiError, tenantApi } from '../../../lib/api';
import { date, dateTime, initials, money, relative } from '../../../lib/format';
import { useCan, useIsOwner } from '../../../lib/session';
import {
  Badge, Button, Dialog, Drawer, EmptyState, ErrorState, Field, Input, Meta, MoneyInput, PageHeader, Pager, Panel, SearchInput, Select, Skeleton, StatTile, Table, TableSkeleton, Tabs, Td, Th, Tr,
  toast, useDebounced,
} from '../../../ui';
import { CancelDialog } from '../CancelDialog';
import { type OldBill, OldBills } from '../OldBills';
import { ReceivePaymentDialog } from './SalesPages';
import { METHOD_LABEL, STATUS_LABEL, STATUS_TONE } from './shared';

export interface Customer {
  id: string; name: string; phone?: string; email?: string; gstin?: string; stateCode?: string; group?: string; priceTier: 'retail' | 'wholesale'; priceListId?: string | null;
  creditLimitMinor: number; creditDays: number; loyaltyPoints: number; balanceMinor: number; notes?: string; measurements?: Record<string, string>;
  address?: { line1?: string; line2?: string; city?: string; state?: string; postalCode?: string }; createdAt?: string;
  /** Org-defined custom field values (Customisation → Fields). */
  custom?: Record<string, unknown>;
}

export function CustomersPage() {
  const can = useCan();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [view, setView] = useState<'all' | 'due'>('all');
  const [pageNo, setPageNo] = useState(1);
  const [editing, setEditing] = useState<Customer | 'new' | null>(null);
  const dq = useDebounced(q);
  const listFields = useListFields('customer');
  const list = useQuery({
    queryKey: ['customers', dq, view, pageNo],
    queryFn: () => tenantApi.get<{ items: Customer[]; total: number; limit: number }>('/customers', { q: dq, page: pageNo, limit: 50, ...(view === 'due' ? { due: 'true', sort: 'balance' } : {}) }),
    placeholderData: (p) => p,
  });
  return (
    <>
      <PageHeader title="Customers" description="Regulars, credit accounts and businesses you invoice with GSTIN."
        actions={can('crm.customer.create') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>New customer</Button>} />
      <Panel flush>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <SearchInput value={q} onChange={(v) => (setQ(v), setPageNo(1))} placeholder="Name, phone, email or GSTIN" />
          <Tabs value={view} onChange={(v) => (setView(v), setPageNo(1))} items={[{ value: 'all', label: 'Everyone' }, { value: 'due', label: 'Owes money' }]} />
          <span className="ml-auto text-[12.5px] text-ink-3 tabular">{list.data ? `${list.data.total.toLocaleString('en-IN')} customers` : ''}</span>
        </div>
        {list.isLoading ? <TableSkeleton cols={5} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data?.items.length ? (
          <EmptyState icon={<Contact className="size-6" />} title={q ? `No customer matches “${q}”` : view === 'due' ? 'Nobody owes you anything' : 'No customers yet'}
            body={view === 'due' ? 'Credit sales show up here until they are settled.' : 'Customers are also added from the billing screen when you type a new phone number.'}
            action={can('crm.customer.create') && view === 'all' && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>Add customer</Button>} />
        ) : (
          <Table>
            <thead><tr><Th>Customer</Th><Th>GSTIN</Th><Th>Price list</Th><Th align="right">Loyalty</Th><Th align="right">Credit limit</Th><Th align="right">Due</Th><CustomListHeads defs={listFields} /></tr></thead>
            <tbody>
              {list.data.items.map((c, i) => (
                <motion.tr key={c.id} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 15) * 0.015 }}
                  tabIndex={0} onClick={() => navigate(`/app/customers/${c.id}`)} onKeyDown={(e) => e.key === 'Enter' && navigate(`/app/customers/${c.id}`)}
                  className="cursor-pointer transition-colors hover:bg-brand-soft/40 focus-visible:bg-brand-soft focus-visible:outline-none">
                  <Td>
                    <div className="flex items-center gap-2.5">
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand/15 text-2xs font-semibold text-brand">{initials(c.name)}</span>
                      <span><span className="block font-medium">{c.name}</span><span className="block text-2xs text-ink-3">{[c.phone, c.address?.city].filter(Boolean).join(' · ') || '—'}</span></span>
                    </div>
                  </Td>
                  <Td className="font-mono whitespace-nowrap text-[12px] text-ink-2">{c.gstin ?? '—'}</Td>
                  <Td><Badge tone={c.priceTier === 'wholesale' ? 'violet' : 'neutral'}>{c.priceTier === 'wholesale' ? 'Wholesale' : 'Retail'}</Badge></Td>
                  <Td align="right" className="text-ink-2">{c.loyaltyPoints ? `${c.loyaltyPoints.toLocaleString('en-IN')} pts` : '—'}</Td>
                  <Td align="right" className="text-ink-2">{c.creditLimitMinor ? money(c.creditLimitMinor) : '—'}</Td>
                  <Td align="right" className={c.balanceMinor > 0 ? (c.creditLimitMinor && c.balanceMinor > c.creditLimitMinor ? 'font-semibold text-danger' : 'font-semibold text-warning') : 'text-ink-3'}>{c.balanceMinor > 0 ? money(c.balanceMinor) : c.balanceMinor < 0 ? `${money(-c.balanceMinor)} adv.` : '—'}</Td>
                  <CustomListCells defs={listFields} values={c.custom} />
                </motion.tr>
              ))}
            </tbody>
          </Table>
        )}
        {list.data && <Pager page={pageNo} total={list.data.total} limit={list.data.limit} onPage={setPageNo} />}
      </Panel>
      <CustomerDrawer customer={editing} onClose={() => setEditing(null)} onSaved={(c) => editing === 'new' && navigate(`/app/customers/${c.id}`)} />
    </>
  );
}

type Draft = Partial<Customer>;

export function CustomerDrawer({ customer, onClose, onSaved }: { customer: Customer | 'new' | null; onClose: () => void; onSaved?: (c: Customer) => void }) {
  const qc = useQueryClient();
  const can = useCan();
  const [d, setD] = useState<Draft>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const customDefs = useCustomFieldDefs('customer');
  const lists = usePriceLists(can('wholesale.pricelist.view') && customer !== null);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const key = customer === 'new' ? 'new' : customer?.id ?? null;
  if (key !== loadedFor) {
    setLoadedFor(key);
    setErrors({});
    setD(customer && customer !== 'new' ? { ...customer, address: { ...customer.address } } : { priceTier: 'retail', creditLimitMinor: 0, creditDays: 0, address: {} });
  }
  const set = (p: Draft) => setD((x) => ({ ...x, ...p }));
  const setAddr = (p: Partial<NonNullable<Customer['address']>>) => setD((x) => ({ ...x, address: { ...x.address, ...p } }));
  const save = useMutation({
    mutationFn: () => {
      const body = {
        name: d.name ?? '', phone: d.phone ?? '', email: d.email ?? '', gstin: d.gstin ?? '', group: d.group || undefined, priceTier: d.priceTier,
        creditLimitMinor: d.creditLimitMinor ?? 0, creditDays: d.creditDays ?? 0, ...(lists.data ? { priceListId: d.priceListId || null } : {}), notes: d.notes || undefined, custom: customPayload(customDefs.data, d.custom),
        address: { line1: d.address?.line1 || undefined, line2: d.address?.line2 || undefined, city: d.address?.city || undefined, state: d.address?.state || undefined, postalCode: d.address?.postalCode || undefined },
      };
      return customer === 'new' ? tenantApi.post<Customer>('/customers', body) : tenantApi.patch<Customer>(`/customers/${(customer as Customer).id}`, body);
    },
    onSuccess: async (c) => {
      toast.success(customer === 'new' ? `${c.name} added` : 'Customer updated');
      void qc.invalidateQueries({ queryKey: ['customers'] });
      await qc.invalidateQueries({ queryKey: ['customer', c.id] }); // before the form closes, so that it never opens with old details
      onSaved?.(c);
      onClose();
    },
    onError: (e) => (e instanceof ApiError && e.details?.fields ? setErrors(e.details.fields) : toast.error(e)),
  });
  const gstState = d.gstin && /^\d{2}/.test(d.gstin) ? INDIAN_STATES.find((s) => s.code === d.gstin!.slice(0, 2)) : undefined;
  return (
    <Drawer open={customer !== null} onClose={onClose} width={540} title={customer === 'new' ? 'New customer' : `Edit ${d.name ?? ''}`} subtitle="A GSTIN makes this a B2B customer: tax is split as CGST/SGST or IGST by their state."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Save customer</Button></>}>
      <form className="grid grid-cols-2 gap-x-4 gap-y-3.5" onSubmit={(e) => (e.preventDefault(), save.mutate())}>
        <Field label="Name" error={errors.name} className="col-span-2">{(f) => <Input {...f} data-autofocus value={d.name ?? ''} onChange={(e) => set({ name: e.target.value })} />}</Field>
        <Field label="Phone" optional error={errors.phone}>{(f) => <Input {...f} type="tel" value={d.phone ?? ''} onChange={(e) => set({ phone: e.target.value })} />}</Field>
        <Field label="Email" optional error={errors.email}>{(f) => <Input {...f} type="email" value={d.email ?? ''} onChange={(e) => set({ email: e.target.value })} />}</Field>
        <Field label="GSTIN" optional error={errors.gstin} hint={gstState ? `State: ${gstState.name} (${gstState.code})` : 'Leave blank for consumers'}>{(f) => <Input {...f} className="font-mono uppercase" maxLength={15} value={d.gstin ?? ''} onChange={(e) => set({ gstin: e.target.value.toUpperCase() })} />}</Field>
        <Field label="Group" optional hint="e.g. Regulars, Hotels, Staff">{(f) => <Input {...f} value={d.group ?? ''} onChange={(e) => set({ group: e.target.value })} />}</Field>
        <Field label="Address" optional className="col-span-2">{(f) => <Input {...f} value={d.address?.line1 ?? ''} onChange={(e) => setAddr({ line1: e.target.value })} placeholder="Door no., street" />}</Field>
        <Field label="City" optional>{(f) => <Input {...f} value={d.address?.city ?? ''} onChange={(e) => setAddr({ city: e.target.value })} />}</Field>
        <Field label="State" optional hint="Decides place of supply when there is no GSTIN">{(f) => (
          <Select {...f} value={d.address?.state ?? ''} onChange={(e) => setAddr({ state: e.target.value })}>
            <option value="">—</option>
            {INDIAN_STATES.map((s) => <option key={s.code} value={s.name}>{s.name}</option>)}
          </Select>
        )}</Field>
        <Field label="PIN code" optional>{(f) => <Input {...f} inputMode="numeric" maxLength={6} value={d.address?.postalCode ?? ''} onChange={(e) => setAddr({ postalCode: e.target.value })} />}</Field>
        <Field label={lists.data?.items.length ? 'Usual prices' : 'Price list'}>{(f) => (
          <Select {...f} value={d.priceTier} onChange={(e) => set({ priceTier: e.target.value as Customer['priceTier'] })}>
            <option value="retail">Retail prices</option><option value="wholesale">Wholesale prices</option>
          </Select>
        )}</Field>
        {!!lists.data?.items.length && <Field label="Agreed price list" optional error={errors.priceListId} hint="Items that are not in it have the usual prices">{(f) => <Select {...f} value={d.priceListId ?? ''} onChange={(e) => set({ priceListId: e.target.value || null })}><option value="">None</option>{lists.data.items.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select>}</Field>}
        <Field label="Credit limit" hint="0 = cash only" error={errors.creditLimitMinor}>{(f) => <MoneyInput {...f} disabled={!can('crm.customer.edit') && customer !== 'new'} value={d.creditLimitMinor} onChange={(v) => set({ creditLimitMinor: v ?? 0 })} />}</Field>
        <Field label="Credit days" error={errors.creditDays}>{(f) => <Input {...f} type="number" min={0} max={365} value={d.creditDays ?? 0} onChange={(e) => set({ creditDays: Number(e.target.value) || 0 })} />}</Field>
        <Field label="Notes" optional className="col-span-2">{(f) => <Input {...f} value={d.notes ?? ''} onChange={(e) => set({ notes: e.target.value })} />}</Field>
        <CustomFieldsEditor entity="customer" value={d.custom} onChange={(custom) => set({ custom })} errors={errors} />
        <button type="submit" hidden />
      </form>
    </Drawer>
  );
}

interface CustomerDetail {
  customer: Customer;
  invoices: { id: string; number: string; kind: string; date: string; totalMinor: number; balanceMinor: number; status: string; lines?: { name: string }[] }[];
  oldBills?: OldBill[];
  receipts: { id: string; number: string; date: string; amountMinor: number; method: string; reference?: string; allocations?: { number: string }[]; oldBills?: { number: string }[]; voidedAt?: string | null; voidReason?: string | null }[];
  stats: { spent: number; visits: number; last?: string };
  creditNotes: { id: string; number: string; balanceMinor: number; date: string }[];
  /** `limited`: bills, payments and totals are those of this person's branches. What is owed in all is on the customer. */
  branches: { limited: boolean; dueMinor: number };
}
interface Statement { limited: boolean; lines: { id: string; date: string; number: string; memo?: string; source?: { kind?: string; number?: string }; debit?: number; credit?: number; balance: number }[] }

export function CustomerDetailPage() {
  const { id } = useParams();
  const can = useCan();
  const isOwner = useIsOwner();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [tab, setTab] = useState<'bills' | 'receipts' | 'statement' | 'dealer' | 'measurements'>('bills');
  const [cancelling, setCancelling] = useState<{ id: string; number: string; amountMinor: number } | null>(null);
  const [editing, setEditing] = useState(false);
  const [paying, setPaying] = useState<true | OldBill | null>(null);
  const [archiving, setArchiving] = useState(false);
  const detail = useQuery({ queryKey: ['customer', id], queryFn: () => tenantApi.get<CustomerDetail>(`/customers/${id}`) });
  const statement = useQuery({ queryKey: ['customer-statement', id], queryFn: () => tenantApi.get<Statement>(`/customers/${id}/statement`), enabled: tab === 'statement' });
  const archive = useMutation({
    mutationFn: () => tenantApi.del(`/customers/${id}`),
    onSuccess: () => (toast.success('Customer archived'), qc.invalidateQueries({ queryKey: ['customers'] }), navigate('/app/customers')),
    onError: (e) => (toast.error(e), setArchiving(false)),
  });
  if (detail.isLoading) return <div className="space-y-4"><Skeleton className="h-10 w-72" /><div className="grid grid-cols-1 gap-3 sm:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24 rounded-panel" />)}</div></div>;
  if (detail.isError) return <><PageHeader title="Customer" /><Panel><ErrorState error={detail.error} onRetry={() => detail.refetch()} /></Panel></>;
  const { customer: c, invoices, oldBills = [], receipts, stats, creditNotes, branches } = detail.data!;
  const measurements = Object.entries(c.measurements ?? {});
  const used = c.creditLimitMinor ? Math.min(100, Math.round((Math.max(0, c.balanceMinor) / c.creditLimitMinor) * 100)) : null;
  return (
    <>
      <PageHeader title={c.name} description={[c.phone, c.email, c.gstin && `GSTIN ${c.gstin}`].filter(Boolean).join(' · ') || 'No contact details'}
        meta={<>{c.priceTier === 'wholesale' && <Badge tone="violet">Wholesale prices</Badge>}{c.group && <Badge>{c.group}</Badge>}{c.stateCode && <Badge tone="info">State {c.stateCode}</Badge>}</>}
        actions={<>
          {c.balanceMinor > 0 && can('crm.receipt.create') && <Button variant="primary" icon={<IndianRupee className="size-4" />} onClick={() => setPaying(true)}>Receive payment</Button>}
          {can('crm.customer.edit') && <Button icon={<Pencil className="size-4" />} onClick={() => setEditing(true)}>Edit</Button>}
          {can('crm.customer.delete') && <Button variant="danger" icon={<Archive className="size-4" />} onClick={() => setArchiving(true)}>Archive</Button>}
        </>} />
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile tone="brand" icon={<ShoppingBag className="size-4" />} label={branches.limited ? 'Purchases at your branches' : 'Lifetime purchases'} value={money(stats.spent)} sub={`${stats.visits.toLocaleString('en-IN')} bills`} />
        <StatTile tone="accent" label="Last visit" value={stats.last ? relative(stats.last) : 'Never'} sub={stats.last ? date(stats.last) : undefined} />
        <StatTile tone={c.balanceMinor > 0 ? 'warning' : 'neutral'} icon={<Wallet className="size-4" />} label="Owes you" value={money(Math.max(0, c.balanceMinor))} sub={[branches.limited && `${money(branches.dueMinor)} at your branches`, c.creditLimitMinor ? `of ${money(c.creditLimitMinor)} limit` : 'No credit limit — cash only'].filter(Boolean).join(' · ')}>
          {used !== null && <div className="h-1.5 overflow-hidden rounded-full bg-solid"><motion.div initial={{ width: 0 }} animate={{ width: `${used}%` }} className={used >= 90 ? 'h-full bg-danger' : 'h-full bg-warning'} /></div>}
        </StatTile>
        <StatTile tone="neutral" label="Loyalty & store credit" value={`${c.loyaltyPoints.toLocaleString('en-IN')} pts`} sub={creditNotes.length ? `${money(creditNotes.reduce((a, n) => a + n.balanceMinor, 0))} store credit` : 'No store credit'} />
      </div>
      <div className="mb-4 grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        <CustomFieldsPanel entity="customer" values={c.custom} />
        <Attachments entityType="customer" entityId={c.id} title="Files (KYC, agreements, GST certificate)" />
      </div>
      <OldBills rows={oldBills} onPay={can('crm.receipt.create') ? setPaying : undefined} />
      <Panel flush>
        <div className="border-b border-line px-4 py-3">
          <Tabs value={tab} onChange={setTab} items={[
            { value: 'bills', label: 'Bills', count: invoices.length },
            { value: 'receipts', label: 'Payments', count: receipts.length },
            { value: 'statement', label: 'Statement' },
            ...(can('wholesale.dealer.view') ? [{ value: 'dealer' as const, label: 'Dealer' }] : []),
            ...(measurements.length ? [{ value: 'measurements' as const, label: 'Measurements' }] : []),
          ]} />
        </div>
        {branches.limited && tab !== 'measurements' && tab !== 'dealer' && <p className="border-b border-line px-4 py-2 text-[12.5px] text-ink-3">{tab === 'statement' ? 'Entries of your branches only, so the last balance can differ from what they owe in all.' : 'Your branches only.'}</p>}
        {tab === 'bills' && (!invoices.length ? <EmptyState title="No bills yet" body="Bills for this customer will be listed here." /> : (
          <Table>
            <thead><tr><Th>Bill</Th><Th>Date</Th><Th>Items</Th><Th>Status</Th><Th align="right">Total</Th><Th align="right">Due</Th></tr></thead>
            <tbody>{invoices.map((i) => (
              <Tr key={i.id} onClick={() => navigate(`/app/sales/${i.id}`)}>
                <Td className="font-mono whitespace-nowrap font-medium">{i.number}</Td>
                <Td className="text-ink-2">{dateTime(i.date)}</Td>
                <Td className="max-w-xs truncate text-ink-2">{i.lines?.map((l) => l.name).join(', ')}</Td>
                <Td><Badge tone={i.kind === 'credit_note' ? 'violet' : STATUS_TONE[i.status]}>{i.kind === 'credit_note' ? 'Credit note' : STATUS_LABEL[i.status]}</Badge></Td>
                <Td align="right" className={i.kind === 'credit_note' ? 'text-danger' : 'font-medium'}>{i.kind === 'credit_note' ? '−' : ''}{money(i.totalMinor)}</Td>
                <Td align="right" className={i.balanceMinor > 0 && i.kind === 'invoice' ? 'font-semibold text-warning' : 'text-ink-3'}>{i.kind === 'invoice' && i.balanceMinor > 0 ? money(i.balanceMinor) : '—'}</Td>
              </Tr>
            ))}</tbody>
          </Table>
        ))}
        {tab === 'receipts' && (!receipts.length ? <EmptyState title="No payments received" body="Payments against credit bills are recorded here." /> : (
          <Table>
            <thead><tr><Th>Receipt</Th><Th>Date</Th><Th>Method</Th><Th>Settled</Th><Th align="right">Amount</Th><Th /></tr></thead>
            <tbody>{receipts.map((r) => (
              <Tr key={r.id}><Td className="font-mono whitespace-nowrap">{r.number}{r.voidedAt && <span title={r.voidReason ?? undefined}><Badge tone="danger" className="ml-2 font-sans">Cancelled</Badge></span>}</Td><Td className="text-ink-2">{dateTime(r.date)}</Td><Td>{METHOD_LABEL[r.method] ?? r.method}{r.reference && <span className="text-ink-3"> · {r.reference}</span>}</Td><Td className="text-ink-2">{[...(r.oldBills ?? []).map((a) => `Old bill ${a.number}`), ...(r.allocations ?? []).map((a) => a.number)].join(', ') || 'On account'}</Td><Td align="right" className="font-medium">{money(r.amountMinor)}</Td><Td align="right">{!r.voidedAt && isOwner && <Button size="sm" variant="ghost" onClick={() => setCancelling(r)}>Cancel</Button>}</Td></Tr>
            ))}</tbody>
          </Table>
        ))}
        {cancelling && (
          <CancelDialog path={`/customers/${c.id}/receipts/${cancelling.id}/void`} title={`Cancel receipt ${cancelling.number}?`} confirm="Cancel receipt" done={`Receipt ${cancelling.number} cancelled`}
            body={`${money(cancelling.amountMinor)} comes back out of the account it was received in, and the bills it settled become due again. The receipt stays on record, marked cancelled.`}
            refresh={['customer', 'customers', 'customer-statement', 'sales', 'sale', 'accounts', 'ledger', 'journals', 'financials']} onClose={() => setCancelling(null)} />
        )}
        {tab === 'statement' && (statement.isLoading ? <TableSkeleton cols={5} /> : statement.isError ? <ErrorState error={statement.error} onRetry={() => statement.refetch()} /> : !statement.data?.lines.length ? <EmptyState title="No ledger entries" body="Only credit sales, receipts and dues adjustments reach the statement; fully paid counter bills do not." /> : (
          <Table>
            <thead><tr><Th>Date</Th><Th>Entry</Th><Th>Details</Th><Th align="right">Debit</Th><Th align="right">Credit</Th><Th align="right">Balance</Th></tr></thead>
            <tbody>{statement.data.lines.map((l) => (
              <Tr key={`${l.id}-${l.balance}`}><Td className="text-ink-2">{date(l.date)}</Td><Td className="font-mono whitespace-nowrap text-[12px]">{l.source?.number ?? l.number}</Td><Td className="text-ink-2">{l.memo}</Td>
                <Td align="right">{l.debit ? money(l.debit) : ''}</Td><Td align="right">{l.credit ? money(l.credit) : ''}</Td><Td align="right" className="font-medium">{money(l.balance)}</Td></Tr>
            ))}</tbody>
          </Table>
        ))}
        {tab === 'dealer' && <DealerPanel customerId={c.id} />}
        {tab === 'measurements' && <div className="p-4"><Meta items={measurements.map(([k, v]) => [k, v])} /></div>}
      </Panel>
      <CustomerDrawer customer={editing ? c : null} onClose={() => setEditing(false)} />
      {paying && <ReceivePaymentDialog customerId={c.id} customerName={c.name} suggestedMinor={paying === true ? c.balanceMinor : paying.balanceMinor} oldBill={paying === true ? undefined : paying} onClose={() => setPaying(null)} />}
      <Dialog open={archiving} onClose={() => setArchiving(false)} title={`Archive ${c.name}?`} tone="danger"
        footer={<><Button onClick={() => setArchiving(false)}>Keep</Button><Button variant="danger" loading={archive.isPending} onClick={() => archive.mutate()}>Archive</Button></>}>
        They disappear from search and billing. Past bills and the ledger stay intact. Customers who still owe money cannot be archived.
      </Dialog>
    </>
  );
}
