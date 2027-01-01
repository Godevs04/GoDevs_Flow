import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { ArrowLeft, Ban, Check, ClipboardList, PackageCheck, Pencil, Plus, Send, Undo2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { ApiError, tenantApi } from '../../../lib/api';
import { date, dateTime, money } from '../../../lib/format';
import { useCan, useGstCredit, useTenant, useWhyNoCredit } from '../../../lib/session';
import {
  Badge, Button, Dialog, EmptyState, ErrorState, Field, Input, Meta, PageHeader, Pager, Panel, PartyPicker, SearchInput, Table, TableSkeleton, Tabs, Td, Th, Tr, pct, qty, toast, useDebounced, type PartyLite, type ProductLite,
} from '../../../ui';
import { WarehouseSelect, isoDay, statusLabel, statusTone, useWarehouses } from '../stock/common';
import { LineQty, lineRate, type PackedLine } from '../packs';
import { followsPrice, inPacks } from '@godevsflow/shared/billing';
import { chargesNoGst, EstimateBox, PurchaseLines, isReady, lineBody, newPLine, useBuyList, type PLine } from './lines';

export interface PoLine extends PackedLine {
  productId: string; name: string; sku: string; unit?: string; hsn?: string; qtyMilli: number; unitPriceMinor: number; discountRate?: number; taxRate: number;
  taxableMinor: number; cgstMinor: number; sgstMinor: number; igstMinor: number; totalMinor: number; receivedQtyMilli: number;
}
export interface PurchaseOrder {
  id: string; number: string; date: string; expectedDate?: string; supplierId: string; supplier: { name: string; phone?: string; gstin?: string; stateCode?: string };
  branchId: string; warehouseId: string; interState?: boolean; lines: PoLine[]; status: string; note?: string; approvedAt?: string; createdBy?: string;
  subtotalMinor: number; discountMinor: number; taxableMinor: number; cgstMinor: number; sgstMinor: number; igstMinor: number; taxMinor: number; roundOffMinor: number; totalMinor: number;
}

const STATUS_TABS = [
  { value: 'open', label: 'Open', q: 'draft,pending_approval,approved,partially_received' },
  { value: 'pending_approval', label: 'Awaiting approval', q: 'pending_approval' },
  { value: 'approved', label: 'To receive', q: 'approved,partially_received' },
  { value: 'received', label: 'Received', q: 'received' },
  { value: 'all', label: 'All', q: '' },
];

export function PurchaseOrdersPage() {
  const can = useCan();
  const navigate = useNavigate();
  const [tab, setTab] = useState('open');
  const [q, setQ] = useState('');
  const [pageNo, setPageNo] = useState(1);
  const dq = useDebounced(q);
  const status = STATUS_TABS.find((t) => t.value === tab)!.q;
  const list = useQuery({
    queryKey: ['purchase-orders', tab, dq, pageNo],
    queryFn: () => tenantApi.get<{ items: PurchaseOrder[]; total: number; limit: number }>('/purchase-orders', { status: status || undefined, q: dq, page: pageNo }),
    placeholderData: (p) => p,
  });
  return (
    <>
      <PageHeader title="Purchase orders" description="Agree price and quantity with the supplier before the goods arrive; receive against the order to close it."
        actions={can('purchasing.order.create') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => navigate('/app/purchase-orders/new')}>New order</Button>} />
      <Panel flush>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <Tabs value={tab} onChange={(v) => (setTab(v), setPageNo(1))} items={STATUS_TABS.map((t) => ({ value: t.value, label: t.label }))} />
          <SearchInput className="ml-auto" value={q} onChange={(v) => (setQ(v), setPageNo(1))} placeholder="PO number or supplier" />
        </div>
        {list.isLoading ? <TableSkeleton cols={6} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data?.items.length ? (
          <EmptyState icon={<ClipboardList className="size-6" />} title="No orders in this list" body={tab === 'pending_approval' ? 'Nothing waiting for approval.' : 'Raise an order to send the supplier exactly what you need.'}
            action={can('purchasing.order.create') && <Button variant="primary" onClick={() => navigate('/app/purchase-orders/new')}>Raise purchase order</Button>} />
        ) : (
          <Table>
            <thead><tr><Th>Number</Th><Th>Date</Th><Th>Supplier</Th><Th>Expected</Th><Th>Status</Th><Th align="right">Total</Th></tr></thead>
            <tbody>
              {list.data.items.map((o, i) => {
                const late = o.expectedDate && ['approved', 'partially_received'].includes(o.status) && new Date(o.expectedDate) < new Date(new Date().toDateString());
                return (
                  <motion.tr key={o.id} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 15) * 0.015 }} tabIndex={0}
                    onClick={() => navigate(`/app/purchase-orders/${o.id}`)} onKeyDown={(e) => e.key === 'Enter' && navigate(`/app/purchase-orders/${o.id}`)}
                    className="cursor-pointer hover:bg-brand-soft/40 focus-visible:bg-brand-soft focus-visible:outline-none">
                    <Td className="font-mono whitespace-nowrap font-medium">{o.number}</Td>
                    <Td className="text-ink-2">{date(o.date)}</Td>
                    <Td>{o.supplier?.name}</Td>
                    <Td>{o.expectedDate ? <span className={late ? 'font-medium text-danger' : 'text-ink-2'}>{date(o.expectedDate)}{late ? ' · late' : ''}</span> : '—'}</Td>
                    <Td><Badge tone={statusTone(o.status)}>{statusLabel(o.status)}</Badge></Td>
                    <Td align="right" className="font-medium">{money(o.totalMinor)}</Td>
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

// ---------------------------------------------------------------- editor

export function PurchaseOrderEditorPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const branchId = useTenant((s) => s.branchId);
  const whs = useWarehouses();
  const existing = useQuery({ queryKey: ['purchase-order', id], queryFn: () => tenantApi.get<PurchaseOrder>(`/purchase-orders/${id}`), enabled: Boolean(id) });
  const presetSupplier = params.get('supplierId');
  const preset = useQuery({ queryKey: ['supplier', presetSupplier], queryFn: () => tenantApi.get<{ supplier: PartyLite }>(`/suppliers/${presetSupplier}`), enabled: Boolean(presetSupplier && !id) });
  const [supplier, setSupplier] = useState<PartyLite | null>(null);
  const [warehouseId, setWarehouseId] = useState('');
  const why = useWhyNoCredit(whs.data?.find((w) => w.id === warehouseId)?.branchId);
  const inCost = !useGstCredit(whs.data?.find((w) => w.id === warehouseId)?.branchId) && why;
  const [expectedDate, setExpectedDate] = useState('');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<PLine[]>([newPLine()]);
  useBuyList(setLines);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (preset.data && !supplier) setSupplier(preset.data.supplier);
  }, [preset.data, supplier]);
  useEffect(() => {
    if (existing.data && !loaded) {
      const o = existing.data;
      setLoaded(true);
      setSupplier({ id: o.supplierId, name: o.supplier.name, phone: o.supplier.phone, gstin: o.supplier.gstin });
      setWarehouseId(o.warehouseId);
      setExpectedDate(o.expectedDate ? isoDay(new Date(o.expectedDate)) : '');
      setNote(o.note ?? '');
      // The items as they are now, so a line can be bought in one of its packs.
      void Promise.all(o.lines.map((l) => tenantApi.get<{ product: ProductLite }>(`/products/${l.productId}`).then((r) => r.product).catch(() => null))).then((found) => setLines(o.lines.map((l, i) => ({
        ...newPLine(), product: found[i] ?? { id: l.productId, name: l.name, sku: l.sku, unit: l.unit ?? 'pcs', taxRate: l.taxRate, salePriceMinor: 0, priceIncludesTax: false, kind: 'standard', tracking: 'none' },
        ...inPacks(found[i]?.packs, l, l.qtyMilli), discountRate: l.discountRate ?? 0, taxRate: followsPrice(found[i]) ? null : l.taxRate,
      }))));
    }
  }, [existing.data, loaded]);
  useEffect(() => {
    if (!warehouseId && !id && whs.data?.length) setWarehouseId((whs.data.find((w) => w.branchId === branchId) ?? whs.data[0]!).id);
  }, [whs.data, branchId, warehouseId, id]);

  const save = useMutation({
    mutationFn: (submit: boolean) => {
      const wh = whs.data?.find((w) => w.id === warehouseId);
      const body = {
        supplierId: supplier?.id, branchId: wh?.branchId ?? existing.data?.branchId ?? branchId, warehouseId: warehouseId || undefined, expectedDate: expectedDate || undefined, note: note || undefined, submit,
        lines: lines.filter(isReady).map((l) => lineBody(l, chargesNoGst(supplier))),
      };
      return id ? tenantApi.patch<PurchaseOrder>(`/purchase-orders/${id}`, body) : tenantApi.post<PurchaseOrder>('/purchase-orders', body);
    },
    onSuccess: (o, submit) => {
      toast.success(`${o.number} ${submit ? 'sent for approval' : 'saved as draft'}`);
      void qc.invalidateQueries({ queryKey: ['purchase-orders'] });
      void qc.invalidateQueries({ queryKey: ['purchase-order', o.id] });
      void navigate(`/app/purchase-orders/${o.id}`, { replace: true });
    },
    onError: (e) => (e instanceof ApiError && e.details?.fields ? (setErrors(e.details.fields), toast.error(e)) : toast.error(e)),
  });

  if (id && existing.isLoading) return <Panel><TableSkeleton rows={4} /></Panel>;
  if (id && existing.isError) return <ErrorState error={existing.error} onRetry={() => existing.refetch()} />;
  const ready = lines.filter(isReady).length;
  const whName = whs.data?.find((w) => w.id === warehouseId)?.name;

  return (
    <>
      <Link to={id ? `/app/purchase-orders/${id}` : '/app/purchase-orders'} className="mb-2 inline-flex items-center gap-1 text-[13px] text-ink-3 hover:text-brand"><ArrowLeft className="size-3.5" /> {id ? existing.data?.number : 'Purchase orders'}</Link>
      <PageHeader title={id ? `Edit ${existing.data?.number ?? ''}` : 'New purchase order'} description="Rates are before GST, as your supplier quotes them."
        actions={<>
          <Button disabled={!supplier || !ready} loading={save.isPending && save.variables === false} onClick={() => save.mutate(false)}>Save draft</Button>
          <Button variant="primary" icon={<Send className="size-4" />} disabled={!supplier || !ready} loading={save.isPending && save.variables === true} onClick={() => save.mutate(true)}>Submit for approval</Button>
        </>} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="space-y-4">
          <Panel>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field label="Supplier" error={errors.supplierId}>{(f) => <PartyPicker id={f.id} invalid={f.invalid} kind="suppliers" value={supplier} onChange={setSupplier} />}</Field>
              <Field label="Deliver to" error={errors.warehouseId ?? errors.branchId}>{(f) => <WarehouseSelect id={f.id} invalid={f.invalid} value={warehouseId} onChange={setWarehouseId} />}</Field>
              <Field label="Expected by" optional>{(f) => <Input {...f} type="date" min={isoDay()} value={expectedDate} onChange={(e) => setExpectedDate(e.target.value)} />}</Field>
              <Field label="Note to supplier" optional className="sm:col-span-3">{(f) => <Input {...f} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Delivery instructions, payment terms…" />}</Field>
            </div>
          </Panel>
          <Panel title="Items">
            <PurchaseLines noGst={chargesNoGst(supplier)} mode="order" lines={lines} onChange={setLines} errors={errors} warehouseLabel={whName} />
            {errors.lines && <p className="mt-1 text-[12px] text-danger">{errors.lines}</p>}
          </Panel>
        </div>
        <div className="xl:sticky xl:top-4 xl:self-start"><EstimateBox noGst={chargesNoGst(supplier)} inCost={inCost} lines={lines} /></div>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- detail

export function PurchaseOrderDetailPage() {
  const { id } = useParams();
  const can = useCan();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const whs = useWarehouses();
  const [acting, setActing] = useState<'approve' | 'reject' | 'cancel' | 'close' | null>(null);
  const po = useQuery({ queryKey: ['purchase-order', id], queryFn: () => tenantApi.get<PurchaseOrder>(`/purchase-orders/${id}`) });
  const act = useMutation({
    mutationFn: (a: 'approve' | 'reject' | 'cancel' | 'close') => tenantApi.post<PurchaseOrder>(`/purchase-orders/${id}/${a}`),
    onSuccess: (o, a) => {
      toast.success(a === 'approve' ? `${o.number} approved` : a === 'reject' ? `${o.number} sent back to draft` : a === 'close' ? `${o.number} closed` : `${o.number} cancelled`);
      qc.setQueryData(['purchase-order', id], o);
      void qc.invalidateQueries({ queryKey: ['purchase-orders'] });
      setActing(null);
    },
    onError: (e) => (toast.error(e), setActing(null)),
  });
  if (po.isLoading) return <Panel><TableSkeleton rows={5} /></Panel>;
  if (po.isError || !po.data) return <ErrorState error={po.error} onRetry={() => po.refetch()} />;
  const o = po.data;
  const editable = ['draft', 'pending_approval'].includes(o.status) && can('purchasing.order.edit');
  const receivable = ['approved', 'partially_received'].includes(o.status) && can('purchasing.receipt.create');
  const received = o.lines.reduce((a, l) => a + Math.min(l.receivedQtyMilli ?? 0, l.qtyMilli), 0);
  const ordered = o.lines.reduce((a, l) => a + l.qtyMilli, 0);
  const steps = ['draft', 'pending_approval', 'approved', 'partially_received', 'received'];
  const stepAt = steps.indexOf(o.status);

  return (
    <>
      <Link to="/app/purchase-orders" className="mb-2 inline-flex items-center gap-1 text-[13px] text-ink-3 hover:text-brand"><ArrowLeft className="size-3.5" /> Purchase orders</Link>
      <PageHeader title={o.number} description={`${o.supplier.name} · ${date(o.date)}${o.expectedDate ? ` · expected ${date(o.expectedDate)}` : ''}`}
        meta={<Badge tone={statusTone(o.status)}>{statusLabel(o.status)}</Badge>}
        actions={<>
          {editable && <Button icon={<Pencil className="size-4" />} onClick={() => navigate(`/app/purchase-orders/${o.id}/edit`)}>Edit</Button>}
          {['draft', 'pending_approval', 'approved'].includes(o.status) && can('purchasing.order.edit') && <Button variant="danger" icon={<Ban className="size-4" />} onClick={() => setActing('cancel')}>Cancel</Button>}
          {o.status === 'partially_received' && can('purchasing.order.edit') && <Button icon={<Ban className="size-4" />} onClick={() => setActing('close')}>Close order</Button>}
          {o.status === 'pending_approval' && can('purchasing.order.reject') && <Button icon={<Undo2 className="size-4" />} onClick={() => setActing('reject')}>Send back</Button>}
          {['draft', 'pending_approval'].includes(o.status) && can('purchasing.order.approve') && <Button variant="primary" icon={<Check className="size-4" />} onClick={() => setActing('approve')}>Approve</Button>}
          {receivable && <Button variant="primary" icon={<PackageCheck className="size-4" />} onClick={() => navigate(`/app/purchases/new?orderId=${o.id}`)}>Receive goods</Button>}
        </>} />

      {stepAt >= 0 && (
        <Panel className="mb-4">
          <ol className="flex items-center gap-2 text-[12.5px]">
            {['Draft', 'Approval', 'Approved', 'Part received', 'Received'].map((label, i) => (
              <li key={label} className="flex flex-1 items-center gap-2">
                <motion.span initial={false} animate={{ scale: i === stepAt ? 1.1 : 1 }} className={`flex size-6 shrink-0 items-center justify-center rounded-full text-2xs font-semibold ${i <= stepAt ? 'brand-gradient text-white' : 'bg-sunken text-ink-3'}`}>{i < stepAt ? <Check className="size-3.5" /> : i + 1}</motion.span>
                <span className={i <= stepAt ? 'font-medium text-ink' : 'text-ink-3'}>{label}</span>
                {i < 4 && <span className={`h-px flex-1 ${i < stepAt ? 'bg-brand/60' : 'bg-line'}`} />}
              </li>
            ))}
          </ol>
          {ordered > 0 && stepAt >= 2 && <p className="mt-3 text-[12.5px] text-ink-3">Received {qty(received)} of {qty(ordered)} units ordered.</p>}
        </Panel>
      )}

      {o.status === 'closed' && <p className="mb-4 rounded-panel border border-line bg-sunken px-4 py-3 text-[13px] text-ink-2">Closed: {qty(received)} of {qty(ordered)} units ordered were received, and the rest is not coming.</p>}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <Panel title="Items" flush>
          <Table>
            <thead><tr><Th>Item</Th><Th align="right">Ordered</Th><Th align="right">Received</Th><Th align="right">Rate</Th><Th align="right">GST</Th><Th align="right">Amount</Th></tr></thead>
            <tbody>
              {o.lines.map((l, i) => (
                <Tr key={i}>
                  <Td><p className="font-medium">{l.name}</p><p className="font-mono text-2xs text-ink-3">{l.sku}{l.hsn ? ` · HSN ${l.hsn}` : ''}</p></Td>
                  <Td align="right"><LineQty l={l} /></Td>
                  <Td align="right" className={l.receivedQtyMilli >= l.qtyMilli ? 'text-positive' : l.receivedQtyMilli ? 'text-warning' : 'text-ink-3'}>{qty(l.receivedQtyMilli ?? 0)}</Td>
                  <Td align="right">{lineRate(l)}{l.discountRate ? <span className="block text-2xs text-ink-3">−{pct(l.discountRate)}</span> : null}</Td>
                  <Td align="right" className="text-ink-2">{pct(l.taxRate)}</Td>
                  <Td align="right" className="font-medium">{money(l.totalMinor)}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </Panel>
        <div className="space-y-4">
          <Panel title="Totals">
            <Meta items={[
              ['Taxable', money(o.taxableMinor)],
              ...(o.interState ? [['IGST', money(o.igstMinor)] as [string, React.ReactNode]] : [['CGST', money(o.cgstMinor)] as [string, React.ReactNode], ['SGST', money(o.sgstMinor)] as [string, React.ReactNode]]),
              ...(o.roundOffMinor ? [['Round off', money(o.roundOffMinor)] as [string, React.ReactNode]] : []),
              ['Total', <b key="t" className="text-[15px]">{money(o.totalMinor)}</b>],
            ]} />
          </Panel>
          <Panel title="Details">
            <Meta items={[
              ['Supplier', can('purchasing.supplier.view') ? <Link key="s" to={`/app/suppliers/${o.supplierId}`} className="text-brand hover:underline">{o.supplier.name}</Link> : o.supplier.name],
              ['GSTIN', o.supplier.gstin ?? '—'],
              ['Deliver to', whs.data?.find((w) => w.id === o.warehouseId)?.name ?? '—'],
              ['Tax type', o.interState ? 'Inter-state (IGST)' : 'Intra-state (CGST + SGST)'],
              ['Approved', o.approvedAt ? dateTime(o.approvedAt) : '—'],
              ['Note', o.note ?? '—'],
            ]} />
          </Panel>
        </div>
      </div>
      <Dialog open={acting !== null} onClose={() => setActing(null)} tone={acting === 'cancel' ? 'danger' : undefined}
        title={acting === 'approve' ? `Approve ${o.number}?` : acting === 'reject' ? `Send ${o.number} back?` : acting === 'close' ? `Close ${o.number}?` : `Cancel ${o.number}?`}
        footer={<><Button onClick={() => setActing(null)}>Back</Button><Button variant={acting === 'cancel' ? 'danger' : 'primary'} loading={act.isPending} onClick={() => acting && act.mutate(acting)}>{acting === 'approve' ? 'Approve' : acting === 'reject' ? 'Send back to draft' : acting === 'close' ? 'Close order' : 'Cancel order'}</Button></>}>
        {acting === 'approve' ? `You are committing ${money(o.totalMinor)} with ${o.supplier.name}. Orders above ₹50,000 must be approved by someone other than the person who raised them.` : acting === 'reject' ? 'The order returns to draft so it can be corrected and resubmitted.' : acting === 'close' ? `${o.supplier.name} will not send the rest. What was received stays as it is, and nothing more can be received on this order.` : 'Nothing is received against a cancelled order. Goods already received stay in stock.'}
      </Dialog>
    </>
  );
}
