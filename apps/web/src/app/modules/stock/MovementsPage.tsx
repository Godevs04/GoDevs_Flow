import { useQuery } from '@tanstack/react-query';
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { tenantApi } from '../../../lib/api';
import { dateTime, money } from '../../../lib/format';
import { useCan } from '../../../lib/session';
import { Badge, EmptyState, ErrorState, Input, PageHeader, Pager, Panel, ProductPicker, Select, Table, TableSkeleton, Td, Th, Tr, qty, type ProductLite } from '../../../ui';
import { MOVEMENT_LABEL, WarehouseSelect } from './common';

interface Movement {
  id: string; date: string; type: string; qtyMilli: number; unitCostMinor: number; valueMinor: number; balanceAfterMilli?: number; serialNos?: string[]; reason?: string;
  ref?: { kind: string; id: string; number: string }; product?: { id: string; name: string; sku: string; unit: string }; batchNo?: string; warehouseName?: string;
}

/** Links a movement's source document to the screen that shows it. */
function refLink(ref?: Movement['ref']) {
  if (!ref?.id) return null;
  const map: Record<string, string> = {
    sales_invoice: `/app/sales/${ref.id}`, purchase_receipt: `/app/purchases/${ref.id}`, purchase_return: `/app/purchases/${ref.id}`,
    stock_count: `/app/stock/counts/${ref.id}`, work_order: `/app/work-orders/${ref.id}`,
  };
  return map[ref.kind] ?? null;
}

export function MovementsPage() {
  const can = useCan();
  const showCost = can('catalog.price.view');
  const [product, setProduct] = useState<ProductLite | null>(null);
  const [warehouseId, setWarehouseId] = useState('');
  const [type, setType] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [pageNo, setPageNo] = useState(1);
  const list = useQuery({
    queryKey: ['stock-movements', product?.id, warehouseId, type, from, to, pageNo],
    queryFn: () => tenantApi.get<{ items: Movement[]; total: number; limit: number }>('/stock/movements', { productId: product?.id, warehouseId, type, from, to, page: pageNo, limit: 100 }),
    placeholderData: (p) => p,
  });
  const reset = () => setPageNo(1);

  return (
    <>
      <PageHeader title="Stock ledger" description="Every unit in and out, in the order it happened. Entries are never edited — corrections appear as new lines." />
      <Panel flush>
        <div className="grid grid-cols-1 gap-2 border-b border-line px-4 py-3 sm:grid-cols-2 lg:grid-cols-[minmax(220px,1.4fr)_1fr_1fr_150px_150px]">
          <ProductPicker value={product} onChange={(p) => (setProduct(p), reset())} placeholder="Any item" />
          <WarehouseSelect value={warehouseId} onChange={(v) => (setWarehouseId(v), reset())} allLabel="All locations" />
          <Select aria-label="Movement type" value={type} onChange={(e) => (setType(e.target.value), reset())}>
            <option value="">All movement types</option>
            {Object.entries(MOVEMENT_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
          <Input type="date" aria-label="From date" value={from} onChange={(e) => (setFrom(e.target.value), reset())} />
          <Input type="date" aria-label="To date" value={to} onChange={(e) => (setTo(e.target.value), reset())} />
        </div>
        {list.isLoading ? <TableSkeleton cols={6} rows={10} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data?.items.length ? (
          <EmptyState icon={<ArrowLeftRight className="size-6" />} title="No movements in this view" body="Change the filters, or record a purchase, sale or adjustment to see it here." />
        ) : (
          <Table className="text-[13px]">
            <thead><tr><Th>When</Th><Th>Item</Th><Th>Movement</Th><Th>Location</Th><Th align="right">Qty</Th>{product && <Th align="right">Balance</Th>}{showCost && <Th align="right">Value</Th>}<Th>Document</Th></tr></thead>
            <tbody>
              {list.data.items.map((m) => {
                const inward = m.qtyMilli > 0;
                const link = refLink(m.ref);
                return (
                  <Tr key={m.id}>
                    <Td className="whitespace-nowrap text-ink-2">{dateTime(m.date)}</Td>
                    <Td>
                      {m.product ? <Link to={`/app/products/${m.product.id}`} className="font-medium hover:text-brand">{m.product.name}</Link> : '—'}
                      <p className="font-mono text-2xs text-ink-3">{m.product?.sku}{m.batchNo ? ` · batch ${m.batchNo}` : ''}{m.serialNos?.length ? ` · ${m.serialNos.slice(0, 2).join(', ')}${m.serialNos.length > 2 ? '…' : ''}` : ''}</p>
                    </Td>
                    <Td><Badge tone={inward ? 'positive' : m.type === 'wastage' ? 'danger' : 'neutral'}>{MOVEMENT_LABEL[m.type] ?? m.type}</Badge>{m.reason && m.reason !== m.type && <p className="mt-0.5 max-w-[200px] truncate text-2xs text-ink-3" title={m.reason}>{m.reason}</p>}</Td>
                    <Td className="text-ink-2">{m.warehouseName ?? '—'}</Td>
                    <Td align="right" className={`font-semibold whitespace-nowrap ${inward ? 'text-positive' : 'text-danger'}`}>
                      {inward ? <ArrowDownLeft className="mr-0.5 inline size-3.5" /> : <ArrowUpRight className="mr-0.5 inline size-3.5" />}
                      {inward ? '+' : '−'}{qty(Math.abs(m.qtyMilli), m.product?.unit)}
                    </Td>
                    {product && <Td align="right" className="text-ink-2">{m.balanceAfterMilli != null ? qty(m.balanceAfterMilli) : '—'}</Td>}
                    {showCost && <Td align="right" className="text-ink-2">{money(Math.abs(m.valueMinor))}</Td>}
                    <Td className="font-mono whitespace-nowrap text-[12px]">{m.ref?.number ? (link ? <Link to={link} className="text-brand hover:underline">{m.ref.number}</Link> : m.ref.number) : '—'}</Td>
                  </Tr>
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
