import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useApi } from '@/api/hooks';
import type { MoneySummary } from '@/api/types';
import { date, money } from '@/lib/format';
import { useCan, useSession } from '@/session/store';
import { Button, Field, ListItem, MetricSummary, Panel, Txt } from '@/ui/base';
import { RangeChips, rangeQuery, type Range } from '@/ui/DateRange';
import { QueryScreen } from '@/ui/screen';
import { color, space } from '@/ui/theme';

/** What came in, what went out and what is owed, in plain words: the same figures as Money on the website. */
export default function Money() {
  const can = useCan();
  const branchId = useSession((s) => s.branchId);
  const [range, setRange] = useState<Range>('month');
  const q = useApi<MoneySummary>('/money/summary', { ...rangeQuery(range), branchId: branchId ?? undefined }, { keep: true });
  return (
    <QueryScreen query={q}>
      {(d) => (
        <>
          <RangeChips value={range} onChange={setRange} options={['today', '7d', 'month', 'last']} />
          <Txt v="small" c={color.ink3}>{date(d.from)} to {date(d.to)}{d.wholeBusiness ? ', whole business' : ', your chosen branches'}</Txt>
          <MetricSummary items={[{ label: 'Money in', value: money(d.moneyInMinor) }, { label: 'Money out', value: money(d.moneyOutMinor) }]} />
          {d.cashMinor !== null && d.bankMinor !== null ? <MetricSummary items={[{ label: 'Cash', value: money(d.cashMinor) }, { label: 'Bank, UPI and card', value: money(d.bankMinor) }]} /> : null}
          {([['Where it came from', d.moneyIn], ['Where it went', d.moneyOut]] as const).map(([t, rows]) => rows.length ? <Panel key={t} title={t}><View style={s.pad}>{rows.map((r) => <Field key={r.kind} label={r.label} value={money(r.amountMinor)} />)}</View></Panel> : null)}
          {([['Customers owe you', d.owedToYou, '/customers/[id]', 'crm.customer.view'], ['You owe suppliers', d.youOwe, '/suppliers/[id]', 'purchasing.supplier.view']] as const).map(([t, x, pathname, needs]) => x.count ? (
            <Panel key={t} title={`${t}: ${money(x.totalMinor)}`}>{x.top.map((p, i) => <ListItem key={p.id} first={!i} title={p.name} value={money(p.amountMinor)} {...(can(needs) ? { chevron: true, onPress: () => router.push({ pathname, params: { id: p.id } }) } : {})} />)}</Panel>
          ) : null)}
          <Panel title="GST in this period"><View style={s.pad}>
            <Field label="GST on your sales" value={money(d.gst.outputTaxMinor)} />
            <Field label="Less GST claimed on your purchases" value={money(d.gst.inputTaxMinor)} />
            <Field strong label={d.gst.netPayableMinor < 0 ? 'Estimated GST left over' : 'Estimated GST to pay'} value={money(Math.abs(d.gst.netPayableMinor))} />
            {d.gst.expenseTaxMinor ? <Field label="GST on expenses, not claimed" value={money(d.gst.expenseTaxMinor)} /> : null}
            {d.gst.waitingTaxMinor ? <Field label="Waiting, not taken off yet" value={money(d.gst.waitingTaxMinor)} /> : null}
          </View></Panel>
          {d.gst.waitingTaxMinor && can('accounting.gst.view') ? <Button kind="secondary" label="See GST on purchases" onPress={() => router.push('/gst-credit')} /> : null}
          <Txt v="small" c={color.ink3}>An estimate to plan with. GST on purchases counts once it is claimed. Compare the figures with the GST portal before you file, and ask your accountant which expenses qualify for GST credit.</Txt>
        </>
      )}
    </QueryScreen>
  );
}
const s = StyleSheet.create({ pad: { paddingVertical: space.sm } });
