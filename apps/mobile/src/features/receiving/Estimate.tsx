import type { calculateDocument } from '@godevsflow/shared/billing';
import { View } from 'react-native';
import { money } from '@/lib/format';
import { Field, Panel } from '@/ui/base';
import { space } from '@/ui/theme';

/** What a purchase will come to. The server works out the real figures when it saves. */
export function Estimate({ total }: { total: ReturnType<typeof calculateDocument> | null }) {
  if (!total) return null;
  return (
    <Panel title="Estimate"><View style={{ paddingVertical: space.sm }}>
      <Field label="Before GST" value={money(total.taxableMinor)} />
      {total.discountMinor ? <Field label="Discount" value={money(-total.discountMinor)} /> : null}
      <Field label="GST" value={money(total.taxMinor)} />
      {total.roundOffMinor ? <Field label="Round-off" value={money(total.roundOffMinor)} /> : null}
      <Field label="Total" value={money(total.totalMinor)} strong />
    </View></Panel>
  );
}
