import { useSession } from '@/session/store';
import { ListItem, Panel } from '@/ui/base';
import type { ToBuy } from './draft';
import { fillFromList, useOpenOrder } from './open';

type Row = ToBuy & { supplierId?: string | null; supplier?: string };
/** "What to reorder" as orders: one for each supplier the items were last bought from. */
export function OrderFromList({ rows }: { rows: Row[] }) {
  const branchId = useSession((s) => s.branchId);
  const { open, busy, dialog } = useOpenOrder();
  const groups = new Map<string, Row[]>();
  for (const r of rows) if (r.suggested > 0) groups.set(r.supplierId ?? '', [...(groups.get(r.supplierId ?? '') ?? []), r]);
  if (!groups.size) return null;
  return (
    <Panel title="Make an order">
      {[...groups].map(([id, items], i) => {
        const name = id ? items[0]?.supplier || 'Supplier' : null;
        return <ListItem key={id} first={!i} title={name ?? 'No known supplier'} sub={busy ? 'Opening…' : `${items.length} ${items.length === 1 ? 'item' : 'items'}, with the quantities suggested below`} chevron onPress={() => open(() => fillFromList(items, branchId, name ? { id, name } : null))} />;
      })}
      {dialog}
    </Panel>
  );
}
