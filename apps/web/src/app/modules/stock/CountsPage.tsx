import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { ArrowLeft, CheckCheck, ClipboardCheck, Plus, Save } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ApiError, tenantApi } from '../../../lib/api';
import { date, dateTime } from '../../../lib/format';
import { useCan } from '../../../lib/session';
import { Badge, Button, Dialog, EmptyState, ErrorState, Field, Input, PageHeader, Panel, QtyInput, SearchInput, Select, StatTile, Table, TableSkeleton, Tabs, Td, Th, Tr, qty, toast } from '../../../ui';
import type { Category } from './ProductsPage';
import { WarehouseSelect, statusLabel, statusTone, useDefaultWarehouse, useWarehouses } from './common';

interface CountLine { productId: string; name: string; sku: string; batchId?: string; batchNo?: string; systemQtyMilli: number; countedQtyMilli?: number | null }
interface StockCount { id: string; number: string; date: string; warehouseId: string; status: 'draft' | 'posted'; note?: string; adjustmentId?: string; lines?: CountLine[] }

export function CountsPage() {
  const can = useCan();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const whs = useWarehouses();
  const whName = new Map((whs.data ?? []).map((w) => [w.id, w.name]));
  const list = useQuery({ queryKey: ['stock-counts'], queryFn: () => tenantApi.get<{ items: StockCount[] }>('/stock/counts') });
  return (
    <>
      <PageHeader title="Stock counts" description="Count the shelf, enter what you find, and post the differences as one auditable adjustment."
        actions={can('inventory.count.create') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setOpen(true)}>Start a count</Button>} />
      <Panel flush>
        {list.isLoading ? <TableSkeleton cols={4} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data?.items.length ? (
          <EmptyState icon={<ClipboardCheck className="size-6" />} title="No counts yet" body="A count covers one location. Count a category at a time if the store is large."
            action={can('inventory.count.create') && <Button variant="primary" onClick={() => setOpen(true)}>Start first count</Button>} />
        ) : (
          <Table>
            <thead><tr><Th>Number</Th><Th>Started</Th><Th>Location</Th><Th>Status</Th><Th>Note</Th></tr></thead>
            <tbody>{list.data.items.map((c) => (
              <Tr key={c.id} onClick={() => navigate(`/app/stock/counts/${c.id}`)}>
                <Td className="font-mono whitespace-nowrap font-medium">{c.number}</Td><Td className="text-ink-2">{dateTime(c.date)}</Td><Td>{whName.get(c.warehouseId) ?? '—'}</Td>
                <Td><Badge tone={statusTone(c.status)}>{c.status === 'draft' ? 'Counting' : 'Posted'}</Badge></Td><Td className="text-ink-3">{c.note ?? ''}</Td>
              </Tr>
            ))}</tbody>
          </Table>
        )}
      </Panel>
      <StartCountDialog open={open} onClose={() => setOpen(false)} />
    </>
  );
}

function StartCountDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const def = useDefaultWarehouse();
  const [warehouseId, setWarehouseId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [note, setNote] = useState('');
  const [part, setPart] = useState(1);
  const cats = useQuery({ queryKey: ['categories'], queryFn: () => tenantApi.get<{ items: Category[] }>('/categories'), enabled: open });
  const wh = warehouseId || def?.id || '';
  const range = `${wh}:${categoryId}`;
  const [tooMany, setTooMany] = useState<{ items: number; parts: number; range: string } | null>(null);
  const parts = tooMany?.range === range ? tooMany.parts : 1;
  const start = useMutation({
    mutationFn: () => tenantApi.post<StockCount>('/stock/counts', { warehouseId: wh, categoryId: categoryId || undefined, note: note || undefined, part: parts > 1 ? part : undefined }),
    onSuccess: (c) => (setTooMany(null), toast.success(`${c.number} started with ${c.lines?.length ?? 0} lines`), qc.invalidateQueries({ queryKey: ['stock-counts'] }), onClose(), navigate(`/app/stock/counts/${c.id}`)),
    onError: (e) => {
      const d = e instanceof ApiError && e.code === 'LIMIT_REACHED' ? (e.details as { items: number; parts: number }) : null;
      if (d) { setTooMany({ ...d, range }); setPart(1); } else toast.error(e);
    },
  });
  return (
    <Dialog open={open} onClose={onClose} title="Start a stock count"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!wh} loading={start.isPending} onClick={() => start.mutate()}>Start count</Button></>}>
      <div className="space-y-3">
        <Field label="Location">{(f) => <WarehouseSelect id={f.id} invalid={f.invalid} value={wh} onChange={setWarehouseId} />}</Field>
        <Field label="Category" optional hint="Leave blank to count everything at this location">{(f) => (
          <Select {...f} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">All categories</option>{cats.data?.items.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        )}</Field>
        {parts > 1 && (
          <Field label="Part" hint={`${tooMany!.items} items are too many for one count. Start one count for each part, or choose a category.`}>{(f) => (
            <Select {...f} value={part} onChange={(e) => setPart(Number(e.target.value))}>{Array.from({ length: parts }, (_, i) => <option key={i} value={i + 1}>{`Part ${i + 1} of ${parts}, by name`}</option>)}</Select>
          )}</Field>
        )}
        <Field label="Note" optional>{(f) => <Input {...f} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Month-end count, aisle 3" />}</Field>
        <p className="text-[12px] text-ink-3">You can keep selling. Each line is compared with the stock at the moment you enter what you counted, so enter it at the shelf, not later.</p>
      </div>
    </Dialog>
  );
}

export function CountDetailPage() {
  const { id } = useParams();
  const can = useCan();
  const qc = useQueryClient();
  const whs = useWarehouses();
  const [entries, setEntries] = useState<Record<number, number | null>>({});
  const [q, setQ] = useState('');
  const [view, setView] = useState<'all' | 'pending' | 'diff'>('all');
  const [confirm, setConfirm] = useState(false);
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  const count = useQuery({ queryKey: ['stock-count', id], queryFn: () => tenantApi.get<StockCount>(`/stock/counts/${id}`) });
  const c = count.data;
  const lines = useMemo(() => (c?.lines ?? []).map((l, index) => ({ ...l, index, counted: index in entries ? entries[index] : l.countedQtyMilli ?? null })), [c, entries]);
  const dirty = Object.keys(entries).length > 0;
  const editable = c?.status === 'draft' && can('inventory.count.create');

  // One after the other, so that an older answer never comes last. What was typed meanwhile stays.
  const save = useMutation({
    scope: { id: `stock-count-${id}` },
    mutationFn: (sent: Record<number, number | null>) => tenantApi.patch<StockCount>(`/stock/counts/${id}`, { lines: Object.entries(sent).map(([index, v]) => ({ index: Number(index), countedQtyMilli: v })) }),
    onSuccess: (x, sent) => (qc.setQueryData(['stock-count', id], x), setEntries((now) => Object.fromEntries(Object.entries(now).filter(([k, v]) => !(k in sent) || sent[Number(k)] !== v)))),
    onError: (e) => toast.error(e instanceof ApiError ? e : String(e)),
  });
  /** Each line is saved when it is left: its difference counts from that moment. */
  const saveLine = (index: number) => { if (index in entries && !(save.isPending && save.variables?.[index] === entries[index])) save.mutate({ [index]: entries[index]! }); };
  const post = useMutation({
    mutationFn: async () => {
      if (dirty) await save.mutateAsync(entries);
      return tenantApi.post<{ count: StockCount; adjustment: { number: string } | null }>(`/stock/counts/${id}/post`);
    },
    onSuccess: (r) => {
      toast.success(r.adjustment ? `Posted — differences booked as ${r.adjustment.number}` : 'Posted — no differences found');
      ['stock-count', 'stock-counts', 'stock', 'products', 'stock-movements', 'stock-adjustments'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      setConfirm(false);
    },
    onError: (e) => (toast.error(e), setConfirm(false)),
  });

  if (count.isLoading) return <Panel><TableSkeleton rows={8} /></Panel>;
  if (count.isError || !c) return <ErrorState error={count.error} onRetry={() => count.refetch()} />;

  const countedN = lines.filter((l) => l.counted != null).length;
  const diffs = lines.filter((l) => l.counted != null && l.counted !== l.systemQtyMilli);
  const s = q.trim().toLowerCase();
  const shown = lines.filter((l) => (!s || l.name.toLowerCase().includes(s) || l.sku.toLowerCase().includes(s) || l.batchNo?.toLowerCase().includes(s))
    && (view === 'all' || // By what is saved: a line does not leave the list while its number is being typed.
      (view === 'pending' ? l.countedQtyMilli == null : l.countedQtyMilli != null && l.countedQtyMilli !== l.systemQtyMilli)));
  const wh = whs.data?.find((w) => w.id === c.warehouseId);

  return (
    <>
      <Link to="/app/stock/counts" className="mb-2 inline-flex items-center gap-1 text-[13px] text-ink-3 hover:text-brand"><ArrowLeft className="size-3.5" /> All counts</Link>
      <PageHeader title={`Count ${c.number}`} description={`${wh?.name ?? 'Location'} · started ${date(c.date)}${c.note ? ` · ${c.note}` : ''}`}
        meta={<Badge tone={statusTone(c.status)}>{c.status === 'draft' ? 'Counting' : statusLabel(c.status)}</Badge>}
        actions={editable && <>
          <Button icon={<Save className="size-4" />} disabled={!dirty} loading={save.isPending} onClick={() => save.mutate(entries)}>Save progress</Button>
          {can('inventory.count.approve') && <Button variant="primary" icon={<CheckCheck className="size-4" />} disabled={!countedN} onClick={() => setConfirm(true)}>Post count</Button>}
        </>} />
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatTile label="Counted" tone="brand" value={`${countedN} / ${lines.length}`}>
          <div className="h-1.5 overflow-hidden rounded-full bg-solid"><motion.div className="h-full rounded-full bg-brand" animate={{ width: `${lines.length ? (countedN / lines.length) * 100 : 0}%` }} /></div>
        </StatTile>
        <StatTile label="Lines with a difference" tone={diffs.length ? 'warning' : 'accent'} value={diffs.length} sub="posted as one adjustment" />
        <StatTile label="Net units difference" tone="neutral" value={qty(diffs.reduce((a, l) => a + ((l.counted ?? 0) - l.systemQtyMilli), 0))} sub="uncounted lines are left unchanged" />
      </div>
      <Panel flush>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <SearchInput value={q} onChange={setQ} placeholder="Find item or batch" />
          <Tabs value={view} onChange={setView} items={[{ value: 'all', label: 'All', count: lines.length }, { value: 'pending', label: 'Not counted', count: lines.length - countedN }, { value: 'diff', label: 'Differences', count: diffs.length }]} />
          {editable && <span className="ml-auto text-[12px] text-ink-3">Enter saves the line and moves to the next</span>}
        </div>
        {!shown.length ? <EmptyState title="No lines in this view" /> : (
          <Table>
            <thead><tr><Th>Item</Th><Th>Batch</Th><Th align="right">System</Th><Th align="right">Counted</Th><Th align="right">Difference</Th></tr></thead>
            <tbody>
              {shown.map((l, i) => {
                const d = l.counted == null ? null : l.counted - l.systemQtyMilli;
                return (
                  <Tr key={l.index} className={l.counted != null ? 'bg-positive-soft/20' : ''}>
                    <Td><p className="font-medium">{l.name}</p><p className="font-mono text-2xs text-ink-3">{l.sku}</p></Td>
                    <Td className="font-mono whitespace-nowrap text-[12px] text-ink-2">{l.batchNo ?? '—'}</Td>
                    <Td align="right" className="text-ink-2">{qty(l.systemQtyMilli)}</Td>
                    <Td align="right" className="w-40">
                      {editable ? (
                        <QtyInput ref={(el) => { inputs.current[i] = el; }} aria-label={`Counted ${l.name}`} value={l.counted} onChange={(v) => setEntries((e) => ({ ...e, [l.index]: v }))} onBlur={() => saveLine(l.index)}
                          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); inputs.current[i + 1]?.focus(); inputs.current[i + 1]?.select(); } }} />
                      ) : l.counted != null ? qty(l.counted) : <span className="text-ink-3">not counted</span>}
                    </Td>
                    <Td align="right" className={`font-semibold ${d == null || d === 0 ? 'text-ink-3' : d > 0 ? 'text-positive' : 'text-danger'}`}>{d == null ? '—' : d === 0 ? 'matches' : `${d > 0 ? '+' : '−'}${qty(Math.abs(d))}`}</Td>
                  </Tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Panel>
      <Dialog open={confirm} onClose={() => setConfirm(false)} title={`Post ${c.number}?`}
        footer={<><Button onClick={() => setConfirm(false)}>Keep counting</Button><Button variant="primary" loading={post.isPending} onClick={() => post.mutate()}>Post {diffs.length} difference{diffs.length === 1 ? '' : 's'}</Button></>}>
        {countedN < lines.length ? `${lines.length - countedN} line(s) are not counted and will be left as they are. ` : ''}
        The differences are added to today's stock, so what was sold since counting stays sold, and their value is booked to stock adjustments. Posted counts cannot be edited.
      </Dialog>
    </>
  );
}
