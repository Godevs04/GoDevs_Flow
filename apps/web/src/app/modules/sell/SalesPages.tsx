import { CustomFieldsPanel } from '../customize/CustomFields';
import { Attachments } from '../documents/Attachments';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { ArrowLeftRight, Ban, IndianRupee, Printer, Receipt, ReceiptText, RotateCcw, ScanBarcode, Truck } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { INDIAN_STATES } from '@godevsflow/shared/billing';
import { ApiError, postOnce, tenantApi } from '../../../lib/api';
import { dateTime, money } from '../../../lib/format';
import { useCan, useChargesGst, useTenant } from '../../../lib/session';
import {
  Badge, Button, Checkbox, Dialog, EmptyState, ErrorState, Field, Input, Meta, MoneyInput, PageHeader, Pager, Panel, SearchInput, Select, StatTile, Table, TableSkeleton,
  Td, Th, Tr, pct, qty, toast, useDebounced,
} from '../../../ui';
import { NoShiftNotice, useNoShift } from './CashShift';
import { ExchangeDialog } from './ExchangeDialog';
import { LineQty, lineRate } from '../packs';
import { ReasonField, ReturnLines, toReturn, useReturnRules, type Back, type ForReturn, type ReturnBill } from './ReturnLines';
import { METHOD_LABEL, monthStart, STATUS_LABEL, STATUS_TONE, today, type Invoice } from './shared';

type InvoiceRow = Pick<Invoice, 'id' | 'number' | 'kind' | 'date' | 'customer' | 'totalMinor' | 'balanceMinor' | 'status' | 'createdByName' | 'payments' | 'originalNumber'>;
interface SalesList { items: InvoiceRow[]; total: number; limit: number; sums: { id: 'invoice' | 'credit_note'; total: number; n: number; due: number }[] }

export function SalesPage() {
  const navigate = useNavigate();
  const can = useCan();
  const branchId = useTenant((s) => s.branchId);
  const [q, setQ] = useState('');
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(today());
  const [kind, setKind] = useState('');
  const [status, setStatus] = useState('');
  const [method, setMethod] = useState('');
  const [pageNo, setPageNo] = useState(1);
  const [finding, setFinding] = useState(false);
  const dq = useDebounced(q);
  const list = useQuery({
    queryKey: ['sales', { dq, from, to, kind, status, method, pageNo, branchId }],
    queryFn: () => tenantApi.get<SalesList>('/sales', { q: dq, from, to, kind, status, method, page: pageNo, limit: 50, branchId: branchId ?? undefined }),
    placeholderData: (p) => p,
  });
  const sums = useMemo(() => {
    const inv = list.data?.sums.find((s) => s.id === 'invoice');
    const cn = list.data?.sums.find((s) => s.id === 'credit_note');
    return { gross: inv?.total ?? 0, bills: inv?.n ?? 0, returns: cn?.total ?? 0, due: inv?.due ?? 0 };
  }, [list.data]);
  const reset = (fn: () => void) => { fn(); setPageNo(1); };

  return (
    <>
      <PageHeader title="Sales" description="Every bill and credit note from this branch — search, reprint, take returns or collect dues."
        actions={<>{can('pos.sale.refund') && <Button icon={<RotateCcw className="size-4" />} onClick={() => setFinding(true)}>Return by bill number</Button>}{can('pos.sale.create') && <Button variant="primary" icon={<ScanBarcode className="size-4" />} onClick={() => navigate('/app/pos')}>New bill</Button>}</>} />
      {finding && <BillForReturn onClose={() => setFinding(false)} />}
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Billed in period" tone="brand" icon={<Receipt className="size-4" />} value={list.data ? money(sums.gross) : '—'} sub={`${sums.bills.toLocaleString('en-IN')} bills`} />
        <StatTile label="Returns (credit notes)" tone="danger" icon={<RotateCcw className="size-4" />} value={list.data ? money(sums.returns) : '—'} />
        <StatTile label="Net sales" tone="accent" icon={<IndianRupee className="size-4" />} value={list.data ? money(sums.gross - sums.returns) : '—'} sub="Void bills excluded" />
        <StatTile label="Still to collect" tone="warning" icon={<ReceiptText className="size-4" />} value={list.data ? money(sums.due) : '—'} sub="Credit bills in period" />
      </div>
      <Panel flush>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <SearchInput value={q} onChange={(v) => reset(() => setQ(v))} placeholder="Bill no., customer or phone" />
          <label className="flex items-center gap-1.5 text-[12.5px] text-ink-3">From <Input type="date" className="w-36" value={from} max={to} onChange={(e) => reset(() => setFrom(e.target.value))} /></label>
          <label className="flex items-center gap-1.5 text-[12.5px] text-ink-3">to <Input type="date" className="w-36" value={to} min={from} onChange={(e) => reset(() => setTo(e.target.value))} /></label>
          <Select aria-label="Document" className="w-36" value={kind} onChange={(e) => reset(() => setKind(e.target.value))}>
            <option value="">Bills & returns</option><option value="invoice">Bills only</option><option value="credit_note">Credit notes</option>
          </Select>
          <Select aria-label="Status" className="w-36" value={status} onChange={(e) => reset(() => setStatus(e.target.value))}>
            <option value="">Any status</option>
            <option value="unpaid,partial">Due</option>
            {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
          <Select aria-label="Payment method" className="w-36" value={method} onChange={(e) => reset(() => setMethod(e.target.value))}>
            <option value="">Any payment</option>
            {['cash', 'upi', 'card', 'bank', 'credit_note', 'loyalty', 'other'].map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}
          </Select>
        </div>
        {list.isLoading ? <TableSkeleton cols={7} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data?.items.length ? (
          <EmptyState icon={<Receipt className="size-6" />} title={q ? `No bill matches “${q}”` : 'No bills in this period'} body="Widen the dates or clear filters. New bills appear here the moment they are saved."
            action={can('pos.sale.create') && <Button variant="primary" onClick={() => navigate('/app/pos')}>Start billing</Button>} />
        ) : (
          <Table>
            <thead><tr><Th>Bill</Th><Th>Date</Th><Th>Customer</Th><Th>Paid by</Th><Th>Status</Th><Th align="right">Total</Th><Th align="right">Due</Th></tr></thead>
            <tbody>
              {list.data.items.map((r, i) => (
                <motion.tr key={r.id} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 15) * 0.015 }}
                  tabIndex={0} onClick={() => navigate(`/app/sales/${r.id}`)} onKeyDown={(e) => e.key === 'Enter' && navigate(`/app/sales/${r.id}`)}
                  className="cursor-pointer transition-colors hover:bg-brand-soft/40 focus-visible:bg-brand-soft focus-visible:outline-none">
                  <Td>
                    <p className={r.status === 'void' ? 'font-mono font-medium text-ink-3 line-through' : 'font-mono font-medium'}>{r.number}</p>
                    {r.kind === 'credit_note' && <p className="text-2xs text-ink-3">Return against {r.originalNumber}</p>}
                  </Td>
                  <Td className="whitespace-nowrap text-ink-2">{dateTime(r.date)}</Td>
                  <Td>{r.customer?.name ?? <span className="text-ink-3">Walk-in</span>}{r.customer?.phone && <span className="block text-2xs text-ink-3">{r.customer.phone}</span>}</Td>
                  <Td className="text-ink-2">{[...new Set(r.payments?.map((p) => METHOD_LABEL[p.method] ?? p.method))].join(', ') || '—'}</Td>
                  <Td><Badge tone={r.kind === 'credit_note' && r.status !== 'void' ? 'violet' : STATUS_TONE[r.status]}>{r.kind === 'credit_note' && r.status === 'paid' ? 'Refunded' : STATUS_LABEL[r.status]}</Badge></Td>
                  <Td align="right" className={r.kind === 'credit_note' ? 'font-medium text-danger' : 'font-medium'}>{r.kind === 'credit_note' ? '−' : ''}{money(r.totalMinor)}</Td>
                  <Td align="right" className={r.balanceMinor > 0 && r.kind === 'invoice' ? 'font-semibold text-warning' : 'text-ink-3'}>{r.kind === 'invoice' && r.balanceMinor > 0 ? money(r.balanceMinor) : '—'}</Td>
                </motion.tr>
              ))}
            </tbody>
          </Table>
        )}
        {list.data && <Pager page={pageNo} total={list.data.total} limit={list.data.limit} onPage={setPageNo} />}
      </Panel>
    </>
  );
}

// ---------------------------------------------------------------- detail

export function SaleDetailPage() {
  const { id } = useParams();
  const can = useCan();
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<'return' | 'exchange' | 'void' | 'pay' | null>(null);
  const chargesGst = useChargesGst();
  const detail = useQuery({ queryKey: ['sale', id], queryFn: () => tenantApi.get<{ invoice: Invoice; returns: { id: string; number: string; date: string; totalMinor: number; status: string }[] }>(`/sales/${id}`) });
  if (detail.isLoading) return <Panel><TableSkeleton rows={6} /></Panel>;
  if (detail.isError) return <><PageHeader title="Bill" /><Panel><ErrorState error={detail.error} onRetry={() => detail.refetch()} /></Panel></>;
  const { invoice: inv, returns } = detail.data!;
  const isCn = inv.kind === 'credit_note';
  const returnable = !isCn && inv.status !== 'void' && inv.lines.some((l) => !l.nonReturnable && l.qtyMilli > (l.returnedQtyMilli ?? 0));
  // A shop without a GSTIN shows no GST, except on a bill that did carry it.
  const gst = chargesGst || inv.taxMinor > 0;
  const tax = !gst ? [] : inv.interState ? [['IGST', inv.igstMinor]] : [['CGST', inv.cgstMinor], ['SGST', inv.sgstMinor]];
  return (
    <>
      <PageHeader
        title={`${isCn ? 'Credit note' : 'Bill'} ${inv.number}`}
        description={`${dateTime(inv.date)} · billed by ${inv.createdByName ?? '—'}${inv.source?.number ? ` · from ${inv.source.kind?.replace('_', ' ')} ${inv.source.number}` : ''}`}
        meta={<><Badge tone={STATUS_TONE[inv.status]}>{STATUS_LABEL[inv.status]}</Badge>{inv.interState && <Badge tone="info">Inter-state (IGST)</Badge>}{isCn && inv.originalInvoiceId && <Link to={`/app/sales/${inv.originalInvoiceId}`} className="text-[12.5px] text-brand hover:underline">Against {inv.originalNumber}</Link>}</>}
        actions={<>
          <Button icon={<Printer className="size-4" />} onClick={() => navigate(`/app/print/sale/${inv.id}`)}>Print</Button>
          {!isCn && inv.balanceMinor > 0 && inv.customerId && inv.status !== 'void' && can('crm.receipt.create') && <Button icon={<IndianRupee className="size-4" />} onClick={() => setDialog('pay')}>Receive payment</Button>}
          {returnable && can('pos.sale.refund') && can('pos.sale.create') && <Button icon={<ArrowLeftRight className="size-4" />} onClick={() => setDialog('exchange')}>Exchange</Button>}
          {returnable && can('pos.sale.refund') && <Button icon={<RotateCcw className="size-4" />} onClick={() => setDialog('return')}>Return items</Button>}
          {inv.status !== 'void' && !returns.length && can('pos.sale.void') && <Button variant="danger" icon={<Ban className="size-4" />} onClick={() => setDialog('void')}>Void</Button>}
        </>}
      />
      {!!inv.customWarnings?.length && (
        <div role="status" className="glass mb-4 rounded-panel border-l-4 border-l-warning px-4 py-3 text-[13px]">
          <b>Bill details missing.</b> This bill was raised automatically{inv.source?.kind ? ` from ${inv.source.kind.replace('_', ' ')}` : ''} without required details: {inv.customWarnings.join('; ')}. The bill is valid; fill them in your records if needed.
        </div>
      )}
      {inv.status === 'void' && <div role="status" className="glass mb-4 rounded-panel border-l-4 border-l-danger px-4 py-3 text-[13px]"><b>Voided</b> {dateTime(inv.voidedAt)} — {inv.voidReason}. Stock and accounts were reversed; the number stays in the series.</div>}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-4">
          <Panel flush title={`${inv.lines.length} item${inv.lines.length === 1 ? '' : 's'}`}>
            <Table>
              <thead><tr><Th>Item</Th><Th align="right">Qty</Th><Th align="right">Rate</Th><Th align="right">Disc.</Th>{gst && <><Th align="right">GST</Th><Th align="right">Taxable</Th></>}<Th align="right">Amount</Th></tr></thead>
              <tbody>
                {inv.lines.map((l, i) => (
                  <Tr key={i}>
                    <Td>
                      <p className="font-medium">{l.name}</p>
                      <p className="text-2xs text-ink-3">{[l.sku, l.hsn && `HSN ${l.hsn}`, ...(l.batches ?? []).map((b) => `Batch ${b.batchNo}`), ...(l.serialNos ?? [])].filter(Boolean).join(' · ')}</p>
                      {!!l.returnedQtyMilli && <Badge tone="violet" className="mt-1">{qty(l.returnedQtyMilli, l.unit)} returned</Badge>}
                      {l.nonReturnable && <Badge tone="neutral" className="mt-1 ml-1">Non-returnable</Badge>}
                    </Td>
                    <Td align="right"><LineQty l={l} /></Td>
                    <Td align="right">{lineRate(l)}</Td>
                    <Td align="right" className="text-ink-2">{l.discountMinor ? money(l.discountMinor) : '—'}{!!l.offerDiscountMinor && <span className="block text-2xs text-positive">offer {money(l.offerDiscountMinor)}</span>}</Td>
                    {gst && <><Td align="right" className="text-ink-2">{pct(l.taxRate)}</Td><Td align="right" className="text-ink-2">{money(l.taxableMinor)}</Td></>}
                    <Td align="right" className="font-medium">{money(l.totalMinor)}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </Panel>
          {gst && !!inv.taxSummary?.length && (
            <Panel flush title="GST summary">
              <Table>
                <thead><tr><Th>Rate</Th><Th align="right">Taxable</Th>{inv.interState ? <Th align="right">IGST</Th> : <><Th align="right">CGST</Th><Th align="right">SGST</Th></>}{!!inv.cessMinor && <Th align="right">Cess</Th>}</tr></thead>
                <tbody>{inv.taxSummary.map((r) => (
                  <Tr key={r.taxRate}><Td>{pct(r.taxRate)}</Td><Td align="right">{money(r.taxableMinor)}</Td>
                    {inv.interState ? <Td align="right">{money(r.igstMinor)}</Td> : <><Td align="right">{money(r.cgstMinor)}</Td><Td align="right">{money(r.sgstMinor)}</Td></>}
                    {!!inv.cessMinor && <Td align="right">{money(r.cessMinor)}</Td>}</Tr>
                ))}</tbody>
              </Table>
            </Panel>
          )}
          {!!returns.length && (
            <Panel flush title="Returns against this bill">
              <Table><tbody>{returns.map((r) => <Tr key={r.id} onClick={() => navigate(`/app/sales/${r.id}`)}><Td className="font-mono whitespace-nowrap">{r.number}</Td><Td className="text-ink-2">{dateTime(r.date)}</Td><Td align="right" className="font-medium text-danger">−{money(r.totalMinor)}</Td></Tr>)}</tbody></Table>
            </Panel>
          )}
        </div>
        <div className="space-y-4">
          <Panel title="Totals">
            <dl className="space-y-1.5 text-[13px] tabular">
              {([['Subtotal', inv.subtotalMinor], ...(inv.discountMinor ? [['Discount', -inv.discountMinor]] : []), ...(gst ? [['Taxable value', inv.taxableMinor]] : []), ...tax, ...(inv.cessMinor ? [['Cess', inv.cessMinor]] : []), ...(inv.roundOffMinor ? [['Round off', inv.roundOffMinor]] : [])] as [string, number][]).map(([k, v]) => (
                <div key={k} className="flex justify-between"><dt className="text-ink-3">{k}</dt><dd>{money(v)}</dd></div>
              ))}
              <div className="mt-2 flex items-baseline justify-between border-t border-line pt-2"><dt className="font-semibold">{isCn ? 'Credit total' : 'Grand total'}</dt><dd className="text-[20px] font-semibold tracking-tight">{money(inv.totalMinor)}</dd></div>
            </dl>
          </Panel>
          {!!inv.offers?.length && (
            <Panel title="Offers given">
              <ul className="space-y-1.5 text-[13px]">{inv.offers.map((o, i) => <li key={i} className="flex justify-between gap-3"><span>{o.name}{o.times > 1 ? ` × ${o.times}` : ''}</span><span className="font-medium text-positive tabular">{money(o.savingMinor)}</span></li>)}</ul>
            </Panel>
          )}
          <Panel title={isCn ? 'Refund' : 'Payments'}>
            {!inv.payments.length ? <p className="text-[13px] text-ink-3">{isCn ? 'Kept as store credit / adjusted against dues.' : 'Nothing collected at billing.'}</p> : (
              <ul className="space-y-1.5 text-[13px]">
                {inv.payments.map((p, i) => <li key={i} className="flex justify-between"><span>{METHOD_LABEL[p.method] ?? p.method}{p.reference && <span className="text-ink-3"> · {p.reference}</span>}</span><span className="font-medium tabular">{money(p.amountMinor)}</span></li>)}
                {!!inv.changeMinor && <li className="flex justify-between text-ink-3"><span>Change returned</span><span className="tabular">{money(inv.changeMinor)}</span></li>}
              </ul>
            )}
            {inv.balanceMinor > 0 && <p className={`mt-3 rounded-control px-3 py-2 text-[13px] font-medium ${isCn ? 'bg-[#f0ebff] text-violet' : 'bg-warning-soft text-warning'}`}>{isCn ? `Store credit available: ${money(inv.balanceMinor)}` : `Balance due: ${money(inv.balanceMinor)}`}</p>}
          </Panel>
          <Panel title="Customer">
            {inv.customer?.name ? (
              <Meta items={[
                ['Name', inv.customerId ? <Link key="n" to={`/app/customers/${inv.customerId}`} className="text-brand hover:underline">{inv.customer.name}</Link> : inv.customer.name],
                ['Phone', inv.customer.phone ?? '—'], ['GSTIN', inv.customer.gstin ?? '—'], ['Place of supply', inv.placeOfSupply ? `${INDIAN_STATES.find((x) => x.code === inv.placeOfSupply)?.name ?? ''} (${inv.placeOfSupply})` : '—'],
                ...(inv.prescription?.rxNo ? [['Prescription', `${inv.prescription.rxNo} · Dr ${inv.prescription.doctorName ?? ''}`] as [string, React.ReactNode]] : []),
                ...(inv.loyaltyEarned ? [['Loyalty earned', `${inv.loyaltyEarned} pts`] as [string, React.ReactNode]] : []),
              ]} />
            ) : <p className="text-[13px] text-ink-3">Walk-in sale.</p>}
            {inv.template?.version && <p className="mt-3 text-2xs text-ink-3">Printed with layout version {inv.template.version}; reprints use the same version.</p>}
          </Panel>
          <CustomFieldsPanel entity="sales_invoice" values={inv.custom} title="Bill details" />
          <Attachments entityType="invoice" entityId={inv.id} title="Files (delivery proof, signed copies)" />
        </div>
      </div>
      {dialog === 'exchange' && <ExchangeDialog inv={inv} onClose={() => setDialog(null)} />}
      {dialog === 'return' && <ReturnDialog inv={inv} onClose={() => setDialog(null)} />}
      {dialog === 'void' && <VoidDialog inv={inv} onReturn={() => setDialog('return')} onClose={() => setDialog(null)} />}
      {dialog === 'pay' && inv.customerId && <ReceivePaymentDialog customerId={inv.customerId} customerName={inv.customer?.name ?? ''} suggestedMinor={inv.balanceMinor} onClose={() => setDialog(null)} />}
    </>
  );
}

/** Goods are handed in with a bill that this branch may not have sold. Only that one bill is shown, found by its full number. */
function BillForReturn({ onClose }: { onClose: () => void }) {
  const branchId = useTenant((s) => s.branchId);
  const [number, setNumber] = useState('');
  const [step, setStep] = useState<'return' | 'exchange' | null>(null);
  const find = useMutation({ mutationFn: () => tenantApi.get<ForReturn>('/sales/for-return', { number: number.trim(), branchId: branchId ?? undefined }) });
  const inv = find.data;
  const at = inv && branchId && inv.branchId !== branchId ? branchId : undefined;
  if (inv && step === 'return') return <ReturnDialog inv={inv} atBranchId={at} onClose={onClose} />;
  if (inv && step === 'exchange') return <ExchangeDialog inv={inv} atBranchId={at} onClose={onClose} />;
  const open = inv && inv.status !== 'void' && inv.lines.some((l) => l.qtyMilli > (l.returnedQtyMilli ?? 0));
  return (
    <Dialog open onClose={onClose} title="Return or exchange"
      footer={<><Button onClick={onClose}>Cancel</Button>{open ? <><Button onClick={() => setStep('return')}>Return</Button><Button variant="primary" onClick={() => setStep('exchange')}>Exchange</Button></> : <Button variant="primary" disabled={!number.trim()} loading={find.isPending} onClick={() => find.mutate()}>Find the bill</Button>}</>}>
      <form onSubmit={(e) => (e.preventDefault(), number.trim() && find.mutate())}>
        <Field label="Bill number" hint="Scan it or type it as printed on the bill" error={find.isError ? (find.error as Error).message : undefined}>{(f) => <Input {...f} data-autofocus className="font-mono" value={number} onChange={(e) => (setNumber(e.target.value), find.reset())} />}</Field>
      </form>
      {inv && (
        <div className="mt-3 rounded-control bg-sunken px-3 py-2 text-[13px]" role="status">
          <p className="font-medium">{inv.number}, {dateTime(inv.date)}, {money(inv.totalMinor)}{inv.customer?.name ? `, ${inv.customer.name}` : ''}</p>
          <p className="text-ink-2">{inv.lines.map((l) => l.name).join(', ')}</p>
          {at && <p className="mt-1 text-warning">Sold at another branch. The goods come into the stock of this branch.</p>}
          {!open && <p className="mt-1 text-danger">Nothing on this bill can come back any more.</p>}
        </div>
      )}
    </Dialog>
  );
}

function ReturnDialog({ inv, atBranchId, onClose }: { inv: ReturnBill; atBranchId?: string; onClose: () => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [qtys, setQtys] = useState<Back>({});
  const rules = useReturnRules();
  const methods = ['cash', 'upi', 'card', 'bank', ...(inv.customerId ? ['store_credit'] : []), ...(inv.customerId && inv.balanceMinor > 0 ? ['adjust_balance'] : [])].filter(rules.allows);
  const [picked, setMethod] = useState(inv.customerId ? 'store_credit' : 'cash');
  const method = methods.includes(picked) ? picked : methods[0] ?? 'cash';
  const [reason, setReason] = useState('');
  const [restock, setRestock] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const noShift = useNoShift(atBranchId ?? inv.branchId) && method === 'cash' && (inv.payments?.some((p) => p.amountMinor > 0) ?? true);
  const [idemKey] = useState(() => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`));
  const lines = toReturn(qtys);
  const save = useMutation({
    mutationFn: () => tenantApi.post<Invoice>(`/sales/${inv.id}/return`, { lines, atBranchId, refundMethod: method, reason, restock }, { 'idempotency-key': idemKey }),
    onSuccess: (cn) => {
      toast.success(`Credit note ${cn.number} for ${money(cn.totalMinor)} issued`);
      void qc.invalidateQueries({ queryKey: ['sales'] });
      void qc.invalidateQueries({ queryKey: ['sale'] });
      void qc.invalidateQueries({ queryKey: ['products'] });
      void qc.invalidateQueries({ queryKey: ['registers'] });
      void qc.invalidateQueries({ queryKey: ['register'] });
      void navigate(`/app/sales/${cn.id}`);
    },
    onError: (e) => (e instanceof ApiError && e.details?.fields ? setErrors(e.details.fields) : toast.error(e)),
  });
  return (
    <Dialog open onClose={onClose} title={`Return from ${inv.number}`} wide
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!lines.length || reason.trim().length < 3 || (rules.inspect && !lines.every((l) => 'condition' in l))} loading={save.isPending} onClick={() => save.mutate()}>Issue credit note</Button></>}>
      <p className="mb-3 text-[13px]">Enter how much of each item is coming back. The server works out the refund from the original prices and tax.</p>
      {inv.customerId && inv.balanceMinor > 0 && <p className="mb-3 rounded-control bg-warning-soft px-3 py-2 text-[13px] text-warning">{money(inv.balanceMinor)} is still owed on this bill. The return reduces that first; only the rest is refunded.</p>}
      <ReturnLines inv={inv} back={qtys} onChange={setQtys} each={rules.each} inspect={rules.inspect} />
      {errors.lines && <p className="mt-1 text-[12px] text-danger">{errors.lines}</p>}
      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Refund as" error={errors.refundMethod}>{(f) => (
          <Select {...f} value={method} onChange={(e) => setMethod(e.target.value)}>
            {methods.map((m) => <option key={m} value={m}>{m === 'store_credit' ? 'Store credit (credit note balance)' : m === 'adjust_balance' ? "Reduce this bill's dues" : METHOD_LABEL[m]}</option>)}
          </Select>
        )}</Field>
        <ReasonField value={reason} onChange={setReason} reasons={rules.reasons} error={errors.reason} />
        {noShift && <div className="sm:col-span-2"><NoShiftNotice>You have no cash shift open at this branch, so cash cannot be given back. Refund another way, or</NoShiftNotice></div>}
        {!rules.each && <Checkbox className="sm:col-span-2" checked={restock} onChange={(e) => setRestock(e.target.checked)} label="Put the items back into stock" description="Turn off for damaged or expired goods — they are written off instead." />}
      </div>
    </Dialog>
  );
}

interface Load { id: string; number: string; status?: string; ewayBillNo?: string | null }
/** The bill's challans that have left the shop, when the server refused for that reason. */
const loadsGone = (e: unknown) => (e instanceof ApiError && Array.isArray(e.details?.challans) ? (e.details.challans as Load[]) : null);

function VoidDialog({ inv, onReturn, onClose }: { inv: Invoice; onReturn: () => void; onClose: () => void }) {
  const qc = useQueryClient();
  const can = useCan();
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<string>();
  const noShift = useNoShift(inv.branchId) && inv.payments.some((p) => p.method === 'cash' && p.amountMinor > 0);
  const save = useMutation({
    mutationFn: () => tenantApi.post<{ cancelledChallans?: Load[] }>(`/sales/${inv.id}/void`, { reason }),
    onSuccess: ({ cancelledChallans: loads = [] }) => {
      toast.success(`${inv.number} voided${loads.length ? `, and challan ${loads.map((c) => c.number).join(', ')} with it` : ''}`);
      for (const k of [['sale', inv.id], ['sales'], ['registers'], ['register'], ['dispatch']]) void qc.invalidateQueries({ queryKey: k });
      // An e-way bill is with the government; only the shop can cancel it there. That stays on the screen until it is read.
      if (!loads.some((c) => c.ewayBillNo)) onClose();
    },
    onError: (e) => (e instanceof ApiError && e.details?.fields?.reason ? setErr(e.details.fields.reason) : loadsGone(e) ? undefined : toast.error(e)),
  });
  const eway = (save.data?.cancelledChallans ?? []).flatMap((c) => (c.ewayBillNo ? [c.ewayBillNo] : []));
  if (eway.length) {
    return (
      <Dialog open onClose={onClose} title="One step is left for you" footer={<Button variant="primary" onClick={onClose}>Done</Button>}>
        <p className="text-[13px]">{inv.number} and its challan are cancelled here. Cancel e-way bill {eway.join(', ')} on the government portal too; the app cannot do that for you.</p>
      </Dialog>
    );
  }
  const gone = loadsGone(save.error);
  if (gone) {
    const road = gone.find((c) => c.status === 'dispatched');
    return (
      <Dialog open onClose={onClose} wide title={`${inv.number} cannot be voided`}
        footer={<div className="flex flex-wrap justify-end gap-2">
          <Button onClick={onClose}>Keep bill</Button>
          {road && can('wholesale.dispatch.view') && <Link to={`/app/dispatch?challan=${road.id}`}><Button icon={<Truck className="size-4" />}>Open {road.number}</Button></Link>}
          {can('pos.sale.refund') && <Button variant="primary" onClick={onReturn}>Make a return</Button>}
        </div>}>
        <p role="alert" className="text-[13px]">{save.error!.message}</p>
      </Dialog>
    );
  }
  return (
    <Dialog open onClose={onClose} title={`Void ${inv.number}?`} tone="danger"
      footer={<><Button onClick={onClose}>Keep bill</Button><Button variant="danger" disabled={reason.trim().length < 3} loading={save.isPending} onClick={() => save.mutate()}>Void bill</Button></>}>
      <p className="text-[13px]">Stock comes back and the accounting entries are reversed. The bill stays on record, marked void — numbers are never reused. A delivery challan that has not left yet is cancelled with it.</p>
      <Field label="Reason" error={err} className="mt-3">{(f) => <Input {...f} data-autofocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Billed twice, customer cancelled…" />}</Field>
      {noShift && <NoShiftNotice>This bill was paid in cash and you have no cash shift open at this branch.</NoShiftNotice>}
    </Dialog>
  );
}

export function ReceivePaymentDialog({ customerId, customerName, suggestedMinor, oldBill, onClose }: { customerId: string; customerName: string; suggestedMinor?: number; /** This bill from before the start is settled first. */ oldBill?: { id: string; number: string }; onClose: () => void }) {
  const qc = useQueryClient();
  const branchId = useTenant((s) => s.branchId);
  const [amount, setAmount] = useState<number | null>(suggestedMinor ?? null);
  const [method, setMethod] = useState('cash');
  const [reference, setReference] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: () => postOnce<{ number: string; allocations?: { number: string }[]; oldBills?: { number: string }[] }>(`/customers/${customerId}/receipts`, { ...(oldBill ? { openingBillId: oldBill.id } : {}), amountMinor: amount ?? 0, method, reference: reference || undefined, branchId: branchId ?? undefined }),
    onSuccess: (r) => {
      const settled = [...(r.oldBills ?? []), ...(r.allocations ?? [])].map((a) => a.number);
      toast.success(`Receipt ${r.number} saved${settled.length ? `. Settled ${settled.join(', ')}` : ''}`);
      for (const k of ['sale', 'sales', 'customer', 'customers', 'customer-statement', 'registers', 'register', 'money-summary']) void qc.invalidateQueries({ queryKey: [k] });
      onClose();
    },
    onError: (e) => (e instanceof ApiError && e.details?.fields ? setErrors(e.details.fields) : toast.error(e)),
  });
  return (
    <Dialog open onClose={onClose} title={`Receive payment from ${customerName}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!amount} loading={save.isPending} onClick={() => save.mutate()}>Save receipt</Button></>}>
      <p className="mb-3 text-[13px]">{oldBill ? <>The amount settles the old bill {oldBill.number} first, then the oldest unpaid bills.</> : "The amount settles this customer's oldest unpaid bills first."}{method === 'cash' && ' Cash goes into your open shift\'s drawer.'}</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Amount" error={errors.amountMinor}>{(f) => <MoneyInput {...f} autoFocus value={amount} onChange={setAmount} />}</Field>
        <Field label="Method" error={errors.method}>{(f) => <Select {...f} value={method} onChange={(e) => setMethod(e.target.value)}>{['cash', 'upi', 'card', 'bank', 'other'].map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}</Select>}</Field>
        <Field label="Reference" optional className="sm:col-span-2" error={errors.reference}>{(f) => <Input {...f} value={reference} onChange={(e) => setReference(e.target.value)} placeholder="UTR, cheque or card slip no." />}</Field>
      </div>
    </Dialog>
  );
}
