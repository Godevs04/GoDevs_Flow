import { customPayload, useCustomFieldDefs } from '../customize/api';
import { DrawerChoice, useCashQuestion } from '../cash';
import { useShiftAt } from '../sell/CashShift';
import { CustomFieldsEditor, CustomFieldsPanel, CustomListCells, CustomListHeads, useListFields } from '../customize/CustomFields';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { ArrowLeft, ClipboardList, Handshake, IndianRupee, PackageCheck, Pencil, Phone, Plus, Wallet } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { INDIAN_STATES } from '@godevsflow/shared/billing';
import { ApiError, postOnce, tenantApi } from '../../../lib/api';
import { date, money } from '../../../lib/format';
import { useCan, useIsOwner, useTenant } from '../../../lib/session';
import {
  Badge, Button, Dialog, Drawer, EmptyState, ErrorState, Field, Input, Meta, MoneyInput, PageHeader, Pager, Panel, SearchInput, Select, StatTile, Table, TableSkeleton, Tabs, Td, Th, Tr, toast, useDebounced,
} from '../../../ui';
import { CancelDialog } from '../CancelDialog';
import { type OldBill, OldBills } from '../OldBills';
import { Attachments } from '../documents/Attachments';
import { statusLabel, statusTone } from '../stock/common';

export interface Supplier {
  id: string; name: string; phone?: string; email?: string; gstin?: string; stateCode?: string; paymentTermsDays?: number; balanceMinor?: number; notes?: string;
  address?: { line1?: string; city?: string; state?: string; postalCode?: string };
  custom?: Record<string, unknown>;
}
interface ReceiptRow { id: string; number: string; kind: 'receipt' | 'return'; date: string; supplierInvoiceNo?: string; totalMinor: number; paidMinor: number; balanceMinor: number; dueDate?: string; status: string }
type OpenBill = Pick<ReceiptRow, 'id' | 'number' | 'date' | 'dueDate' | 'balanceMinor'>;
interface SupplierDetail {
  supplier: Supplier;
  receipts: ReceiptRow[];
  oldBills?: OldBill[];
  payments: { id: string; number: string; date: string; amountMinor: number; method: string; reference?: string; allocations: { number: string; amountMinor: number }[]; oldBills?: { number: string; amountMinor: number }[]; voidedAt?: string | null; voidReason?: string | null }[];
  orders: { id: string; number: string; date: string; status: string; totalMinor: number }[];
  ledger: { id: string; date: string; number: string; memo?: string; debit?: number; credit?: number; balance: number }[];
}

export function SuppliersPage() {
  const can = useCan();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [pageNo, setPageNo] = useState(1);
  const [editing, setEditing] = useState<Supplier | 'new' | null>(null);
  const dq = useDebounced(q);
  const listFields = useListFields('supplier');
  const list = useQuery({ queryKey: ['suppliers', dq, pageNo], queryFn: () => tenantApi.get<{ items: Supplier[]; total: number; limit: number }>('/suppliers', { q: dq, page: pageNo }), placeholderData: (p) => p });
  const owed = (list.data?.items ?? []).reduce((a, s) => a + Math.max(0, s.balanceMinor ?? 0), 0);

  return (
    <>
      <PageHeader title="Suppliers" description="Who you buy from, what you owe them, and when it is due."
        actions={can('purchasing.supplier.create') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>New supplier</Button>} />
      <Panel flush>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <SearchInput value={q} onChange={(v) => (setQ(v), setPageNo(1))} placeholder="Name, phone or GSTIN" />
          {owed > 0 && <span className="ml-auto text-[12.5px] text-ink-3">Payable on this page: <b className="text-warning tabular">{money(owed)}</b></span>}
        </div>
        {list.isLoading ? <TableSkeleton cols={5} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data?.items.length ? (
          <EmptyState icon={<Handshake className="size-6" />} title={q ? `No supplier matches “${q}”` : 'No suppliers yet'} body="Add the distributors and vendors you buy from. Their GSTIN decides whether purchases carry IGST or CGST + SGST."
            action={can('purchasing.supplier.create') && <Button variant="primary" onClick={() => setEditing('new')}>Add supplier</Button>} />
        ) : (
          <Table>
            <thead><tr><Th>Supplier</Th><Th>Contact</Th><Th>GSTIN</Th><Th align="right">Terms</Th><Th align="right">You owe</Th><CustomListHeads defs={listFields} /></tr></thead>
            <tbody>
              {list.data.items.map((s, i) => (
                <motion.tr key={s.id} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 15) * 0.015 }} tabIndex={0}
                  onClick={() => navigate(`/app/suppliers/${s.id}`)} onKeyDown={(e) => e.key === 'Enter' && navigate(`/app/suppliers/${s.id}`)}
                  className="cursor-pointer hover:bg-brand-soft/40 focus-visible:bg-brand-soft focus-visible:outline-none">
                  <Td><p className="font-medium">{s.name}</p><p className="text-2xs text-ink-3">{[s.address?.city, s.address?.state].filter(Boolean).join(', ') || '—'}</p></Td>
                  <Td className="text-ink-2">{s.phone ?? s.email ?? '—'}</Td>
                  <Td className="font-mono whitespace-nowrap text-[12px] text-ink-2">{s.gstin ?? <span className="font-sans text-ink-3">Unregistered</span>}</Td>
                  <Td align="right" className="text-ink-2">{s.paymentTermsDays ? `${s.paymentTermsDays} days` : 'On receipt'}</Td>
                  <Td align="right" className={(s.balanceMinor ?? 0) > 0 ? 'font-semibold text-warning' : 'text-ink-3'}>{money(s.balanceMinor ?? 0)}</Td>
                  <CustomListCells defs={listFields} values={s.custom} />
                </motion.tr>
              ))}
            </tbody>
          </Table>
        )}
        {list.data && <Pager page={pageNo} total={list.data.total} limit={list.data.limit} onPage={setPageNo} />}
      </Panel>
      <SupplierDrawer supplier={editing} onClose={() => setEditing(null)} />
    </>
  );
}

export function SupplierDrawer({ supplier, onClose, onCreated }: { supplier: Supplier | 'new' | null; onClose: () => void; onCreated?: (s: Supplier) => void }) {
  const qc = useQueryClient();
  const [d, setD] = useState<Partial<Supplier>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const customDefs = useCustomFieldDefs('supplier');
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const key = supplier === 'new' ? 'new' : supplier?.id ?? null;
  if (key !== loadedFor) {
    setLoadedFor(key);
    setErrors({});
    setD(supplier && supplier !== 'new' ? { ...supplier } : { paymentTermsDays: 0 });
  }
  const set = (patch: Partial<Supplier>) => setD((x) => ({ ...x, ...patch }));
  const setAddr = (patch: Partial<NonNullable<Supplier['address']>>) => setD((x) => ({ ...x, address: { ...x.address, ...patch } }));
  const save = useMutation({
    mutationFn: () => {
      const body = { name: d.name, phone: d.phone || undefined, email: d.email ?? '', gstin: d.gstin ?? '', address: d.address, paymentTermsDays: d.paymentTermsDays ?? 0, notes: d.notes || undefined, custom: customPayload(customDefs.data, d.custom) };
      return supplier === 'new' ? tenantApi.post<Supplier>('/suppliers', body) : tenantApi.patch<Supplier>(`/suppliers/${(supplier as Supplier).id}`, body);
    },
    onSuccess: async (s) => {
      toast.success(supplier === 'new' ? `${s.name} added` : 'Supplier updated');
      void qc.invalidateQueries({ queryKey: ['suppliers'] });
      await qc.invalidateQueries({ queryKey: ['supplier', s.id] }); // before the form closes, so that it never opens with old details
      onCreated?.(s);
      onClose();
    },
    onError: (e) => (e instanceof ApiError && e.details?.fields ? setErrors(Object.fromEntries(Object.entries(e.details.fields).map(([k, v]) => [k.replace('address.', ''), v]))) : toast.error(e)),
  });
  return (
    <Drawer open={supplier !== null} onClose={onClose} width={520} title={supplier === 'new' ? 'New supplier' : `Edit ${d.name ?? ''}`} subtitle="State comes from the GSTIN when present."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Save supplier</Button></>}>
      <form className="grid grid-cols-2 gap-x-4 gap-y-3.5" onSubmit={(e) => (e.preventDefault(), save.mutate())}>
        <Field label="Business name" error={errors.name} className="col-span-2">{(f) => <Input {...f} data-autofocus value={d.name ?? ''} onChange={(e) => set({ name: e.target.value })} />}</Field>
        <Field label="Phone" optional error={errors.phone}>{(f) => <Input {...f} inputMode="tel" value={d.phone ?? ''} onChange={(e) => set({ phone: e.target.value })} />}</Field>
        <Field label="Email" optional error={errors.email}>{(f) => <Input {...f} type="email" value={d.email ?? ''} onChange={(e) => set({ email: e.target.value })} />}</Field>
        <Field label="GSTIN" optional error={errors.gstin} hint="15 characters, e.g. 33AABCU9603R1ZM">{(f) => <Input {...f} className="font-mono uppercase" maxLength={15} value={d.gstin ?? ''} onChange={(e) => set({ gstin: e.target.value.toUpperCase() })} />}</Field>
        <Field label="Payment terms (days)" error={errors.paymentTermsDays}>{(f) => <Input {...f} type="number" min={0} max={365} value={d.paymentTermsDays ?? 0} onChange={(e) => set({ paymentTermsDays: Number(e.target.value) || 0 })} />}</Field>
        <Field label="Address" optional className="col-span-2">{(f) => <Input {...f} value={d.address?.line1 ?? ''} onChange={(e) => setAddr({ line1: e.target.value })} />}</Field>
        <Field label="City" optional>{(f) => <Input {...f} value={d.address?.city ?? ''} onChange={(e) => setAddr({ city: e.target.value })} />}</Field>
        <Field label="State" optional hint="Used when there is no GSTIN">{(f) => (
          <Select {...f} value={d.address?.state ?? ''} onChange={(e) => setAddr({ state: e.target.value })}>
            <option value="">—</option>{INDIAN_STATES.map((s) => <option key={s.code} value={s.name}>{s.name}</option>)}
          </Select>
        )}</Field>
        <Field label="PIN code" optional>{(f) => <Input {...f} inputMode="numeric" maxLength={6} value={d.address?.postalCode ?? ''} onChange={(e) => setAddr({ postalCode: e.target.value })} />}</Field>
        <Field label="Notes" optional className="col-span-2">{(f) => <Input {...f} value={d.notes ?? ''} onChange={(e) => set({ notes: e.target.value })} placeholder="Delivery days, rep name, bank details…" />}</Field>
        <CustomFieldsEditor entity="supplier" value={d.custom} onChange={(custom) => set({ custom })} errors={errors} />
        <button type="submit" hidden />
      </form>
    </Drawer>
  );
}

export function SupplierDetailPage() {
  const { id } = useParams();
  const can = useCan();
  const isOwner = useIsOwner();
  const navigate = useNavigate();
  const [tab, setTab] = useState<'bills' | 'ledger' | 'payments' | 'orders'>('bills');
  const [editing, setEditing] = useState(false);
  const [paying, setPaying] = useState(false);
  const [cancelling, setCancelling] = useState<SupplierDetail['payments'][number] | null>(null);
  const detail = useQuery({ queryKey: ['supplier', id], queryFn: () => tenantApi.get<SupplierDetail>(`/suppliers/${id}`) });
  if (detail.isLoading) return <Panel><TableSkeleton rows={5} /></Panel>;
  if (detail.isError || !detail.data) return <ErrorState error={detail.error} onRetry={() => detail.refetch()} />;
  const { supplier: s, oldBills = [], receipts, payments, orders, ledger } = detail.data;
  const open: OpenBill[] = [...oldBills.filter((b) => b.kind === 'bill' && b.balanceMinor > 0).map((b) => ({ ...b, dueDate: b.dueDate ?? undefined, number: `Old bill ${b.number}` })), ...receipts.filter((r) => r.kind === 'receipt' && r.balanceMinor > 0 && r.status !== 'void')];
  const overdue = open.filter((r) => r.dueDate && new Date(r.dueDate) < new Date());
  const purchased = receipts.filter((r) => r.kind === 'receipt' && r.status !== 'void').reduce((a, r) => a + r.totalMinor, 0);

  return (
    <>
      <Link to="/app/suppliers" className="mb-2 inline-flex items-center gap-1 text-[13px] text-ink-3 hover:text-brand"><ArrowLeft className="size-3.5" /> Suppliers</Link>
      <PageHeader title={s.name} description={[s.gstin ? `GSTIN ${s.gstin}` : 'Unregistered supplier', s.phone, s.paymentTermsDays ? `${s.paymentTermsDays}-day terms` : 'pays on receipt'].filter(Boolean).join(' · ')}
        actions={<>
          {can('purchasing.supplier.edit') && <Button icon={<Pencil className="size-4" />} onClick={() => setEditing(true)}>Edit</Button>}
          {can('purchasing.order.create') && <Button icon={<ClipboardList className="size-4" />} onClick={() => navigate(`/app/purchase-orders/new?supplierId=${s.id}`)}>Purchase order</Button>}
          {can('purchasing.receipt.create') && <Button icon={<PackageCheck className="size-4" />} onClick={() => navigate(`/app/purchases/new?supplierId=${s.id}`)}>Receive goods</Button>}
          {can('purchasing.payment.create') && <Button variant="primary" icon={<Wallet className="size-4" />} disabled={(s.balanceMinor ?? 0) <= 0} onClick={() => setPaying(true)}>Pay supplier</Button>}
        </>} />
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatTile label="You owe" tone={(s.balanceMinor ?? 0) > 0 ? 'warning' : 'accent'} icon={<IndianRupee className="size-4" />} value={money(s.balanceMinor ?? 0)} sub={`${open.length} open bill${open.length === 1 ? '' : 's'}`} />
        <StatTile label="Overdue" tone={overdue.length ? 'danger' : 'neutral'} value={money(overdue.reduce((a, r) => a + r.balanceMinor, 0))} sub={overdue.length ? `${overdue.length} past due date` : 'nothing past due'} />
        <StatTile label="Purchased (recent 50 bills)" tone="brand" value={money(purchased)} sub={s.phone ? <a href={`tel:${s.phone}`} className="inline-flex items-center gap-1 hover:text-brand"><Phone className="size-3" />{s.phone}</a> : undefined} />
      </div>
      <OldBills rows={oldBills} />
      <Panel flush>
        <div className="border-b border-line px-4 py-3">
          <Tabs value={tab} onChange={setTab} items={[{ value: 'bills', label: 'Bills', count: receipts.length }, { value: 'ledger', label: 'Ledger' }, { value: 'payments', label: 'Payments', count: payments.length }, { value: 'orders', label: 'Orders', count: orders.length }]} />
        </div>
        {tab === 'bills' && (!receipts.length ? <EmptyState title="No bills yet" /> : (
          <Table>
            <thead><tr><Th>Number</Th><Th>Date</Th><Th>Their invoice</Th><Th>Due</Th><Th align="right">Total</Th><Th align="right">Balance</Th></tr></thead>
            <tbody>{receipts.map((r) => {
              const late = r.balanceMinor > 0 && r.dueDate && new Date(r.dueDate) < new Date();
              return (
                <Tr key={r.id} onClick={() => navigate(`/app/purchases/${r.id}`)}>
                  <Td className="font-mono whitespace-nowrap font-medium">{r.number} {r.kind === 'return' && <Badge tone="violet">Debit note</Badge>}</Td>
                  <Td className="text-ink-2">{date(r.date)}</Td><Td className="text-ink-2">{r.supplierInvoiceNo ?? '—'}</Td>
                  <Td>{r.dueDate ? <span className={late ? 'font-medium text-danger' : 'text-ink-2'}>{date(r.dueDate)}</span> : '—'}</Td>
                  <Td align="right">{r.kind === 'return' ? '−' : ''}{money(r.totalMinor)}</Td>
                  <Td align="right" className={r.balanceMinor > 0 ? 'font-semibold text-warning' : 'text-ink-3'}>{r.kind === 'return' ? '—' : r.balanceMinor > 0 ? money(r.balanceMinor) : 'Paid'}</Td>
                </Tr>
              );
            })}</tbody>
          </Table>
        ))}
        {tab === 'ledger' && (!ledger.length ? <EmptyState title="No ledger entries yet" body="Bills, debit notes and payments appear here from the general ledger (account 2000)." /> : (
          <Table className="text-[13px]">
            <thead><tr><Th>Date</Th><Th>Entry</Th><Th>Narration</Th><Th align="right">Debit</Th><Th align="right">Credit</Th><Th align="right">Balance</Th></tr></thead>
            <tbody>{ledger.map((l) => (
              <Tr key={`${l.id}-${l.number}-${l.balance}`}>
                <Td className="text-ink-2">{date(l.date)}</Td><Td className="font-mono whitespace-nowrap">{l.number}</Td><Td className="text-ink-2">{l.memo ?? ''}</Td>
                <Td align="right">{l.debit ? money(l.debit) : ''}</Td><Td align="right">{l.credit ? money(l.credit) : ''}</Td>
                <Td align="right" className="font-medium">{money(Math.abs(l.balance))} <span className="text-2xs text-ink-3">{l.balance >= 0 ? 'Cr' : 'Dr'}</span></Td>
              </Tr>
            ))}</tbody>
          </Table>
        ))}
        {tab === 'payments' && (!payments.length ? <EmptyState title="No payments yet" /> : (
          <Table>
            <thead><tr><Th>Number</Th><Th>Date</Th><Th>Method</Th><Th>Settled bills</Th><Th align="right">Amount</Th><Th /></tr></thead>
            <tbody>{payments.map((p) => (
              <Tr key={p.id}>
                <Td className="font-mono whitespace-nowrap font-medium">{p.number}{p.voidedAt && <span title={p.voidReason ?? undefined}><Badge tone="danger" className="ml-2 font-sans">Cancelled</Badge></span>}</Td><Td className="text-ink-2">{date(p.date)}</Td>
                <Td><Badge tone="info">{p.method.toUpperCase()}</Badge>{p.reference && <span className="ml-2 text-[12px] text-ink-3">{p.reference}</span>}</Td>
                <Td className="text-[12px] text-ink-2">{[...(p.oldBills ?? []).map((a) => ({ ...a, number: `Old bill ${a.number}` })), ...p.allocations].map((a) => `${a.number} (${money(a.amountMinor)})`).join(', ') || 'Advance'}</Td>
                <Td align="right" className="font-medium">{money(p.amountMinor)}</Td>
                <Td align="right">{!p.voidedAt && isOwner && <Button size="sm" variant="ghost" onClick={() => setCancelling(p)}>Cancel</Button>}</Td>
              </Tr>
            ))}</tbody>
          </Table>
        ))}
        {cancelling && (
          <CancelDialog path={`/suppliers/${s.id}/payments/${cancelling.id}/void`} title={`Cancel payment ${cancelling.number}?`} confirm="Cancel payment" done={`Payment ${cancelling.number} cancelled`}
            body={`${money(cancelling.amountMinor)} goes back to the account it was paid from, and the bills it settled become due again. The payment stays on record, marked cancelled.`}
            refresh={['supplier', 'suppliers', 'purchases', 'purchase', 'accounts', 'ledger', 'journals', 'financials']} onClose={() => setCancelling(null)} />
        )}
        {tab === 'orders' && (!orders.length ? <EmptyState title="No purchase orders" /> : (
          <Table>
            <thead><tr><Th>Number</Th><Th>Date</Th><Th>Status</Th><Th align="right">Total</Th></tr></thead>
            <tbody>{orders.map((o) => (
              <Tr key={o.id} onClick={() => navigate(`/app/purchase-orders/${o.id}`)}>
                <Td className="font-mono whitespace-nowrap font-medium">{o.number}</Td><Td className="text-ink-2">{date(o.date)}</Td>
                <Td><Badge tone={statusTone(o.status)}>{statusLabel(o.status)}</Badge></Td><Td align="right">{money(o.totalMinor)}</Td>
              </Tr>
            ))}</tbody>
          </Table>
        ))}
      </Panel>
      <CustomFieldsPanel entity="supplier" values={s.custom} className="mt-4 max-w-2xl" />
      {s.address?.line1 && <div className="mt-4 max-w-md"><Panel title="Address"><Meta items={[['Street', s.address.line1], ['City', s.address.city ?? '—'], ['State', s.address.state ?? '—'], ['PIN', s.address.postalCode ?? '—']]} /></Panel></div>}
      <div className="mt-4"><Attachments entityType="supplier" entityId={s.id} title="Supplier documents" /></div>
      <SupplierDrawer supplier={editing ? s : null} onClose={() => setEditing(false)} />
      <PayDialog open={paying} onClose={() => setPaying(false)} supplier={s} openBills={open} />
    </>
  );
}

function PayDialog({ open, onClose, supplier, openBills }: { open: boolean; onClose: () => void; supplier: Supplier; openBills: OpenBill[] }) {
  const qc = useQueryClient();
  const [amount, setAmount] = useState<number | null>(null);
  const [method, setMethod] = useState('bank');
  const [reference, setReference] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setAmount(supplier.balanceMinor ?? null);
      setReference('');
      setErrors({});
    }
  }
  // Preview of FIFO allocation (oldest bill first) — the server performs the real allocation.
  const sorted = [...openBills].sort((a, b) => +new Date(a.date) - +new Date(b.date));
  let left = amount ?? 0;
  const preview = sorted.map((b) => {
    const take = Math.min(left, b.balanceMinor);
    left -= take;
    return { ...b, take };
  }).filter((b) => b.take > 0);
  const branchId = useTenant((s) => s.branchId);
  const shift = useShiftAt(branchId);
  const [fromDrawer, setFromDrawer] = useState(true);
  const cash = useCashQuestion();
  const pay = useMutation({
    mutationFn: (answer: object | void) => postOnce<{ number: string; fromDrawer?: boolean }>(`/suppliers/${supplier.id}/payments`, { amountMinor: amount, method, reference: reference || undefined, branchId: branchId ?? undefined, fromDrawer: method === 'cash' && shift === 'open' ? fromDrawer : undefined, ...answer }),
    onSuccess: (p) => {
      toast.success(`${p.number} recorded${p.fromDrawer ? '. The cash left your drawer.' : ''}`);
      ['registers', 'register', 'supplier', 'suppliers', 'purchases'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      onClose();
    },
    onError: (e) => { if (cash.ask(e, (answer) => pay.mutate(answer))) return; if (e instanceof ApiError && e.details?.fields) setErrors(e.details.fields); else toast.error(e); },
  });
  return (
    <>
    {cash.dialog}
    <Dialog open={open} onClose={onClose} title={`Pay ${supplier.name}`} wide
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!amount} loading={pay.isPending} onClick={() => pay.mutate()}>Record payment of {money(amount ?? 0)}</Button></>}>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Amount" error={errors.amountMinor}>{(f) => <MoneyInput {...f} value={amount} onChange={setAmount} />}</Field>
        <Field label="Paid by">{(f) => (
          <Select {...f} value={method} onChange={(e) => setMethod(e.target.value)}>
            <option value="bank">Bank transfer / NEFT</option><option value="upi">UPI</option><option value="cash">Cash</option><option value="card">Card</option><option value="other">Other</option>
          </Select>
        )}</Field>
        <Field label="Reference" optional>{(f) => <Input {...f} value={reference} onChange={(e) => setReference(e.target.value)} placeholder="UTR / cheque no." />}</Field>
      </div>
      {method === 'cash' && <div className="mt-3"><DrawerChoice shift={shift} value={fromDrawer} onChange={setFromDrawer} /></div>}
      <p className="mt-4 mb-1.5 text-[12px] font-semibold tracking-[0.04em] text-ink-3 uppercase">Settles, oldest first</p>
      {!preview.length ? <p className="text-[13px] text-ink-3">No open bills — this will be recorded as an advance.</p> : (
        <ul className="divide-y divide-line rounded-control border border-line text-[13px]">
          {preview.map((b) => (
            <li key={b.id} className="flex items-center gap-3 px-3 py-1.5">
              <span className="font-mono">{b.number}</span><span className="text-ink-3">{date(b.date)}</span>
              <span className="ml-auto tabular">{money(b.take)}{b.take < b.balanceMinor && <span className="text-ink-3"> of {money(b.balanceMinor)}</span>}</span>
            </li>
          ))}
        </ul>
      )}
      {left > 0 && preview.length > 0 && <p className="mt-2 text-[12px] text-ink-3">{money(left)} more than the open bills — kept as an advance.</p>}
    </Dialog>
    </>
  );
}
