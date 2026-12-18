import { useQuery } from '@tanstack/react-query';
import { ApiError, tenantApi } from '../../../lib/api';
import { useCan, useTenant } from '../../../lib/session';
import { Select, type Tone } from '../../../ui';

export interface Warehouse { _id: string; name: string; code: string; branchId: string; type?: string }

/**
 * Stock locations the user may see. Falls back to the inventory endpoint's list for roles that
 * can work with stock but cannot administer warehouses.
 */
export function useWarehouses() {
  const can = useCan();
  return useQuery({
    queryKey: ['warehouses', 'visible'],
    queryFn: async () => {
      if (can('core.warehouse.view')) {
        try {
          return (await tenantApi.get<{ items: Warehouse[] }>('/warehouses')).items;
        } catch (e) {
          if (!(e instanceof ApiError && e.status === 403)) throw e;
        }
      }
      return (await tenantApi.get<{ warehouses: Warehouse[] }>('/stock', { limit: 1 })).warehouses;
    },
    staleTime: 5 * 60_000,
  });
}

/** Default location: first warehouse of the branch selected in the header. */
export function useDefaultWarehouse() {
  const branchId = useTenant((s) => s.branchId);
  const whs = useWarehouses();
  const list = whs.data ?? [];
  return list.find((w) => w.branchId === branchId) ?? list[0] ?? null;
}

export function WarehouseSelect({ value, onChange, allLabel, id, className, invalid, exclude }: { value: string; onChange: (v: string) => void; allLabel?: string; id?: string; className?: string; invalid?: boolean; exclude?: string }) {
  const whs = useWarehouses();
  const branches = useTenant((s) => s.session?.branches ?? []);
  const bName = new Map(branches.map((b) => [b.id, b.code]));
  return (
    <Select id={id} aria-label={id ? undefined : 'Stock location'} invalid={invalid} className={className} value={value} onChange={(e) => onChange(e.target.value)}>
      {allLabel !== undefined ? <option value="">{allLabel}</option> : !value && <option value="">Choose location…</option>}
      {(whs.data ?? []).filter((w) => w._id !== exclude).map((w) => <option key={w._id} value={w._id}>{w.name}{bName.get(w.branchId) ? ` · ${bName.get(w.branchId)}` : ''}</option>)}
    </Select>
  );
}

export interface BatchRow { batchId: string; batchNo: string; expiryDate?: string; qtyMilli: number; warehouseId: string; warehouseName?: string; daysLeft: number | null; valueMinor: number; mrpMinor?: number; product?: { _id: string; name: string; sku: string; unit: string; drug?: { genericName?: string; schedule?: string } } }

/** All batches with stock (any expiry). Shared cache across pickers on one screen. */
export function useBatches(enabled = true) {
  return useQuery({ queryKey: ['stock-batches', 'all'], queryFn: () => tenantApi.get<{ items: BatchRow[] }>('/stock/batches', { all: 'true' }), enabled, staleTime: 30_000 });
}

export function BatchSelect({ productId, warehouseId, value, onChange, id }: { productId: string; warehouseId?: string; value: string; onChange: (batchId: string) => void; id?: string }) {
  const b = useBatches();
  const rows = (b.data?.items ?? []).filter((r) => r.product?._id === productId && (!warehouseId || r.warehouseId === warehouseId));
  return (
    <Select id={id} aria-label="Batch" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{b.isLoading ? 'Loading…' : rows.length ? 'Choose batch…' : 'No batch in stock'}</option>
      {rows.map((r) => <option key={`${r.batchId}-${r.warehouseId}`} value={r.batchId}>{r.batchNo}{r.expiryDate ? ` · exp ${new Date(r.expiryDate).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' })}` : ''} · {(r.qtyMilli / 1000).toLocaleString('en-IN')}</option>)}
    </Select>
  );
}

export const MOVEMENT_LABEL: Record<string, string> = {
  opening: 'Opening', purchase: 'Purchase', purchase_return: 'Purchase return', sale: 'Sale', sale_return: 'Sale return', adjustment: 'Adjustment', transfer_out: 'Transfer out',
  transfer_in: 'Transfer in', production_issue: 'Issued to production', production_receipt: 'Produced', wastage: 'Wastage', count: 'Count', service_consumption: 'Used in service',
};

export const REASON_LABEL: Record<string, string> = { opening: 'Opening stock', damage: 'Damaged', expiry: 'Expired', theft: 'Theft / loss', wastage: 'Wastage', correction: 'Correction', count: 'Physical count', other: 'Other' };

export function statusTone(status: string): Tone {
  return ({ in_transit: 'warning', received: 'positive', cancelled: 'neutral', draft: 'neutral', posted: 'positive', pending_approval: 'warning', approved: 'info', partially_received: 'violet', void: 'danger' } as Record<string, Tone>)[status] ?? 'neutral';
}

export const statusLabel = (s: string) => s.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

/** yyyy-mm-dd for <input type="date"> in local time. */
export const isoDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
