import { indiaDay, type GstScheme } from '@godevsflow/shared/billing';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { tenantApi } from '../../lib/api';
import { date } from '../../lib/format';
import { Badge, Checkbox, Field, Input, Panel, Table, Td, Th } from '../../ui';

export const SCHEME: Record<GstScheme, { label: string; about: string }> = {
  regular: { label: 'Regular', about: 'Your bills carry GST, and the GST you pay is kept apart from the cost.' },
  no_credit: { label: 'Regular, at a rate without credit', about: 'For a restaurant, a salon or hotel rooms at 5%. Your bills carry GST. The GST you pay is part of the cost, except on goods you sell on as they are: you choose that on each purchase.' },
  composition: { label: 'Composition scheme', about: 'Your bills are headed “Bill of supply” and carry no GST. The GST you pay is part of the cost. You cannot bill customers in other states. The tax on your turnover is not worked out here.' },
};

/** From which day a changed GSTIN or scheme counts. `sent` goes to the server beside them. A branch has no scheme of its own. */
export function useGstinChange(saved: { gstin?: string | null; gstScheme?: GstScheme } | null | undefined, entered: { gstin?: string; gstScheme?: GstScheme }) {
  const [from, setFrom] = useState('');
  const [wrong, setWrong] = useState(false);
  const before = saved?.gstin ?? '', now = (entered.gstin ?? '').trim().toUpperCase();
  const otherScheme = Boolean(entered.gstScheme && saved?.gstScheme && entered.gstScheme !== saved.gstScheme);
  const changed = before !== now || otherScheme;
  // Without a number before there was nothing to mistype.
  const correction = Boolean(before) && wrong;
  return {
    changed, otherScheme, before, now, from, setFrom, correction, setWrong,
    sent: !changed ? {} : correction ? { gstinCorrection: true } : { gstinFrom: from || indiaDay() },
    clear: () => (setFrom(''), setWrong(false)),
  };
}

export function GstinChangeFields({ change: c }: { change: ReturnType<typeof useGstinChange> }) {
  if (!c.changed) return null;
  const today = indiaDay();
  return (
    <div className="flex flex-col gap-3 rounded-control border border-line bg-sunken p-3">
      {c.before && <Checkbox label="The old entry was a mistake" description="The new one then counts for the whole time" checked={c.correction} onChange={(e) => c.setWrong(e.target.checked)} />}
      {!c.correction && (
        <Field label={c.now ? 'This change counts from' : 'Not registered from'} hint="Bills already made stay as they are">
          {(p) => <Input {...p} type="date" max={today} value={c.from || today} onChange={(e) => c.setFrom(e.target.value)} />}
        </Field>
      )}
      {c.otherScheme && <p className="text-[13px] text-ink-2">Changing the scheme can also change the GST credit on the stock you have (forms ITC-01 and ITC-03). That is not worked out here: ask your accountant before you change.</p>}
    </div>
  );
}

interface Line { id: string; branchId: string | null; branchName: string | null; gstin: string | null; scheme: GstScheme | null; from: string | null; until: string | null; corrected: boolean; enteredBy: string; enteredAt: string }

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
              <Td>{l.gstin ? <span className="font-mono text-[12px]">{l.gstin}</span> : 'Not registered'} {l.corrected && <Badge>Mistake</Badge>}{l.gstin && l.scheme && l.scheme !== 'regular' && <span className="block text-2xs text-ink-3">{SCHEME[l.scheme].label}</span>}</Td>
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
