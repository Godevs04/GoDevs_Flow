import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRightLeft, Check, PackageMinus, PackageOpen, Plus, ShoppingCart, Trash2, Undo2, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { ApiError, tenantApi } from '../../../lib/api';
import { date, money } from '../../../lib/format';
import { useCan } from '../../../lib/session';
import { Badge, Button, Dialog, Drawer, EmptyState, ErrorState, Field, Input, MoneyInput, PageHeader, Panel, PartyPicker, ProductPicker, QtyInput, Select, Table, TableSkeleton, Tabs, Td, Th, Tr, qty, toast, type PartyLite, type ProductLite, type Tone } from '../../../ui';
import { newKey } from '../restaurant/payments';
import { ProjectSelect, ReasonDialog, isoDay, useProjects, type ProjectLite } from '../projects/shared';

/** Per line: requested, put on a PO or transfer so far, actually received at site, and what is still to be arranged. */
interface MrLine { productId: string; name: string; sku?: string; unit?: string; qtyMilli: number; note?: string; orderedMilli?: number; receivedMilli?: number; outstandingMilli?: number }
interface Mr { _id: string; number: string; projectId: string; project?: { code: string; name: string }; warehouseId: string; requiredBy?: string; lines: MrLine[]; status: string; note?: string; decisionNote?: string; requestedBy?: { name: string }; approvedBy?: { name: string }; createdAt: string; fulfilments: { kind: 'purchase_order' | 'transfer'; id: string; number: string; at: string }[] }
interface Issue { _id: string; number: string; projectId: string; project?: { code: string }; date: string; activity?: string; lines: { name: string; unit?: string; qtyMilli: number; valueMinor?: number }[]; valueMinor?: number; note?: string; status?: 'posted' | 'reversed'; reversal?: { reason: string; at: string } }

const MR_STATUS: Record<string, { label: string; tone: Tone }> = {
  submitted: { label: 'Awaiting approval', tone: 'warning' }, approved: { label: 'Approved', tone: 'info' }, rejected: { label: 'Rejected', tone: 'danger' },
  partly_ordered: { label: 'Partly ordered', tone: 'info' }, ordered: { label: 'Ordered / sent', tone: 'brand' }, closed: { label: 'Closed', tone: 'positive' }, cancelled: { label: 'Cancelled', tone: 'neutral' },
};
interface Row { product: ProductLite | null; qtyMilli: number | null; priceMinor?: number | null }

export function MaterialsPage() {
  const can = useCan();
  const [tab, setTab] = useState<'requests' | 'site'>('requests');
  const [projectId, setProjectId] = useState('');
  return (
    <>
      <PageHeader title="Site materials" description="Sites raise material requests; an approver sends stock from the central store by transfer or orders it on a purchase order delivered to the site. What is used at site is issued from site stock and charged to the project." />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Tabs value={tab} onChange={setTab} items={[{ value: 'requests', label: 'Material requests' }, { value: 'site', label: 'Site stock & consumption' }]} />
        <div className="w-72"><ProjectSelect kind="construction" value={projectId} onChange={(id) => setProjectId(id)} all="All construction projects" /></div>
      </div>
      {tab === 'requests' ? <Requests projectId={projectId} /> : <SiteStock projectId={projectId} canIssue={can('construction.material.create')} />}
    </>
  );
}

function Requests({ projectId }: { projectId: string }) {
  const can = useCan();
  const [status, setStatus] = useState('submitted,approved,partly_ordered,ordered');
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<Mr | null>(null);
  const list = useQuery({ queryKey: ['construction', 'mr', projectId, status], queryFn: () => tenantApi.get<{ items: Mr[] }>('/construction/material-requests', { projectId: projectId || undefined, status }) });
  const items = list.data?.items ?? [];
  return (
    <Panel flush title={<Select aria-label="Filter requests" className="w-52" value={status} onChange={(e) => setStatus(e.target.value)}><option value="submitted,approved,partly_ordered,ordered">Open requests</option><option value="submitted">Awaiting approval</option><option value="closed,rejected,cancelled">Closed & rejected</option><option value="">All</option></Select>}
      actions={can('construction.material.create') && <Button size="sm" variant="primary" icon={<Plus className="size-3.5" />} onClick={() => setCreating(true)}>Request materials</Button>}>
      {list.isLoading ? <TableSkeleton rows={5} cols={5} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !items.length ? (
        <EmptyState icon={<PackageOpen className="size-6" />} title="No material requests" body="The site raises a request for what it needs; the store or purchase team fulfils it." />
      ) : (
        <Table>
          <thead><tr><Th>Request</Th><Th>Project</Th><Th>Materials</Th><Th>Needed by</Th><Th>Status</Th><Th>Fulfilled by</Th></tr></thead>
          <tbody>{items.map((m) => (
            <Tr key={m._id} onClick={() => setOpen(m)}>
              <Td className="whitespace-nowrap"><span className="font-mono text-[12px]">{m.number}</span><span className="block text-2xs text-ink-3">{m.requestedBy?.name} · {date(m.createdAt)}</span></Td>
              <Td className="text-[12.5px]">{m.project?.code}</Td>
              <Td className="max-w-[300px] text-[12.5px]">{m.lines.slice(0, 3).map((l) => `${l.name} × ${qty(l.qtyMilli, l.unit)}`).join(', ')}{m.lines.length > 3 && ` +${m.lines.length - 3} more`}</Td>
              <Td className="text-[12.5px]">{date(m.requiredBy)}</Td>
              <Td><Badge tone={MR_STATUS[m.status]?.tone}>{MR_STATUS[m.status]?.label}</Badge></Td>
              <Td className="text-[12px]">{m.fulfilments.map((f) => <span key={f.number} className="mr-1 inline-flex items-center gap-1 font-mono">{f.kind === 'transfer' ? <ArrowRightLeft className="size-3" /> : <ShoppingCart className="size-3" />}{f.number}</span>)}</Td>
            </Tr>
          ))}</tbody>
        </Table>
      )}
      {creating && <NewRequest initialProject={projectId} onClose={() => setCreating(false)} />}
      {open && <RequestDrawer mr={open} onClose={() => setOpen(null)} />}
    </Panel>
  );
}

function NewRequest({ initialProject, onClose }: { initialProject: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [projectId, setProjectId] = useState(initialProject);
  const [requiredBy, setRequiredBy] = useState('');
  const [note, setNote] = useState('');
  const [rows, setRows] = useState<Row[]>([{ product: null, qtyMilli: null }]);
  const save = useMutation({
    mutationFn: () => tenantApi.post<Mr>('/construction/material-requests', { projectId, requiredBy: requiredBy || undefined, note: note || undefined, lines: rows.filter((r) => r.product && r.qtyMilli).map((r) => ({ productId: r.product!._id, qtyMilli: r.qtyMilli })) }),
    onSuccess: (m) => (toast.success(`${m.number} raised`), qc.invalidateQueries({ queryKey: ['construction'] }), onClose()),
    onError: toast.error,
  });
  return (
    <Drawer open onClose={onClose} width={620} title="Request materials for site" subtitle="Goes to the approver; nothing moves until it is approved."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={!projectId || !rows.some((r) => r.product && r.qtyMilli)} onClick={() => save.mutate()}>Submit request</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Project" className="col-span-2">{(p) => <ProjectSelect id={p.id} kind="construction" requireSite value={projectId} onChange={setProjectId} />}</Field>
        <Field label="Needed by" optional>{(p) => <Input {...p} type="date" min={isoDay()} value={requiredBy} onChange={(e) => setRequiredBy(e.target.value)} />}</Field>
        <Field label="Note" optional>{(p) => <Input {...p} value={note} onChange={(e) => setNote(e.target.value)} placeholder="For first floor slab" />}</Field>
      </div>
      <LineEditor rows={rows} onChange={setRows} />
    </Drawer>
  );
}

function LineEditor({ rows, onChange, withPrice }: { rows: Row[]; onChange: (r: Row[]) => void; withPrice?: boolean }) {
  const set = (i: number, p: Partial<Row>) => onChange(rows.map((r, k) => (k === i ? { ...r, ...p } : r)));
  return (
    <div className="mt-4">
      <h3 className="mb-2 text-[13px] font-semibold">Materials</h3>
      <ul className="space-y-2">{rows.map((r, i) => (
        <li key={i} className={withPrice ? 'grid grid-cols-[minmax(0,1fr)_110px_130px_28px] items-center gap-2' : 'grid grid-cols-[minmax(0,1fr)_130px_28px] items-center gap-2'}>
          <ProductPicker value={r.product} onChange={(p) => set(i, { product: p, priceMinor: p?.purchasePriceMinor ?? r.priceMinor })} placeholder="Cement, steel, sand…" />
          <QtyInput aria-label="Quantity" unit={r.product?.unit} value={r.qtyMilli} onChange={(v) => set(i, { qtyMilli: v })} />
          {withPrice && <MoneyInput aria-label="Rate" value={r.priceMinor} onChange={(v) => set(i, { priceMinor: v })} />}
          <button aria-label="Remove line" className="text-ink-3 hover:text-danger disabled:opacity-30" disabled={rows.length === 1} onClick={() => onChange(rows.filter((_, k) => k !== i))}><Trash2 className="size-4" /></button>
        </li>
      ))}</ul>
      <Button className="mt-2" size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => onChange([...rows, { product: null, qtyMilli: null }])}>Add line</Button>
    </div>
  );
}

function RequestDrawer({ mr, onClose }: { mr: Mr; onClose: () => void }) {
  const can = useCan();
  const qc = useQueryClient();
  const [fulfil, setFulfil] = useState<'transfer' | 'purchase_order' | null>(null);
  const [note, setNote] = useState('');
  const act = useMutation({
    mutationFn: (a: 'approve' | 'reject' | 'close') => tenantApi.post(`/construction/material-requests/${mr._id}/${a}`, { note: note || undefined }),
    onSuccess: (_d, a) => (toast.success(a === 'approve' ? 'Approved' : a === 'reject' ? 'Rejected' : 'Closed'), qc.invalidateQueries({ queryKey: ['construction'] }), onClose()),
    onError: toast.error,
  });
  const approver = can('construction.material.approve');
  const outstanding = mr.lines.some((l) => (l.outstandingMilli ?? l.qtyMilli) > 0);
  return (
    <Drawer open onClose={onClose} width={620} title={mr.number} subtitle={`${mr.project?.code} · ${mr.project?.name ?? ''}`}
      footer={<>
        {approver && mr.status === 'submitted' && <><Button variant="danger" className="mr-auto" icon={<X className="size-4" />} loading={act.isPending && act.variables === 'reject'} onClick={() => act.mutate('reject')}>Reject</Button><Button variant="primary" icon={<Check className="size-4" />} loading={act.isPending && act.variables === 'approve'} onClick={() => act.mutate('approve')}>Approve</Button></>}
        {approver && ['approved', 'partly_ordered', 'ordered'].includes(mr.status) && <>
          {mr.status !== 'approved' && <Button className="mr-auto" loading={act.isPending} onClick={() => act.mutate('close')}>{mr.status === 'ordered' ? 'Mark fulfilled' : 'Close the rest'}</Button>}
          {outstanding && can('inventory.transfer.create') && <Button icon={<ArrowRightLeft className="size-4" />} onClick={() => setFulfil('transfer')}>Send from store</Button>}
          {outstanding && can('purchasing.order.create') && <Button variant="primary" icon={<ShoppingCart className="size-4" />} onClick={() => setFulfil('purchase_order')}>Order from supplier</Button>}
        </>}
        {!approver && <Button onClick={onClose}>Close</Button>}
      </>}>
      <div className="space-y-4">
        <div className="flex flex-wrap gap-1.5"><Badge tone={MR_STATUS[mr.status]?.tone}>{MR_STATUS[mr.status]?.label}</Badge>{mr.requiredBy && <Badge>Needed by {date(mr.requiredBy)}</Badge>}<Badge>Raised by {mr.requestedBy?.name}</Badge>{mr.approvedBy && <Badge tone="info">Decided by {mr.approvedBy.name}</Badge>}</div>
        {mr.note && <p className="text-[13px]">{mr.note}</p>}
        {mr.decisionNote && <p className="text-[13px] text-ink-2">Decision note: {mr.decisionNote}</p>}
        <Table>
          <thead><tr><Th>Material</Th><Th align="right">Requested</Th><Th align="right">Ordered / sent</Th><Th align="right">Received at site</Th><Th align="right">Still to arrange</Th></tr></thead>
          <tbody>{mr.lines.map((l) => (
            <Tr key={l.productId}>
              <Td>{l.name}<span className="ml-1 font-mono text-2xs text-ink-3">{l.sku}</span></Td>
              <Td align="right">{qty(l.qtyMilli, l.unit)}</Td>
              <Td align="right" className="text-[12.5px]">{qty(l.orderedMilli ?? 0, l.unit)}</Td>
              <Td align="right" className="text-[12.5px]">{qty(l.receivedMilli ?? 0, l.unit)}</Td>
              <Td align="right" className={(l.outstandingMilli ?? l.qtyMilli) > 0 ? 'font-medium text-warning' : 'text-ink-3'}>{qty(l.outstandingMilli ?? l.qtyMilli, l.unit)}</Td>
            </Tr>
          ))}</tbody>
        </Table>
        {!!mr.fulfilments.length && (
          <div><h3 className="mb-1 text-[13px] font-semibold">Fulfilment</h3>
            <ul className="space-y-1 text-[13px]">{mr.fulfilments.map((f) => (
              <li key={f.number} className="flex items-center gap-2">{f.kind === 'transfer' ? <ArrowRightLeft className="size-3.5 text-accent" /> : <ShoppingCart className="size-3.5 text-brand" />}
                {f.kind === 'transfer' ? 'Transfer' : 'Purchase order'} <Link className="font-mono text-brand hover:underline" to={f.kind === 'transfer' ? '/app/stock/transfers' : `/app/purchase-orders/${f.id}`}>{f.number}</Link><span className="text-ink-3">· {date(f.at)}</span>
              </li>
            ))}</ul>
            <p className="mt-1 text-2xs text-ink-3">Transfers are received at site from Stock → Transfers; purchase orders are received at site from Purchases.</p>
          </div>
        )}
        {approver && mr.status === 'submitted' && <Field label="Decision note" optional>{(p) => <Input {...p} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>}
      </div>
      {fulfil && <Fulfil mr={mr} via={fulfil} onClose={() => setFulfil(null)} onDone={onClose} />}
    </Drawer>
  );
}

function Fulfil({ mr, via, onClose, onDone }: { mr: Mr; via: 'transfer' | 'purchase_order'; onClose: () => void; onDone: () => void }) {
  const qc = useQueryClient();
  const projects = useProjects('construction');
  const project = projects.data?.items.find((p: ProjectLite) => p._id === mr.projectId);
  const warehouses = useQuery({ queryKey: ['warehouses', project?.branchId], queryFn: () => tenantApi.get<{ items: { _id: string; name: string; type?: string }[] }>('/warehouses', { branchId: project?.branchId }), enabled: Boolean(project) });
  const sources = (warehouses.data?.items ?? []).filter((w) => w._id !== mr.warehouseId);
  const [from, setFrom] = useState('');
  const source = from || sources[0]?._id || '';
  const [supplier, setSupplier] = useState<PartyLite | null>(null);
  const [expected, setExpected] = useState(mr.requiredBy?.slice(0, 10) ?? '');
  const [lines, setLines] = useState(() => mr.lines.map((l) => ({ ...l, left: l.outstandingMilli ?? l.qtyMilli, take: (l.outstandingMilli ?? l.qtyMilli) || null, price: null as number | null })));
  const tooMuch = lines.some((l) => (l.take ?? 0) > l.left);
  const productPrices = useQuery({ queryKey: ['mr-prices', mr._id], queryFn: async () => Promise.all(mr.lines.map((l) => tenantApi.get<{ product: { purchasePriceMinor?: number; avgCostMinor?: number } }>(`/products/${l.productId}`).then((r) => r.product.purchasePriceMinor ?? r.product.avgCostMinor ?? 0).catch(() => 0))), enabled: via === 'purchase_order' });
  const prices = useMemo(() => productPrices.data ?? [], [productPrices.data]);
  const [key] = useState(newKey);
  const go = useMutation({
    mutationFn: () => tenantApi.post<{ document: { number?: string; status?: string } }>(`/construction/material-requests/${mr._id}/fulfil`, via === 'transfer'
      ? { via, fromWarehouseId: source, lines: lines.filter((l) => l.take).map((l) => ({ productId: l.productId, qtyMilli: l.take })) }
      : { via, supplierId: supplier?._id, expectedDate: expected || undefined, lines: lines.filter((l) => l.take).map((l, i) => ({ productId: l.productId, qtyMilli: l.take, unitPriceMinor: l.price ?? prices[i] ?? 0 })) }, { 'idempotency-key': key }),
    onSuccess: (r) => {
      toast.success(via === 'transfer' ? `Transfer ${r.document.number ?? ''} dispatched to site` : `Purchase order ${r.document.number ?? ''} raised${r.document.status === 'pending_approval' ? ' — awaiting PO approval' : ''}`);
      void qc.invalidateQueries({ queryKey: ['construction'] });
      onClose(); onDone();
    },
    onError: (e) => toast.error(e instanceof ApiError ? e : (e as Error)),
  });
  return (
    <Dialog open onClose={onClose} wide title={via === 'transfer' ? `Send ${mr.number} from the store` : `Order ${mr.number} from a supplier`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={go.isPending} disabled={tooMuch || !lines.some((l) => l.take) || (via === 'transfer' ? !source : !supplier)} onClick={() => go.mutate()}>{via === 'transfer' ? 'Dispatch transfer' : 'Raise purchase order'}</Button></>}>
      <div className="space-y-3">
        {via === 'transfer'
          ? <Field label="From store">{(p) => <Select {...p} value={source} onChange={(e) => setFrom(e.target.value)}>{sources.map((w) => <option key={w._id} value={w._id}>{w.name}</option>)}</Select>}</Field>
          : <div className="grid grid-cols-2 gap-3"><Field label="Supplier">{(p) => <PartyPicker kind="suppliers" id={p.id} value={supplier} onChange={setSupplier} />}</Field><Field label="Expected delivery" optional>{(p) => <Input {...p} type="date" value={expected} onChange={(e) => setExpected(e.target.value)} />}</Field></div>}
        <Table>
          <thead><tr><Th>Material</Th><Th align="right">Requested</Th><Th align="right">Still to arrange</Th><Th align="right">{via === 'transfer' ? 'Send now' : 'Order'}</Th>{via === 'purchase_order' && <Th align="right">Rate (before GST)</Th>}</tr></thead>
          <tbody>{lines.map((l, i) => (
            <Tr key={l.productId}>
              <Td className="text-[13px]">{l.name}</Td>
              <Td align="right" className="text-[12.5px]">{qty(l.qtyMilli, l.unit)}</Td>
              <Td align="right" className="text-[12.5px]">{qty(l.left, l.unit)}</Td>
              <Td align="right"><QtyInput className="ml-auto w-28" aria-label={`Quantity of ${l.name}`} invalid={(l.take ?? 0) > l.left} value={l.take} onChange={(v) => setLines(lines.map((x, k) => (k === i ? { ...x, take: v } : x)))} /></Td>
              {via === 'purchase_order' && <Td align="right"><MoneyInput className="ml-auto w-32" aria-label={`Rate of ${l.name}`} value={l.price ?? prices[i] ?? null} onChange={(v) => setLines(lines.map((x, k) => (k === i ? { ...x, price: v } : x)))} /></Td>}
            </Tr>
          ))}</tbody>
        </Table>
        <p className="text-[12px] text-ink-3">{via === 'transfer' ? 'Stock leaves the store now and arrives at site when the site receives the transfer.' : 'The order is delivered to the site store; GST is worked out on the purchase order.'}</p>
      </div>
    </Dialog>
  );
}

function SiteStock({ projectId, canIssue }: { projectId: string; canIssue: boolean }) {
  const projects = useProjects('construction');
  const sited = (projects.data?.items ?? []).filter((p) => p.site?.warehouseId);
  const pid = projectId || sited[0]?._id || '';
  const project = sited.find((p) => p._id === pid);
  const stock = useQuery({ queryKey: ['construction', 'site-stock', pid], queryFn: () => tenantApi.get<{ items: { productId: string; name: string; sku: string; unit: string; qtyMilli: number; valueMinor?: number }[] }>(`/construction/projects/${pid}/site-stock`), enabled: Boolean(project) });
  const issues = useQuery({ queryKey: ['construction', 'issues', pid], queryFn: () => tenantApi.get<{ items: Issue[] }>('/construction/issues', { projectId: pid }), enabled: Boolean(pid) });
  const [issuing, setIssuing] = useState(false);
  const [reversing, setReversing] = useState<Issue | null>(null);
  const canReverse = useCan()('construction.material.void');
  if (projects.isLoading) return <TableSkeleton rows={5} cols={4} />;
  if (!project) return <Panel><EmptyState icon={<PackageOpen className="size-6" />} title={projectId ? 'This project has no site store yet' : 'No site stores yet'} body="Set up the site store from the Site dashboard first." /></Panel>;
  return (
    <div className="grid gap-4 lg:grid-cols-[420px_1fr]">
      <Panel flush title={`Stock at ${project.site?.name ?? project.code}`} actions={canIssue && <Button size="sm" variant="primary" icon={<PackageMinus className="size-3.5" />} onClick={() => setIssuing(true)} disabled={!stock.data?.items.some((x) => x.qtyMilli > 0)}>Record consumption</Button>}>
        {stock.isLoading ? <TableSkeleton rows={5} cols={2} /> : stock.isError ? <ErrorState error={stock.error} onRetry={() => stock.refetch()} /> : !stock.data?.items.length ? <EmptyState title="Nothing at site" body="Stock arrives when a transfer or purchase is received into the site store." /> : (
          <Table>
            <thead><tr><Th>Material</Th><Th align="right">On hand</Th>{stock.data.items[0]?.valueMinor !== undefined && <Th align="right">Value</Th>}</tr></thead>
            <tbody>{stock.data.items.map((s) => <Tr key={s.productId}><Td className="text-[13px]">{s.name}</Td><Td align="right" className={s.qtyMilli < 0 ? 'text-danger' : ''}>{qty(s.qtyMilli, s.unit)}</Td>{s.valueMinor !== undefined && <Td align="right" className="text-[12.5px]">{money(s.valueMinor)}</Td>}</Tr>)}</tbody>
          </Table>
        )}
      </Panel>
      <Panel flush title="Consumption issued to the project">
        {issues.isLoading ? <TableSkeleton rows={5} cols={4} /> : !issues.data?.items.length ? <EmptyState title="No consumption recorded" body="Record what was used each day; it leaves site stock at average cost and is charged to the project." /> : (
          <Table>
            <thead><tr><Th>Date</Th><Th>Issue</Th><Th>Activity</Th><Th>Materials</Th>{issues.data.items[0]?.valueMinor !== undefined && <Th align="right">Cost</Th>}<Th /></tr></thead>
            <tbody>{issues.data.items.map((x) => (
              <Tr key={x._id}>
                <Td className="text-[12.5px] whitespace-nowrap">{date(x.date)}</Td>
                <Td className="font-mono text-[12px] whitespace-nowrap">{x.number}</Td>
                <Td className="text-[12.5px]">{x.activity ?? '—'}</Td>
                <Td className="max-w-[320px] text-[12.5px]">{x.lines.map((l) => `${l.name} ${qty(l.qtyMilli, l.unit)}`).join(', ')}{x.reversal && <span className="block text-2xs text-ink-3">Reversed: {x.reversal.reason}</span>}</Td>
                {x.valueMinor !== undefined && <Td align="right" className={x.status === 'reversed' ? 'text-ink-3 line-through' : ''}>{money(x.valueMinor)}</Td>}
                <Td align="right">{x.status === 'reversed' ? <Badge>Reversed</Badge> : canReverse && <Button size="sm" variant="ghost" aria-label={`Reverse ${x.number}`} title="Reverse: stock back to site, cost off the project" icon={<Undo2 className="size-3.5" />} onClick={() => setReversing(x)} />}</Td>
              </Tr>
            ))}</tbody>
          </Table>
        )}
      </Panel>
      {issuing && stock.data && <IssueDialog project={project} stock={stock.data.items} onClose={() => setIssuing(false)} />}
      {reversing && <ReasonDialog title={`Reverse ${reversing.number}`} path={`/construction/issues/${reversing._id}/reverse`} invalidate={['construction', 'project', 'projects']} onClose={() => setReversing(null)}
        body={<p>The materials go back into the site store at the cost they were issued at, and the material cost comes off {project.code}.</p>} />}
    </div>
  );
}

function IssueDialog({ project, stock, onClose }: { project: ProjectLite; stock: { productId: string; name: string; unit: string; qtyMilli: number }[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [activity, setActivity] = useState('');
  const [day, setDay] = useState(isoDay());
  const [used, setUsed] = useState<Record<string, number | null>>({});
  const [key] = useState(newKey);
  const lines = Object.entries(used).filter(([, v]) => v && v > 0).map(([productId, qtyMilli]) => ({ productId, qtyMilli }));
  const save = useMutation({
    mutationFn: () => tenantApi.post<{ number: string }>('/construction/issues', { projectId: project._id, date: day, activity: activity || undefined, lines }, { 'idempotency-key': key }),
    onSuccess: (r) => (toast.success(`${r.number} issued to ${project.code}`), qc.invalidateQueries({ queryKey: ['construction'] }), qc.invalidateQueries({ queryKey: ['project'] }), onClose()),
    onError: toast.error,
  });
  return (
    <Dialog open onClose={onClose} wide title={`Record consumption at ${project.site?.name ?? project.code}`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={!lines.length} onClick={() => save.mutate()}>Issue to project</Button></>}>
      <div className="mb-3 grid grid-cols-2 gap-3">
        <Field label="Date">{(p) => <Input {...p} type="date" max={isoDay()} value={day} onChange={(e) => setDay(e.target.value)} />}</Field>
        <Field label="Activity" optional>{(p) => <Input {...p} value={activity} onChange={(e) => setActivity(e.target.value)} placeholder="First floor slab concreting" />}</Field>
      </div>
      <Table>
        <thead><tr><Th>Material</Th><Th align="right">At site</Th><Th align="right">Used</Th></tr></thead>
        <tbody>{stock.filter((s) => s.qtyMilli > 0).map((s) => (
          <Tr key={s.productId}><Td className="text-[13px]">{s.name}</Td><Td align="right" className="text-[12.5px]">{qty(s.qtyMilli, s.unit)}</Td>
            <Td align="right"><QtyInput className="ml-auto w-32" unit={s.unit} aria-label={`Used ${s.name}`} invalid={(used[s.productId] ?? 0) > s.qtyMilli} value={used[s.productId] ?? null} onChange={(v) => setUsed({ ...used, [s.productId]: v })} /></Td></Tr>
        ))}</tbody>
      </Table>
      <p className="mt-2 text-[12px] text-ink-3">Issued at the site's average cost and charged to {project.code} as material cost.</p>
    </Dialog>
  );
}
