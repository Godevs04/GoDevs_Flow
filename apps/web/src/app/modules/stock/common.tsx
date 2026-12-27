import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { readTradeConfig, type TradeConfig } from '@godevsflow/shared/industry';
import { ApiError, tenantApi } from '../../../lib/api';
import { useCan, useTenant } from '../../../lib/session';
import { Input, Select, type Tone } from '../../../ui';

/** What the business decided for its trade: size system, returns, how soon is "soon". The safe start is used until it is known. */
export function useTradeRules(): TradeConfig {
  const q = useQuery({ queryKey: ['trade-rules'], queryFn: () => tenantApi.get<TradeConfig>('/settings/trade'), select: readTradeConfig, staleTime: 5 * 60_000 });
  return q.data ?? START;
}
const START = readTradeConfig(null);

export interface Warehouse { id: string; name: string; code: string; branchId: string; type?: string }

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
      {(whs.data ?? []).filter((w) => w.id !== exclude).map((w) => <option key={w.id} value={w.id}>{w.name}{bName.get(w.branchId) ? ` · ${bName.get(w.branchId)}` : ''}</option>)}
    </Select>
  );
}

export interface BatchRow { batchId: string; batchNo: string; expiryDate?: string; bestBeforeDate?: string | null; packedDate?: string | null; status?: 'active' | 'quarantined' | 'recalled'; statusReason?: string | null; supplier?: { id: string; name: string } | null; quarantinedMilli?: number; qtyMilli: number; warehouseId: string; warehouseName?: string; daysLeft: number | null; valueMinor: number; mrpMinor?: number; product?: { id: string; name: string; sku: string; unit: string; drug?: { genericName?: string; schedule?: string } } }

/** All batches with stock (any expiry). Shared cache across pickers on one screen. */
export function useBatches(enabled = true) {
  return useQuery({ queryKey: ['stock-batches', 'all'], queryFn: () => tenantApi.get<{ items: BatchRow[] }>('/stock/batches', { all: 'true' }), enabled, staleTime: 30_000 });
}

export function BatchSelect({ productId, warehouseId, value, onChange, id }: { productId: string; warehouseId?: string; value: string; onChange: (batchId: string) => void; id?: string }) {
  const b = useBatches();
  const rows = (b.data?.items ?? []).filter((r) => r.product?.id === productId && (!warehouseId || r.warehouseId === warehouseId));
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
  return ({ requested: 'info', rejected: 'danger', confirmed: 'info', part_fulfilled: 'violet', fulfilled: 'positive', closed: 'neutral', in_transit: 'warning', received: 'positive', cancelled: 'neutral', draft: 'neutral', posted: 'positive', pending_approval: 'warning', approved: 'info', partially_received: 'violet', void: 'danger' } as Record<string, Tone>)[status] ?? 'neutral';
}

export const statusLabel = (s: string) => s.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

/** yyyy-mm-dd for <input type="date"> in local time. */
export const isoDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// ---- serial numbers -----------------------------------------------------------------------------

/** Splits typed or scanned serials (new line, comma or space separated), upper-cased and unique. */
export const parseSerials = (text: string) => [...new Set(text.split(/[\s,;]+/).map((x) => x.trim().toUpperCase()).filter(Boolean))];

/**
 * Pick specific units of a serial-tracked item that are in stock at a location. The quantity of the
 * line is the number of serials ticked. Type in the filter box to narrow a long list.
 */
export function SerialPicker({ productId, warehouseId, value, onChange, label = 'Serial numbers to take out' }: { productId: string; warehouseId: string; value: string[]; onChange: (v: string[]) => void; label?: string }) {
  const [q, setQ] = useState('');
  const list = useQuery({ queryKey: ['stock-serials', productId, warehouseId], enabled: Boolean(productId && warehouseId), queryFn: () => tenantApi.get<{ items: { id: string; serialNo: string }[] }>('/stock/serials', { productId, warehouseId, status: 'in_stock' }) });
  const items = (list.data?.items ?? []).filter((s) => !q || s.serialNo.includes(q.trim().toUpperCase()));
  const toggle = (sn: string) => onChange(value.includes(sn) ? value.filter((x) => x !== sn) : [...value, sn]);
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-[12.5px] font-medium text-ink-2">{label} <span className="font-normal text-ink-3">· {value.length} chosen</span></legend>
      {!warehouseId ? <p className="text-[12px] text-ink-3">Choose the location first.</p> : list.isLoading ? <p className="text-[12px] text-ink-3">Loading serial numbers…</p> : list.isError ? <p role="alert" className="text-[12px] text-danger">Could not load serial numbers.</p> : !list.data?.items.length ? (
        <p className="text-[12px] text-warning">No units of this item are in stock here.</p>
      ) : (
        <>
          {list.data.items.length > 8 && <Input aria-label="Filter serial numbers" placeholder="Type or scan to filter" className="h-8 font-mono" value={q} onChange={(e) => setQ(e.target.value)} />}
          <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
            {items.map((s) => {
              const on = value.includes(s.serialNo);
              return (
                <button key={s.id} type="button" role="checkbox" aria-checked={on} onClick={() => toggle(s.serialNo)}
                  className={`h-7 rounded-full border px-2.5 font-mono text-[12px] transition focus-visible:ring-4 focus-visible:ring-brand/20 focus-visible:outline-none ${on ? 'border-brand bg-brand text-white' : 'border-line-strong bg-solid text-ink-2 hover:border-brand/50'}`}>
                  {s.serialNo}
                </button>
              );
            })}
          </div>
        </>
      )}
    </fieldset>
  );
}

/** Type or scan the serial numbers of units coming into stock. */
export function SerialEntry({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [text, setText] = useState(value.join('\n'));
  return (
    <label className="block space-y-1">
      <span className="text-[12.5px] font-medium text-ink-2">Serial numbers coming in <span className="font-normal text-ink-3">· {value.length} entered (one per line or scan)</span></span>
      <textarea rows={3} value={text} onChange={(e) => { setText(e.target.value); onChange(parseSerials(e.target.value)); }}
        className="w-full rounded-control border border-line-strong bg-solid/90 px-3 py-2 font-mono text-[12.5px] focus:border-brand focus:ring-4 focus:ring-brand/15 focus:outline-none" placeholder={'IMEI 1\nIMEI 2'} />
    </label>
  );
}
