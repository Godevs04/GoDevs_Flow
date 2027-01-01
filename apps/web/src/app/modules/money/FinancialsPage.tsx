import { useQuery } from '@tanstack/react-query';
import { ArrowDownRight, ArrowUpRight, Scale } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { tenantApi } from '../../../lib/api';
import { date, money } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import { EmptyState, ErrorState, PageHeader, Panel, StatTile, Table, TableSkeleton, Tabs, Td, Th, Tr, pct, qty } from '../../../ui';
import { ExportButton } from '../jobs/ExportButton';
import { Amt, BalancedSeal, ExportBar, PeriodPicker, SectionRow, TYPE_LABEL, TotalRow, periodRange, sumMinor, type PeriodKey } from './shared';

type Tab = 'tb' | 'pl' | 'bs' | 'cf' | 'gst';
const TAB_LABEL: Record<Tab, string> = { tb: 'Trial balance', pl: 'Profit & loss', bs: 'Balance sheet', cf: 'Cash flow', gst: 'GST summary' };
/** Server statement behind each tab (the CSV is built on the server from the same numbers). */
const TAB_KIND: Record<Tab, string> = { tb: 'trial-balance', pl: 'profit-loss', bs: 'balance-sheet', cf: 'cash-flow', gst: 'gst' };

export function FinancialsPage() {
  const can = useCan();
  const org = useTenant((s) => s.session?.organization.name);
  const [tab, setTab] = useState<Tab>('pl');
  const [period, setPeriod] = useState<{ key: PeriodKey; from: string; to: string }>({ key: 'this_month', ...periodRange('this_month') });
  const pointInTime = tab === 'tb' || tab === 'bs';
  const canExport = can('accounting.report.export');
  const exportButton = canExport ? <ExportButton size="sm" label="CSV" kind={`statement:${TAB_KIND[tab]}`} params={pointInTime ? { to: period.to } : { from: period.from, to: period.to }} /> : undefined;

  return (
    <>
      <PageHeader title="Financial statements" description="Built straight from posted journals — nothing is typed in twice." actions={<ExportBar>{exportButton}</ExportBar>} />
      <div className="no-print mb-4 flex flex-wrap items-center gap-3">
        <Tabs value={tab} onChange={setTab} items={(Object.keys(TAB_LABEL) as Tab[]).map((k) => ({ value: k, label: TAB_LABEL[k] }))} />
        <div className="ml-auto"><PeriodPicker value={period} onChange={setPeriod} asOf={pointInTime} /></div>
      </div>
      <div className="mb-3 hidden print:block">
        <p className="text-[18px] font-semibold">{org}</p>
        <p className="text-[13px]">{TAB_LABEL[tab]} · {pointInTime ? `as at ${date(period.to)}` : `${date(period.from)} – ${date(period.to)}`}</p>
      </div>
      {tab === 'tb' && <TrialBalance to={period.to} />}
      {tab === 'pl' && <ProfitLoss from={period.from} to={period.to} />}
      {tab === 'bs' && <BalanceSheet to={period.to} />}
      {tab === 'cf' && <CashFlow from={period.from} to={period.to} />}
      {tab === 'gst' && <GstSummary from={period.from} to={period.to} />}
    </>
  );
}

function useStatement<T>(kind: string, query: Record<string, string>) {
  return useQuery({ queryKey: ['financials', kind, query], queryFn: () => tenantApi.get<T>(`/financials/${kind}`, query), placeholderData: (p) => p });
}

function Loading({ q, children }: { q: { isLoading: boolean; isError: boolean; error: unknown; refetch: () => unknown }; children: () => ReactNode }) {
  if (q.isLoading) return <Panel><TableSkeleton cols={3} rows={8} /></Panel>;
  if (q.isError) return <Panel><ErrorState error={q.error} onRetry={() => q.refetch()} /></Panel>;
  return <>{children()}</>;
}

const AccountLink = ({ id, code, name }: { id: string; code: string; name: string }) => (
  <Link to={`/app/accounts/${id}`} className="hover:text-brand hover:underline"><span className="mr-2 font-mono text-2xs text-ink-3">{code}</span>{name}</Link>
);

// ---------------------------------------------------------------- trial balance

interface TB { asOf: string; rows: { code: string; name: string; type: keyof typeof TYPE_LABEL; accountId: string; debitMinor: number; creditMinor: number }[]; totals: { debitMinor: number; creditMinor: number; balanced: boolean } }

function TrialBalance({ to }: { to: string }) {
  const q = useStatement<TB>('trial-balance', { to });
  return (
    <Loading q={q}>{() => {
      const d = q.data!;
      return (
        <Panel flush title={<span className="flex items-center gap-3">Trial balance as at {date(d.asOf)} <BalancedSeal balanced={d.totals.balanced} label="Debits equal credits" diff={d.totals.debitMinor - d.totals.creditMinor} /></span>}>
          {!d.rows.length ? <EmptyState icon={<Scale className="size-6" />} title="No postings up to this date" /> : (
            <Table>
              <thead><tr><Th>Account</Th><Th>Type</Th><Th align="right">Debit</Th><Th align="right">Credit</Th></tr></thead>
              <tbody>
                {d.rows.map((r) => (
                  <Tr key={r.accountId}><Td><AccountLink id={r.accountId} code={r.code} name={r.name} /></Td><Td className="text-ink-3">{TYPE_LABEL[r.type]}</Td><Td align="right"><Amt v={r.debitMinor} blankZero /></Td><Td align="right"><Amt v={r.creditMinor} blankZero /></Td></Tr>
                ))}
                <tr className="bg-brand-soft/40">
                  <td colSpan={2} className="h-11 border-b-4 border-double border-ink/30 px-4 font-semibold">Total</td>
                  <td className="border-b-4 border-double border-ink/30 px-4 text-right"><Amt v={d.totals.debitMinor} strong /></td>
                  <td className="border-b-4 border-double border-ink/30 px-4 text-right"><Amt v={d.totals.creditMinor} strong /></td>
                </tr>
              </tbody>
            </Table>
          )}
        </Panel>
      );
    }}</Loading>
  );
}

// ---------------------------------------------------------------- P&L

type PlLine = { code: string; name: string; accountId: string; amountMinor: number };
interface PL { from: string; to: string; income: PlLine[]; cogs: PlLine[]; expenses: PlLine[]; revenueMinor: number; grossProfitMinor: number; netProfitMinor: number }

function Lines({ rows }: { rows: PlLine[] }) {
  return <>{rows.map((r) => <Tr key={r.accountId}><Td className="pl-8"><AccountLink id={r.accountId} code={r.code} name={r.name} /></Td><Td align="right"><Amt v={r.amountMinor} /></Td></Tr>)}</>;
}

function ProfitLoss({ from, to }: { from: string; to: string }) {
  const q = useStatement<PL>('profit-loss', { from, to });
  return (
    <Loading q={q}>{() => {
      const d = q.data!;
      const cogs = sumMinor(d.cogs.map((r) => r.amountMinor));
      const exp = sumMinor(d.expenses.map((r) => r.amountMinor));
      const margin = d.revenueMinor ? Number((BigInt(d.netProfitMinor) * 10000n) / BigInt(d.revenueMinor)) : null;
      return (
        <>
          <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <StatTile label="Revenue" value={money(d.revenueMinor)} tone="accent" icon={<ArrowUpRight className="size-4" />} sub={`${date(d.from)} – ${date(d.to)}`} />
            <StatTile label="Gross profit" value={<Amt v={d.grossProfitMinor} />} tone="brand" sub={`after ${money(cogs)} cost of sales`} />
            <StatTile label="Net profit" value={<Amt v={d.netProfitMinor} />} tone={d.netProfitMinor >= 0 ? 'accent' : 'danger'} icon={d.netProfitMinor >= 0 ? <ArrowUpRight className="size-4" /> : <ArrowDownRight className="size-4" />} sub={margin !== null ? `${pct(margin)} net margin` : 'No revenue yet'} />
          </div>
          <Panel flush>
            {!d.income.length && !d.cogs.length && !d.expenses.length ? <EmptyState icon={<Scale className="size-6" />} title="No income or expenses in this period" body="Bills, purchases and expenses post here automatically." /> : (
              <Table>
                <thead><tr><Th>Particulars</Th><Th align="right" className="w-48">Amount</Th></tr></thead>
                <tbody>
                  <SectionRow label="Income" /><Lines rows={d.income} /><TotalRow label="Revenue" value={d.revenueMinor} />
                  <SectionRow label="Cost of sales" /><Lines rows={d.cogs} /><TotalRow label="Gross profit" value={d.grossProfitMinor} tone="brand" />
                  <SectionRow label="Operating expenses" /><Lines rows={d.expenses} /><TotalRow label="Total expenses" value={exp} />
                  <TotalRow label={d.netProfitMinor >= 0 ? 'Net profit' : 'Net loss'} value={d.netProfitMinor} double tone={d.netProfitMinor >= 0 ? 'positive' : 'danger'} />
                </tbody>
              </Table>
            )}
          </Panel>
        </>
      );
    }}</Loading>
  );
}

// ---------------------------------------------------------------- balance sheet

interface BS { asOf: string; assets: PlLine[]; liabilities: PlLine[]; equity: PlLine[]; currentProfitMinor: number; totalAssetsMinor: number; totalLiabilitiesEquityMinor: number; balanced: boolean; advances?: { fromCustomersMinor: number; toSuppliersMinor: number } }

function BalanceSheet({ to }: { to: string }) {
  const q = useStatement<BS>('balance-sheet', { to });
  return (
    <Loading q={q}>{() => {
      const d = q.data!;
      return (
        <>
          <div className="mb-3"><BalancedSeal balanced={d.balanced} label={`Balanced as at ${date(d.asOf)}`} diff={d.totalAssetsMinor - d.totalLiabilitiesEquityMinor} /></div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Panel flush title="Assets">
              <Table><tbody><Lines rows={d.assets} />{!d.assets.length && <tr><td className="px-4 py-6 text-center text-ink-3" colSpan={2}>No assets recorded</td></tr>}<TotalRow label="Total assets" value={d.totalAssetsMinor} double tone="brand" /></tbody></Table>
            </Panel>
            <Panel flush title="Liabilities & equity">
              <Table>
                <tbody>
                  <SectionRow label="Liabilities" /><Lines rows={d.liabilities} /><TotalRow label="Total liabilities" value={sumMinor(d.liabilities.map((r) => r.amountMinor))} />
                  <SectionRow label="Equity" /><Lines rows={d.equity} />
                  <Tr><Td className="pl-8">Profit / (loss) to date <span className="text-2xs text-ink-3">unclosed</span></Td><Td align="right"><Amt v={d.currentProfitMinor} /></Td></Tr>
                  <TotalRow label="Total liabilities & equity" value={d.totalLiabilitiesEquityMinor} double tone="brand" />
                </tbody>
              </Table>
            </Panel>
          </div>
          {(!!d.advances?.fromCustomersMinor || !!d.advances?.toSuppliersMinor) && (
            <p className="mt-3 text-[13px] text-ink-2">Money paid in advance is taken off the dues above: {[d.advances.fromCustomersMinor && `${money(d.advances.fromCustomersMinor)} from customers in receivable`, d.advances.toSuppliersMinor && `${money(d.advances.toSuppliersMinor)} to suppliers in payable`].filter(Boolean).join(', ')}.</p>
          )}
        </>
      );
    }}</Loading>
  );
}

// ---------------------------------------------------------------- cash flow

interface CF { from: string; to: string; openingMinor: number; items: { kind: string; label: string; inflowMinor: number; outflowMinor: number; netMinor: number }[]; netMinor: number; closingMinor: number }

function CashFlow({ from, to }: { from: string; to: string }) {
  const q = useStatement<CF>('cash-flow', { from, to });
  return (
    <Loading q={q}>{() => {
      const d = q.data!;
      return (
        <>
          <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <StatTile label="Opening cash & bank" value={<Amt v={d.openingMinor} />} tone="neutral" sub={date(d.from)} />
            <StatTile label="Net change" value={<Amt v={d.netMinor} />} tone={d.netMinor >= 0 ? 'accent' : 'danger'} icon={d.netMinor >= 0 ? <ArrowUpRight className="size-4" /> : <ArrowDownRight className="size-4" />} />
            <StatTile label="Closing cash & bank" value={<Amt v={d.closingMinor} />} tone="brand" sub={date(d.to)} />
          </div>
          <Panel flush title="Where cash came from and went (direct method)">
            {!d.items.length ? <EmptyState title="No cash or bank movement in this period" /> : (
              <Table>
                <thead><tr><Th>Activity</Th><Th align="right">In</Th><Th align="right">Out</Th><Th align="right">Net</Th></tr></thead>
                <tbody>
                  <tr className="bg-sunken/40"><td colSpan={3} className="h-10 border-b border-line px-4 font-medium">Opening balance</td><td className="border-b border-line px-4 text-right"><Amt v={d.openingMinor} strong /></td></tr>
                  {d.items.map((r) => (
                    <Tr key={r.kind}><Td>{r.label}</Td><Td align="right" className="text-positive"><Amt v={r.inflowMinor} blankZero /></Td><Td align="right"><Amt v={r.outflowMinor} blankZero /></Td><Td align="right"><Amt v={r.netMinor} /></Td></Tr>
                  ))}
                  <TotalRow label="Net change in cash" value={d.netMinor} cols={4} />
                  <TotalRow label="Closing balance" value={d.closingMinor} double tone="brand" cols={4} />
                </tbody>
              </Table>
            )}
          </Panel>
        </>
      );
    }}</Loading>
  );
}

// ---------------------------------------------------------------- GST

type GstRow = { id: { rate: number; kind: string; b2b?: string }; taxable: number; cgst: number; sgst: number; igst: number; cess: number };
interface GST { from: string; to: string; outward: GstRow[]; inward: GstRow[]; hsn: { id: { hsn: string; rate: number }; qtyMilli: number; taxable: number; tax: number }[]; outputTaxMinor: number; inputTaxMinor: number; claimedTaxMinor: number; waitingTaxMinor: number; givenBackTaxMinor: number; expenseTaxMinor: number; netPayableMinor: number; supplyBillsMinor: number }

const KIND_LABEL: Record<string, string> = { sale: 'Sales', invoice: 'Sales', credit_note: 'Credit notes', purchase: 'Purchases', receipt: 'Purchases', return: 'Purchase returns' };

function GstTable({ rows, negKind, showB2b }: { rows: GstRow[]; negKind: string; showB2b?: boolean }) {
  if (!rows.length) return <EmptyState title="Nothing in this period" />;
  const sign = (r: GstRow) => (r.id.kind === negKind ? -1 : 1);
  const tot = (k: 'taxable' | 'cgst' | 'sgst' | 'igst' | 'cess') => sumMinor(rows.map((r) => sign(r) * r[k]));
  return (
    <Table>
      <thead><tr><Th>Rate</Th><Th>Type</Th>{showB2b && <Th>Supply</Th>}<Th align="right">Taxable</Th><Th align="right">CGST</Th><Th align="right">SGST</Th><Th align="right">IGST</Th><Th align="right">Cess</Th></tr></thead>
      <tbody>
        {rows.map((r, i) => (
          <Tr key={i}>
            <Td className="font-medium">{pct(r.id.rate)}</Td><Td className="text-ink-2">{KIND_LABEL[r.id.kind] ?? r.id.kind}</Td>{showB2b && <Td className="text-ink-2">{r.id.b2b}</Td>}
            {(['taxable', 'cgst', 'sgst', 'igst', 'cess'] as const).map((k) => <Td key={k} align="right"><Amt v={sign(r) * r[k]} blankZero /></Td>)}
          </Tr>
        ))}
        <tr className="bg-sunken/50 font-semibold">
          <td colSpan={showB2b ? 3 : 2} className="h-10 border-t border-ink/20 px-4">Total</td>
          {(['taxable', 'cgst', 'sgst', 'igst', 'cess'] as const).map((k) => <td key={k} className="border-t border-ink/20 px-4 text-right"><Amt v={tot(k)} strong /></td>)}
        </tr>
      </tbody>
    </Table>
  );
}

function GstSummary({ from, to }: { from: string; to: string }) {
  const can = useCan();
  const q = useStatement<GST>('gst', { from, to });
  return (
    <Loading q={q}>{() => {
      const d = q.data!;
      return (
        <>
          <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <StatTile label="Output tax (on sales)" value={money(d.outputTaxMinor)} tone="warning" icon={<ArrowUpRight className="size-4" />} />
            <StatTile label="GST claimed on purchases" value={money(d.inputTaxMinor)} tone="accent" icon={<ArrowDownRight className="size-4" />} sub={d.inputTaxMinor !== d.claimedTaxMinor ? `${money(d.inputTaxMinor - d.claimedTaxMinor)} of it from older purchases` : 'By the month of the return'} />
            <StatTile label={d.netPayableMinor >= 0 ? 'Estimated GST to pay' : 'Estimated GST left over'} value={money(Math.abs(d.netPayableMinor))} tone={d.netPayableMinor > 0 ? 'danger' : 'brand'} sub="GST on expenses is not taken off" />
          </div>
          {d.supplyBillsMinor !== 0 && <p className="mb-4 rounded-control border border-line bg-sunken px-4 py-2.5 text-[13px] text-ink-2">Bills of supply in this period, less returns: <b className="tabular">{money(d.supplyBillsMinor)}</b>. Under the composition scheme you still owe tax on your turnover. Pay it yourself with form CMP-08 by the 18th after each quarter, and file GSTR-4 by 30 June. GoDevsFlow does not work the amount out, and it is not part of the figures above.</p>}
          {d.waitingTaxMinor !== 0 && <p className="mb-4 rounded-control border border-line bg-sunken px-4 py-2.5 text-[13px] text-ink-2">Waiting now, not taken off: <b className="tabular">{money(d.waitingTaxMinor)}</b> GST on purchases. It counts once you claim it. {can('accounting.gst.view') && <Link className="font-medium text-brand hover:underline" to="/app/gst-credit">Look at it</Link>}</p>}
          <p className="mb-4 rounded-control border border-line bg-sunken px-4 py-2.5 text-[13px] text-ink-2">This is an estimate from the bills you entered and the GST you claimed. Purchases from before GST could be claimed here count by their date and were never compared with GSTR-2B. Compare the figures with the GST portal before you file a return.</p>
          {d.expenseTaxMinor !== 0 && <p className="mb-4 rounded-control border border-line bg-sunken px-4 py-2.5 text-[13px] text-ink-2">GST entered on expenses in this period: <b className="tabular">{money(d.expenseTaxMinor)}</b>. It is not claimed as credit above. Ask your accountant which expenses qualify.</p>}
          <div className="space-y-4">
            <Panel flush title="Outward supplies (GSTR-1 view)"><GstTable rows={d.outward} negKind="credit_note" showB2b /></Panel>
            <Panel flush title="Inward supplies (GST on the bills of this period, claimed or not)"><GstTable rows={d.inward} negKind="return" /></Panel>
            <Panel flush title="HSN-wise summary of outward supplies">
              {!d.hsn.length ? <EmptyState title="No sales in this period" /> : (
                <Table>
                  <thead><tr><Th>HSN / SAC</Th><Th align="right">Rate</Th><Th align="right">Quantity</Th><Th align="right">Taxable value</Th><Th align="right">Total tax</Th></tr></thead>
                  <tbody>
                    {d.hsn.map((h, i) => (
                      <Tr key={i}><Td className="font-mono whitespace-nowrap">{h.id.hsn || <span className="font-sans text-warning">Missing HSN</span>}</Td><Td align="right">{pct(h.id.rate)}</Td><Td align="right">{qty(h.qtyMilli)}</Td><Td align="right"><Amt v={h.taxable} /></Td><Td align="right"><Amt v={h.tax} /></Td></Tr>
                    ))}
                  </tbody>
                </Table>
              )}
            </Panel>
          </div>
        </>
      );
    }}</Loading>
  );
}
