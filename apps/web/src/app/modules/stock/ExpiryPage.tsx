import { useQuery } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { AlarmClock, Bell, CalendarClock, CalendarX2, PackageMinus } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { tenantApi } from '../../../lib/api';
import { date, money } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import { Badge, Button, EmptyState, ErrorState, PageHeader, Panel, SearchInput, StatTile, Table, TableSkeleton, Tabs, Td, Th, qty } from '../../../ui';
import { BATCH_STATUS, BatchDrawer } from './BatchDrawer';
import { ExpiryNoticesDialog } from './ExpiryNotices';
import { WarehouseSelect, useTradeRules, type BatchRow } from './common';

function band(days: number | null, near: number) {
  if (days === null) return { tone: 'neutral' as const, label: 'No expiry' };
  if (days < 0) return { tone: 'danger' as const, label: `Expired ${-days} d ago` };
  if (days === 0) return { tone: 'danger' as const, label: 'Expires today' };
  if (days <= near) return { tone: 'danger' as const, label: `${days} d left` };
  if (days <= Math.max(90, near)) return { tone: 'warning' as const, label: `${days} d left` };
  return { tone: 'positive' as const, label: `${Math.round(days / 30)} mo left` };
}

export function ExpiryPage() {
  const can = useCan();
  const navigate = useNavigate();
  const showValue = can('inventory.valuation.view');
  const [horizon, setHorizon] = useState('90');
  const [warehouseId, setWarehouseId] = useState('');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [notices, setNotices] = useState(false);
  const near = useTradeRules().nearExpiryDays;
  const medicines = useTenant((s) => s.session?.organization.industry) === 'pharmacy';
  const list = useQuery({
    queryKey: ['stock-batches', horizon],
    queryFn: () => tenantApi.get<{ items: BatchRow[] }>('/stock/batches', horizon === 'all' ? { all: 'true' } : { days: horizon }),
  });
  const s = q.trim().toLowerCase();
  const rows = (list.data?.items ?? []).filter((r) => (!warehouseId || r.warehouseId === warehouseId) && (!s || r.product?.name.toLowerCase().includes(s) || r.batchNo.toLowerCase().includes(s) || r.product?.drug?.genericName?.toLowerCase().includes(s)));
  const expired = rows.filter((r) => r.daysLeft !== null && r.daysLeft < 0);
  const soon = rows.filter((r) => r.daysLeft !== null && r.daysLeft >= 0 && r.daysLeft <= near);
  const sum = (xs: BatchRow[]) => xs.reduce((a, r) => a + r.valueMinor, 0);

  return (
    <>
      <PageHeader title="Batches & expiry" description="Sell first what expires first. Billing already picks the earliest batch (FEFO); this screen is for pulling stock off the shelf in time."
        actions={<><Button icon={<Bell className="size-4" />} onClick={() => setNotices(true)}>Notices</Button>{can('inventory.adjustment.create') && expired.length > 0 && <Button variant="danger" icon={<PackageMinus className="size-4" />} onClick={() => navigate('/app/stock/adjustments?new=1&reason=expiry')}>Write off expired</Button>}</>} />
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatTile label="Expired, still in stock" tone="danger" icon={<CalendarX2 className="size-4" />} value={expired.length} sub={showValue ? `${money(sum(expired))} at cost` : 'batches'} />
        <StatTile label={`Expiring within ${near} days`} tone="warning" icon={<AlarmClock className="size-4" />} value={soon.length} sub={showValue ? `${money(sum(soon))} at cost` : 'batches'} />
        <StatTile label={horizon === 'all' ? 'Batches in stock' : `Batches expiring in ${horizon} days`} tone="accent" icon={<CalendarClock className="size-4" />} value={rows.length} sub={showValue ? `${money(sum(rows))} at cost` : undefined} />
      </div>
      <Panel flush>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <SearchInput value={q} onChange={setQ} placeholder={medicines ? 'Medicine, generic or batch' : 'Item or batch'} />
          <WarehouseSelect className="w-52" value={warehouseId} onChange={setWarehouseId} allLabel="All locations" />
          <Tabs value={horizon} onChange={setHorizon} items={[{ value: '30', label: '30 days' }, { value: '90', label: '90 days' }, { value: '180', label: '6 months' }, { value: 'all', label: 'All batches' }]} />
        </div>
        {list.isLoading ? <TableSkeleton cols={6} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !rows.length ? (
          <EmptyState icon={<CalendarClock className="size-6" />} title="Nothing expiring in this window" body="Batches are created when you receive goods with a batch number and expiry date." />
        ) : (
          <Table>
            <thead><tr><Th>Item</Th><Th>Batch</Th><Th>Expiry</Th><Th>Location</Th><Th align="right">Qty</Th><Th align="right">MRP</Th>{showValue && <Th align="right">Value</Th>}</tr></thead>
            <tbody>
              {rows.map((r, i) => {
                const b = band(r.daysLeft, near);
                return (
                  <motion.tr key={`${r.batchId}-${r.warehouseId}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: Math.min(i, 15) * 0.012 }}
                    className={r.daysLeft !== null && r.daysLeft < 0 ? 'bg-danger-soft/40' : ''}>
                    <Td>
                      {r.product ? <Link to={`/app/products/${r.product.id}`} className="font-medium hover:text-brand">{r.product.name}</Link> : '—'}
                      <p className="text-2xs text-ink-3">{r.product?.drug?.genericName ?? r.product?.sku}{r.product?.drug?.schedule && r.product.drug.schedule !== 'OTC' ? ` · Sch ${r.product.drug.schedule}` : ''}</p>
                    </Td>
                    <Td className="whitespace-nowrap"><button type="button" className="font-mono text-brand hover:underline" onClick={() => setOpen(r.batchId)}>{r.batchNo}</button>{r.status && r.status !== 'active' && <Badge className="ml-2" tone={BATCH_STATUS[r.status].tone}>{BATCH_STATUS[r.status].label}</Badge>}</Td>
                    <Td><span className="mr-2 text-ink-2">{r.expiryDate ? date(r.expiryDate) : r.bestBeforeDate ? `Best before ${date(r.bestBeforeDate)}` : '—'}</span><Badge tone={b.tone}>{b.label}</Badge></Td>
                    <Td className="text-ink-2">{r.warehouseName}</Td>
                    <Td align="right" className="font-medium">{qty(r.qtyMilli, r.product?.unit)}{!!r.quarantinedMilli && <p className="text-2xs font-normal text-warning">{qty(r.quarantinedMilli)} kept back</p>}</Td>
                    <Td align="right" className="text-ink-2">{money(r.mrpMinor)}</Td>
                    {showValue && <Td align="right">{money(r.valueMinor)}</Td>}
                  </motion.tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Panel>
      <BatchDrawer id={open} onClose={() => setOpen(null)} />
      {notices && <ExpiryNoticesDialog onClose={() => setNotices(false)} />}
    </>
  );
}
