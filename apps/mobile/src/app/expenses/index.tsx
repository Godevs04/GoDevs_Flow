import { router } from 'expo-router';
import { useState } from 'react';
import { useDebounced, useList } from '@/api/hooks';
import type { Expense, Page } from '@/api/types';
import { date, humanize, money } from '@/lib/format';
import { useCan } from '@/session/store';
import { Button, ListItem, MetricSummary, StatusBadge } from '@/ui/base';
import { RangeChips, rangeQuery, type Range } from '@/ui/DateRange';
import { SearchInput } from '@/ui/inputs';
import { PagedList } from '@/ui/screen';
import { EmptyState } from '@/ui/states';
import { statusBadge } from '@/ui/status';

type ExpensePage = Page<Expense> & { totalMinor: number };
export default function Expenses() {
  const can = useCan();
  const [q, setQ] = useState('');
  const [range, setRange] = useState<Range>('month');
  const list = useList<Expense, ExpensePage>('/expenses', { q: useDebounced(q.trim()), ...rangeQuery(range) });
  const first = list.data?.pages[0] as ExpensePage | undefined;
  return <PagedList query={list} noun="expenses"
    header={<>{first ? <MetricSummary items={[{ label: 'Spent in this period, all branches', value: money(first.totalMinor) }]} /> : null}<SearchInput value={q} onChange={setQ} placeholder="Search payee, number or note" /><RangeChips value={range} onChange={setRange} />{can('accounting.expense.create') ? <Button kind="secondary" label="Record an expense" onPress={() => router.push('/expenses/new')} /> : null}</>}
    empty={<EmptyState title="No expenses in this period" />}
    render={(e) => <ListItem title={e.account?.name ?? 'Expense'} sub={[e.payee, e.note].filter(Boolean).join(' · ') || e.number} meta={`${date(e.date)} · ${e.method === 'upi' ? 'UPI' : humanize(e.method)}`} value={money(e.amountMinor)} badge={e.status === 'posted' ? undefined : <StatusBadge {...statusBadge(e.status)} />} />} />;
}
