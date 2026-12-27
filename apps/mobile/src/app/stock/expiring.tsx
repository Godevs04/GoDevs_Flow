import { useState } from 'react';
import { useApi } from '@/api/hooks';
import type { BatchRow } from '@/api/types';
import { BatchSheet } from '@/features/batches';
import { ExpiryNoticesSheet } from '@/features/expiry-notices';
import { BATCH_STATUS } from '@/features/trade';
import { date, qty } from '@/lib/format';
import { useSession } from '@/session/store';
import { Button, ListItem, Panel, StatusBadge } from '@/ui/base';
import { FilterChips } from '@/ui/inputs';
import { QueryScreen } from '@/ui/screen';
import { EmptyState } from '@/ui/states';

type Days = '30' | '90' | 'all';
export function expiryBadge(days: number | null) {
  if (days === null) return { label: 'No expiry', tone: 'neutral' as const };
  if (days < 0) return { label: 'Expired', tone: 'danger' as const };
  return { label: days === 0 ? 'Expires today' : `${days} ${days === 1 ? 'day' : 'days'} left`, tone: days <= 30 ? ('warning' as const) : ('neutral' as const) };
}
export default function Expiring() {
  const [days, setDays] = useState<Days>('90');
  const [open, setOpen] = useState<string | null>(null);
  const [notices, setNotices] = useState(false);
  const branchId = useSession((s) => s.branchId);
  const q = useApi<{ items: BatchRow[] }>('/stock/batches', { branchId, ...(days === 'all' ? { all: true } : { days }) }, { keep: true });
  return (
    <>
    <QueryScreen query={q}>
      {(d) => (
        <>
          <FilterChips label="Period" value={days} onChange={setDays} options={[{ value: '30', label: 'Within 30 days' }, { value: '90', label: 'Within 90 days' }, { value: 'all', label: 'All batches' }]} />
          <Button kind="secondary" label="Notices" onPress={() => setNotices(true)} />
          {d.items.length ? <Panel>{d.items.map((b, i) => <ListItem key={`${b.batchId}${b.warehouseId}`} first={!i} title={b.product?.name ?? 'Item'} sub={`Batch ${b.batchNo} · ${b.warehouseName}`} meta={[b.expiryDate ? date(b.expiryDate) : b.bestBeforeDate ? `Best before ${date(b.bestBeforeDate)}` : '', b.quarantinedMilli ? `${qty(b.quarantinedMilli)} kept back` : ''].filter(Boolean).join(' · ') || null} value={qty(b.qtyMilli, b.product?.unit)} badge={<StatusBadge {...(b.status && b.status !== 'active' ? BATCH_STATUS[b.status] : expiryBadge(b.daysLeft))} />} onPress={() => setOpen(b.batchId)} />)}</Panel> : <EmptyState title="Nothing expires in this period" />}
        </>
      )}
    </QueryScreen>
    {notices ? <ExpiryNoticesSheet onClose={() => setNotices(false)} /> : null}
    {open ? <BatchSheet id={open} onClose={() => setOpen(null)} /> : null}
    </>
  );
}
