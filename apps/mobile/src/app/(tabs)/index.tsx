import { router, type Href } from 'expo-router';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useApi } from '@/api/hooks';
import type { ApprovalPage, Dashboard } from '@/api/types';
import { SalesChart } from '@/features/home/SalesChart';
import { SetupGuide, TradeInsights, useEntryLabel, useTrade } from '@/features/home/Trade';
import { GROUPS } from '@/features/modules';
import { usePendingOrder } from '@/features/orders/submit';
import { usePendingReceipt } from '@/features/receiving/submit';
import { usePending } from '@/features/sales/submit';
import { dateTime, humanize, money, moneyShort, qty } from '@/lib/format';
import { useCan, useSession } from '@/session/store';
import { Button, ListItem, MetricSummary, Notice, Panel, StatusBadge, TextLink, Txt } from '@/ui/base';
import { BranchPicker } from '@/ui/BranchPicker';
import { Screen } from '@/ui/screen';
import { EmptyState, ErrorState, Skeleton } from '@/ui/states';
import { statusBadge } from '@/ui/status';
import { color, radius, space } from '@/ui/theme';

/** The four things this role does most: the first four entries it is allowed to open. */
const QUICK = ['New sale', 'Products', 'Sales', 'Stock', 'Purchase orders', 'Attendance', 'Leave', 'Expenses', 'Customers', 'Employees'];

export default function Home() {
  const can = useCan();
  const labelOf = useEntryLabel();
  const trade = useTrade();
  const largeText = useWindowDimensions().fontScale > 1.3;
  const session = useSession((s) => s.session);
  const branchId = useSession((s) => s.branchId);
  const pending = usePending((s) => s.pending);
  const receipt = usePendingReceipt((s) => s.pending);
  const order = usePendingOrder((s) => s.pending);
  const sales = can('pos.sale.view');
  const dash = useApi<Dashboard>('/dashboard', { branchId }, { enabled: sales });
  const approvals = useApi<ApprovalPage>('/approvals', { box: 'mine', limit: 50 }, { enabled: can('core.approval.view') });
  if (!session) return null;
  const all = GROUPS.flatMap((g) => g.entries).filter((e) => can(e.needs));
  const quick = QUICK.flatMap((l) => all.filter((e) => e.label === l)).slice(0, 4);
  const waiting = approvals.data?.counts.mine ?? 0;
  const standing = session.subscription?.standing;
  return (
    <Screen refetch={() => Promise.all([sales && dash.refetch(), can('core.approval.view') && approvals.refetch()])}>
      <View style={s.head}>
        <Txt v="title" accessibilityRole="header">{session.organization.name}</Txt>
        <BranchPicker />
      </View>
      {pending ? <Notice tone="danger" action={<Button kind="secondary" label="Check this sale" onPress={() => router.push('/pos/checkout')} />}>A sale of {money(pending.totalMinor)} from {dateTime(pending.at)} was not confirmed.</Notice> : null}
      {receipt ? <Notice tone="danger" action={<Button kind="secondary" label="Check this receipt" onPress={() => router.push('/receiving')} />}>A goods receipt of {money(receipt.totalMinor)} from {dateTime(receipt.at)} was not confirmed.</Notice> : null}
      {order ? <Notice tone="danger" action={<Button kind="secondary" label="Check this order" onPress={() => router.push('/purchase-orders/edit')} />}>A purchase order of {money(order.totalMinor)} from {dateTime(order.at)} was not confirmed.</Notice> : null}
      {standing === 'lapsed' ? <Notice tone="danger">The subscription has ended. Your records are safe, but they cannot be opened until it is active again. The owner of the business can see to this.</Notice> : standing === 'grace' ? <Notice tone="warning">The subscription payment is overdue. The owner of the business can see to this.</Notice> : null}
      {waiting ? <Notice tone="info" action={<Button kind="secondary" label="Review" onPress={() => router.push('/approvals')} />}>{waiting === 1 ? 'One request is waiting for your decision.' : `${waiting} requests are waiting for your decision.`}</Notice> : null}
      {quick.length ? (
        <View style={s.quick}>
          {quick.map((e) => (
            <Pressable key={e.label} accessibilityRole="button" accessibilityLabel={labelOf(e)} onPress={() => router.push(e.href)} style={({ pressed }) => [s.tile, largeText && s.tileWide, pressed && s.pressed]}>
              <e.icon size={22} color={color.brand} /><Txt v="caption" numberOfLines={2} style={s.center}>{labelOf(e)}</Txt>
            </Pressable>
          ))}
        </View>
      ) : null}
      <SetupGuide />
      {!sales ? (quick.length ? null : <EmptyState title="Welcome" body="Open Approvals or Alerts to see what needs you." />)
        : dash.data ? <Figures d={dash.data} stale={dash.isError} />
        : dash.isError ? <ErrorState error={dash.error} onRetry={() => void dash.refetch()} /> : <Skeleton rows={4} />}
      {trade ? <TradeInsights /> : null}
    </Screen>
  );
}

function Figures({ d, stale }: { d: Dashboard; stale: boolean }) {
  const can = useCan();
  const open = (href: Href, needs: string) => (can(needs) ? () => router.push(href) : undefined);
  const best = d.topItems.slice(0, 5);
  return (
    <>
      {stale ? <Notice tone="warning">Could not refresh. These figures may be out of date.</Notice> : null}
      <MetricSummary items={[
        { label: 'Sales today', value: moneyShort(d.today.salesMinor), note: `Yesterday ${moneyShort(d.yesterday.salesMinor)}` },
        { label: 'Bills today', value: String(d.today.bills), note: `Yesterday ${d.yesterday.bills}` },
        ...(can('crm.customer.view') ? [{ label: 'Customers owe', value: moneyShort(d.receivable.total), ...(d.receivable.n ? { note: `${d.receivable.n} ${d.receivable.n === 1 ? 'customer' : 'customers'}` } : {}) }] : []),
        ...(can('purchasing.supplier.view') ? [{ label: 'You owe suppliers', value: moneyShort(d.payable.total), ...(d.payable.overdue ? { note: `${moneyShort(d.payable.overdue)} overdue`, tone: 'danger' as const } : {}) }] : []),
      ]} />
      <Panel title="Last 14 days">{d.days.some((x) => x.salesMinor) ? <SalesChart days={d.days} /> : <EmptyState title="No sales yet" body="Sales from the last 14 days will show here." />}</Panel>
      {d.lowStock.length ? (
        <Panel title="Running low" action={can('inventory.stock.view') ? <TextLink label="All low stock" onPress={() => router.push({ pathname: '/stock', params: { filter: 'low' } })} /> : undefined}>
          {d.lowStock.slice(0, 5).map((p, i) => <ListItem key={p.id} first={!i} title={p.name} sub={`Reorder at ${qty(p.reorderLevelMilli, p.unit)}`} value={qty(p.qtyMilli, p.unit)} valueTone={p.qtyMilli <= 0 ? color.danger : color.warning} onPress={open({ pathname: '/products/[id]', params: { id: p.id } }, 'catalog.product.view')} />)}
        </Panel>
      ) : null}
      {best.length ? <Panel title="Best sellers, 14 days">{best.map((p, i) => <ListItem key={p.id ?? p.name} first={!i} title={p.name} sub={`${qty(p.qty)} sold`} value={moneyShort(p.amount)} />)}</Panel> : null}
      {d.recent.length ? (
        <Panel title="Recent bills" action={<TextLink label="All sales" onPress={() => router.push('/sales')} />}>
          {d.recent.slice(0, 5).map((r, i) => <ListItem key={r.id} first={!i} title={r.customer?.name ?? 'Walk-in customer'} sub={r.number} meta={dateTime(r.date)} value={money(r.totalMinor)} badge={<StatusBadge {...statusBadge(r.kind === 'credit_note' ? 'return' : r.status)} />} onPress={() => router.push({ pathname: '/sales/[id]', params: { id: r.id } })} />)}
        </Panel>
      ) : null}
      {d.openShifts.length ? <Panel title="Open registers">{d.openShifts.map((x, i) => <ListItem key={x.id} first={!i} title={humanize(x.register)} sub={x.openedByName} meta={`Since ${dateTime(x.openedAt)}`} />)}</Panel> : null}
    </>
  );
}

const s = StyleSheet.create({
  head: { gap: space.sm },
  quick: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  tileWide: { flexBasis: '45%' },
  tile: { flexGrow: 1, flexShrink: 1, flexBasis: '20%', minHeight: 78, alignItems: 'center', justifyContent: 'center', gap: 6, padding: space.sm, backgroundColor: color.surface, borderWidth: 1, borderColor: color.line, borderRadius: radius.lg },
  pressed: { backgroundColor: color.sunken },
  center: { textAlign: 'center' },
});
