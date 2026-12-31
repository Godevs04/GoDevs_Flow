import * as Linking from 'expo-linking';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useApi } from '@/api/hooks';
import { OldBillSheet } from '@/features/opening';
import { SITE } from '@/lib/env';
import { date, money } from '@/lib/format';
import { useCan } from '@/session/store';
import { Button, ListItem, Notice, Panel, StatusBadge, Txt } from '@/ui/base';
import { QueryScreen, Screen } from '@/ui/screen';
import { PermissionDeniedState } from '@/ui/states';
import { color, space } from '@/ui/theme';

interface Sum { count: number; amountMinor: number; openMinor: number }
type State = ({ status: 'not_started' } | { status: 'open'; startDate: string } | { status: 'finished'; startDate: string; finishedAt: string; differenceReason: string | null }) & {
  customers: { bills: Sum; advances: Sum }; suppliers: { bills: Sum; advances: Sum }; stockMinor: number;
}
interface Line { key: string; name: string; oursMinor: number; oldMinor: number | null; differenceMinor: number | null }
const signed = (n: number) => `${n < 0 ? '−' : ''}${money(Math.abs(n))}`;
const count = (n: number, one: string) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : `${one}s`}`;

/** Where the business stands with moving in. Lists, stock and finishing need the computer. */
export default function MovingIn() {
  const allowed = useCan()('accounting.opening.manage');
  const q = useApi<State>('/opening', undefined, { enabled: allowed });
  const started = !!q.data && q.data.status !== 'not_started';
  const compare = useApi<{ bookedOn: string; lines: Line[]; finishedWith: Line[] | null }>('/opening/reconciliation', undefined, { enabled: allowed && started });
  const [adding, setAdding] = useState<'customer' | 'supplier' | null>(null);
  if (!allowed) return <Screen><PermissionDeniedState /></Screen>;
  const website = <Button kind="secondary" label="Open on the website" onPress={() => void Linking.openURL(`${SITE}/app/settings/moving-in`)} />;
  return (
    <QueryScreen query={q}>
      {(d) => {
        if (d.status === 'not_started') return <><Txt>Bring customers, unpaid bills, stock and balances from your old program. Begin on the website: choose your start date there and bring your lists.</Txt>{website}</>;
        const lines = compare.data?.finishedWith ?? compare.data?.lines;
        return (
          <>
            {d.status === 'finished' ? <Notice>{`Finished on ${date(d.finishedAt)}. No more opening balances can be entered.${d.differenceReason ? ` Reason given for what differs: ${d.differenceReason}` : ''}`}</Notice> : null}
            <Panel title={`Start on ${date(d.startDate)}`}>
              <ListItem first title="Customers owe you" sub={`${count(d.customers.bills.count, 'old bill')}, ${money(d.customers.bills.openMinor)} still open`} value={money(d.customers.bills.amountMinor)} />
              {d.customers.advances.count ? <ListItem title="Advances from customers" sub={`${money(d.customers.advances.openMinor)} not used yet`} value={money(d.customers.advances.amountMinor)} /> : null}
              <ListItem title="You owe suppliers" sub={`${count(d.suppliers.bills.count, 'old bill')}, ${money(d.suppliers.bills.openMinor)} still open`} value={money(d.suppliers.bills.amountMinor)} />
              {d.suppliers.advances.count ? <ListItem title="Advances to suppliers" sub={`${money(d.suppliers.advances.openMinor)} not used yet`} value={money(d.suppliers.advances.amountMinor)} /> : null}
              <ListItem title="Opening stock" value={money(d.stockMinor)} />
            </Panel>
            {d.status === 'open' ? <View style={s.gap}><Button label="Add what a customer owes" onPress={() => setAdding('customer')} /><Button kind="secondary" label="Add what you owe a supplier" onPress={() => setAdding('supplier')} /></View> : null}
            {compare.isError ? <Notice tone="warning">The comparison could not be loaded. Pull down to try again.</Notice> : null}
            {lines ? (
              <Panel title="Compared with your old program">
                {lines.map((l, i) => (
                  <ListItem key={l.key} first={!i} title={l.name} sub={l.oldMinor === null ? 'Not compared yet' : `Old program: ${signed(l.oldMinor)}`} value={signed(l.oursMinor)}
                    badge={l.differenceMinor === null ? undefined : <StatusBadge label={l.differenceMinor ? `Differs by ${signed(l.differenceMinor)}` : 'Equal'} tone={l.differenceMinor ? 'danger' : 'positive'} />} />
                ))}
              </Panel>
            ) : null}
            <Txt v="small" c={color.ink3}>Bringing lists, entering stock, comparing and finishing are done on the website.</Txt>
            {website}
            {adding ? <OldBillSheet key={adding} who={adding} startDate={d.startDate} onClose={() => setAdding(null)} /> : null}
          </>
        );
      }}
    </QueryScreen>
  );
}
const s = StyleSheet.create({ gap: { gap: space.sm } });
