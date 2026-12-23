import { useQuery } from '@tanstack/react-query';
import { ClipboardList, PackageCheck, ShoppingCart } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { tenantApi } from '../../../lib/api';
import { money } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import { Button, EmptyState, ErrorState, PageHeader, Panel, QtyInput, Table, TableSkeleton, Td, Th, Tr, qty } from '../../../ui';
import { ExportButton } from '../jobs/ExportButton';
import type { BuyList } from './lines';

interface Row { productId: string; name: string; sku: string; unit: string; qty: number; level: number; coming: number; suggested: number; supplierId?: string | null; supplier?: string; price?: number | null }

/** Items at or below their reorder level, by the supplier they were last bought from. */
export function ReorderPage() {
  const can = useCan();
  const navigate = useNavigate();
  const branchId = useTenant((s) => s.branchId) ?? undefined;
  const q = useQuery({ queryKey: ['report', 'reorder', { branchId }], queryFn: () => tenantApi.get<{ rows: Row[] }>('/reports/reorder', { branchId }) });
  const [buy, setBuy] = useState<Record<string, number | null>>({});
  const amount = (r: Row) => (r.productId in buy ? buy[r.productId] : r.suggested) ?? 0;
  const bySupplier = new Map<string, Row[]>();
  for (const r of q.data?.rows ?? []) bySupplier.set(r.supplierId ?? '', [...(bySupplier.get(r.supplierId ?? '') ?? []), r]);
  const groups = [...bySupplier.values()];
  const go = (path: string, rows: Row[]) => {
    const list: BuyList = rows.filter((r) => amount(r) > 0).map((r) => ({ productId: r.productId, qtyMilli: amount(r), unitPriceMinor: r.price ?? null }));
    void navigate(`${path}${rows[0]!.supplierId ? `?supplierId=${rows[0]!.supplierId}` : ''}`, { state: { buy: list } });
  };
  return (
    <>
      <PageHeader title="What to reorder" description="Items at or below their reorder level in this branch. What is already on order is taken off."
        actions={can('pos.report.export') && <ExportButton kind="report:reorder" params={{ branchId }} disabled={!q.data?.rows.length} />} />
      {q.isLoading ? <Panel flush><TableSkeleton cols={5} /></Panel> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !groups.length ? (
        <Panel><EmptyState icon={<ShoppingCart className="size-6" />} title="Nothing to reorder" body="Everything with a reorder level is above it. Set the level on each item you want to watch." /></Panel>
      ) : (
        <div className="space-y-4">
          {groups.map((rows) => (
            <Panel key={rows[0]!.supplierId ?? 'none'} flush title={rows[0]!.supplier || 'Not bought before'}
              actions={<span className="flex flex-wrap justify-end gap-2">
                {can('purchasing.order.create') && <Button size="sm" icon={<ClipboardList className="size-3.5" />} disabled={!rows.some((r) => amount(r) > 0)} onClick={() => go('/app/purchase-orders/new', rows)}>Make an order</Button>}
                {can('purchasing.receipt.create') && <Button size="sm" icon={<PackageCheck className="size-3.5" />} disabled={!rows.some((r) => amount(r) > 0)} onClick={() => go('/app/purchases/new', rows)}>Receive goods</Button>}
              </span>}>
              <Table>
                <thead><tr><Th>Item</Th><Th align="right">In stock</Th><Th align="right">Reorder at</Th><Th align="right">On order</Th><Th align="right">Last price</Th><Th>Buy</Th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <Tr key={r.productId}>
                      <Td><p className="font-medium">{r.name}</p><p className="font-mono text-2xs text-ink-3">{r.sku}</p></Td>
                      <Td align="right" className={r.qty <= 0 ? 'font-semibold text-danger' : 'font-semibold text-warning'}>{qty(r.qty, r.unit)}</Td>
                      <Td align="right">{qty(r.level)}</Td>
                      <Td align="right">{r.coming ? qty(r.coming) : '—'}</Td>
                      <Td align="right">{r.price ? money(r.price) : '—'}</Td>
                      <Td className="w-36"><QtyInput aria-label={`Quantity of ${r.name} to buy`} unit={r.unit} value={r.productId in buy ? buy[r.productId]! : r.suggested} onChange={(v) => setBuy({ ...buy, [r.productId]: v })} /></Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            </Panel>
          ))}
        </div>
      )}
    </>
  );
}
