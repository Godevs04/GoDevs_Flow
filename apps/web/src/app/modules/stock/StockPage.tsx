import { useQuery } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { AlertTriangle, ArrowLeftRight, Boxes, ClipboardCheck, IndianRupee, PackageX, SlidersHorizontal } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { tenantApi } from '../../../lib/api';
import { money } from '../../../lib/format';
import { useCan } from '../../../lib/session';
import { Badge, Button, CountUp, EmptyState, ErrorState, PageHeader, Pager, Panel, SearchInput, StatTile, Table, TableSkeleton, Tabs, Td, Th, qty, useDebounced } from '../../../ui';
import { WarehouseSelect, type Warehouse } from './common';

interface StockRow {
  _id: string; name: string; sku: string; unit: string; tracking: string; avgCostMinor?: number; reorderLevelMilli?: number; reorderQtyMilli?: number;
  qtyMilli: number; byWarehouse: Record<string, number>; valueMinor: number; low: boolean;
  /** Held for open workshop jobs and online orders: on hand but not free to sell. */
  reservedMilli?: number; availableMilli?: number;
}
interface StockResponse { items: StockRow[]; total: number; limit: number; summary: { items: number; valueMinor: number; low: number; out: number }; warehouses: Warehouse[] }

export function StockPage() {
  const can = useCan();
  const navigate = useNavigate();
  const showValue = can('inventory.valuation.view');
  const [q, setQ] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [filter, setFilter] = useState<'all' | 'low' | 'out' | 'negative'>('all');
  const [pageNo, setPageNo] = useState(1);
  const dq = useDebounced(q);
  const stock = useQuery({
    queryKey: ['stock', dq, warehouseId, filter, pageNo],
    queryFn: () => tenantApi.get<StockResponse>('/stock', { q: dq, warehouseId, filter: filter === 'all' ? undefined : filter, page: pageNo, limit: 50 }),
    placeholderData: (p) => p,
  });
  const s = stock.data?.summary;
  const whs = (stock.data?.warehouses ?? []).filter((w) => !warehouseId || w._id === warehouseId);
  const multi = !warehouseId && whs.length > 1 && whs.length <= 4;

  return (
    <>
      <PageHeader title="Stock" description="What is on the shelf right now, location by location. Every number here comes from the stock ledger."
        actions={<>
          {can('inventory.transfer.create') && <Button icon={<ArrowLeftRight className="size-4" />} onClick={() => navigate('/app/stock/transfers?new=1')}>Transfer</Button>}
          {can('inventory.count.create') && <Button icon={<ClipboardCheck className="size-4" />} onClick={() => navigate('/app/stock/counts')}>Count</Button>}
          {can('inventory.adjustment.create') && <Button variant="primary" icon={<SlidersHorizontal className="size-4" />} onClick={() => navigate('/app/stock/adjustments?new=1')}>Adjust stock</Button>}
        </>} />

      <div className={`mb-4 grid gap-3 ${showValue ? 'sm:grid-cols-4' : 'sm:grid-cols-3'}`}>
        <StatTile label="Items tracked" tone="brand" icon={<Boxes className="size-4" />} value={s ? <CountUp value={s.items} format={(n) => Math.round(n).toLocaleString('en-IN')} /> : '—'} sub={warehouseId ? 'at this location' : 'across all locations'} />
        {showValue && <StatTile label="Stock value at cost" tone="accent" icon={<IndianRupee className="size-4" />} value={s ? <CountUp value={s.valueMinor} /> : '—'} sub="weighted average cost" />}
        <StatTile label="Below reorder level" tone="warning" icon={<AlertTriangle className="size-4" />} value={s ? <CountUp value={s.low} format={(n) => Math.round(n).toLocaleString('en-IN')} /> : '—'} sub={<button className="underline-offset-2 hover:underline" onClick={() => (setFilter('low'), setPageNo(1))}>show them</button>} />
        <StatTile label="Out of stock" tone="danger" icon={<PackageX className="size-4" />} value={s ? <CountUp value={s.out} format={(n) => Math.round(n).toLocaleString('en-IN')} /> : '—'} sub={<button className="underline-offset-2 hover:underline" onClick={() => (setFilter('out'), setPageNo(1))}>show them</button>} />
      </div>

      <Panel flush>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <SearchInput value={q} onChange={(v) => (setQ(v), setPageNo(1))} placeholder="Item, SKU or barcode" />
          <WarehouseSelect className="w-52" value={warehouseId} onChange={(v) => (setWarehouseId(v), setPageNo(1))} allLabel="All locations" />
          <Tabs value={filter} onChange={(v) => (setFilter(v), setPageNo(1))} items={[
            { value: 'all', label: 'All' }, { value: 'low', label: 'Low', count: s?.low }, { value: 'out', label: 'Out', count: s?.out }, { value: 'negative', label: 'Negative' },
          ]} />
        </div>
        {stock.isLoading ? <TableSkeleton cols={5} /> : stock.isError ? <ErrorState error={stock.error} onRetry={() => stock.refetch()} /> : !stock.data?.items.length ? (
          <EmptyState icon={<Boxes className="size-6" />} title={filter === 'all' ? (q ? `Nothing matches “${q}”` : 'No stocked items yet') : 'Nothing in this list — good news'}
            body={filter === 'all' && !q ? 'Receive goods from a supplier or post opening stock to start the ledger.' : undefined}
            action={filter === 'all' && !q && can('inventory.adjustment.create') && <Button variant="primary" onClick={() => navigate('/app/stock/adjustments?new=1&reason=opening')}>Post opening stock</Button>} />
        ) : (
          <Table>
            <thead><tr>
              <Th>Item</Th>
              {multi ? whs.map((w) => <Th key={w._id} align="right">{w.code || w.name}</Th>) : null}
              <Th align="right">On hand</Th><Th align="right">Reorder at</Th>{showValue && <Th align="right">Value</Th>}<Th />
            </tr></thead>
            <tbody>
              {stock.data.items.map((r, i) => {
                const out = r.qtyMilli <= 0;
                const level = r.reorderLevelMilli ? Math.min(1, Math.max(0, r.qtyMilli / (r.reorderLevelMilli * 2))) : null;
                return (
                  <motion.tr key={r._id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: Math.min(i, 15) * 0.012 }}
                    className="cursor-pointer hover:bg-brand-soft/40 focus-visible:bg-brand-soft focus-visible:outline-none" tabIndex={0}
                    onClick={() => navigate(`/app/products/${r._id}`)} onKeyDown={(e) => e.key === 'Enter' && navigate(`/app/products/${r._id}`)}>
                    <Td>
                      <p className="font-medium">{r.name}</p>
                      <p className="font-mono text-2xs text-ink-3">{r.sku}{r.tracking !== 'none' ? ` · ${r.tracking}` : ''}</p>
                    </Td>
                    {multi ? whs.map((w) => <Td key={w._id} align="right" className="text-ink-2">{qty(r.byWarehouse[w._id] ?? 0)}</Td>) : null}
                    <Td align="right">
                      <span className={out ? 'font-semibold text-danger' : r.low ? 'font-semibold text-warning' : 'font-semibold'}>{qty(r.qtyMilli, r.unit)}</span>
                      {(r.reservedMilli ?? 0) > 0 && (
                        <p className="text-2xs text-ink-3" title="Held for open workshop jobs or online orders; it cannot be sold at the counter">
                          {qty(r.reservedMilli!)} held · {qty(r.availableMilli ?? r.qtyMilli - r.reservedMilli!)} free
                        </p>
                      )}
                      {level !== null && (
                        <div className="ml-auto mt-1 h-1 w-20 overflow-hidden rounded-full bg-sunken">
                          <div className={`h-full rounded-full ${out ? 'bg-danger' : r.low ? 'bg-warning' : 'bg-positive'}`} style={{ width: `${level * 100}%` }} />
                        </div>
                      )}
                    </Td>
                    <Td align="right" className="text-ink-3">{r.reorderLevelMilli ? qty(r.reorderLevelMilli) : '—'}</Td>
                    {showValue && <Td align="right">{money(r.valueMinor)}</Td>}
                    <Td align="right">{out ? <Badge tone="danger">Out</Badge> : r.low ? <Badge tone="warning">Reorder</Badge> : null}</Td>
                  </motion.tr>
                );
              })}
            </tbody>
          </Table>
        )}
        {stock.data && <Pager page={pageNo} total={stock.data.total} limit={stock.data.limit} onPage={setPageNo} />}
      </Panel>
      {s && s.low > 0 && can('purchasing.order.create') && (
        <p className="mt-3 text-[12.5px] text-ink-3">{s.low} item{s.low === 1 ? ' is' : 's are'} at or below the reorder level. <Link to="/app/purchase-orders/new" className="font-medium text-brand hover:underline">Raise a purchase order →</Link></p>
      )}
    </>
  );
}
