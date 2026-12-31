import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import { Minus, Plus, SlidersHorizontal, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { ApiError, postOnce, tenantApi } from '../../../lib/api';
import { date, money } from '../../../lib/format';
import { useCan, useChargesGst } from '../../../lib/session';
import { Checkbox, Badge, Button, Drawer, EmptyState, ErrorState, Field, Input, MoneyInput, PageHeader, Pager, Panel, ProductPicker, QtyInput, Select, Table, TableSkeleton, Td, Th, Tr, qty, toast, type ProductLite, } from '../../../ui';
import { BatchSelect, REASON_LABEL, SerialEntry, SerialPicker, WarehouseSelect, useDefaultWarehouse, useWarehouses } from './common';

interface Adjustment {
  id: string; number: string; date: string; warehouseId: string; reason: string; note?: string; valueMinor: number;
  lines: { productId: string; name: string; sku: string; batchNo?: string; serialNos?: string[]; qtyMilli: number; unitCostMinor: number }[];
}

export function AdjustmentsPage() {
  const can = useCan();
  const [params, setParams] = useSearchParams();
  const [pageNo, setPageNo] = useState(1);
  const [open, setOpen] = useState(params.get('new') === '1');
  const [expanded, setExpanded] = useState<string | null>(null);
  const whs = useWarehouses();
  const whName = new Map((whs.data ?? []).map((w) => [w.id, w.name]));
  const list = useQuery({ queryKey: ['stock-adjustments', pageNo], queryFn: () => tenantApi.get<{ items: Adjustment[]; total: number; limit: number }>('/stock/adjustments', { page: pageNo }), placeholderData: (p) => p });
  const close = () => {
    setOpen(false);
    if (params.get('new')) setParams({}, { replace: true });
  };

  return (
    <>
      <PageHeader title="Stock adjustments" description="Opening stock, breakage, expiry write-offs and corrections. Each one posts to the books at average cost."
        actions={can('inventory.adjustment.create') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setOpen(true)}>New adjustment</Button>} />
      <Panel flush>
        {list.isLoading ? <TableSkeleton cols={5} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data?.items.length ? (
          <EmptyState icon={<SlidersHorizontal className="size-6" />} title="No adjustments yet" body="Start with opening stock if you are moving from another system."
            action={can('inventory.adjustment.create') && <Button variant="primary" onClick={() => setOpen(true)}>Record adjustment</Button>} />
        ) : (
          <Table>
            <thead><tr><Th>Number</Th><Th>Date</Th><Th>Reason</Th><Th>Location</Th><Th align="right">Lines</Th><Th align="right">Value</Th></tr></thead>
            <tbody>
              {list.data.items.map((a) => (
                <AdjustmentRow key={a.id} a={a} whName={whName.get(a.warehouseId)} open={expanded === a.id} onToggle={() => setExpanded(expanded === a.id ? null : a.id)} />
              ))}
            </tbody>
          </Table>
        )}
        {list.data && <Pager page={pageNo} total={list.data.total} limit={list.data.limit} onPage={setPageNo} />}
      </Panel>
      <AdjustmentDrawer open={open} onClose={close} initialReason={params.get('reason') ?? undefined} />
    </>
  );
}

function AdjustmentRow({ a, whName, open, onToggle }: { a: Adjustment; whName?: string; open: boolean; onToggle: () => void }) {
  return (
    <>
      <Tr onClick={onToggle} selected={open}>
        <Td className="font-mono whitespace-nowrap font-medium">{a.number}</Td>
        <Td className="text-ink-2">{date(a.date)}</Td>
        <Td><Badge tone={a.reason === 'opening' ? 'brand' : ['damage', 'expiry', 'theft', 'wastage'].includes(a.reason) ? 'danger' : 'neutral'}>{REASON_LABEL[a.reason] ?? a.reason}</Badge>{a.note && <span className="ml-2 text-[12px] text-ink-3">{a.note}</span>}</Td>
        <Td className="text-ink-2">{whName ?? '—'}</Td>
        <Td align="right">{a.lines.length}</Td>
        <Td align="right" className={a.valueMinor < 0 ? 'font-medium text-danger' : 'font-medium'}>{a.valueMinor < 0 ? '−' : ''}{money(Math.abs(a.valueMinor))}</Td>
      </Tr>
      {open && (
        <tr>
          <td colSpan={6} className="border-b border-line bg-sunken/40 px-6 py-2">
            <motion.ul initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} className="divide-y divide-line/70 text-[13px]">
              {a.lines.map((l, i) => (
                <li key={i} className="flex items-center gap-3 py-1.5">
                  <span className="flex-1">{l.name} <span className="font-mono text-2xs text-ink-3">{l.sku}{l.batchNo ? ` · ${l.batchNo}` : ''}{l.serialNos?.length ? ` · ${l.serialNos.join(', ')}` : ''}</span></span>
                  <span className={`w-28 text-right font-medium tabular ${l.qtyMilli < 0 ? 'text-danger' : 'text-positive'}`}>{l.qtyMilli > 0 ? '+' : '−'}{qty(Math.abs(l.qtyMilli))}</span>
                  <span className="w-28 text-right text-ink-3 tabular">@ {money(l.unitCostMinor)}</span>
                </li>
              ))}
            </motion.ul>
          </td>
        </tr>
      )}
    </>
  );
}

interface Line { key: number; product: ProductLite | null; dir: 1 | -1; qtyMilli: number | null; batchId: string; batchNo: string; expiryDate: string; unitCostMinor: number | null; serialNos: string[] }
const newLine = (dir: 1 | -1 = 1): Line => ({ key: Math.random(), product: null, dir, qtyMilli: null, batchId: '', batchNo: '', expiryDate: '', unitCostMinor: null, serialNos: [] });

function AdjustmentDrawer({ open, onClose, initialReason }: { open: boolean; onClose: () => void; initialReason?: string }) {
  const qc = useQueryClient();
  const def = useDefaultWarehouse();
  const [warehouseId, setWarehouseId] = useState('');
  const [reason, setReason] = useState(initialReason ?? 'correction');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<Line[]>([newLine()]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    if (open) {
      setReason(initialReason ?? 'correction');
      setLines([newLine(initialReason && initialReason !== 'opening' && initialReason !== 'correction' ? -1 : 1)]);
      setNote('');
      setCostsWithGst(false);
      setErrors({});
    }
  }, [open, initialReason]);
  useEffect(() => {
    if (!warehouseId && def) setWarehouseId(def.id);
  }, [def, warehouseId]);
  const registered = useChargesGst();
  const [costsWithGst, setCostsWithGst] = useState(false);
  const outward = ['damage', 'expiry', 'theft', 'wastage'].includes(reason);
  const inwardOnly = reason === 'opening';
  const upd = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const valid = lines.filter((l) => l.product && l.qtyMilli);

  const save = useMutation({
    mutationFn: () => postOnce<Adjustment>('/stock/adjustments', {
      warehouseId, reason, note: note || undefined, ...(reason === 'opening' && registered && costsWithGst ? { costsWithGst: true } : {}),
      lines: valid.map((l) => {
        const dir = inwardOnly ? 1 : outward ? -1 : l.dir;
        const batch = l.product!.tracking === 'batch';
        const serial = l.product!.tracking === 'serial';
        return {
          productId: l.product!.id, qtyMilli: dir * l.qtyMilli!, ...(serial ? { serialNos: l.serialNos } : {}),
          ...(batch && dir < 0 ? { batchId: l.batchId || undefined } : {}),
          ...(batch && dir > 0 ? (l.batchId ? { batchId: l.batchId } : { batchNo: l.batchNo || undefined, expiryDate: l.expiryDate || undefined }) : {}),
          ...(dir > 0 && l.unitCostMinor != null ? { unitCostMinor: l.unitCostMinor } : {}),
        };
      }),
    }),
    onSuccess: (a) => {
      toast.success(`${a.number} posted`);
      ['stock-adjustments', 'stock', 'products', 'stock-movements', 'stock-batches', 'product', 'stock-serials'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      onClose();
    },
    onError: (e) => (e instanceof ApiError && e.details?.fields ? (setErrors(e.details.fields), toast.error(e)) : toast.error(e)),
  });

  return (
    <Drawer open={open} onClose={onClose} width={720} title="New stock adjustment" subtitle="Quantities are checked against stock on the server; nothing can go negative here."
      footer={<><span className="mr-auto self-center text-[12.5px] text-ink-3">{valid.length} line{valid.length === 1 ? '' : 's'} ready</span><Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" disabled={!warehouseId || !valid.length} loading={save.isPending} onClick={() => save.mutate()}>Post adjustment</Button></>}>
      <div className="grid grid-cols-2 gap-x-4 gap-y-3">
        <Field label="Location" error={errors.warehouseId}>{(f) => <WarehouseSelect id={f.id} invalid={f.invalid} value={warehouseId} onChange={setWarehouseId} />}</Field>
        <Field label="Reason">{(f) => (
          <Select {...f} value={reason} onChange={(e) => setReason(e.target.value)}>
            {['opening', 'correction', 'damage', 'expiry', 'wastage', 'theft', 'other'].map((r) => <option key={r} value={r}>{REASON_LABEL[r]}</option>)}
          </Select>
        )}</Field>
        <Field label="Note" optional className="col-span-2">{(f) => <Input {...f} value={note} onChange={(e) => setNote(e.target.value)} placeholder={outward ? 'What happened? e.g. carton crushed in transit' : 'Reference for auditors'} />}</Field>
      </div>
      {inwardOnly && registered && <Checkbox className="mt-3 text-[13px]" label="The unit costs contain GST that I claimed" description="The GST is then taken out. Leave it empty if you could not claim it: then it is part of the cost." checked={costsWithGst} onChange={(e) => setCostsWithGst(e.target.checked)} />}
      <p className="mt-4 mb-2 text-[12px] font-semibold tracking-[0.04em] text-ink-3 uppercase">
        Items {inwardOnly ? '— added to stock' : outward ? '— removed from stock' : '— choose + to add, − to remove'}
      </p>
      <div className="space-y-2">
        <AnimatePresence initial={false}>
          {lines.map((l, i) => {
            const dir = inwardOnly ? 1 : outward ? -1 : l.dir;
            const batch = l.product?.tracking === 'batch';
            const serial = l.product?.tracking === 'serial';
            return (
              <motion.div key={l.key} layout initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 20 }} className="rounded-control border border-line bg-solid/70 p-2.5">
                <div className="flex items-start gap-2">
                  {!inwardOnly && !outward && (
                    <button type="button" aria-label={dir > 0 ? 'Adding; switch to removing' : 'Removing; switch to adding'} onClick={() => upd(l.key, { dir: dir > 0 ? -1 : 1, batchId: '', serialNos: [], qtyMilli: l.product?.tracking === 'serial' ? null : l.qtyMilli })}
                      className={`mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-[8px] text-white transition ${dir > 0 ? 'bg-positive' : 'bg-danger'}`}>
                      {dir > 0 ? <Plus className="size-4" /> : <Minus className="size-4" />}
                    </button>
                  )}
                  <ProductPicker className="flex-1" value={l.product} kinds="standard,finished_good,ingredient,raw_material,semi_finished,medicine" onChange={(p) => upd(l.key, { product: p, batchId: '', serialNos: [], qtyMilli: p?.tracking === 'serial' ? null : l.qtyMilli, unitCostMinor: p?.purchasePriceMinor ?? null })} invalid={Boolean(errors[`lines.${i}.productId`])} />
                  <QtyInput className="w-32" aria-label={serial ? 'Quantity (from serial numbers)' : 'Quantity'} unit={l.product?.unit} value={l.qtyMilli} onChange={(v) => { if (!serial) upd(l.key, { qtyMilli: v }); }}
                    onKeyDown={(e) => { if (e.key === 'Enter' && i === lines.length - 1 && l.product && l.qtyMilli) { e.preventDefault(); setLines([...lines, newLine(l.dir)]); } }} />
                  {dir > 0 && <MoneyInput className="w-32" aria-label="Unit cost" placeholder="Unit cost" value={l.unitCostMinor} onChange={(v) => upd(l.key, { unitCostMinor: v })} />}
                  <Button size="sm" variant="ghost" className="mt-1" aria-label="Remove line" icon={<Trash2 className="size-3.5" />} onClick={() => setLines(lines.length > 1 ? lines.filter((x) => x.key !== l.key) : [newLine()])} />
                </div>
                {serial && (
                  <div className="mt-2 pl-10">
                    {dir < 0
                      ? <SerialPicker productId={l.product!.id} warehouseId={warehouseId} value={l.serialNos} label={reason === 'damage' ? 'Units damaged' : 'Units to write off'} onChange={(v) => upd(l.key, { serialNos: v, qtyMilli: v.length ? v.length * 1000 : null })} />
                      : <SerialEntry value={l.serialNos} onChange={(v) => upd(l.key, { serialNos: v, qtyMilli: v.length ? v.length * 1000 : null })} />}
                    {errors[`lines.${i}.serialNos`] && <p role="alert" className="mt-1 text-[12px] text-danger">{errors[`lines.${i}.serialNos`]}</p>}
                  </div>
                )}
                {batch && (
                  <div className="mt-2 grid grid-cols-3 gap-2 pl-10">
                    {dir < 0 ? (
                      <div className="col-span-3"><BatchSelect productId={l.product!.id} warehouseId={warehouseId} value={l.batchId} onChange={(v) => upd(l.key, { batchId: v })} /></div>
                    ) : (
                      <>
                        <Input aria-label="Batch number" placeholder="Batch no." className="font-mono" value={l.batchNo} onChange={(e) => upd(l.key, { batchNo: e.target.value, batchId: '' })} />
                        <Input aria-label="Expiry date" type="date" value={l.expiryDate} onChange={(e) => upd(l.key, { expiryDate: e.target.value })} />
                        <BatchSelect productId={l.product!.id} warehouseId={warehouseId} value={l.batchId} onChange={(v) => upd(l.key, { batchId: v, batchNo: '' })} />
                      </>
                    )}
                  </div>
                )}
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
      <Button size="sm" variant="ghost" className="mt-2" icon={<Plus className="size-3.5" />} onClick={() => setLines([...lines, newLine(lines[lines.length - 1]?.dir ?? 1)])}>Add line</Button>
      <p className="mt-1 text-[12px] text-ink-3">Tip: press Enter in the quantity box to start the next line.</p>
    </Drawer>
  );
}
