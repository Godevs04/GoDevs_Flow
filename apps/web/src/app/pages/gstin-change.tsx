import { indiaDay } from '@godevsflow/shared/billing';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { tenantApi } from '../../lib/api';
import { date } from '../../lib/format';
import { Badge, Checkbox, Field, Input, Panel, Table, Td, Th } from '../../ui';

/** From which day a changed GSTIN counts. `sent` goes to the server beside the GSTIN. */
export function useGstinChange(saved: string | null | undefined, entered: string | undefined) {
  const [from, setFrom] = useState('');
  const [wrong, setWrong] = useState(false);
  const before = saved ?? '', now = (entered ?? '').trim().toUpperCase();
  const changed = before !== now;
  // Without a number before there was nothing to mistype.
  const correction = Boolean(before) && wrong;
  return {
    changed, before, now, from, setFrom, correction, setWrong,
    sent: !changed ? {} : correction ? { gstinCorrection: true } : { gstinFrom: from || indiaDay() },
    clear: () => (setFrom(''), setWrong(false)),
  };
}

export function GstinChangeFields({ change: c }: { change: ReturnType<typeof useGstinChange> }) {
  if (!c.changed) return null;
  const today = indiaDay();
  return (
    <div className="flex flex-col gap-3 rounded-control border border-line bg-sunken p-3">
      {c.before && <Checkbox label="The old GSTIN was a typing mistake" description="The new one then counts for the whole time" checked={c.correction} onChange={(e) => c.setWrong(e.target.checked)} />}
      {!c.correction && (
        <Field label={c.now ? 'The new GSTIN counts from' : 'Not registered from'} hint="Bills already made keep the GSTIN they were made with">
          {(p) => <Input {...p} type="date" max={today} value={c.from || today} onChange={(e) => c.setFrom(e.target.value)} />}
        </Field>
      )}
    </div>
  );
}

interface Line { id: string; branchId: string | null; branchName: string | null; gstin: string | null; from: string | null; until: string | null; corrected: boolean; enteredBy: string; enteredAt: string }

/** Which GSTIN counted when. A business that never changed it does not see this. */
export function GstinHistoryPanel() {
  const history = useQuery({ queryKey: ['organization', 'gst-registrations'], queryFn: () => tenantApi.get<{ items: Line[] }>('/organization/gst-registrations') });
  const items = history.data?.items ?? [];
  if (!items.length) return null;
  return (
    <Panel flush title="GSTIN over time" className="mt-4">
      <Table>
        <thead><tr><Th>For</Th><Th>GSTIN</Th><Th>From</Th><Th>Until</Th><Th>Entered by</Th></tr></thead>
        <tbody>
          {items.map((l) => (
            <tr key={l.id} className={l.corrected ? 'text-ink-3' : undefined}>
              <Td>{l.branchId ? l.branchName ?? 'A branch' : 'Whole business'}</Td>
              <Td>{l.gstin ? <span className="font-mono text-[12px]">{l.gstin}</span> : 'Not registered'} {l.corrected && <Badge>Typing mistake</Badge>}</Td>
              <Td>{l.from ? date(l.from) : 'The start'}</Td>
              <Td>{l.corrected ? '—' : l.until ? date(l.until) : 'Today'}</Td>
              <Td>{l.enteredBy}, {date(l.enteredAt)}</Td>
            </tr>
          ))}
        </tbody>
      </Table>
    </Panel>
  );
}
