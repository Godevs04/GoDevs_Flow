import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { Ban, CheckCircle2, Circle, ClipboardCheck, Factory, Network, PackageMinus, Play, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { ApiError, tenantApi } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { date, money } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import {
  Badge, Button, Checkbox, Dialog, Drawer, EmptyState, ErrorState, Field, Input, Meta, MoneyInput, PageHeader, Panel, Pager, ProductPicker, QtyInput, RateInput, Select, Skeleton,
  Table, TableSkeleton, Tabs, Td, Th, Tr, pct, qty, toast, type ProductLite,
} from '../../../ui';

// ================================================================ BOMs

interface CostLine { productId: string; name?: string; unit?: string; qtyMilli: number; grossQtyMilli: number; scrapRate: number; unitCostMinor: number; costMinor: number }
interface Cost { lines: CostLine[]; materialMinor: number; conversionMinor: number; unitCostMinor: number }
interface Operation { name: string; workCentre?: string; minutes: number; costMinor: number }
interface Bom { _id: string; productId: string; name: string; outputQtyMilli: number; components: { productId: string; qtyMilli: number; scrapRate: number }[]; operations: Operation[]; overheadMinor: number; version: number; product?: { name: string; sku: string; unit: string; salePriceMinor: number }; cost: Cost }

export function BomsPage() {
  const can = useCan();
  const [editing, setEditing] = useState<Bom | 'new' | null>(null);
  const list = useQuery({ queryKey: ['boms'], queryFn: () => tenantApi.get<{ items: Bom[] }>('/boms') });
  return (
    <>
      <PageHeader title="Bills of materials" description="What it takes to make one batch: components with scrap allowance, operations and overhead. Saving creates a new version; work orders keep the version they were planned with."
        actions={can('manufacturing.bom.manage') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>New BOM</Button>} />
      {list.isLoading ? <Panel><TableSkeleton cols={6} /></Panel> : list.isError ? <Panel><ErrorState error={list.error} onRetry={() => list.refetch()} /></Panel> : !list.data!.items.length ? (
        <Panel><EmptyState icon={<Network className="size-6" />} title="No bills of materials yet" body="Create raw materials and the finished product in Products, then describe how it is made." action={can('manufacturing.bom.manage') && <Button variant="primary" onClick={() => setEditing('new')}>New BOM</Button>} /></Panel>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {list.data!.items.map((b, i) => {
            const margin = b.product?.salePriceMinor ? b.product.salePriceMinor - b.cost.unitCostMinor : null;
            return (
              <motion.button key={b._id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.03 }} onClick={() => setEditing(b)}
                className="glass rounded-panel p-4 text-left transition hover:shadow-[var(--shadow-lift)]">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-[15px] font-semibold">{b.product?.name ?? b.name}</p>
                    <p className="text-2xs text-ink-3">{b.product?.sku} · v{b.version} · makes {qty(b.outputQtyMilli, b.product?.unit)}</p>
                  </div>
                  <Badge tone="violet">{b.components.length} components · {b.operations.length} ops</Badge>
                </div>
                <div className="mt-3 flex h-2 overflow-hidden rounded-full bg-sunken">
                  <div className="bg-brand" style={{ width: `${(b.cost.materialMinor / Math.max(1, b.cost.materialMinor + b.cost.conversionMinor)) * 100}%` }} />
                  <div className="bg-accent" style={{ width: `${(b.cost.conversionMinor / Math.max(1, b.cost.materialMinor + b.cost.conversionMinor)) * 100}%` }} />
                </div>
                <dl className="mt-3 grid grid-cols-4 gap-2 text-[12px]">
                  <div><dt className="text-ink-3"><span className="mr-1 inline-block size-2 rounded-full bg-brand" />Material</dt><dd className="font-semibold tabular">{money(b.cost.materialMinor)}</dd></div>
                  <div><dt className="text-ink-3"><span className="mr-1 inline-block size-2 rounded-full bg-accent" />Conversion</dt><dd className="font-semibold tabular">{money(b.cost.conversionMinor)}</dd></div>
                  <div><dt className="text-ink-3">Cost / unit</dt><dd className="font-semibold tabular">{money(b.cost.unitCostMinor)}</dd></div>
                  <div><dt className="text-ink-3">Margin / unit</dt><dd className={cn('font-semibold tabular', margin !== null && margin < 0 && 'text-danger')}>{margin === null ? '—' : money(margin)}</dd></div>
                </dl>
              </motion.button>
            );
          })}
        </div>
      )}
      <BomDrawer bom={editing} onClose={() => setEditing(null)} />
    </>
  );
}

interface CompDraft { product: ProductLite | null; productId: string; name?: string; unit?: string; qtyMilli: number | null; scrapRate: number; unitCostMinor: number }

function BomDrawer({ bom, onClose }: { bom: Bom | 'new' | null; onClose: () => void }) {
  const qc = useQueryClient();
  const can = useCan();
  const editable = can('manufacturing.bom.manage');
  const [loaded, setLoaded] = useState<string | null>(null);
  const [product, setProduct] = useState<ProductLite | null>(null);
  const [productLabel, setProductLabel] = useState<string>('');
  const [productId, setProductId] = useState('');
  const [output, setOutput] = useState<number | null>(1000);
  const [comps, setComps] = useState<CompDraft[]>([]);
  const [ops, setOps] = useState<(Omit<Operation, 'costMinor'> & { costMinor: number | null })[]>([]);
  const [overhead, setOverhead] = useState<number | null>(0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const key = bom === 'new' ? 'new' : bom?._id ?? null;
  if (key !== loaded) {
    setLoaded(key);
    setErrors({});
    if (bom && bom !== 'new') {
      setProduct(null); setProductId(bom.productId); setProductLabel(bom.product?.name ?? bom.name); setOutput(bom.outputQtyMilli);
      setComps(bom.cost.lines.map((l) => ({ product: null, productId: String(l.productId), name: l.name, unit: l.unit, qtyMilli: l.qtyMilli, scrapRate: l.scrapRate ?? 0, unitCostMinor: l.unitCostMinor })));
      setOps(bom.operations.map((o) => ({ ...o }))); setOverhead(bom.overheadMinor);
    } else {
      setProduct(null); setProductId(''); setProductLabel(''); setOutput(1000); setComps([{ product: null, productId: '', qtyMilli: null, scrapRate: 0, unitCostMinor: 0 }]); setOps([]); setOverhead(0);
    }
  }
  const material = comps.reduce((a, c) => a + Math.round((c.unitCostMinor * Math.round(((c.qtyMilli ?? 0) * (10_000 + c.scrapRate)) / 10_000)) / 1000), 0);
  const conversion = ops.reduce((a, o) => a + (o.costMinor ?? 0), 0) + (overhead ?? 0);
  const unit = output ? Math.round(((material + conversion) * 1000) / output) : 0;
  const save = useMutation({
    mutationFn: () => tenantApi.post('/boms', {
      productId, outputQtyMilli: output, overheadMinor: overhead ?? 0,
      components: comps.filter((c) => c.productId).map((c) => ({ productId: c.productId, qtyMilli: c.qtyMilli, scrapRate: c.scrapRate })),
      operations: ops.filter((o) => o.name.trim()).map((o) => ({ name: o.name, workCentre: o.workCentre || undefined, minutes: o.minutes || 0, costMinor: o.costMinor ?? 0 })),
    }),
    onSuccess: () => (toast.success('BOM saved as a new version'), qc.invalidateQueries({ queryKey: ['boms'] }), onClose()),
    onError: (e) => (e instanceof ApiError && e.details?.fields ? (setErrors(e.details.fields), toast.error(e)) : toast.error(e)),
  });
  const setComp = (i: number, p: Partial<CompDraft>) => setComps(comps.map((c, j) => (j === i ? { ...c, ...p } : c)));
  const setOp = (i: number, p: Partial<(typeof ops)[number]>) => setOps(ops.map((o, j) => (j === i ? { ...o, ...p } : o)));
  return (
    <Drawer open={bom !== null} onClose={onClose} width={760} title={bom === 'new' ? 'New bill of materials' : `BOM · ${productLabel}`} subtitle="Costs use each material's moving average purchase cost."
      footer={editable ? <><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!productId || comps.some((c) => !c.productId || !c.qtyMilli)} loading={save.isPending} onClick={() => save.mutate()}>Save {bom === 'new' ? 'BOM' : 'new version'}</Button></> : <Button onClick={onClose}>Close</Button>}>
      <div className="space-y-5">
        <div className="grid grid-cols-[minmax(0,1fr)_180px] gap-3">
          <Field label="Finished product" error={errors.productId}>{(f) => bom === 'new' ? <ProductPicker id={f.id} kinds="finished_good,semi_finished,standard" value={product} onChange={(p) => (setProduct(p), setProductId(p?._id ?? ''))} /> : <div className="rounded-control border border-line bg-sunken/60 px-3 py-2">{productLabel}</div>}</Field>
          <Field label="Batch output">{(f) => <QtyInput {...f} unit={product?.unit} value={output} onChange={setOutput} />}</Field>
        </div>
        <section>
          <h3 className="mb-2 text-[13px] font-semibold">Components</h3>
          <div className="mb-1 grid grid-cols-[minmax(0,1fr)_110px_90px_90px_28px] gap-2 text-2xs font-semibold text-ink-3 uppercase"><span>Material</span><span>Qty / batch</span><span>Scrap</span><span className="text-right">Cost</span><span /></div>
          <ul className="space-y-2">
            {comps.map((c, i) => (
              <li key={i} className="grid grid-cols-[minmax(0,1fr)_110px_90px_90px_28px] items-center gap-2">
                {c.name && !c.product ? <div className="truncate rounded-control border border-line bg-sunken/60 px-3 py-2 text-[13px]">{c.name}</div>
                  : <ProductPicker kinds="raw_material,semi_finished,ingredient,standard" value={c.product} placeholder="Material" onChange={(p) => setComp(i, { product: p, productId: p?._id ?? '', name: undefined, unit: p?.unit, unitCostMinor: p?.avgCostMinor || p?.purchasePriceMinor || 0 })} />}
                <QtyInput aria-label="Quantity" unit={c.unit ?? c.product?.unit} value={c.qtyMilli} onChange={(v) => setComp(i, { qtyMilli: v })} />
                <RateInput value={c.scrapRate} onChange={(v) => setComp(i, { scrapRate: v })} />
                <span className="text-right text-[12.5px] tabular">{money(Math.round((c.unitCostMinor * Math.round(((c.qtyMilli ?? 0) * (10_000 + c.scrapRate)) / 10_000)) / 1000))}</span>
                <button aria-label="Remove component" className="text-ink-3 hover:text-danger" onClick={() => setComps(comps.filter((_, j) => j !== i))}><Trash2 className="size-4" /></button>
              </li>
            ))}
          </ul>
          {editable && <Button className="mt-2" size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => setComps([...comps, { product: null, productId: '', qtyMilli: null, scrapRate: 0, unitCostMinor: 0 }])}>Add component</Button>}
        </section>
        <section>
          <h3 className="mb-2 text-[13px] font-semibold">Operations</h3>
          {!ops.length && <p className="text-[12.5px] text-ink-3">Optional: cutting, assembly, finishing… Their cost is added as conversion cost.</p>}
          <ul className="space-y-2">
            {ops.map((o, i) => (
              <li key={i} className="grid grid-cols-[minmax(0,1fr)_1fr_90px_110px_28px] items-center gap-2">
                <Input aria-label="Operation" placeholder="Operation" value={o.name} onChange={(e) => setOp(i, { name: e.target.value })} />
                <Input aria-label="Work centre" placeholder="Work centre / machine" value={o.workCentre ?? ''} onChange={(e) => setOp(i, { workCentre: e.target.value })} />
                <Input aria-label="Minutes" type="number" min={0} placeholder="min" value={o.minutes || ''} onChange={(e) => setOp(i, { minutes: Number(e.target.value) || 0 })} />
                <MoneyInput aria-label="Cost per batch" value={o.costMinor} onChange={(v) => setOp(i, { costMinor: v })} />
                <button aria-label="Remove operation" className="text-ink-3 hover:text-danger" onClick={() => setOps(ops.filter((_, j) => j !== i))}><Trash2 className="size-4" /></button>
              </li>
            ))}
          </ul>
          {editable && <Button className="mt-2" size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => setOps([...ops, { name: '', workCentre: '', minutes: 0, costMinor: null }])}>Add operation</Button>}
        </section>
        <div className="grid grid-cols-[minmax(0,1fr)_200px] items-end gap-3">
          <div className="grid grid-cols-3 gap-2 rounded-[14px] bg-gradient-to-br from-brand-soft to-accent-soft p-3 text-center">
            <div><p className="text-2xs text-ink-3">Material</p><p className="font-semibold tabular">{money(material)}</p></div>
            <div><p className="text-2xs text-ink-3">Conversion</p><p className="font-semibold tabular">{money(conversion)}</p></div>
            <div><p className="text-2xs text-ink-3">Cost per unit</p><p className="text-[16px] font-semibold text-brand-strong tabular">{money(unit)}</p></div>
          </div>
          <Field label="Overhead per batch">{(f) => <MoneyInput {...f} value={overhead} onChange={setOverhead} />}</Field>
        </div>
      </div>
    </Drawer>
  );
}

// ================================================================ work orders

interface WOMaterial { productId: string; name: string; requiredQtyMilli: number; issuedQtyMilli: number; costMinor: number; availableMilli?: number }
interface WorkOrder { _id: string; number: string; branchId: string; warehouseId: string; bomId: string; productId: string; productName: string; plannedQtyMilli: number; producedQtyMilli: number; rejectedQtyMilli: number; status: 'planned' | 'released' | 'in_progress' | 'completed' | 'cancelled'; startDate?: string; dueDate?: string; workCentre?: string; materials: WOMaterial[]; operations: { name: string; workCentre?: string; done: boolean }[]; qc: { at: string; by: string; passedQtyMilli: number; rejectedQtyMilli: number; note?: string }[]; materialCostMinor: number; absorbedCostMinor: number; conversionCostMinor: number; note?: string; createdAt: string }

const WO_TONE: Record<string, 'neutral' | 'info' | 'warning' | 'positive' | 'danger'> = { planned: 'neutral', released: 'info', in_progress: 'warning', completed: 'positive', cancelled: 'danger' };
const WO_STEPS = ['planned', 'released', 'in_progress', 'completed'] as const;

export function WorkOrdersPage() {
  const can = useCan();
  const branchId = useTenant((s) => s.branchId);
  const [status, setStatus] = useState('planned,released,in_progress');
  const [pageNo, setPageNo] = useState(1);
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const list = useQuery({
    queryKey: ['work-orders', branchId, status, pageNo],
    queryFn: () => tenantApi.get<{ items: WorkOrder[]; total: number; limit: number }>('/work-orders', { branchId: branchId ?? undefined, status, page: pageNo }),
    placeholderData: (p) => p,
  });
  return (
    <>
      <PageHeader title="Work orders" description="Plan a batch, release it to the floor, issue material, record output after quality check. Stock and WIP accounts move automatically."
        actions={can('manufacturing.workorder.create') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>New work order</Button>} />
      <Panel flush>
        <div className="border-b border-line px-4 py-3">
          <Tabs value={status} onChange={(v) => (setStatus(v), setPageNo(1))} items={[{ value: 'planned,released,in_progress', label: 'Active' }, { value: 'planned', label: 'Planned' }, { value: 'in_progress', label: 'In progress' }, { value: 'completed', label: 'Completed' }, { value: 'cancelled', label: 'Cancelled' }]} />
        </div>
        {list.isLoading ? <TableSkeleton cols={6} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data!.items.length ? (
          <EmptyState icon={<Factory className="size-6" />} title="No work orders here" body="Create one from an active bill of materials." action={can('manufacturing.workorder.create') && <Button variant="primary" onClick={() => setCreating(true)}>New work order</Button>} />
        ) : (
          <Table>
            <thead><tr><Th>Number</Th><Th>Product</Th><Th>Progress</Th><Th>Due</Th><Th>Status</Th><Th align="right">Material issued</Th></tr></thead>
            <tbody>
              {list.data!.items.map((w) => {
                const done = Math.min(1, (w.producedQtyMilli + w.rejectedQtyMilli) / Math.max(1, w.plannedQtyMilli));
                const late = w.dueDate && new Date(w.dueDate) < new Date() && !['completed', 'cancelled'].includes(w.status);
                return (
                  <Tr key={w._id} onClick={() => setOpenId(w._id)}>
                    <Td className="font-mono whitespace-nowrap text-[12.5px]">{w.number}</Td>
                    <Td className="font-medium">{w.productName}</Td>
                    <Td>
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-28 overflow-hidden rounded-full bg-sunken"><motion.div initial={{ width: 0 }} animate={{ width: `${done * 100}%` }} className="h-full bg-gradient-to-r from-brand to-accent" /></div>
                        <span className="text-[12px] text-ink-2 tabular">{qty(w.producedQtyMilli)} / {qty(w.plannedQtyMilli)}</span>
                      </div>
                    </Td>
                    <Td className={cn(late ? 'font-semibold text-danger' : 'text-ink-2')}>{date(w.dueDate)}</Td>
                    <Td><Badge tone={WO_TONE[w.status]}>{w.status.replace('_', ' ')}</Badge></Td>
                    <Td align="right">{money(w.materialCostMinor)}</Td>
                  </Tr>
                );
              })}
            </tbody>
          </Table>
        )}
        {list.data && <Pager page={pageNo} total={list.data.total} limit={list.data.limit} onPage={setPageNo} />}
      </Panel>
      <NewWorkOrder open={creating} onClose={() => setCreating(false)} onCreated={setOpenId} branchId={branchId} />
      <WorkOrderDrawer id={openId} onClose={() => setOpenId(null)} />
    </>
  );
}

function NewWorkOrder({ open, onClose, onCreated, branchId }: { open: boolean; onClose: () => void; onCreated: (id: string) => void; branchId: string | null }) {
  const qc = useQueryClient();
  const boms = useQuery({ queryKey: ['boms'], queryFn: () => tenantApi.get<{ items: Bom[] }>('/boms'), enabled: open });
  const whs = useQuery({ queryKey: ['warehouses', branchId], queryFn: () => tenantApi.get<{ items: { _id: string; name: string }[] }>('/warehouses', { branchId: branchId ?? undefined }), enabled: open });
  const [f, setF] = useState({ bomId: '', qty: 1000 as number | null, warehouseId: '', dueDate: '', workCentre: '', note: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const bom = boms.data?.items.find((b) => b._id === f.bomId);
  const create = useMutation({
    mutationFn: () => tenantApi.post<WorkOrder>('/work-orders', { branchId, bomId: f.bomId, plannedQtyMilli: f.qty, warehouseId: f.warehouseId || undefined, dueDate: f.dueDate || undefined, workCentre: f.workCentre || undefined, note: f.note || undefined }),
    onSuccess: (w) => (toast.success(`${w.number} planned`), qc.invalidateQueries({ queryKey: ['work-orders'] }), onClose(), onCreated(w._id)),
    onError: (e) => (e instanceof ApiError && e.details?.fields ? setErrors(e.details.fields) : toast.error(e)),
  });
  const scale = bom && f.qty ? f.qty / bom.outputQtyMilli : 0;
  return (
    <Dialog open={open} onClose={onClose} wide title="Plan a work order"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!f.bomId || !f.qty} loading={create.isPending} onClick={() => create.mutate()}>Plan</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Product (active BOM)" className="col-span-2" error={errors.bomId}>{(p) => (
          <Select {...p} value={f.bomId} onChange={(e) => setF({ ...f, bomId: e.target.value })}>
            <option value="">{boms.isLoading ? 'Loading…' : boms.data?.items.length ? 'Choose…' : 'No BOMs yet — create one first'}</option>
            {boms.data?.items.map((b) => <option key={b._id} value={b._id}>{b.product?.name ?? b.name} · v{b.version}</option>)}
          </Select>
        )}</Field>
        <Field label="Quantity to make" error={errors.plannedQtyMilli}>{(p) => <QtyInput {...p} unit={bom?.product?.unit} value={f.qty} onChange={(v) => setF({ ...f, qty: v })} />}</Field>
        <Field label="Warehouse" optional hint="Default: branch main store">{(p) => (
          <Select {...p} value={f.warehouseId} onChange={(e) => setF({ ...f, warehouseId: e.target.value })}>
            <option value="">Default</option>{whs.data?.items.map((w) => <option key={w._id} value={w._id}>{w.name}</option>)}
          </Select>
        )}</Field>
        <Field label="Due date" optional>{(p) => <Input {...p} type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} />}</Field>
        <Field label="Work centre" optional>{(p) => <Input {...p} value={f.workCentre} onChange={(e) => setF({ ...f, workCentre: e.target.value })} />}</Field>
      </div>
      {bom && !!scale && (
        <div className="mt-4 rounded-[12px] bg-sunken/60 p-3">
          <p className="mb-1.5 text-[12px] font-semibold text-ink-3 uppercase">Material needed (incl. scrap)</p>
          <ul className="grid grid-cols-2 gap-x-6 gap-y-1 text-[12.5px]">
            {bom.cost.lines.map((l) => <li key={String(l.productId)} className="flex justify-between"><span>{l.name}</span><span className="tabular">{qty(Math.round(l.grossQtyMilli * scale), l.unit)}</span></li>)}
          </ul>
          <p className="mt-2 text-[12.5px]">Estimated cost <b className="tabular">{money(Math.round((bom.cost.materialMinor + bom.cost.conversionMinor) * scale))}</b></p>
        </div>
      )}
    </Dialog>
  );
}

function WorkOrderDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const can = useCan();
  const qc = useQueryClient();
  const wo = useQuery({ queryKey: ['work-order', id], queryFn: () => tenantApi.get<WorkOrder>(`/work-orders/${id}`), enabled: Boolean(id) });
  const [good, setGood] = useState<number | null>(null);
  const [rejected, setRejected] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [complete, setComplete] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const refresh = () => (qc.invalidateQueries({ queryKey: ['work-order', id] }), qc.invalidateQueries({ queryKey: ['work-orders'] }));
  const act = useMutation({
    mutationFn: ({ path, body }: { path: string; body?: unknown }) => tenantApi.post(`/work-orders/${id}/${path}`, body ?? {}),
    onSuccess: (_d, v) => {
      void refresh();
      toast.success({ release: 'Released to the floor', issue: 'Material issued from stock', produce: 'Output recorded', cancel: 'Work order cancelled' }[v.path.split('/')[0]!] ?? 'Updated');
      if (v.path === 'produce') { setGood(null); setRejected(null); setNote(''); setComplete(false); }
      if (v.path === 'cancel') setConfirmCancel(false);
    },
    onError: toast.error,
  });
  const w = wo.data;
  const step = w ? WO_STEPS.indexOf(w.status as (typeof WO_STEPS)[number]) : -1;
  const shortage = w?.materials.filter((m) => (m.availableMilli ?? 0) < m.requiredQtyMilli - m.issuedQtyMilli) ?? [];
  return (
    <Drawer open={Boolean(id)} onClose={onClose} width={720} title={w ? `${w.number} · ${w.productName}` : 'Work order'} subtitle={w ? `Plan ${qty(w.plannedQtyMilli)} · created ${date(w.createdAt)}${w.workCentre ? ` · ${w.workCentre}` : ''}` : undefined}
      footer={w && <>
        {can('manufacturing.workorder.approve') && ['planned', 'released'].includes(w.status) && <Button variant="danger" className="mr-auto" icon={<Ban className="size-4" />} onClick={() => setConfirmCancel(true)}>Cancel</Button>}
        {w.status === 'planned' && can('manufacturing.workorder.approve') && <Button variant="primary" icon={<Play className="size-4" />} loading={act.isPending} onClick={() => act.mutate({ path: 'release' })}>Release to floor</Button>}
        {['released', 'in_progress'].includes(w.status) && can('manufacturing.workorder.edit') && w.materials.some((m) => m.issuedQtyMilli < m.requiredQtyMilli) && <Button variant={w.status === 'released' ? 'primary' : 'secondary'} icon={<PackageMinus className="size-4" />} loading={act.isPending} onClick={() => act.mutate({ path: 'issue' })}>Issue remaining material</Button>}
        <Button onClick={onClose}>Close</Button>
      </>}>
      {wo.isLoading ? <Skeleton className="h-64" /> : wo.isError ? <ErrorState error={wo.error} onRetry={() => wo.refetch()} /> : w && (
        <div className="space-y-5">
          {w.status === 'cancelled' ? <Badge tone="danger">Cancelled</Badge> : (
            <ol className="flex items-center gap-1">
              {WO_STEPS.map((s, i) => (
                <li key={s} className="flex flex-1 items-center gap-1">
                  <span className={cn('flex size-6 items-center justify-center rounded-full text-[11px] font-bold', i <= step ? 'brand-gradient text-white' : 'bg-sunken text-ink-3')}>{i < step || w.status === 'completed' ? '✓' : i + 1}</span>
                  <span className={cn('text-[12px] capitalize', i <= step ? 'font-medium' : 'text-ink-3')}>{s.replace('_', ' ')}</span>
                  {i < WO_STEPS.length - 1 && <span className={cn('h-px flex-1', i < step ? 'bg-brand' : 'bg-line-strong')} />}
                </li>
              ))}
            </ol>
          )}
          <section>
            <h3 className="mb-2 text-[13px] font-semibold">Materials</h3>
            {w.status === 'released' && shortage.length > 0 && <p className="mb-2 rounded-[10px] bg-warning-soft px-3 py-2 text-[12.5px] text-warning">Short in this warehouse: {shortage.map((m) => m.name).join(', ')}. Issuing will fail for items without enough stock.</p>}
            <Table>
              <thead><tr><Th>Material</Th><Th align="right">Required</Th><Th align="right">Issued</Th><Th align="right">In stock</Th><Th align="right">Cost</Th></tr></thead>
              <tbody>{w.materials.map((m) => (
                <Tr key={String(m.productId)}>
                  <Td>{m.name}</Td><Td align="right">{qty(m.requiredQtyMilli)}</Td>
                  <Td align="right" className={m.issuedQtyMilli >= m.requiredQtyMilli ? 'text-positive' : ''}>{qty(m.issuedQtyMilli)}</Td>
                  <Td align="right" className={cn((m.availableMilli ?? 0) < m.requiredQtyMilli - m.issuedQtyMilli && 'font-semibold text-danger')}>{qty(m.availableMilli)}</Td>
                  <Td align="right">{money(m.costMinor)}</Td>
                </Tr>
              ))}</tbody>
            </Table>
            <p className="mt-1.5 text-[12px] text-ink-3">Batch-tracked materials are issued first-expiry-first-out.</p>
          </section>
          {!!w.operations.length && (
            <section>
              <h3 className="mb-2 text-[13px] font-semibold">Operations</h3>
              <ul className="space-y-1">
                {w.operations.map((o, i) => (
                  <li key={i}>
                    <button disabled={!['released', 'in_progress'].includes(w.status) || !can('manufacturing.workorder.edit')} onClick={() => act.mutate({ path: `operations/${i}`, body: { done: !o.done } })}
                      className="flex w-full items-center gap-2 rounded-[10px] px-2 py-1.5 text-left text-[13px] hover:bg-sunken disabled:cursor-default disabled:hover:bg-transparent">
                      {o.done ? <CheckCircle2 className="size-4 text-positive" /> : <Circle className="size-4 text-ink-3" />}
                      <span className={cn(o.done && 'text-ink-3 line-through')}>{o.name}</span>{o.workCentre && <span className="text-2xs text-ink-3">· {o.workCentre}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {w.status === 'in_progress' && can('manufacturing.workorder.edit') && (
            <section className="rounded-[14px] border border-brand/20 bg-brand-soft/40 p-3">
              <h3 className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold"><ClipboardCheck className="size-4 text-brand" /> Record output after QC</h3>
              <div className="grid grid-cols-3 gap-2">
                <Field label="Passed QC">{(f) => <QtyInput {...f} value={good} onChange={setGood} />}</Field>
                <Field label="Rejected">{(f) => <QtyInput {...f} value={rejected} onChange={setRejected} />}</Field>
                <Field label="QC note" optional>{(f) => <Input {...f} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
              </div>
              <div className="mt-2 flex items-center justify-between">
                <Checkbox checked={complete} onChange={(e) => setComplete(e.target.checked)} label="This completes the work order" description="Absorbs all remaining material cost into this output" />
                <Button variant="primary" disabled={!good && !rejected && !complete} loading={act.isPending} onClick={() => act.mutate({ path: 'produce', body: { goodQtyMilli: good ?? 0, rejectedQtyMilli: rejected ?? 0, note: note || undefined, complete } })}>Record</Button>
              </div>
            </section>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Panel title="Cost">
              <Meta items={[
                ['Material issued', money(w.materialCostMinor)],
                ['Absorbed into output', money(w.absorbedCostMinor)],
                ['Still in WIP', money(w.materialCostMinor - w.absorbedCostMinor)],
                ['Planned conversion', money(w.conversionCostMinor)],
                ['Good output', qty(w.producedQtyMilli)],
                ['Rejected', w.rejectedQtyMilli ? `${qty(w.rejectedQtyMilli)} (${pct(Math.round((w.rejectedQtyMilli * 10_000) / Math.max(1, w.producedQtyMilli + w.rejectedQtyMilli)))})` : '0'],
              ]} />
            </Panel>
            <Panel title="Quality log">
              {!w.qc.length ? <p className="text-[13px] text-ink-3">No output recorded yet.</p> : (
                <ul className="space-y-1.5 text-[12.5px]">{w.qc.map((q, i) => <li key={i}><b className="text-positive">{qty(q.passedQtyMilli)} ok</b>{q.rejectedQtyMilli ? <b className="text-danger"> · {qty(q.rejectedQtyMilli)} rejected</b> : ''} <span className="text-ink-3">· {q.by} · {date(q.at)}</span>{q.note && <p className="text-ink-3">{q.note}</p>}</li>)}</ul>
              )}
            </Panel>
          </div>
        </div>
      )}
      <Dialog open={confirmCancel} onClose={() => setConfirmCancel(false)} title="Cancel this work order?" tone="danger"
        footer={<><Button onClick={() => setConfirmCancel(false)}>Keep</Button><Button variant="danger" loading={act.isPending} onClick={() => act.mutate({ path: 'cancel' })}>Cancel work order</Button></>}>
        Only planned or released orders without issued material can be cancelled.
      </Dialog>
    </Drawer>
  );
}

