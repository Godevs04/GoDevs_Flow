import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Plus, ShoppingBasket, Trash2, Truck, Undo2, Wheat } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { ApiError, tenantApi } from '../../../lib/api';
import { date, money } from '../../../lib/format';
import { useCan } from '../../../lib/session';
import { Badge, Button, Dialog, Drawer, EmptyState, ErrorState, Field, Input, MoneyInput, PageHeader, Panel, PartyPicker, ProductPicker, QtyInput, Select, Table, TableSkeleton, Tabs, Td, Th, Tr, qty, toast, type PartyLite, type ProductLite } from '../../../ui';
import { PaymentsEditor, QuoteBreakup, newKey, toPayments, useBillQuote, type PayRow } from '../restaurant/payments';
import { useSameDelivery, type SeparateFrom } from '../buy/SameDelivery';
import { ReasonDialog, isoDay } from '../projects/shared';
import { CycleSelect, useFarm, type Cycle } from './shared';

interface HarvestRow { id: string; number: string; cycle?: { number: string; crop: string }; date: string; lines: { name: string; unit?: string; grade?: string; qtyMilli: number; valueMinor?: number }[]; qtyMilli: number; valueMinor: number; note?: string; status?: 'posted' | 'reversed'; reversal?: { reason: string } }
interface SaleRow { id: string; invoiceId: string; invoiceNumber: string; date: string; customerName?: string; qtyMilli: number; taxableMinor: number; totalMinor: number; cycle?: { number: string; crop: string }; invoice?: { status: string; balanceMinor: number } }
interface Proc { id: string; number: string; date: string; supplier: { name: string }; supplierInvoiceNo: string; lines: { name: string; qtyMilli: number; unitPriceMinor: number; unit?: string }[]; totalMinor: number; paidMinor: number; balanceMinor: number; note?: string }

export function HarvestPage() {
  const can = useCan();
  const [tab, setTab] = useState<'harvests' | 'sales' | 'procurement'>('harvests');
  const [cycleId, setCycleId] = useState('');
  return (
    <>
      <PageHeader title="Harvest & sales" description="Harvests go into the farm store as produce stock. Produce is sold on a regular GST invoice (tax follows each produce item's rate — set it to what applies), and produce can be bought from other farmers through purchasing." />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Tabs value={tab} onChange={setTab} items={[{ value: 'harvests', label: 'Harvests' }, { value: 'sales', label: 'Produce sales' }, ...(can('agriculture.procurement.create') || can('purchasing.receipt.view') ? [{ value: 'procurement' as const, label: 'Bought from farmers' }] : [])]} />
        {tab !== 'procurement' && <div className="w-80"><CycleSelect value={cycleId} onChange={(id) => setCycleId(id)} all="All crop cycles" open={false} /></div>}
      </div>
      {tab === 'harvests' && <Harvests cycleId={cycleId} />}
      {tab === 'sales' && <Sales cycleId={cycleId} />}
      {tab === 'procurement' && <Procurement />}
    </>
  );
}

function Harvests({ cycleId }: { cycleId: string }) {
  const can = useCan();
  const [adding, setAdding] = useState(false);
  const [reversing, setReversing] = useState<HarvestRow | null>(null);
  const list = useQuery({ queryKey: ['farm', 'harvests', cycleId], queryFn: () => tenantApi.get<{ items: HarvestRow[] }>('/agriculture/harvests', { cycleId: cycleId || undefined }) });
  const items = list.data?.items ?? [];
  return (
    <Panel flush title="Harvest register" actions={can('agriculture.harvest.create') && <Button size="sm" variant="primary" icon={<Plus className="size-3.5" />} onClick={() => setAdding(true)}>Record harvest</Button>}>
      {list.isLoading ? <TableSkeleton rows={6} cols={5} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !items.length ? <EmptyState icon={<Wheat className="size-6" />} title="No harvests yet" body="Record each picking or harvest by grade; the produce goes into stock." /> : (
        <Table>
          <thead><tr><Th>Date</Th><Th>Entry</Th><Th>Crop</Th><Th>Produce by grade</Th><Th align="right">Quantity</Th><Th /></tr></thead>
          <tbody>{items.map((h) => (
            <Tr key={h.id}>
              <Td className="text-[12.5px] whitespace-nowrap">{date(h.date)}</Td>
              <Td className="font-mono text-[12px] whitespace-nowrap">{h.number}</Td>
              <Td className="text-[12.5px]">{h.cycle?.crop} <span className="text-2xs text-ink-3">{h.cycle?.number}</span></Td>
              <Td className="text-[12.5px]">{h.lines.map((l, i) => <span key={i} className="mr-2 inline-flex items-center gap-1">{l.grade && <Badge tone="positive">{l.grade}</Badge>}{l.name} {qty(l.qtyMilli, l.unit)}</span>)}</Td>
              <Td align="right" className={h.status === 'reversed' ? 'font-medium text-ink-3 line-through' : 'font-medium'}>{qty(h.qtyMilli, h.lines[0]?.unit)}</Td>
              <Td align="right">{h.status === 'reversed' ? <span title={h.reversal?.reason}><Badge>Reversed</Badge></span> : can('agriculture.harvest.void') && <Button size="sm" variant="ghost" aria-label={`Reverse ${h.number}`} title="Reverse: produce taken back out of stock" icon={<Undo2 className="size-3.5" />} onClick={() => setReversing(h)} />}</Td>
            </Tr>
          ))}</tbody>
        </Table>
      )}
      {adding && <HarvestDrawer initialCycle={cycleId} onClose={() => setAdding(false)} />}
      {reversing && <ReasonDialog title={`Reverse ${reversing.number}`} path={`/agriculture/harvests/${reversing.id}/reverse`} invalidate={['farm']} onClose={() => setReversing(null)}
        body={<p>The produce is taken back out of the farm store. This is only possible while all of it is still in stock — once some has been sold or moved, correct it with a stock adjustment instead.</p>} />}
    </Panel>
  );
}

function HarvestDrawer({ initialCycle, onClose }: { initialCycle: string; onClose: () => void }) {
  const qc = useQueryClient();
  const can = useCan();
  const farm = useFarm();
  const [cycleId, setCycleId] = useState(initialCycle);
  const cycle = farm.data?.cycles.find((c) => c.id === cycleId);
  const [day, setDay] = useState(isoDay());
  const [note, setNote] = useState('');
  const [rows, setRows] = useState<{ product: ProductLite | null; grade: string; qtyMilli: number | null; cost: number | null }[]>([{ product: null, grade: 'A', qtyMilli: null, cost: null }]);
  // Default the produce item from the crop cycle.
  useEffect(() => {
    if (!cycle?.produce) return;
    const p = cycle.produce;
    setRows((r) => r.map((x) => (x.product ? x : { ...x, product: { id: p.id, name: p.name, unit: p.unit, sku: '', salePriceMinor: 0, taxRate: 0, priceIncludesTax: false, kind: 'finished_good', tracking: 'none' } })));
  }, [cycle?.produce]);
  const [key] = useState(newKey);
  const save = useMutation({
    mutationFn: () => tenantApi.post<{ number: string }>('/agriculture/harvests', { cycleId, date: day, note: note || undefined, lines: rows.filter((r) => r.product && r.qtyMilli).map((r) => ({ productId: r.product!.id, grade: r.grade || undefined, qtyMilli: r.qtyMilli, unitCostMinor: r.cost ?? undefined })) }, { 'idempotency-key': key }),
    onSuccess: (h) => (toast.success(`${h.number} — produce added to stock`), qc.invalidateQueries({ queryKey: ['farm'] }), onClose()),
    onError: (e) => toast.error(e instanceof ApiError ? e : (e as Error)),
  });
  const valuer = can('agriculture.report.view');
  return (
    <Drawer open onClose={onClose} width={620} title="Record a harvest" subtitle={cycle ? `${cycle.crop} · ${cycle.number}` : 'Produce goes into the crop’s farm store'}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={!cycleId || !rows.some((r) => r.product && r.qtyMilli)} onClick={() => save.mutate()}>Add to stock</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Crop cycle" className="col-span-2">{(p) => <CycleSelect id={p.id} value={cycleId} onChange={setCycleId} />}</Field>
        <Field label="Date">{(p) => <Input {...p} type="date" max={isoDay()} value={day} onChange={(e) => setDay(e.target.value)} />}</Field>
        <Field label="Note" optional>{(p) => <Input {...p} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Third picking" />}</Field>
      </div>
      <h3 className="mt-4 mb-2 text-[13px] font-semibold">Produce</h3>
      <ul className="space-y-2">{rows.map((r, i) => (
        <li key={i} className={valuer ? 'grid grid-cols-[minmax(0,1fr)_70px_120px_110px_28px] items-center gap-2' : 'grid grid-cols-[minmax(0,1fr)_70px_120px_28px] items-center gap-2'}>
          <ProductPicker value={r.product} onChange={(p) => setRows(rows.map((x, k) => (k === i ? { ...x, product: p } : x)))} placeholder="Produce item" />
          <Input aria-label="Grade" value={r.grade} onChange={(e) => setRows(rows.map((x, k) => (k === i ? { ...x, grade: e.target.value } : x)))} placeholder="Grade" />
          <QtyInput aria-label="Quantity" unit={r.product?.unit} value={r.qtyMilli} onChange={(v) => setRows(rows.map((x, k) => (k === i ? { ...x, qtyMilli: v } : x)))} />
          {valuer && <MoneyInput aria-label="Book value per unit" placeholder="Value/unit" value={r.cost} onChange={(v) => setRows(rows.map((x, k) => (k === i ? { ...x, cost: v } : x)))} />}
          <button aria-label="Remove line" disabled={rows.length === 1} className="text-ink-3 hover:text-danger disabled:opacity-30" onClick={() => setRows(rows.filter((_, k) => k !== i))}><Trash2 className="size-4" /></button>
        </li>
      ))}</ul>
      <Button className="mt-2" size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => setRows([...rows, { product: rows[0]?.product ?? null, grade: 'B', qtyMilli: null, cost: null }])}>Add grade</Button>
      {valuer && <p className="mt-2 text-2xs text-ink-3">Value per unit is optional: leave it blank to bring produce in at zero cost (the crop's costs stay in its P&L), or enter a book value to carry it in stock.</p>}
    </Drawer>
  );
}

function Sales({ cycleId }: { cycleId: string }) {
  const can = useCan();
  const [selling, setSelling] = useState(false);
  const list = useQuery({ queryKey: ['farm', 'sales', cycleId], queryFn: () => tenantApi.get<{ items: SaleRow[] }>('/agriculture/sales', { cycleId: cycleId || undefined }) });
  const items = list.data?.items ?? [];
  return (
    <Panel flush title={`Sales · ${money(items.reduce((a, s) => a + s.totalMinor, 0))}`} actions={can('agriculture.sale.create') && <Button size="sm" variant="primary" icon={<ShoppingBasket className="size-3.5" />} onClick={() => setSelling(true)}>Sell produce</Button>}>
      {list.isLoading ? <TableSkeleton rows={6} cols={5} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !items.length ? <EmptyState title="No produce sold yet" body="Sell from the farm store to a trader or mandi buyer; a GST invoice is raised." /> : (
        <Table>
          <thead><tr><Th>Date</Th><Th>Invoice</Th><Th>Buyer</Th><Th>Crop</Th><Th align="right">Quantity</Th><Th align="right">Total</Th><Th>Balance</Th></tr></thead>
          <tbody>{items.map((s) => (
            <Tr key={s.id}>
              <Td className="text-[12.5px] whitespace-nowrap">{date(s.date)}</Td>
              <Td className="font-mono text-[12px] whitespace-nowrap">{can('pos.sale.view') ? <Link className="text-brand hover:underline" to={`/app/sales/${s.invoiceId}`}>{s.invoiceNumber}</Link> : s.invoiceNumber}</Td>
              <Td className="text-[12.5px]">{s.customerName ?? '—'}</Td>
              <Td className="text-[12.5px]">{s.cycle ? <>{s.cycle.crop} <span className="text-2xs text-ink-3">{s.cycle.number}</span></> : '—'}</Td>
              <Td align="right">{qty(s.qtyMilli)}</Td>
              <Td align="right">{money(s.totalMinor)}</Td>
              <Td>{s.invoice?.status === 'void' ? <Badge tone="danger">Void</Badge> : s.invoice?.balanceMinor ? <Badge tone="warning">{money(s.invoice.balanceMinor)} due</Badge> : <Badge tone="positive">Paid</Badge>}</Td>
            </Tr>
          ))}</tbody>
        </Table>
      )}
      {selling && <SellDialog initialCycle={cycleId} onClose={() => setSelling(false)} />}
    </Panel>
  );
}

function SellDialog({ initialCycle, onClose }: { initialCycle: string; onClose: () => void }) {
  const qc = useQueryClient();
  const can = useCan();
  const farm = useFarm();
  const [cycleId, setCycleId] = useState(initialCycle);
  const cycle: Cycle | undefined = farm.data?.cycles.find((c) => c.id === cycleId);
  const [warehouseId, setWarehouseId] = useState('');
  const wh = warehouseId || cycle?.warehouseId || farm.data?.warehouses[0]?.id || '';
  const store = farm.data?.warehouses.find((w) => w.id === wh);
  const [buyer, setBuyer] = useState<PartyLite | null>(null);
  const [product, setProduct] = useState<ProductLite | null>(null);
  const [q, setQ] = useState<number | null>(null);
  const [price, setPrice] = useState<number | null>(null);
  useEffect(() => {
    if (cycle?.produce && !product) setProduct({ id: cycle.produce.id, name: cycle.produce.name, unit: cycle.produce.unit, sku: '', salePriceMinor: 0, taxRate: 0, priceIncludesTax: false, kind: 'finished_good', tracking: 'none' });
  }, [cycle?.produce, product]);
  const body = { branchId: store?.branchId, warehouseId: wh, customerId: buyer?.id, cycleId: cycleId || undefined, lines: product && q && price != null ? [{ productId: product.id, qtyMilli: q, unitPriceMinor: price }] : [] };
  const quote = useBillQuote('/agriculture/sales', body, Boolean(body.lines.length && body.branchId));
  const due = quote.data?.totalMinor ?? 0;
  const [rows, setRows] = useState<PayRow[]>([{ method: 'bank', amountMinor: null }]);
  const [key] = useState(newKey);
  const [inv, setInv] = useState<{ id: string; number: string; totalMinor: number; balanceMinor?: number } | null>(null);
  const sell = useMutation({
    mutationFn: () => tenantApi.post<{ id: string; number: string; totalMinor: number; balanceMinor?: number }>('/agriculture/sales', { ...body, payments: toPayments(rows, due).payments }, { 'idempotency-key': key }),
    onSuccess: (r) => (setInv(r), toast.success(`Invoice ${r.number} created`), qc.invalidateQueries({ queryKey: ['farm'] })),
    onError: toast.error,
  });
  if (inv) {
    return (
      <Dialog open onClose={onClose} title="Produce sold" footer={<>{can('pos.sale.view') && <Link to={`/app/sales/${inv.id}`}><Button icon={<ExternalLink className="size-4" />}>Open invoice</Button></Link>}<Button variant="primary" onClick={onClose}>Done</Button></>}>
        <div className="text-center"><p className="text-[13px] text-ink-3">{inv.number}</p><p className="text-[30px] font-semibold tabular">{money(inv.totalMinor)}</p>{!!inv.balanceMinor && <p className="text-warning">{money(inv.balanceMinor)} on the buyer's account</p>}</div>
      </Dialog>
    );
  }
  return (
    <Dialog open onClose={onClose} wide title="Sell produce"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={sell.isPending} disabled={!buyer || !body.lines.length || !quote.data} onClick={() => sell.mutate()}>Create invoice</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Crop cycle" optional hint="Counts the sale in this crop's P&L">{(p) => <CycleSelect id={p.id} value={cycleId} onChange={setCycleId} open={false} all="Not linked to a crop" />}</Field>
        <Field label="From store">{(p) => <Select {...p} value={wh} onChange={(e) => setWarehouseId(e.target.value)}>{farm.data?.warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</Select>}</Field>
        <Field label="Buyer" className="col-span-2" hint="Credit sales need a credit limit on the buyer">{(p) => <PartyPicker kind="customers" id={p.id} value={buyer} onChange={setBuyer} placeholder="Trader / mandi buyer" />}</Field>
        <Field label="Produce" className="col-span-2">{(p) => <ProductPicker id={p.id} value={product} onChange={setProduct} />}</Field>
        <Field label="Quantity">{(p) => <QtyInput {...p} unit={product?.unit} value={q} onChange={setQ} />}</Field>
        <Field label={`Rate per ${product?.unit ?? 'unit'} (before GST)`}>{(p) => <MoneyInput {...p} value={price} onChange={setPrice} />}</Field>
      </div>
      <div className="mt-3 rounded-control bg-sunken/70 p-3">{quote.isError ? <p className="text-[13px] text-danger">{(quote.error as Error).message}</p> : <QuoteBreakup q={quote.data} />}</div>
      <p className="mt-1 text-2xs text-ink-3">GST is worked out from the produce item's tax rate. Many fresh agricultural products are exempt — confirm the rate for your item with your tax adviser.</p>
      <div className="mt-3"><PaymentsEditor rows={rows} onChange={setRows} dueMinor={due} /></div>
    </Dialog>
  );
}

function Procurement() {
  const can = useCan();
  const [buying, setBuying] = useState(false);
  const list = useQuery({ queryKey: ['farm', 'procurements'], queryFn: () => tenantApi.get<{ items: Proc[] }>('/agriculture/procurements') });
  const items = list.data?.items ?? [];
  return (
    <Panel flush title={`Bought from farmers · ${money(items.reduce((a, p) => a + p.totalMinor, 0))}`} actions={can('agriculture.procurement.create') && <Button size="sm" variant="primary" icon={<Truck className="size-3.5" />} onClick={() => setBuying(true)}>Buy from a farmer</Button>}>
      {list.isLoading ? <TableSkeleton rows={6} cols={5} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !items.length ? <EmptyState title="No farmer purchases" body="Buy produce from member or neighbouring farmers; it is received into stock and the farmer's account is kept like any supplier." /> : (
        <Table>
          <thead><tr><Th>Date</Th><Th>Slip</Th><Th>Farmer</Th><Th>Produce</Th><Th align="right">Amount</Th><Th>Balance</Th></tr></thead>
          <tbody>{items.map((p) => (
            <Tr key={p.id}>
              <Td className="text-[12.5px] whitespace-nowrap">{date(p.date)}</Td>
              <Td className="font-mono text-[12px] whitespace-nowrap">{can('purchasing.receipt.view') ? <Link className="text-brand hover:underline" to={`/app/purchases/${p.id}`}>{p.supplierInvoiceNo}</Link> : p.supplierInvoiceNo}</Td>
              <Td className="text-[12.5px]">{p.supplier.name}</Td>
              <Td className="text-[12.5px]">{p.lines.map((l) => `${l.name} ${qty(l.qtyMilli, l.unit)} @ ${money(l.unitPriceMinor)}`).join(', ')}</Td>
              <Td align="right">{money(p.totalMinor)}</Td>
              <Td>{p.balanceMinor ? <Badge tone="warning">{money(p.balanceMinor)} to pay</Badge> : <Badge tone="positive">Paid</Badge>}</Td>
            </Tr>
          ))}</tbody>
        </Table>
      )}
      {buying && <BuyDrawer onClose={() => setBuying(false)} />}
    </Panel>
  );
}

function BuyDrawer({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const farm = useFarm();
  const [wh, setWh] = useState('');
  const warehouseId = wh || farm.data?.warehouses[0]?.id || '';
  const store = farm.data?.warehouses.find((w) => w.id === warehouseId);
  const [supplier, setSupplier] = useState<PartyLite | null>(null);
  const [farmer, setFarmer] = useState({ name: '', phone: '', village: '' });
  const [rows, setRows] = useState<{ product: ProductLite | null; grade: string; qtyMilli: number | null; price: number | null }[]>([{ product: null, grade: '', qtyMilli: null, price: null }]);
  const [paid, setPaid] = useState<{ method: string; amount: number | null }>({ method: 'cash', amount: null });
  const total = rows.reduce((a, r) => a + Math.round(((r.price ?? 0) * (r.qtyMilli ?? 0)) / 1000), 0);
  const [key] = useState(newKey);
  const same = useSameDelivery();
  const save = useMutation({
    mutationFn: (separateFrom: SeparateFrom | undefined) => tenantApi.post<{ supplierInvoiceNo: string }>('/agriculture/procurements', {
      separateFrom,
      branchId: store?.branchId, warehouseId, supplierId: supplier?.id, farmer: supplier ? undefined : { name: farmer.name, phone: farmer.phone || undefined, village: farmer.village || undefined },
      lines: rows.filter((r) => r.product && r.qtyMilli).map((r) => ({ productId: r.product!.id, qtyMilli: r.qtyMilli, unitPriceMinor: r.price ?? 0, grade: r.grade || undefined })),
      paid: paid.amount ? { method: paid.method, amountMinor: paid.amount } : undefined,
    }, { 'idempotency-key': key }),
    onSuccess: (r) => (toast.success(`Slip ${r.supplierInvoiceNo} — received into stock`), qc.invalidateQueries({ queryKey: ['farm'] }), onClose()),
    onError: (e, before) => { if (!same.ask(e, (s) => save.mutate(s), before)) toast.error(e instanceof ApiError ? e : (e as Error)); },
  });
  return (
    <Drawer open onClose={onClose} width={640} title="Buy produce from a farmer" subtitle="Received into stock through purchasing; the farmer is kept as a supplier."
      footer={<><span className="mr-auto text-[14px]">Total <b className="tabular">{money(total)}</b></span><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={!total || (!supplier && farmer.name.trim().length < 2)} onClick={() => save.mutate(undefined)}>Receive & record</Button></>}>
      {same.dialog}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Into store" className="col-span-2">{(p) => <Select {...p} value={warehouseId} onChange={(e) => setWh(e.target.value)}>{farm.data?.warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</Select>}</Field>
        <Field label="Farmer (existing supplier)" className="col-span-2" optional>{(p) => <PartyPicker kind="suppliers" id={p.id} value={supplier} onChange={setSupplier} placeholder="Search farmers" />}</Field>
        {!supplier && <>
          <Field label="New farmer name">{(p) => <Input {...p} value={farmer.name} onChange={(e) => setFarmer({ ...farmer, name: e.target.value })} />}</Field>
          <Field label="Phone" optional>{(p) => <Input {...p} inputMode="tel" value={farmer.phone} onChange={(e) => setFarmer({ ...farmer, phone: e.target.value })} />}</Field>
          <Field label="Village" optional>{(p) => <Input {...p} value={farmer.village} onChange={(e) => setFarmer({ ...farmer, village: e.target.value })} />}</Field>
        </>}
      </div>
      <h3 className="mt-4 mb-2 text-[13px] font-semibold">Produce bought</h3>
      <ul className="space-y-2">{rows.map((r, i) => (
        <li key={i} className="grid grid-cols-[minmax(0,1fr)_64px_110px_120px_28px] items-center gap-2">
          <ProductPicker value={r.product} onChange={(p) => setRows(rows.map((x, k) => (k === i ? { ...x, product: p } : x)))} placeholder="Produce item" />
          <Input aria-label="Grade" value={r.grade} placeholder="Grade" onChange={(e) => setRows(rows.map((x, k) => (k === i ? { ...x, grade: e.target.value } : x)))} />
          <QtyInput aria-label="Quantity" unit={r.product?.unit} value={r.qtyMilli} onChange={(v) => setRows(rows.map((x, k) => (k === i ? { ...x, qtyMilli: v } : x)))} />
          <MoneyInput aria-label="Rate" value={r.price} onChange={(v) => setRows(rows.map((x, k) => (k === i ? { ...x, price: v } : x)))} />
          <button aria-label="Remove line" disabled={rows.length === 1} className="text-ink-3 hover:text-danger disabled:opacity-30" onClick={() => setRows(rows.filter((_, k) => k !== i))}><Trash2 className="size-4" /></button>
        </li>
      ))}</ul>
      <Button className="mt-2" size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => setRows([...rows, { product: null, grade: '', qtyMilli: null, price: null }])}>Add line</Button>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <Field label="Paid now" optional hint="The rest stays payable to the farmer">{(p) => <MoneyInput {...p} value={paid.amount} onChange={(v) => setPaid({ ...paid, amount: v })} />}</Field>
        <Field label="Paid by">{(p) => <Select {...p} value={paid.method} onChange={(e) => setPaid({ ...paid, method: e.target.value })}><option value="cash">Cash</option><option value="upi">UPI</option><option value="bank">Bank</option></Select>}</Field>
      </div>
    </Drawer>
  );
}
