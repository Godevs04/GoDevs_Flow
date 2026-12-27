import { router } from 'expo-router';
import { api } from '@/api/client';
import { useApi, useWrite, writeError } from '@/api/hooks';
import { useWarehouses } from '@/features/stock';
import { date, qty } from '@/lib/format';
import { useCan, useSession } from '@/session/store';
import { Button, Field, ListItem, Notice, Panel } from '@/ui/base';
import { BranchPicker } from '@/ui/BranchPicker';
import { QueryScreen, Screen } from '@/ui/screen';
import { toast } from '@/ui/sheet';
import { EmptyState, PermissionDeniedState } from '@/ui/states';

interface Back { productId: string; warehouseId: string; name: string; missingMilli: number; freeMilli: number; incomingMilli: number; orders: { id: string; number: string; customerName: string; promisedAt: string | null; missingMilli: number }[] }
/** What confirmed orders still lack. Free stock is kept for the earliest promise first. */
export default function BackOrders() {
  const can = useCan();
  const view = can('wholesale.backorder.view'), manage = can('wholesale.backorder.manage');
  const branchId = useSession((s) => s.branchId);
  const places = useWarehouses();
  const q = useApi<{ items: Back[] }>('/back-orders', { branchId }, { enabled: view });
  const give = useWrite((b: { warehouseId: string; productId: string }) => api.post<{ orders: number; qtyMilli: number }>('/back-orders/allocate', b), (r) => toast(r.orders ? `${qty(r.qtyMilli)} kept for ${r.orders} ${r.orders === 1 ? 'order' : 'orders'}` : 'Nothing is free to give out'));
  if (!view) return <Screen><PermissionDeniedState /></Screen>;
  return (
    <QueryScreen query={q}>
      {({ items }) => (
        <>
          <BranchPicker />
          {give.isError ? <Notice tone="danger">{writeError(give.error)}</Notice> : null}
          {items.length ? items.map((r) => (
            <Panel key={`${r.warehouseId}${r.productId}`} title={r.name}>
              <Field strong label="Missing" value={qty(r.missingMilli)} /><Field label="Free now" value={qty(r.freeMilli)} /><Field label="On the way" value={qty(r.incomingMilli)} /><Field label="At" value={places.find((w) => w.id === r.warehouseId)?.name ?? '—'} />
              {r.orders.map((o) => <ListItem key={o.id} title={o.customerName} sub={`${o.number}${o.promisedAt ? `, promised for ${date(o.promisedAt)}` : ''}`} value={qty(o.missingMilli)} chevron onPress={() => router.push({ pathname: '/sales-orders/[id]', params: { id: o.id } })} />)}
              {manage && r.freeMilli > 0 ? <Button kind="secondary" label={`Keep free stock of ${r.name}`} loading={give.isPending && give.variables?.productId === r.productId} disabled={give.isPending} onPress={() => give.mutate({ warehouseId: r.warehouseId, productId: r.productId })} /> : null}
            </Panel>
          )) : <EmptyState title="Nothing is missing" body="Every confirmed order has its goods." />}
        </>
      )}
    </QueryScreen>
  );
}
