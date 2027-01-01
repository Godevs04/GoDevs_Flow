import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { ArrowLeft, Ban, PackageCheck, Tag, Undo2, UserPlus, Wallet } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { ApiError, postOnce, tenantApi } from '../../../lib/api';
import { date, money } from '../../../lib/format';
import { useCan, useGstCredit, useGstScheme, useIsOwner, useTenant, useWhyNoCredit } from '../../../lib/session';
import { followsPrice, inPacks } from '@godevsflow/shared/billing';
import {
  Badge, Button, Checkbox, Dialog, EmptyState, ErrorState, Field, Input, Meta, MoneyInput, PageHeader, Pager, Panel, PartyPicker, QtyInput, SearchInput, Select, Table, TableSkeleton, Tabs, Td, Th, Tr,
  pct, qty, toast, useDebounced, type PartyLite,
} from '../../../ui';
import { CancelDialog } from '../CancelDialog';
import { Attachments } from '../documents/Attachments';
import { WarehouseSelect, isoDay, useWarehouses } from '../stock/common';
import { DrawerChoice, useCashQuestion } from '../cash';
import { useShiftAt } from '../sell/CashShift';
import { LineQty, lineRate, type PackedLine } from '../packs';
import { chargesNoGst, EstimateBox, PurchaseLines, arrivalOf, isReady, lineBody, newPLine, serialsOf, useBuyList, type PLine } from './lines';
import type { PurchaseOrder } from './PurchaseOrdersPage';
import { BillPhotos } from './BillPhotos';
import { useSameDelivery, type SeparateFrom } from './SameDelivery';
import { SupplierDrawer } from './SuppliersPage';
import { PurchaseGst } from '../money/GstCreditPage';

interface ReceiptLine extends PackedLine {
  productId: string; name: string; sku: string; unit?: string; hsn?: string; qtyMilli: number; freeQtyMilli?: number; unitPriceMinor: number; discountRate?: number; taxRate: number;
  taxableMinor: number; cgstMinor: number; sgstMinor: number; igstMinor: number; totalMinor: number; batchNo?: string; expiryDate?: string; mrpMinor?: number; serialNos?: string[]; returnedQtyMilli?: number;
}
interface Receipt {
  id: string; number: string; kind: 'receipt' | 'return'; date: string; supplierId: string; supplier: { name: string; gstin?: string; phone?: string }; supplierInvoiceNo?: string; supplierInvoiceDate?: string;
  purchaseOrderId?: string; originalReceiptId?: string; warehouseId: string; interState?: boolean; lines: ReceiptLine[]; taxSummary?: { taxRate: number; taxableMinor: number; cgstMinor: number; sgstMinor: number; igstMinor: number }[];
  taxableMinor: number; cgstMinor: number; sgstMinor: number; igstMinor: number; cessMinor: number; taxMinor: number; /** Where the GST went: input credit, or the cost. */ taxUse?: 'credit' | 'cost'; roundOffMinor: number; totalMinor: number; paidMinor: number; balanceMinor: number; dueDate?: string; status: string; note?: string; voidReason?: string | null;
}

export function PurchasesPage() {
  const can = useCan();
  const navigate = useNavigate();
  const [tab, setTab] = useState<'receipt' | 'due' | 'return' | 'all'>('receipt');
  const [q, setQ] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [pageNo, setPageNo] = useState(1);
  const dq = useDebounced(q);
  const list = useQuery({
    queryKey: ['purchases', tab, dq, from, to, pageNo],
    queryFn: () => tenantApi.get<{ items: Receipt[]; total: number; limit: number }>('/purchases', {
      kind: tab === 'return' ? 'return' : tab === 'all' ? undefined : 'receipt', due: tab === 'due' ? 'true' : undefined, q: dq, from, to, page: pageNo,
    }),
    placeholderData: (p) => p,
  });
  const pageTotal = (list.data?.items ?? []).reduce((a, r) => a + (r.kind === 'return' ? -r.totalMinor : r.totalMinor), 0);
  return (
    <>
      <PageHeader title="Goods receipts" description="Each receipt adds stock, records the supplier's bill and posts it to your books — in one step."
        actions={can('purchasing.receipt.create') && <Button variant="primary" icon={<PackageCheck className="size-4" />} onClick={() => navigate('/app/purchases/new')}>Receive goods</Button>} />
      <Panel flush>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <Tabs value={tab} onChange={(v) => (setTab(v), setPageNo(1))} items={[{ value: 'receipt', label: 'Bills' }, { value: 'due', label: 'Unpaid' }, { value: 'return', label: 'Debit notes' }, { value: 'all', label: 'All' }]} />
          <SearchInput value={q} onChange={(v) => (setQ(v), setPageNo(1))} placeholder="GRN, supplier or their invoice no." />
          <Input type="date" aria-label="From date" className="w-38" value={from} onChange={(e) => (setFrom(e.target.value), setPageNo(1))} />
          <Input type="date" aria-label="To date" className="w-38" value={to} onChange={(e) => (setTo(e.target.value), setPageNo(1))} />
          {!!list.data?.items.length && <span className="ml-auto text-[12.5px] text-ink-3">This page: <b className="text-ink tabular">{money(pageTotal)}</b></span>}
        </div>
        {list.isLoading ? <TableSkeleton cols={7} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data?.items.length ? (
          <EmptyState icon={<PackageCheck className="size-6" />} title={tab === 'due' ? 'All bills are paid' : 'No receipts in this view'} body={tab === 'receipt' ? 'When a delivery arrives, enter the supplier bill here — stock, payables and GST update together.' : undefined}
            action={tab === 'receipt' && can('purchasing.receipt.create') && <Button variant="primary" onClick={() => navigate('/app/purchases/new')}>Receive first delivery</Button>} />
        ) : (
          <Table>
            <thead><tr><Th>Number</Th><Th>Date</Th><Th>Supplier</Th><Th>Their invoice</Th><Th align="right">Total</Th><Th align="right">Balance</Th><Th>Due</Th></tr></thead>
            <tbody>
              {list.data.items.map((r, i) => {
                const late = r.balanceMinor > 0 && r.dueDate && new Date(r.dueDate) < new Date();
                return (
                  <motion.tr key={r.id} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 15) * 0.015 }} tabIndex={0}
                    onClick={() => navigate(`/app/purchases/${r.id}`)} onKeyDown={(e) => e.key === 'Enter' && navigate(`/app/purchases/${r.id}`)}
                    className="cursor-pointer hover:bg-brand-soft/40 focus-visible:bg-brand-soft focus-visible:outline-none">
                    <Td className="font-mono whitespace-nowrap font-medium">{r.number}{r.kind === 'return' && <Badge tone="violet" className="ml-2 font-sans">Debit note</Badge>}{r.status === 'void' && <Badge tone="danger" className="ml-2 font-sans">Void</Badge>}</Td>
                    <Td className="text-ink-2">{date(r.date)}</Td>
                    <Td>{r.supplier?.name}</Td>
                    <Td className="text-ink-2">{r.supplierInvoiceNo ?? '—'}</Td>
                    <Td align="right" className="font-medium">{r.kind === 'return' ? '−' : ''}{money(r.totalMinor)}</Td>
                    <Td align="right" className={r.balanceMinor > 0 ? 'font-semibold text-warning' : 'text-ink-3'}>{r.kind === 'return' ? '—' : r.balanceMinor > 0 ? money(r.balanceMinor) : 'Paid'}</Td>
                    <Td>{r.kind === 'receipt' && r.balanceMinor > 0 && r.dueDate ? <span className={late ? 'font-medium text-danger' : 'text-ink-2'}>{date(r.dueDate)}</span> : <span className="text-ink-3">—</span>}</Td>
                  </motion.tr>
                );
              })}
            </tbody>
          </Table>
        )}
        {list.data && <Pager page={pageNo} total={list.data.total} limit={list.data.limit} onPage={setPageNo} />}
      </Panel>
    </>
  );
}

// ---------------------------------------------------------------- new receipt

export function NewPurchasePage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const can = useCan();
  const branchId = useTenant((s) => s.branchId);
  const ordersOnly = useTenant((s) => Boolean(s.session?.requirePurchaseOrder));
  const whs = useWarehouses();
  const orderId = params.get('orderId');
  const supplierParam = params.get('supplierId');
  const order = useQuery({ queryKey: ['purchase-order', orderId], queryFn: () => tenantApi.get<PurchaseOrder>(`/purchase-orders/${orderId}`), enabled: Boolean(orderId) });
  const preset = useQuery({ queryKey: ['supplier', supplierParam], queryFn: () => tenantApi.get<{ supplier: PartyLite }>(`/suppliers/${supplierParam}`), enabled: Boolean(supplierParam && !orderId) });
  const [supplier, setSupplier] = useState<PartyLite | null>(null);
  const [warehouseId, setWarehouseId] = useState('');
  const [invoiceNo, setInvoiceNo] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(isoDay());
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<PLine[]>([newPLine()]);
  useBuyList(setLines);
  const [paidNow, setPaidNow] = useState(false);
  const [paidMethod, setPaidMethod] = useState('cash');
  const [paidAmount, setPaidAmount] = useState<number | null>(null);
  const [paidRef, setPaidRef] = useState('');
  const [fromDrawer, setFromDrawer] = useState(true);
  const shift = useShiftAt(whs.data?.find((w) => w.id === warehouseId)?.branchId ?? branchId);
  const credit = useGstCredit(whs.data?.find((w) => w.id === warehouseId)?.branchId);
  const noCreditTrade = useGstScheme() === 'no_credit' && !chargesNoGst(supplier);
  const [forResale, setForResale] = useState(false);
  const why = useWhyNoCredit(whs.data?.find((w) => w.id === warehouseId)?.branchId);
  const inCost = !credit && !(noCreditTrade && forResale) && why;
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [newSupplier, setNewSupplier] = useState(false);
  const [prefilled, setPrefilled] = useState(false);

  useEffect(() => {
    if (preset.data && !supplier) setSupplier(preset.data.supplier);
  }, [preset.data, supplier]);
  useEffect(() => {
    if (order.data && !prefilled) {
      const o = order.data;
      setPrefilled(true);
      setSupplier({ id: o.supplierId, name: o.supplier.name, gstin: o.supplier.gstin, phone: o.supplier.phone });
      setWarehouseId(o.warehouseId);
      const pending = o.lines.filter((l) => l.qtyMilli > (l.receivedQtyMilli ?? 0));
      const ids = pending.map((l) => l.productId);
      // Fetch tracking info so batch/serial inputs appear for the right lines.
      void Promise.all(ids.map((id) => tenantApi.get<{ product: PLine['product'] }>(`/products/${id}`).then((r) => r.product).catch(() => null))).then((prods) => {
        setLines(pending.map((l, i) => ({
          ...newPLine(),
          product: prods[i] ?? { id: l.productId, name: l.name, sku: l.sku, unit: l.unit ?? 'pcs', taxRate: l.taxRate, salePriceMinor: 0, priceIncludesTax: false, kind: 'standard', tracking: 'none' },
          ...inPacks(prods[i]?.packs, l, l.qtyMilli - (l.receivedQtyMilli ?? 0)), pendingMilli: l.qtyMilli - (l.receivedQtyMilli ?? 0), discountRate: l.discountRate ?? 0, taxRate: followsPrice(prods[i]) ? null : l.taxRate,
          mrpMinor: prods[i]?.mrpMinor ?? null, salePriceMinor: prods[i]?.salePriceMinor ?? null,
        })));
      });
    }
  }, [order.data, prefilled]);
  useEffect(() => {
    if (!warehouseId && !orderId && whs.data?.length) setWarehouseId((whs.data.find((w) => w.branchId === branchId) ?? whs.data[0]!).id);
  }, [whs.data, branchId, warehouseId, orderId]);

  // one key per receipt form: a double click or retry after a timeout cannot post the bill twice
  const [idemKey] = useState(() => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`));
  const cash = useCashQuestion();
  const same = useSameDelivery();
  const save = useMutation({
    mutationFn: (said: { cash?: object; separateFrom?: SeparateFrom }) => {
      const wh = whs.data?.find((w) => w.id === warehouseId);
      return tenantApi.post<Receipt & { fromDrawer?: boolean }>('/purchases', {
        supplierId: supplier?.id, branchId: wh?.branchId ?? branchId, warehouseId: warehouseId || undefined, ...(noCreditTrade ? { gstForResale: forResale } : {}), supplierInvoiceNo: invoiceNo || undefined, supplierInvoiceDate: invoiceDate || undefined,
        purchaseOrderId: orderId ?? undefined, note: note || undefined,
        paid: paidNow && paidAmount ? { method: paidMethod, amountMinor: paidAmount, reference: paidRef || undefined, fromDrawer: paidMethod === 'cash' && shift === 'open' ? fromDrawer : undefined, ...said.cash } : undefined,
        separateFrom: said.separateFrom,
        lines: lines.filter(isReady).map((l) => ({
          ...lineBody(l, chargesNoGst(supplier)), freeQtyMilli: l.freeQtyMilli || undefined, ...arrivalOf(l),
          ...(l.product!.tracking === 'batch' ? { batchNo: l.batchNo || undefined, expiryDate: l.expiryDate || undefined, mrpMinor: l.mrpMinor ?? undefined, salePriceMinor: l.salePriceMinor ?? undefined } : {}),
          ...(l.product!.tracking === 'serial' ? { serialNos: serialsOf(l) } : {}),
        })),
      }, { 'idempotency-key': idemKey });
    },
    onSuccess: (r) => {
      toast.success(`${r.number} posted — ${money(r.totalMinor)}${r.fromDrawer ? '. The cash left your drawer.' : ''}`);
      ['registers', 'register', 'purchases', 'purchase-orders', 'purchase-order', 'stock', 'products', 'stock-movements', 'stock-batches', 'supplier', 'suppliers'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      void navigate(`/app/purchases/${r.id}`, { replace: true });
    },
    onError: (e, said) => {
      if (same.ask(e, (separateFrom) => save.mutate({ ...said, separateFrom }), said.separateFrom) || cash.ask(e, (answer) => save.mutate({ ...said, cash: answer }))) return;
      if (e instanceof ApiError && e.details?.fields) setErrors(e.details.fields);
      toast.error(e);
    },
  });

  if (ordersOnly && !orderId) {
    return (
      <>
        <PageHeader title="Receive goods" />
        <Panel><EmptyState icon={<PackageCheck className="size-6" />} title="Choose the order these goods came for" body="Your business takes goods in only against an approved purchase order. Open the order and press Receive goods."
          action={can('purchasing.order.view') ? <Button variant="primary" onClick={() => navigate('/app/purchase-orders')}>See purchase orders</Button> : undefined} /></Panel>
      </>
    );
  }
  if (orderId && order.isLoading) return <Panel><TableSkeleton rows={4} /></Panel>;
  if (orderId && order.isError) return <ErrorState error={order.error} onRetry={() => order.refetch()} />;
  const ready = lines.filter(isReady).length;
  const whName = whs.data?.find((w) => w.id === warehouseId)?.name;

  return (
    <>
      <Link to={orderId ? `/app/purchase-orders/${orderId}` : '/app/purchases'} className="mb-2 inline-flex items-center gap-1 text-[13px] text-ink-3 hover:text-brand"><ArrowLeft className="size-3.5" /> {orderId ? order.data?.number : 'Goods receipts'}</Link>
      {cash.dialog}
      {same.dialog}
      <PageHeader title={orderId ? `Receive against ${order.data?.number ?? ''}` : 'Receive goods'} description="Copy the supplier's bill line by line. Quantities you leave out stay pending on the order."
        actions={<Button variant="primary" size="lg" icon={<PackageCheck className="size-4" />} disabled={!supplier || !ready || !warehouseId} loading={save.isPending} onClick={() => save.mutate({})}>Post receipt</Button>} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="space-y-4">
          <Panel>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <Field label="Supplier" error={errors.supplierId} className="sm:col-span-2">{(f) => (
                <PartyPicker id={f.id} invalid={f.invalid} kind="suppliers" value={supplier} onChange={setSupplier}
                  footer={can('purchasing.supplier.create') && !orderId ? (_q, close) => <Button size="sm" variant="ghost" className="w-full justify-start" icon={<UserPlus className="size-3.5" />} onClick={() => (close(), setNewSupplier(true))}>New supplier</Button> : undefined} />
              )}</Field>
              <Field label="Receive into" error={errors.warehouseId}>{(f) => <WarehouseSelect id={f.id} invalid={f.invalid} value={warehouseId} onChange={setWarehouseId} />}</Field>
              <div />
              <Field label="Supplier invoice no." optional error={errors.supplierInvoiceNo}>{(f) => <Input {...f} className="font-mono" value={invoiceNo} onChange={(e) => setInvoiceNo(e.target.value)} />}</Field>
              <Field label="Invoice date" error={errors.supplierInvoiceDate}>{(f) => <Input {...f} type="date" max={isoDay()} value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} />}</Field>
              <Field label="Note" optional className="sm:col-span-2">{(f) => <Input {...f} value={note} onChange={(e) => setNote(e.target.value)} placeholder="E-way bill, vehicle, received by…" />}</Field>
              {noCreditTrade && <div className="sm:col-span-4"><Checkbox checked={forResale} onChange={(e) => setForResale(e.target.checked)} label="Only goods that I sell on as they are, at their own GST rate" description="Then this GST is kept as credit. Leave it off for anything you use in your service, also in part." /></div>}
            </div>
          </Panel>
          <Panel title="Items received">
            <PurchaseLines noGst={chargesNoGst(supplier)} mode="receipt" lines={lines} onChange={setLines} errors={errors} warehouseLabel={whName} />
            {errors.lines && <p className="mt-1 text-[12px] text-danger">{errors.lines}</p>}
          </Panel>
        </div>
        <div className="space-y-3 xl:sticky xl:top-4 xl:self-start">
          <EstimateBox noGst={chargesNoGst(supplier)} inCost={inCost} lines={lines} />
          {can('purchasing.payment.create') && (
            <Panel>
              <Checkbox checked={paidNow} onChange={(e) => setPaidNow(e.target.checked)} label="Paid at delivery" description="Cash on delivery or an immediate transfer." />
              {paidNow && (
                <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} className="mt-3 space-y-2">
                  <MoneyInput aria-label="Amount paid" value={paidAmount} onChange={setPaidAmount} placeholder="Amount" />
                  <Select aria-label="Payment method" value={paidMethod} onChange={(e) => setPaidMethod(e.target.value)}>
                    <option value="cash">Cash</option><option value="upi">UPI</option><option value="bank">Bank transfer</option><option value="card">Card</option><option value="other">Other</option>
                  </Select>
                  {paidMethod === 'cash' && <DrawerChoice shift={shift} value={fromDrawer} onChange={setFromDrawer} />}
                  <Input aria-label="Payment reference" value={paidRef} onChange={(e) => setPaidRef(e.target.value)} placeholder="Reference (optional)" />
                  {errors['paid.amountMinor'] && <p className="text-[12px] text-danger">{errors['paid.amountMinor']}</p>}
                </motion.div>
              )}
            </Panel>
          )}
        </div>
      </div>
      <SupplierDrawer supplier={newSupplier ? 'new' : null} onClose={() => setNewSupplier(false)} onCreated={(s) => setSupplier(s)} />
    </>
  );
}

// ---------------------------------------------------------------- detail

export function PurchaseDetailPage() {
  const { id } = useParams();
  const can = useCan();
  const isOwner = useIsOwner();
  const navigate = useNavigate();
  const whs = useWarehouses();
  const [returning, setReturning] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const detail = useQuery({ queryKey: ['purchase', id], queryFn: () => tenantApi.get<{ receipt: Receipt; returns: { id: string; number: string; date: string; totalMinor: number }[] }>(`/purchases/${id}`) });
  if (detail.isLoading) return <Panel><TableSkeleton rows={5} /></Panel>;
  if (detail.isError || !detail.data) return <ErrorState error={detail.error} onRetry={() => detail.refetch()} />;
  const { receipt: r, returns } = detail.data;
  const isReturn = r.kind === 'return';
  const returnable = !isReturn && r.status === 'posted' && r.lines.some((l) => l.qtyMilli > (l.returnedQtyMilli ?? 0));

  return (
    <>
      <Link to="/app/purchases" className="mb-2 inline-flex items-center gap-1 text-[13px] text-ink-3 hover:text-brand"><ArrowLeft className="size-3.5" /> Goods receipts</Link>
      <PageHeader title={`${isReturn ? 'Debit note' : 'Goods receipt'} ${r.number}`} description={`${r.supplier.name} · ${date(r.date)}${r.supplierInvoiceNo ? ` · their invoice ${r.supplierInvoiceNo}` : ''}`}
        meta={<>
          {isReturn ? <Badge tone="violet">Debit note</Badge> : r.status === 'void' ? null : r.balanceMinor > 0 ? <Badge tone="warning">{money(r.balanceMinor)} unpaid</Badge> : <Badge tone="positive">Paid</Badge>}
          {r.status === 'void' && <Badge tone="danger">Cancelled</Badge>}
        </>}
        actions={<>
          {!isReturn && r.balanceMinor > 0 && can('purchasing.payment.create') && can('purchasing.supplier.view') && <Button icon={<Wallet className="size-4" />} onClick={() => navigate(`/app/suppliers/${r.supplierId}`)}>Pay supplier</Button>}
          {!isReturn && r.status !== 'void' && <Button icon={<Tag className="size-4" />} onClick={() => navigate('/app/products/labels', { state: { labels: r.lines.map((l) => ({ productId: l.productId, count: Math.max(1, Math.round((l.qtyMilli + (l.freeQtyMilli ?? 0)) / 1000)) })) } })}>Print labels</Button>}
          {returnable && can('purchasing.return.create') && <Button variant="danger" icon={<Undo2 className="size-4" />} onClick={() => setReturning(true)}>Return to supplier</Button>}
          {!isReturn && r.status !== 'void' && isOwner && <Button variant="danger" icon={<Ban className="size-4" />} onClick={() => setCancelling(true)}>Cancel receipt</Button>}
        </>} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <Panel title={isReturn ? 'Items returned' : 'Items received'} flush>
          <Table>
            <thead><tr><Th>Item</Th><Th>Batch / serial</Th><Th align="right">Qty</Th><Th align="right">Rate</Th><Th align="right">GST</Th><Th align="right">Amount</Th></tr></thead>
            <tbody>
              {r.lines.map((l, i) => (
                <Tr key={i}>
                  <Td><p className="font-medium">{l.name}</p><p className="font-mono text-2xs text-ink-3">{l.sku}{l.hsn ? ` · HSN ${l.hsn}` : ''}</p></Td>
                  <Td className="text-[12px]">
                    {l.batchNo ? <span className="font-mono">{l.batchNo}{l.expiryDate ? <span className="font-sans text-ink-3"> · exp {new Date(l.expiryDate).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}</span> : null}</span> : null}
                    {l.serialNos?.length ? <span className="block max-w-[220px] truncate font-mono text-ink-2" title={l.serialNos.join(', ')}>{l.serialNos.join(', ')}</span> : null}
                    {!l.batchNo && !l.serialNos?.length && <span className="text-ink-3">—</span>}
                  </Td>
                  <Td align="right"><LineQty l={l} />{l.freeQtyMilli ? <span className="block text-2xs text-positive">+{qty(l.freeQtyMilli)} free</span> : null}{l.returnedQtyMilli ? <span className="block text-2xs text-danger">{qty(l.returnedQtyMilli)} returned</span> : null}</Td>
                  <Td align="right">{lineRate(l)}{l.discountRate ? <span className="block text-2xs text-ink-3">−{pct(l.discountRate)}</span> : null}</Td>
                  <Td align="right" className="text-ink-2">{pct(l.taxRate)}</Td>
                  <Td align="right" className="font-medium">{money(l.totalMinor)}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
          {!!r.taxSummary?.length && (
            <div className="border-t border-line px-4 py-3">
              <p className="mb-1.5 text-2xs font-semibold tracking-[0.04em] text-ink-3 uppercase">{r.taxUse === 'cost' ? 'GST on the bill, by rate' : 'GST on this purchase, by rate'}</p>
              <div className="flex flex-wrap gap-2">
                {r.taxSummary.map((t) => (
                  <span key={t.taxRate} className="rounded-control bg-sunken px-2.5 py-1 text-[12px] tabular">
                    <b>{pct(t.taxRate)}</b> on {money(t.taxableMinor)} → {r.interState ? `IGST ${money(t.igstMinor)}` : `CGST ${money(t.cgstMinor)} + SGST ${money(t.sgstMinor)}`}
                  </span>
                ))}
              </div>
              {r.taxUse === 'cost' && !!r.taxMinor && <p className="mt-1.5 text-2xs text-ink-3">Part of the cost: no credit was taken.</p>}
            </div>
          )}
        </Panel>
        <div className="space-y-4">
          <Panel title="Amounts">
            <Meta items={[
              ['Taxable', money(r.taxableMinor)],
              ...(r.interState ? [['IGST', money(r.igstMinor)] as [string, React.ReactNode]] : [['CGST', money(r.cgstMinor)] as [string, React.ReactNode], ['SGST', money(r.sgstMinor)] as [string, React.ReactNode]]),
              ...(r.cessMinor ? [['Cess', money(r.cessMinor)] as [string, React.ReactNode]] : []),
              ...(r.roundOffMinor ? [['Round off', money(r.roundOffMinor)] as [string, React.ReactNode]] : []),
              ['Total', <b key="t" className="text-[15px]">{money(r.totalMinor)}</b>],
              ...(!isReturn ? [['Paid', money(r.paidMinor)] as [string, React.ReactNode], ['Balance', <b key="b" className={r.balanceMinor > 0 ? 'text-warning' : ''}>{money(r.balanceMinor)}</b>] as [string, React.ReactNode]] : []),
              ...(r.dueDate && !isReturn ? [['Due', date(r.dueDate)] as [string, React.ReactNode]] : []),
            ]} />
          </Panel>
          {!isReturn && r.taxUse === 'credit' && r.status !== 'void' && <PurchaseGst receiptId={r.id} />}
          <Panel title="Details">
            <Meta items={[
              ['Supplier', can('purchasing.supplier.view') ? <Link key="s" to={`/app/suppliers/${r.supplierId}`} className="text-brand hover:underline">{r.supplier.name}</Link> : r.supplier.name],
              ['GSTIN', r.supplier.gstin ?? '—'],
              ['Location', whs.data?.find((w) => w.id === r.warehouseId)?.name ?? '—'],
              ['Invoice date', r.supplierInvoiceDate ? date(r.supplierInvoiceDate) : '—'],
              ...(r.purchaseOrderId ? [['Order', <Link key="o" to={`/app/purchase-orders/${r.purchaseOrderId}`} className="text-brand hover:underline">View order</Link>] as [string, React.ReactNode]] : []),
              ...(r.originalReceiptId ? [['Against', <Link key="g" to={`/app/purchases/${r.originalReceiptId}`} className="text-brand hover:underline">Original receipt</Link>] as [string, React.ReactNode]] : []),
              ['Note', r.note ?? '—'],
              ...(r.voidReason ? [['Cancelled', r.voidReason] as [string, React.ReactNode]] : []),
            ]} />
          </Panel>
          {can('documents.document.view') ? <Attachments entityType="purchase_receipt" entityId={r.id} title="Files (supplier's bill, delivery note)" photosTo={can('purchasing.receipt.create') ? `/purchases/${r.id}/files` : undefined} /> : <BillPhotos receiptId={r.id} />}
          {!!returns.length && (
            <Panel title="Debit notes" flush>
              <ul className="divide-y divide-line text-[13px]">
                {returns.map((x) => (
                  <li key={x.id}><Link to={`/app/purchases/${x.id}`} className="flex items-center gap-2 px-4 py-2 hover:bg-brand-soft/40"><span className="font-mono">{x.number}</span><span className="text-ink-3">{date(x.date)}</span><span className="ml-auto tabular">−{money(x.totalMinor)}</span></Link></li>
                ))}
              </ul>
            </Panel>
          )}
        </div>
      </div>
      {cancelling && (
        <CancelDialog path={`/purchases/${r.id}/void`} title={`Cancel goods receipt ${r.number}?`} confirm="Cancel receipt" done={`${r.number} cancelled`}
          body={`The stock leaves again and the supplier's bill${r.taxUse === 'cost' ? '' : ', its GST'} and accounting entries are reversed. The receipt stays on record, marked cancelled.`}
          refresh={['purchases', 'purchase', 'purchase-orders', 'purchase-order', 'stock', 'products', 'stock-movements', 'stock-batches', 'supplier', 'suppliers']} onClose={() => setCancelling(false)} />
      )}
      {returnable && <ReturnDialog open={returning} onClose={() => setReturning(false)} receipt={r} />}
    </>
  );
}

function ReturnDialog({ open, onClose, receipt }: { open: boolean; onClose: () => void; receipt: Receipt }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [qtys, setQtys] = useState<Record<number, number | null>>({});
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const chosen = Object.entries(qtys).filter(([, v]) => v && v > 0).map(([i, v]) => ({ index: Number(i), qtyMilli: v! }));
  const save = useMutation({
    mutationFn: () => postOnce<Receipt>(`/purchases/${receipt.id}/return`, { lines: chosen, reason }),
    onSuccess: (dn) => {
      toast.success(`Debit note ${dn.number} posted`);
      ['purchases', 'purchase', 'stock', 'products', 'stock-movements', 'stock-batches', 'supplier', 'suppliers'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      onClose();
      void navigate(`/app/purchases/${dn.id}`);
    },
    onError: (e) => (e instanceof ApiError && e.details?.fields ? setErrors(e.details.fields) : toast.error(e)),
  });
  return (
    <Dialog open={open} onClose={onClose} title={`Return goods from ${receipt.number}`} wide tone="danger"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="danger" disabled={!chosen.length || reason.trim().length < 3} loading={save.isPending} onClick={() => save.mutate()}>Post debit note</Button></>}>
      <p className="mb-3 text-[13px]">Stock leaves the shelf now and the supplier's bill is reduced. {receipt.taxUse === 'cost' ? 'The GST in it comes off the cost again.' : 'Input GST is reversed on the debit note.'}</p>
      <ul className="divide-y divide-line rounded-control border border-line">
        {receipt.lines.map((l, i) => {
          const left = l.qtyMilli - (l.returnedQtyMilli ?? 0);
          if (left <= 0) return null;
          const over = (qtys[i] ?? 0) > left;
          return (
            <li key={i} className="flex items-center gap-3 px-3 py-2">
              <span className="min-w-0 flex-1"><span className="block truncate font-medium">{l.name}</span><span className="text-2xs text-ink-3">{l.batchNo ? `Batch ${l.batchNo} · ` : ''}up to {qty(left, l.unit)} · {money(l.unitPriceMinor)} each</span></span>
              <QtyInput className="w-32" aria-label={`Return quantity of ${l.name}`} unit={l.unit} invalid={over} value={qtys[i] ?? null} onChange={(v) => setQtys((x) => ({ ...x, [i]: v }))} />
              <Button size="sm" variant="ghost" onClick={() => setQtys((x) => ({ ...x, [i]: left }))}>All</Button>
            </li>
          );
        })}
      </ul>
      <div className="mt-3">
        <Field label="Reason" error={errors.reason}>{(f) => <Input {...f} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Damaged in transit, short expiry, wrong item…" />}</Field>
      </div>
    </Dialog>
  );
}

