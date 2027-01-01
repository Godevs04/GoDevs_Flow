import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Tractor, Trash2, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { ApiError, tenantApi } from '../../../lib/api';
import { date, money } from '../../../lib/format';
import { useCan, useGstCredit, useTenant, useWhyNoCredit } from '../../../lib/session';
import { Badge, Button, Drawer, EmptyState, ErrorState, Field, Input, MoneyInput, PageHeader, Panel, ProductPicker, QtyInput, Select, Table, TableSkeleton, Tabs, Td, Th, Tr, qty, toast, type ProductLite } from '../../../ui';
import { newKey } from '../restaurant/payments';
import { ReasonDialog, isoDay } from '../projects/shared';
import { CycleSelect, useFarm } from './shared';

interface Application { id: string; number: string; cycleId: string; cycle?: { number: string; crop: string }; date: string; method: string; lines: { name: string; unit?: string; qtyMilli: number; valueMinor?: number }[]; valueMinor?: number; note?: string; status?: 'posted' | 'reversed'; reversal?: { reason: string } }
interface Expense { id: string; kind: string; category?: string; date: string; amountMinor: number; description?: string; source?: { number?: string }; status: string; cycle?: { number: string; crop: string }; equipment?: { name: string; code: string } }
interface Equipment { id: string; branchId?: string; code: string; name: string; kind: string; ownership: string; purchaseDate?: string; costMinor?: number; status: string; runningCostMinor: number; entries: number; note?: string }

const METHODS: Record<string, string> = { basal: 'Basal dose', top_dressing: 'Top dressing', spray: 'Spray', drip: 'Fertigation (drip)', seed_treatment: 'Seed treatment', sowing: 'Sowing / planting material', other: 'Other' };

export function InputsPage() {
  const can = useCan();
  const [tab, setTab] = useState<'inputs' | 'expenses' | 'equipment'>('inputs');
  const [cycleId, setCycleId] = useState('');
  return (
    <>
      <PageHeader title="Inputs & expenses" description="Seed, fertiliser and pesticide applied to a crop are issued from farm stock at cost. Wages, power, lease rent and machinery are booked as expenses. Both are charged to the crop cycle." />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Tabs value={tab} onChange={setTab} items={[{ value: 'inputs', label: 'Input applications' }, { value: 'expenses', label: 'Farm expenses' }, ...(can('agriculture.plot.view') ? [{ value: 'equipment' as const, label: 'Equipment' }] : [])]} />
        {tab !== 'equipment' && <div className="w-80"><CycleSelect value={cycleId} onChange={(id) => setCycleId(id)} all="All crop cycles" open={false} /></div>}
      </div>
      {tab === 'inputs' && <Inputs cycleId={cycleId} />}
      {tab === 'expenses' && <Expenses cycleId={cycleId} />}
      {tab === 'equipment' && <EquipmentList />}
    </>
  );
}

function Inputs({ cycleId }: { cycleId: string }) {
  const can = useCan();
  const [adding, setAdding] = useState(false);
  const [reversing, setReversing] = useState<Application | null>(null);
  const list = useQuery({ queryKey: ['farm', 'inputs', cycleId], queryFn: () => tenantApi.get<{ items: Application[] }>('/agriculture/inputs', { cycleId: cycleId || undefined }) });
  const items = list.data?.items ?? [];
  return (
    <Panel flush title="Applications" actions={can('agriculture.input.create') && <Button size="sm" variant="primary" icon={<Plus className="size-3.5" />} onClick={() => setAdding(true)}>Apply inputs</Button>}>
      {list.isLoading ? <TableSkeleton rows={6} cols={5} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !items.length ? <EmptyState icon={<Tractor className="size-6" />} title="No inputs applied" body="Record each fertiliser dose, spray or seed lot used on a crop; it leaves farm stock and is costed to the crop." /> : (
        <Table>
          <thead><tr><Th>Date</Th><Th>Entry</Th><Th>Crop</Th><Th>Method</Th><Th>Inputs</Th>{items[0]?.valueMinor !== undefined && <Th align="right">Cost</Th>}<Th /></tr></thead>
          <tbody>{items.map((a) => (
            <Tr key={a.id}>
              <Td className="text-[12.5px] whitespace-nowrap">{date(a.date)}</Td>
              <Td className="font-mono text-[12px] whitespace-nowrap">{a.number}</Td>
              <Td className="text-[12.5px]">{a.cycle?.crop} <span className="text-2xs text-ink-3">{a.cycle?.number}</span></Td>
              <Td><Badge>{METHODS[a.method] ?? a.method}</Badge></Td>
              <Td className="max-w-[320px] text-[12.5px]">{a.lines.map((l) => `${l.name} ${qty(l.qtyMilli, l.unit)}`).join(', ')}{a.note && <span className="block text-2xs text-ink-3">{a.note}</span>}</Td>
              {a.valueMinor !== undefined && <Td align="right" className={a.status === 'reversed' ? 'text-ink-3 line-through' : ''}>{money(a.valueMinor)}</Td>}
              <Td align="right">{a.status === 'reversed' ? <span title={a.reversal?.reason}><Badge>Reversed</Badge></span> : can('agriculture.input.void') && <Button size="sm" variant="ghost" aria-label={`Reverse ${a.number}`} title="Reverse: inputs back to the store, cost off the crop" icon={<Undo2 className="size-3.5" />} onClick={() => setReversing(a)} />}</Td>
            </Tr>
          ))}</tbody>
        </Table>
      )}
      {adding && <ApplyDrawer initialCycle={cycleId} onClose={() => setAdding(false)} />}
      {reversing && <ReasonDialog title={`Reverse ${reversing.number}`} path={`/agriculture/inputs/${reversing.id}/reverse`} invalidate={['farm']} onClose={() => setReversing(null)}
        body={<p>The inputs go back into the store they were issued from, at the cost they were issued at, and the cost comes off {reversing.cycle?.crop ?? 'the crop'}.</p>} />}
    </Panel>
  );
}

function ApplyDrawer({ initialCycle, onClose }: { initialCycle: string; onClose: () => void }) {
  const qc = useQueryClient();
  const farm = useFarm();
  const [cycleId, setCycleId] = useState(initialCycle);
  const cycle = farm.data?.cycles.find((c) => c.id === cycleId);
  const stores = (farm.data?.warehouses ?? []).filter((w) => !cycle || w.branchId === cycle.branchId);
  const [warehouseId, setWarehouseId] = useState('');
  const wh = warehouseId || cycle?.warehouseId || '';
  const [f, setF] = useState({ date: isoDay(), method: 'basal', note: '' });
  const [rows, setRows] = useState<{ product: ProductLite | null; qtyMilli: number | null }[]>([{ product: null, qtyMilli: null }]);
  const [key] = useState(newKey);
  const save = useMutation({
    mutationFn: () => tenantApi.post<{ number: string }>('/agriculture/inputs', { cycleId, warehouseId: wh || undefined, date: f.date, method: f.method, note: f.note || undefined, lines: rows.filter((r) => r.product && r.qtyMilli).map((r) => ({ productId: r.product!.id, qtyMilli: r.qtyMilli })) }, { 'idempotency-key': key }),
    onSuccess: (r) => (toast.success(`${r.number} recorded — stock issued`), qc.invalidateQueries({ queryKey: ['farm'] }), onClose()),
    onError: (e) => toast.error(e instanceof ApiError ? e : (e as Error)),
  });
  return (
    <Drawer open onClose={onClose} width={600} title="Apply inputs to a crop" subtitle="Issued from the farm store at average cost and charged to the crop cycle."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={!cycleId || !rows.some((r) => r.product && r.qtyMilli)} onClick={() => save.mutate()}>Record & issue stock</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Crop cycle" className="col-span-2">{(p) => <CycleSelect id={p.id} value={cycleId} onChange={(id) => (setCycleId(id), setWarehouseId(''))} />}</Field>
        <Field label="Date">{(p) => <Input {...p} type="date" max={isoDay()} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />}</Field>
        <Field label="Method">{(p) => <Select {...p} value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>{Object.entries(METHODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>}</Field>
        <Field label="Issue from" className="col-span-2">{(p) => <Select {...p} value={wh} onChange={(e) => setWarehouseId(e.target.value)}>{stores.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</Select>}</Field>
      </div>
      <h3 className="mt-4 mb-2 text-[13px] font-semibold">Inputs used</h3>
      <ul className="space-y-2">{rows.map((r, i) => (
        <li key={i} className="grid grid-cols-[minmax(0,1fr)_140px_28px] items-center gap-2">
          <ProductPicker value={r.product} onChange={(p) => setRows(rows.map((x, k) => (k === i ? { ...x, product: p } : x)))} placeholder="DAP, urea, seed rhizome…" />
          <QtyInput aria-label="Quantity" unit={r.product?.unit} value={r.qtyMilli} onChange={(v) => setRows(rows.map((x, k) => (k === i ? { ...x, qtyMilli: v } : x)))} />
          <button aria-label="Remove line" disabled={rows.length === 1} className="text-ink-3 hover:text-danger disabled:opacity-30" onClick={() => setRows(rows.filter((_, k) => k !== i))}><Trash2 className="size-4" /></button>
        </li>
      ))}</ul>
      <Button className="mt-2" size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => setRows([...rows, { product: null, qtyMilli: null }])}>Add input</Button>
      <Field label="Note" optional className="mt-3">{(p) => <Input {...p} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="45 days after planting" />}</Field>
    </Drawer>
  );
}

function Expenses({ cycleId }: { cycleId: string }) {
  const can = useCan();
  const qc = useQueryClient();
  const [adding, setAdding] = useState(false);
  const list = useQuery({ queryKey: ['farm', 'expenses', cycleId], queryFn: () => tenantApi.get<{ items: Expense[]; heads: { key: string; label: string }[] }>('/agriculture/expenses', { cycleId: cycleId || undefined }) });
  const voidIt = useMutation({
    mutationFn: (id: string) => tenantApi.post(`/agriculture/expenses/${id}/void`),
    onSuccess: () => (toast.success('Expense voided and reversed'), qc.invalidateQueries({ queryKey: ['farm'] })),
    onError: toast.error,
  });
  const items = list.data?.items ?? [];
  const heads = new Map((list.data?.heads ?? []).map((h) => [h.key, h.label]));
  return (
    <Panel flush title={`Expenses · ${money(items.filter((x) => x.status === 'posted').reduce((a, x) => a + x.amountMinor, 0))}`} actions={can('agriculture.input.create') && <Button size="sm" variant="primary" icon={<Plus className="size-3.5" />} onClick={() => setAdding(true)}>Book expense</Button>}>
      {list.isLoading ? <TableSkeleton rows={6} cols={5} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !items.length ? <EmptyState title="No farm expenses" body="Book wages, power, lease rent, machinery hire and transport to the crop they were spent on." /> : (
        <Table>
          <thead><tr><Th>Date</Th><Th>Head</Th><Th>Crop</Th><Th>Details</Th><Th>Voucher</Th><Th align="right">Cost</Th><Th /></tr></thead>
          <tbody>{items.map((x) => (
            <Tr key={x.id} className={x.status === 'void' ? 'opacity-50' : ''}>
              <Td className="text-[12.5px] whitespace-nowrap">{date(x.date)}</Td>
              <Td><Badge tone={x.kind === 'labour' ? 'violet' : 'neutral'}>{heads.get(x.category ?? '') ?? x.category}</Badge></Td>
              <Td className="text-[12.5px]">{x.cycle?.crop} <span className="text-2xs text-ink-3">{x.cycle?.number}</span></Td>
              <Td className="max-w-[260px] truncate text-[12.5px]" title={x.description}>{x.description}{x.equipment && <span className="block text-2xs text-ink-3">{x.equipment.name}</span>}</Td>
              <Td className="font-mono text-2xs text-ink-3">{x.source?.number}{x.status === 'void' && ' · void'}</Td>
              <Td align="right" className={x.status === 'void' ? 'line-through' : ''}>{money(x.amountMinor)}</Td>
              <Td align="right">{x.status === 'posted' && can('accounting.expense.void') && <button aria-label={`Void ${x.source?.number}`} className="text-ink-3 hover:text-danger" onClick={() => window.confirm(`Void ${x.source?.number}? The ledger entry is reversed.`) && voidIt.mutate(x.id)}><Trash2 className="size-4" /></button>}</Td>
            </Tr>
          ))}</tbody>
        </Table>
      )}
      {adding && <ExpenseDrawer initialCycle={cycleId} heads={list.data?.heads ?? []} onClose={() => setAdding(false)} />}
    </Panel>
  );
}

function ExpenseDrawer({ initialCycle, heads, onClose }: { initialCycle: string; heads: { key: string; label: string }[]; onClose: () => void }) {
  const qc = useQueryClient();
  const can = useCan();
  const equipment = useQuery({ queryKey: ['farm', 'equipment'], queryFn: () => tenantApi.get<{ items: Equipment[] }>('/agriculture/equipment'), enabled: can('agriculture.plot.view') });
  const [f, setF] = useState({ cycleId: initialCycle, date: isoDay(), head: 'labour', payee: '', amount: null as number | null, tax: null as number | null, method: 'cash', reference: '', note: '', equipmentId: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const farm = useFarm();
  const expenseBranch = farm.data?.cycles.find((c) => c.id === f.cycleId)?.branchId;
  const gstCredit = useGstCredit(expenseBranch);
  const why = useWhyNoCredit(expenseBranch);
  const [key] = useState(newKey);
  const save = useMutation({
    mutationFn: () => tenantApi.post('/agriculture/expenses', { cycleId: f.cycleId, date: f.date, head: f.head, payee: f.payee || undefined, amountMinor: f.amount ?? 0, taxMinor: f.tax ?? 0, method: f.method, reference: f.reference || undefined, note: f.note || undefined, equipmentId: f.equipmentId || undefined }, { 'idempotency-key': key }),
    onSuccess: () => (toast.success('Expense booked to the crop and the ledger'), qc.invalidateQueries({ queryKey: ['farm'] }), onClose()),
    onError: (e) => (e instanceof ApiError && e.details?.fields ? (setErrors(e.details.fields), toast.error(e)) : toast.error(e)),
  });
  return (
    <Drawer open onClose={onClose} title="Book a farm expense" subtitle="Recorded in Money → Expenses and charged to the crop cycle."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={!f.cycleId} onClick={() => save.mutate()}>Book expense</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Crop cycle" className="col-span-2" error={errors.cycleId}>{(p) => <CycleSelect id={p.id} value={f.cycleId} onChange={(id) => setF({ ...f, cycleId: id })} />}</Field>
        <Field label="Head">{(p) => <Select {...p} value={f.head} onChange={(e) => setF({ ...f, head: e.target.value })}>{heads.map((h) => <option key={h.key} value={h.key}>{h.label}</option>)}</Select>}</Field>
        <Field label="Date" error={errors.date}>{(p) => <Input {...p} type="date" max={isoDay()} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />}</Field>
        <Field label="Paid to" optional className="col-span-2">{(p) => <Input {...p} value={f.payee} onChange={(e) => setF({ ...f, payee: e.target.value })} placeholder={f.head === 'labour' ? 'Weeding gang — 12 women × 2 days' : 'TANGEDCO / tractor owner / landlord'} />}</Field>
        <Field label="Amount" error={errors.amountMinor}>{(p) => <MoneyInput {...p} value={f.amount} onChange={(v) => setF({ ...f, amount: v })} />}</Field>
        <Field label="GST on the bill" optional hint={gstCredit ? 'Kept separate, not claimed as credit' : `Part of the cost. ${why}.`}>{(p) => <MoneyInput {...p} value={f.tax} onChange={(v) => setF({ ...f, tax: v })} />}</Field>
        <Field label="Paid by">{(p) => <Select {...p} value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>{['cash', 'upi', 'bank', 'card', 'other'].map((m) => <option key={m}>{m}</option>)}</Select>}</Field>
        <Field label="Reference" optional>{(p) => <Input {...p} value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} />}</Field>
        {['machinery', 'repairs'].includes(f.head) && !!equipment.data?.items.length && <Field label="Equipment" optional className="col-span-2">{(p) => <Select {...p} value={f.equipmentId} onChange={(e) => setF({ ...f, equipmentId: e.target.value })}><option value="">—</option>{equipment.data.items.filter((e) => !expenseBranch || e.branchId === expenseBranch).map((e) => <option key={e.id} value={e.id}>{e.code} · {e.name}</option>)}</Select>}</Field>}
        <Field label="Note" optional className="col-span-2">{(p) => <Input {...p} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />}</Field>
      </div>
    </Drawer>
  );
}

function EquipmentList() {
  const can = useCan();
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['farm', 'equipment'], queryFn: () => tenantApi.get<{ items: Equipment[] }>('/agriculture/equipment') });
  const [adding, setAdding] = useState(false);
  const branchId = useTenant((s) => s.branchId);
  const branches = useTenant((s) => s.session?.branches ?? []);
  const [f, setF] = useState({ code: '', name: '', kind: 'tractor', ownership: 'owned', purchaseDate: '', cost: null as number | null, branchId: '' });
  const farmBranch = f.branchId || branchId || branches[0]?.id || '';
  const save = useMutation({
    mutationFn: () => tenantApi.post('/agriculture/equipment', { branchId: farmBranch, code: f.code, name: f.name, kind: f.kind, ownership: f.ownership, purchaseDate: f.purchaseDate || undefined, costMinor: f.cost ?? undefined }),
    onSuccess: () => (toast.success('Equipment added'), qc.invalidateQueries({ queryKey: ['farm', 'equipment'] }), setAdding(false), setF({ code: '', name: '', kind: 'tractor', ownership: 'owned', purchaseDate: '', cost: null, branchId: '' })),
    onError: toast.error,
  });
  const status = useMutation({
    mutationFn: ({ id, s }: { id: string; s: string }) => tenantApi.patch(`/agriculture/equipment/${id}`, { status: s }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['farm', 'equipment'] }),
    onError: toast.error,
  });
  const items = list.data?.items ?? [];
  return (
    <Panel flush title="Equipment" actions={can('agriculture.plot.manage') && <Button size="sm" variant="primary" icon={<Plus className="size-3.5" />} onClick={() => setAdding(true)}>Add equipment</Button>}>
      {list.isLoading ? <TableSkeleton rows={4} cols={5} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !items.length ? <EmptyState title="No equipment" body="List tractors, pumps, sprayers and boilers to track their running costs." /> : (
        <Table>
          <thead><tr><Th>Equipment</Th>{branches.length > 1 && <Th>Farm</Th>}<Th>Type</Th><Th>Owned / hired</Th><Th align="right">Running cost booked</Th><Th>Status</Th></tr></thead>
          <tbody>{items.map((e) => (
            <Tr key={e.id}>
              <Td><span className="font-mono text-2xs text-ink-3">{e.code}</span> {e.name}</Td>
              {branches.length > 1 && <Td className="text-[12.5px]">{branches.find((b) => b.id === e.branchId)?.name ?? '—'}</Td>}
              <Td className="text-[12.5px] capitalize">{e.kind.replace('_', ' ')}</Td>
              <Td className="text-[12.5px] capitalize">{e.ownership}{e.costMinor ? <span className="block text-2xs text-ink-3">Bought {date(e.purchaseDate)} · {money(e.costMinor)}</span> : null}</Td>
              <Td align="right">{money(e.runningCostMinor)}<span className="block text-2xs text-ink-3">{e.entries} entr{e.entries === 1 ? 'y' : 'ies'}</span></Td>
              <Td>{can('agriculture.plot.manage') ? <Select aria-label={`Status of ${e.name}`} className="w-36" value={e.status} onChange={(ev) => status.mutate({ id: e.id, s: ev.target.value })}><option value="in_use">In use</option><option value="idle">Idle</option><option value="under_repair">Under repair</option><option value="disposed">Disposed</option></Select> : <Badge>{e.status.replace('_', ' ')}</Badge>}</Td>
            </Tr>
          ))}</tbody>
        </Table>
      )}
      {adding && (
        <Drawer open onClose={() => setAdding(false)} title="Add equipment" footer={<><Button onClick={() => setAdding(false)}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={!f.code || f.name.length < 2 || !farmBranch} onClick={() => save.mutate()}>Add</Button></>}>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Farm (branch)" className="col-span-2" hint="Equipment is used and costed within its own farm">{(p) => <Select {...p} value={farmBranch} onChange={(e) => setF({ ...f, branchId: e.target.value })}>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select>}</Field>
            <Field label="Code">{(p) => <Input {...p} className="font-mono uppercase" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} placeholder="TR-2" />}</Field>
            <Field label="Type">{(p) => <Select {...p} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{['tractor', 'power_tiller', 'sprayer', 'pump', 'harvester', 'boiler', 'polisher', 'vehicle', 'other'].map((k) => <option key={k} value={k}>{k.replace('_', ' ')}</option>)}</Select>}</Field>
            <Field label="Name" className="col-span-2">{(p) => <Input {...p} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Mahindra 575 tractor" />}</Field>
            <Field label="Owned or hired">{(p) => <Select {...p} value={f.ownership} onChange={(e) => setF({ ...f, ownership: e.target.value })}><option value="owned">Owned</option><option value="hired">Hired</option></Select>}</Field>
            <Field label="Purchase date" optional>{(p) => <Input {...p} type="date" value={f.purchaseDate} onChange={(e) => setF({ ...f, purchaseDate: e.target.value })} />}</Field>
            <Field label="Purchase cost" optional>{(p) => <MoneyInput {...p} value={f.cost} onChange={(v) => setF({ ...f, cost: v })} />}</Field>
          </div>
        </Drawer>
      )}
    </Panel>
  );
}
