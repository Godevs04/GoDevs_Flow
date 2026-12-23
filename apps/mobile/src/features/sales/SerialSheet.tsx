import { useState } from 'react';
import { useApi } from '@/api/hooks';
import type { ProductDetail } from '@/api/types';
import { useSellingLocation, useWarehouses } from '@/features/stock';
import { Button, ListItem, Panel, Txt } from '@/ui/base';
import { SearchInput } from '@/ui/inputs';
import { BottomSheet } from '@/ui/sheet';
import { EmptyState, ErrorState, Skeleton } from '@/ui/states';
import { color } from '@/ui/theme';

/** Chooses the exact units (serial or IMEI numbers) of a serial-tracked product. */
export function SerialSheet({ product, chosen, onClose, onSave }: { product: { id: string; name: string }; chosen: string[]; onClose: () => void; onSave: (s: string[]) => void }) {
  const place = useSellingLocation();
  const places = useWarehouses();
  const at = (id: string) => (place ? undefined : places.find((w) => w.id === id)?.name);
  const d = useApi<ProductDetail>(`/products/${product.id}`);
  const [picked, setPicked] = useState(chosen);
  const [q, setQ] = useState('');
  const serials = (d.data?.serials ?? []).filter((x) => (!place || x.warehouseId === place.id) && x.serialNo.toLowerCase().includes(q.trim().toLowerCase()));
  const toggle = (n: string) => setPicked((p) => (p.includes(n) ? p.filter((x) => x !== n) : [...p, n]));
  return (
    <BottomSheet open title={product.name} onClose={onClose} footer={<Button label={picked.length ? `Use ${picked.length} selected` : chosen.length ? 'Remove from cart' : 'Choose a unit'} onPress={() => onSave(picked)} disabled={!picked.length && !chosen.length} />}>
      <SearchInput value={q} onChange={setQ} placeholder="Search serial or IMEI" />
      {d.isError ? <ErrorState error={d.error} onRetry={() => void d.refetch()} /> : !d.data ? <Skeleton rows={3} /> : serials.length ? (
        <Panel>{serials.slice(0, 100).map((x, i) => <ListItem key={x.id} first={!i} title={x.serialNo} sub={at(x.warehouseId)} onPress={() => toggle(x.serialNo)} label={`${[x.serialNo, at(x.warehouseId)].filter(Boolean).join(', ')}${picked.includes(x.serialNo) ? ', selected' : ''}`} badge={picked.includes(x.serialNo) ? <Txt v="caption" c={color.brand}>Selected</Txt> : undefined} />)}</Panel>
      ) : q ? <EmptyState title="No match" body="Check the serial number." /> : <EmptyState title={place ? `None at ${place.name}` : 'No unit in stock'} body={d.data.serials.length ? 'Units are in stock at another location. Transfer one here on the web first.' : 'Receive stock with serial numbers on the web first.'} />}
    </BottomSheet>
  );
}
