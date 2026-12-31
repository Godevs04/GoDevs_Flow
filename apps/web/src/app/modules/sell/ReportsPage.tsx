import { useInfiniteQuery } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { BarChart3 } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { experienceFor, wordsFor } from '@godevsflow/shared/industry';
import { date, money } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import { BarChart, Button, EmptyState, ErrorState, Input, PageHeader, Panel, Select, StatTile, Table, TableSkeleton, Tabs, Td, Th, Tr, qty } from '../../../ui';
import { tenantApi } from '../../../lib/api';
import { ExportButton } from '../jobs/ExportButton';
import { daysAgo, monthStart, today } from './shared';

interface Column { key: string; label: string; money?: boolean; qty?: boolean }
interface ReportData { columns: Column[]; rows: Record<string, unknown>[]; totals?: { taxable: number; tax: number; total: number } & Record<string, number>; totalMinor?: number; /** All rows of the period, and where the next page starts. Only a report with a row for each bill comes in pages. */ count?: number; next?: string | null }
/** Rows drawn at a time. The totals below them always cover all. */
const PAGE = 200;

const REPORTS = [
  { key: 'sales-register', label: 'Sales register', permission: 'pos.report.view', dated: true, about: 'Every bill and credit note with GST split — the basis for GSTR-1.' },
  { key: 'item-sales', label: 'Item sales', permission: 'pos.report.view', dated: true, about: 'What sold, how much, and the margin on it (cost shown to roles that can see prices).' },
  { key: 'payments', label: 'Collections', permission: 'pos.report.view', dated: true, about: 'Money collected per day by method, refunds netted.' },
  { key: 'cashiers', label: 'Cashiers', permission: 'pos.report.view', dated: true, about: 'Bills, discounts, returns, voids and drawer differences per person.' },
  { key: 'purchase-register', label: 'Purchase register', permission: 'purchasing.receipt.view', dated: true, about: 'Posted goods receipts and supplier bills with input GST.' },
  { key: 'stock-valuation', label: 'Stock valuation', permission: 'inventory.valuation.view', dated: false, about: 'Quantity on hand valued at weighted average cost, as of now.' },
  { key: 'receivables', label: 'Receivables ageing', permission: 'crm.customer.view', dated: false, about: 'Who owes you, bucketed by how old the bill is, as of now.' },
  { key: 'branches', label: 'Branches', permission: 'pos.report.view', dated: true, about: 'Sales, GST and expenses side by side for each branch.' },
  { key: 'departments', label: 'Category sales', permission: 'pos.report.view', dated: true, about: 'Which groups bring in the sales, with their share.' },
  { key: 'brands', label: 'Brand sales', permission: 'pos.report.view', dated: true, about: 'Sales by the brand entered on each item.' },
  { key: 'hours', label: 'Bills by hour', permission: 'pos.report.view', dated: true, about: 'When customers come, so you can plan counters and staff.' },
  { key: 'offers', label: 'Offers given', permission: 'pos.report.view', dated: true, about: 'How often each offer was used, what it gave away and the sales it came with.' },
  { key: 'slow-stock', label: 'Slow stock', permission: 'inventory.stock.view', dated: false, about: 'Items in stock that have not sold for 30 days or more.' },
  { key: 'size-gaps', label: 'Size gaps', permission: 'inventory.stock.view', dated: false, only: true, about: 'Designs where a size or colour has run out while others are still in stock.' },
  { key: 'reorder', label: 'What to reorder', permission: 'inventory.stock.view', dated: false, about: 'Items at or below their reorder level, less what is already on order.' },
  { key: 'expiring', label: 'Expiring stock', permission: 'inventory.stock.view', dated: false, only: true, about: 'Batches that expire within 30 days, or already have.' },
  { key: 'sizes', label: 'Sizes', permission: 'pos.report.view', dated: true, only: true, about: 'Which sizes sell, beside what is in stock in that size.' },
  { key: 'size-curve', label: 'Sizes by design', permission: 'pos.report.view', dated: true, only: true, about: 'For each design: what sold and what is left in every size.' },
  { key: 'colours', label: 'Colours', permission: 'pos.report.view', dated: true, only: true, about: 'Which colours sell, beside what is in stock in that colour.' },
  { key: 'margins', label: 'Margin by item', permission: 'pos.report.view', also: 'catalog.price.view', dated: true, only: true, about: 'What each item earned after its cost.' },
  { key: 'returns', label: 'Returns and exchanges', permission: 'pos.report.view', dated: true, only: true, about: 'What comes back, how often, and in what state.' },
  { key: 'channels', label: 'Wholesale and retail', permission: 'pos.report.view', dated: true, only: true, about: 'Dealers and walk-in customers compared.' },
  { key: 'stock-ageing', label: 'Age of stock', permission: 'inventory.stock.view', dated: false, only: true, about: 'How long the goods have been here, counted from the last deliveries.' },
  { key: 'batches', label: 'Stock by batch', permission: 'inventory.stock.view', dated: false, only: true, about: 'Every batch in stock with its dates, supplier and state.' },
  { key: 'losses', label: 'Damaged, expired and corrected', permission: 'inventory.stock.view', dated: true, only: true, about: 'Stock that was written off or corrected, by reason.' },
  { key: 'suppliers', label: 'Suppliers compared', permission: 'purchasing.receipt.view', dated: true, only: true, about: 'What each supplier delivered, what was refused and what went back.' },
  { key: 'buy-sell', label: 'Bought against sold', permission: 'purchasing.receipt.view', dated: true, only: true, about: 'Items of which you buy more than you sell, and the other way round.' },
  { key: 'dealer-sales', label: 'Sales by dealer', permission: 'wholesale.report.view', dated: true, about: 'What each dealer bought and returned, how often they buy and what it earned.' },
  { key: 'dealer-dues', label: 'What dealers owe', permission: 'wholesale.report.view', dated: false, about: 'Dues by how late they are, counted from the credit days agreed with each dealer.' },
  { key: 'price-list-sales', label: 'Sales by price list', permission: 'wholesale.report.view', dated: true, about: 'What was sold at the prices of each list.' },
  { key: 'dealer-items', label: 'Dealer sales by item', permission: 'wholesale.report.view', dated: true, about: 'Which items and categories dealers buy.' },
  { key: 'order-fulfilment', label: 'Orders fulfilled', permission: 'wholesale.report.view', dated: true, about: 'How much of what was ordered went out, and how much of it by the promised day.' },
  { key: 'open-orders', label: 'Orders to deliver', permission: 'wholesale.report.view', dated: false, about: 'Confirmed orders with goods still to go, by promised day.' },
  { key: 'back-orders', label: 'Back orders', permission: 'wholesale.report.view', dated: false, about: 'Items that orders wait for, beside what is free and on the way.' },
  { key: 'warranty-ending', label: 'Warranty ending', permission: 'electronics.warranty.view', dated: false, about: 'Units you sold whose warranty ends within 30 days, with the customer to call.' },
] as const;
/** The trade's own reports come first; those marked `only` appear just for trades that use them. */
function useReports() {
  const can = useCan();
  const industry = useTenant((s) => s.session?.organization.industry);
  const mine = experienceFor(industry)?.reports ?? [];
  const place = (k: string) => (mine.includes(k) ? mine.indexOf(k) : mine.length);
  return REPORTS.filter((r) => can(r.permission) && (!('also' in r) || can(r.also)) && (!('only' in r) || mine.includes(r.key))).map((r) => (r.key === 'departments' ? { ...r, label: `${wordsFor(industry).category} sales` } : r)).sort((a, b) => place(a.key) - place(b.key));
}

const PRESETS = [
  { key: 'today', label: 'Today', from: () => today() },
  { key: '7', label: '7 days', from: () => daysAgo(6) },
  { key: 'month', label: 'This month', from: () => monthStart() },
  { key: '30', label: '30 days', from: () => daysAgo(29) },
];

const fmt = (c: Column, v: unknown) => {
  if (v === null || v === undefined || v === '') return '—';
  if (c.money && typeof v === 'number') return money(v);
  if (c.qty && typeof v === 'number') return qty(v);
  if (typeof v === 'string' && (c.key === 'date' || /^\d{4}-\d\d-\d\dT/.test(v))) return date(v);
  if (c.key === 'marginPct' && typeof v === 'number') return `${v.toLocaleString('en-IN')}%`;
  if (c.key === 'status' || c.key === 'kind') return String(v).replace('_', ' ');
  return typeof v === 'number' ? v.toLocaleString('en-IN') : String(v);
};

export function ReportsPage() {
  const can = useCan();
  const branches = useTenant((s) => s.session?.branches ?? []);
  const available = useReports();
  const [params, setParams] = useSearchParams();
  const key = available.find((r) => r.key === params.get('r'))?.key ?? available[0]?.key;
  const report = available.find((r) => r.key === key);
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(today());
  const [branchId, setBranchId] = useState('');
  const query = report?.dated ? { from, to, branchId: branchId || undefined } : { branchId: branchId || undefined };
  const data = useInfiniteQuery({
    queryKey: ['report', key, query],
    queryFn: ({ pageParam }) => tenantApi.get<ReportData>(`/reports/${key}`, key === 'sales-register' ? { ...query, limit: PAGE, cursor: pageParam } : query),
    initialPageParam: undefined as string | undefined, getNextPageParam: (last) => last.next ?? undefined, enabled: !!key, placeholderData: (p) => p,
  });
  const view = JSON.stringify([key, query]);
  const [drawn, setDrawn] = useState({ view, rows: PAGE });
  const shown = drawn.view === view ? drawn.rows : PAGE;
  const canExport = can('pos.report.export') || can('accounting.report.export');

  if (!report) return <><PageHeader title="Reports" /><Panel><EmptyState icon={<BarChart3 className="size-6" />} title="No reports for your role" body="Ask your admin for report access." /></Panel></>;
  const last = data.data?.pages.at(-1);
  const cols = last?.columns ?? [];
  const rows = data.data?.pages.flatMap((p) => p.rows) ?? [];
  const count = last?.count ?? rows.length;
  const more = () => { setDrawn({ view, rows: shown + PAGE }); if (shown + PAGE > rows.length && data.hasNextPage) void data.fetchNextPage(); };
  const moneyCols = cols.filter((c) => c.money);
  // Added up by the database when only a part of the rows is here.
  const whole = last?.count !== undefined ? last.totals : undefined;
  const footer = count > 1 && moneyCols.length ? whole ?? Object.fromEntries(moneyCols.map((c) => [c.key, rows.reduce((a, r) => a + (typeof r[c.key] === 'number' ? (r[c.key] as number) : 0), 0)])) : null;
  const preset = PRESETS.find((p) => p.from() === from && to === today())?.key;

  return (
    <>
      <PageHeader title="Reports" description="Built from your actual bills, purchases and stock — nothing estimated."
        actions={canExport && <ExportButton kind={`report:${report.key}`} params={{ from: report.dated ? from : undefined, to: report.dated ? to : undefined, branchId: branchId || undefined }} disabled={!rows.length} />} />
      <div className="mb-4 overflow-x-auto pb-1">
        <Tabs value={key!} onChange={(v) => setParams({ r: v }, { replace: true })} items={available.map((r) => ({ value: r.key, label: r.label }))} />
      </div>
      <Panel flush>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <p className="mr-auto max-w-md text-[13px] text-ink-3">{report.about}</p>
          {report.dated && (
            <>
              <div className="flex gap-1">
                {PRESETS.map((p) => <Button key={p.key} size="sm" variant={preset === p.key ? 'primary' : 'ghost'} onClick={() => { setFrom(p.from()); setTo(today()); }}>{p.label}</Button>)}
              </div>
              <Input type="date" aria-label="From" className="w-36" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
              <Input type="date" aria-label="To" className="w-36" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
            </>
          )}
          {branches.length > 1 && report.key !== 'stock-valuation' && report.key !== 'receivables' && (
            <Select aria-label="Branch" className="w-44" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
              <option value="">All my branches</option>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </Select>
          )}
        </div>
        {last && <Highlights reportKey={report.key} data={last} />}
        {data.isLoading ? <TableSkeleton cols={6} rows={8} /> : data.isError ? <ErrorState error={data.error} onRetry={() => data.refetch()} /> : !rows.length ? (
          <EmptyState icon={<BarChart3 className="size-6" />} title="Nothing in this period" body={report.dated ? 'Try a wider date range or another branch.' : 'There is nothing to report yet.'} />
        ) : (
          <motion.div key={key} initial={{ opacity: 0 }} animate={{ opacity: data.isFetching && !data.isFetchingNextPage ? 0.6 : 1 }} className="max-h-[calc(100vh-330px)] overflow-auto">
            <Table>
              <thead><tr>{cols.map((c) => <Th key={c.key} align={c.money || c.qty || typeof rows[0]?.[c.key] === 'number' ? 'right' : undefined}>{c.label}</Th>)}</tr></thead>
              <tbody>
                {rows.slice(0, shown).map((r, i) => (
                  <Tr key={i}>{cols.map((c) => {
                    const v = r[c.key];
                    const neg = typeof v === 'number' && v < 0 && (c.money || c.qty);
                    return <Td key={c.key} align={c.money || c.qty || typeof rows[0]?.[c.key] === 'number' ? 'right' : undefined} className={neg ? 'text-danger' : c.key === 'cashDiff' && typeof v === 'number' && v !== 0 ? 'font-semibold text-warning' : undefined}>{fmt(c, v)}</Td>;
                  })}</Tr>
                ))}
              </tbody>
              {footer && (
                <tfoot>
                  <tr className="sticky bottom-0 bg-sunken/95 font-semibold">
                    {cols.map((c, i) => <Td key={c.key} align={c.money ? 'right' : undefined} className="border-t-2 border-line-strong">{i === 0 ? `Total · ${count.toLocaleString('en-IN')} rows` : c.money && !['avgCost', 'avg', 'average', 'price'].includes(c.key) ? money(footer[c.key] ?? 0) : ''}</Td>)}
                  </tr>
                </tfoot>
              )}
            </Table>
            {count > Math.min(shown, rows.length) && (
              <div className="flex flex-wrap items-center justify-center gap-3 px-4 py-3 text-[13px] text-ink-2">
                <span>{Math.min(shown, rows.length).toLocaleString('en-IN')} of {count.toLocaleString('en-IN')} rows are shown. {footer ? 'The totals are for all of them.' : ''}</span>
                <Button size="sm" loading={data.isFetchingNextPage} onClick={more}>Show more</Button>
              </div>
            )}
          </motion.div>
        )}
      </Panel>
    </>
  );
}

/** Small summaries drawn from the same rows the table shows. */
function Highlights({ reportKey, data }: { reportKey: string; data: ReportData }) {
  if (reportKey === 'sales-register' && data.totals) {
    return (
      <div className="grid grid-cols-1 gap-3 border-b border-line p-4 sm:grid-cols-3">
        <StatTile tone="brand" label="Taxable value" value={money(data.totals.taxable)} />
        <StatTile tone="warning" label="GST collected" value={money(data.totals.tax)} />
        <StatTile tone="accent" label="Invoice value" value={money(data.totals.total)} sub="Credit notes deducted, voids excluded" />
      </div>
    );
  }
  if (reportKey === 'stock-valuation' && data.totalMinor !== undefined) {
    return <div className="border-b border-line p-4"><StatTile tone="accent" label="Stock value at cost" value={money(data.totalMinor)} sub={`${data.rows.length.toLocaleString('en-IN')} items in stock`} className="max-w-sm" /></div>;
  }
  if (reportKey === 'payments' && data.rows.length > 1) {
    return (
      <div className="border-b border-line px-4 pt-4 pb-3">
        <BarChart label="Collections per day" height={110} accent="#0ea5a0" data={data.rows.map((r) => ({ key: String(r.day), label: date(String(r.day)), value: Number(r.total ?? 0) }))} />
      </div>
    );
  }
  return null;
}
