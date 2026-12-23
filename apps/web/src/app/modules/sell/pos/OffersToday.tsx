import { useQuery } from '@tanstack/react-query';
import { BadgePercent } from 'lucide-react';
import { useState } from 'react';
import { tenantApi } from '../../../../lib/api';
import { date } from '../../../../lib/format';
import { Button, Dialog } from '../../../../ui';
import { clock, CUSTOMERS, type Offer } from '../offers';

type Today = Pick<Offer, 'id' | 'name' | 'text' | 'customers' | 'fromMinute' | 'toMinute' | 'endsOn'> & { items: string[] };

/** What the counter can tell customers about. */
export function OffersToday({ branchId }: { branchId: string | null }) {
  const [open, setOpen] = useState(false);
  const q = useQuery({ queryKey: ['offers', 'today', branchId], queryFn: () => tenantApi.get<{ items: Today[] }>('/promotions/today', { branchId: branchId! }), enabled: Boolean(branchId), staleTime: 300_000 });
  const items = q.data?.items ?? [];
  if (!items.length) return null;
  return (
    <>
      <Button size="sm" variant="ghost" icon={<BadgePercent className="size-4" />} onClick={() => setOpen(true)}>Offers today <span className="tabular">({items.length})</span></Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Offers today" footer={<Button data-autofocus onClick={() => setOpen(false)}>Close</Button>}>
        <ul className="max-h-[60vh] divide-y divide-line overflow-y-auto">
          {items.map((o) => (
            <li key={o.id} className="py-2.5">
              <p className="font-medium text-ink">{o.text}</p>
              <p className="text-[12.5px] text-ink-3">{o.name}{o.items.length ? `: ${o.items.join(', ')}` : ''}</p>
              <p className="text-[12.5px] text-ink-3">{[o.customers === 'all' ? '' : CUSTOMERS[o.customers], o.fromMinute != null && o.toMinute != null ? `${clock(o.fromMinute)} to ${clock(o.toMinute)}` : '', o.endsOn ? `Until ${date(o.endsOn)}` : ''].filter(Boolean).join(' · ')}</p>
            </li>
          ))}
        </ul>
      </Dialog>
    </>
  );
}
