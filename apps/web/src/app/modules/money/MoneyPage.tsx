import { useQuery } from '@tanstack/react-query';
import { ArrowDownLeft, ArrowUpRight, Banknote, Wallet } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { tenantApi } from '../../../lib/api';
import { money } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import { ErrorState, PageHeader, Panel, Skeleton, StatTile } from '../../../ui';
import { PeriodPicker, periodRange, type PeriodKey } from './shared';

interface Line { kind: string; label: string; amountMinor: number }
interface Dues { totalMinor: number; count: number; top: { id: string; name: string; amountMinor: number }[] }
export interface MoneySummary {
  from: string; to: string; wholeBusiness: boolean; moneyInMinor: number; moneyOutMinor: number; moneyIn: Line[]; moneyOut: Line[];
  cashMinor: number | null; bankMinor: number | null; expensesMinor: number; owedToYou: Dues; youOwe: Dues;
  gst: { outputTaxMinor: number; inputTaxMinor: number; waitingTaxMinor?: number; netPayableMinor: number; expenseTaxMinor: number };
}

const Row = ({ label, value, strong }: { label: React.ReactNode; value: number; strong?: boolean }) => (
  <div className={`flex items-baseline justify-between gap-4 border-b border-line py-2 text-[13.5px] last:border-b-0 ${strong ? 'font-semibold' : ''}`}>
    <span className="min-w-0 truncate">{label}</span><span className="tabular shrink-0">{money(value)}</span>
  </div>
);

/** What came in, what went out and what is owed, in plain words. The full books stay behind the accounting module. */
export function MoneyPage() {
  const can = useCan();
  const [period, setPeriod] = useState<{ key: PeriodKey; from: string; to: string }>({ key: 'this_month', ...periodRange('this_month') });
  const branches = useTenant((s) => s.session?.branches ?? []);
  const q = useQuery({
    queryKey: ['money-summary', period.from, period.to],
    queryFn: () => tenantApi.get<MoneySummary>('/money/summary', { from: period.from, to: period.to }),
    placeholderData: (p) => p,
  });
  const d = q.data;
  return (
    <>
      <PageHeader title="Money" description={d && !d.wholeBusiness ? `For ${branches.map((b) => b.name).join(', ')}.` : 'What came in, what went out, and what is owed.'} actions={<PeriodPicker value={period} onChange={setPeriod} />} />
      {q.isError ? <Panel><ErrorState error={q.error} onRetry={() => q.refetch()} /></Panel> : !d ? <Skeleton className="h-72 w-full rounded-panel" /> : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatTile tone="accent" label="Money in" value={money(d.moneyInMinor)} icon={<ArrowDownLeft className="size-4" />} sub="In this period" />
            <StatTile tone="danger" label="Money out" value={money(d.moneyOutMinor)} icon={<ArrowUpRight className="size-4" />} sub="In this period" />
            {d.cashMinor !== null && <StatTile tone="brand" label="Cash" value={money(d.cashMinor)} icon={<Wallet className="size-4" />} sub="At the end of the period" />}
            {d.bankMinor !== null && <StatTile tone="accent" label="Bank, UPI and card" value={money(d.bankMinor)} icon={<Banknote className="size-4" />} sub="At the end of the period" />}
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Flow title="Where it came from" lines={d.moneyIn} empty="Nothing received in this period." />
            <Flow title="Where it went" lines={d.moneyOut} empty="Nothing paid in this period." />
            <DuesPanel title="Customers owe you" dues={d.owedToYou} to={can('crm.customer.view') ? '/app/customers' : undefined} empty="No customer owes you money." />
            <DuesPanel title="You owe suppliers" dues={d.youOwe} to={can('purchasing.supplier.view') ? '/app/suppliers' : undefined} empty="You owe nothing to suppliers." />
            <Panel title="GST in this period" className="lg:col-span-2">
              <Row label="GST on your sales" value={d.gst.outputTaxMinor} />
              <Row label="Less GST claimed on your purchases" value={d.gst.inputTaxMinor} />
              <Row strong label={d.gst.netPayableMinor < 0 ? 'Estimated GST left over' : 'Estimated GST to pay'} value={Math.abs(d.gst.netPayableMinor)} />
              {!!d.gst.waitingTaxMinor && <p className="mt-3 text-[13px] text-ink-2">Waiting, not taken off yet: <b className="tabular">{money(d.gst.waitingTaxMinor)}</b> GST on purchases. It counts once it is claimed. {can('accounting.gst.view') && <Link className="font-medium text-brand hover:underline" to="/app/gst-credit">Look at it</Link>}</p>}
              {d.gst.expenseTaxMinor !== 0 && <p className="mt-3 text-[13px] text-ink-2">GST on expenses: <b className="tabular">{money(d.gst.expenseTaxMinor)}</b>. It is not taken off above. Ask your accountant which expenses qualify.</p>}
              <p className="mt-2 text-[12.5px] text-ink-3">An estimate to plan with. Compare it with GSTR-2B and GSTR-3B on the GST portal before you file.</p>
            </Panel>
          </div>
        </div>
      )}
    </>
  );
}

function Flow({ title, lines, empty }: { title: string; lines: Line[]; empty: string }) {
  return <Panel title={title}>{lines.length ? lines.map((l) => <Row key={l.kind} label={l.label} value={l.amountMinor} />) : <p className="text-[13.5px] text-ink-3">{empty}</p>}</Panel>;
}

function DuesPanel({ title, dues, to, empty }: { title: string; dues: Dues; to?: string; empty: string }) {
  return (
    <Panel title={title}>
      {!dues.count ? <p className="text-[13.5px] text-ink-3">{empty}</p> : (
        <>
          {dues.top.map((p) => <Row key={p.id} label={to ? <Link className="hover:underline" to={`${to}/${p.id}`}>{p.name}</Link> : p.name} value={p.amountMinor} />)}
          <Row strong label={dues.count > dues.top.length ? `All ${dues.count} together` : 'Total'} value={dues.totalMinor} />
        </>
      )}
    </Panel>
  );
}
