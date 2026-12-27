import { useState } from 'react';
import { useList } from '@/api/hooks';
import type { Hold, Page } from '@/api/types';
import { DecideSheet, HoldSheet } from '@/features/holds';
import { HOLD_STATUS } from '@/features/trade';
import { dateTime, qty } from '@/lib/format';
import { useCan } from '@/session/store';
import { Button, ListItem, StatusBadge, Txt } from '@/ui/base';
import { FilterChips } from '@/ui/inputs';
import { PagedList, Screen } from '@/ui/screen';
import { EmptyState, PermissionDeniedState } from '@/ui/states';
import { color } from '@/ui/theme';

type Filter = Hold['status'] | 'all';
/** Goods that are in the shop but not for sale until somebody has decided. */
export default function Quarantine() {
  const can = useCan();
  const may = can('inventory.hold.view');
  const [filter, setFilter] = useState<Filter>('open');
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<Hold | null>(null);
  const list = useList<Hold, Page<Hold> & { open: number }>('/stock/holds', { status: filter === 'all' ? undefined : filter }, may);
  if (!may) return <Screen><PermissionDeniedState /></Screen>;
  const n = list.data?.pages[0]?.open;
  return (
    <>
      <PagedList query={list} noun="entries"
        header={<>
          <Txt v="small" c={color.ink3}>Damaged, returned or to be checked. They count as stock until you release them, write them off or send them back.</Txt>
          <FilterChips<Filter> label="Status" value={filter} onChange={setFilter} options={[{ value: 'open', label: n ? `To decide (${n})` : 'To decide' }, { value: 'released', label: 'Back on sale' }, { value: 'written_off', label: 'Written off' }, { value: 'returned_to_supplier', label: 'Sent back' }, { value: 'all', label: 'All' }]} />
          {can('inventory.hold.create') ? <Button kind="secondary" label="Keep goods back" onPress={() => setAdding(true)} /> : null}
        </>}
        empty={<EmptyState title={filter === 'open' ? 'Nothing is waiting for a decision' : 'Nothing here'} />}
        render={(h) => <ListItem title={h.product.name} sub={`${h.reason}${h.batch ? ` · batch ${h.batch.batchNo}` : ''}`} meta={`${h.number} · ${h.warehouse.name} · ${dateTime(h.createdAt)}`} value={qty(h.qtyMilli, h.product.unit)} badge={<StatusBadge {...HOLD_STATUS[h.status]} />} onPress={h.status === 'open' && can('inventory.hold.approve') ? () => setOpen(h) : undefined} />} />
      {adding ? <HoldSheet onClose={() => setAdding(false)} /> : null}
      {open ? <DecideSheet h={open} onClose={() => setOpen(null)} /> : null}
    </>
  );
}
