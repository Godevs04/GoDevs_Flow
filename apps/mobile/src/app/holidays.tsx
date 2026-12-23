import { useState } from 'react';
import { useApi } from '@/api/hooks';
import { date, isoDay } from '@/lib/format';
import { ListItem, Panel, StatusBadge } from '@/ui/base';
import { FilterChips } from '@/ui/inputs';
import { QueryScreen } from '@/ui/screen';
import { EmptyState } from '@/ui/states';

export default function Holidays() {
  const now = new Date().getFullYear();
  const [year, setYear] = useState(String(now));
  const q = useApi<{ items: { id: string; date: string; name: string; optional: boolean }[] }>('/holidays', { year }, { keep: true });
  return (
    <QueryScreen query={q}>
      {(d) => (
        <>
          <FilterChips label="Year" value={year} onChange={setYear} options={[now - 1, now, now + 1].map((y) => ({ value: String(y), label: String(y) }))} />
          {d.items.length ? <Panel>{d.items.map((h, i) => <ListItem key={h.id} first={!i} title={h.name} sub={date(h.date)} badge={h.optional ? <StatusBadge label="Optional" /> : h.date < isoDay() ? <StatusBadge label="Past" /> : undefined} />)}</Panel> : <EmptyState title={`No holidays set for ${year}`} />}
        </>
      )}
    </QueryScreen>
  );
}
