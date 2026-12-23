import { useQuery } from '@tanstack/react-query';
import { BarChart3 } from 'lucide-react';
import { useState } from 'react';
import { tenantApi } from '../../../lib/api';
import { money } from '../../../lib/format';
import { useTenant } from '../../../lib/session';
import { BarChart, EmptyState, ErrorState, Input, PageHeader, Panel, Skeleton, StatTile, Table, Td, Th, Tr } from '../../../ui';
import { isoDay } from './shared';

interface Report {
  from: string; to: string;
  doctors: { doctorId: string; name: string; specialty?: string; visits: number; appointments: number; walkIns: number; completed: number; noShow: number; cancelled: number; invoices: number; taxableMinor: number; revenueMinor: number }[];
  services: { productId: string; name: string; count: number; taxableMinor: number; revenueMinor: number }[];
}

export function ClinicReportsPage() {
  const branchId = useTenant((s) => s.branchId);
  const now = new Date();
  const [from, setFrom] = useState(isoDay(new Date(now.getFullYear(), now.getMonth(), 1)));
  const [to, setTo] = useState(isoDay(now));
  const r = useQuery({ queryKey: ['clinic-report', branchId, from, to], queryFn: () => tenantApi.get<Report>('/clinic/reports', { branchId: branchId ?? undefined, from, to }) });
  const d = r.data;
  const total = (k: 'visits' | 'completed' | 'noShow' | 'revenueMinor') => d?.doctors.reduce((a, x) => a + x[k], 0) ?? 0;
  return (
    <>
      <PageHeader title="Clinic reports" description="Appointments and revenue per doctor and per service, from visits and the invoices issued for them (voided invoices excluded)." />
      <div className="mb-3 flex flex-wrap items-center gap-2 text-[13px]">
        From <Input aria-label="From" type="date" className="h-8 w-40" value={from} onChange={(e) => setFrom(e.target.value)} /> to <Input aria-label="To" type="date" className="h-8 w-40" value={to} onChange={(e) => setTo(e.target.value)} />
      </div>
      {r.isLoading ? <Skeleton className="h-96 rounded-panel" /> : r.isError ? <Panel><ErrorState error={r.error} onRetry={() => r.refetch()} /></Panel> : !d!.doctors.length ? <Panel><EmptyState icon={<BarChart3 className="size-6" />} title="No doctors yet" /></Panel> : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <StatTile label="Visits" value={total('visits').toLocaleString('en-IN')} sub={`${total('completed')} consulted`} />
            <StatTile label="No-shows" tone="danger" value={total('noShow').toLocaleString('en-IN')} sub={total('visits') ? `${Math.round((total('noShow') * 100) / total('visits'))}% of visits` : undefined} />
            <StatTile label="Billed" tone="accent" value={money(total('revenueMinor'))} sub="incl. GST" />
            <StatTile label="Avg. bill" tone="brand" value={money(d!.doctors.reduce((a, x) => a + x.invoices, 0) ? Math.round(total('revenueMinor') / d!.doctors.reduce((a, x) => a + x.invoices, 0)) : 0)} />
          </div>
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[1.4fr_1fr]">
            <Panel title="Per doctor" flush>
              <Table>
                <thead><tr><Th>Doctor</Th><Th align="right">Appts</Th><Th align="right">Walk-ins</Th><Th align="right">Seen</Th><Th align="right">No-show</Th><Th align="right">Bills</Th><Th align="right">Revenue</Th></tr></thead>
                <tbody>{d!.doctors.map((x) => (
                  <Tr key={x.doctorId}><Td><p className="font-medium">{x.name}</p><p className="text-2xs text-ink-3">{x.specialty}</p></Td><Td align="right">{x.appointments}</Td><Td align="right">{x.walkIns}</Td><Td align="right">{x.completed}</Td><Td align="right" className={x.noShow ? 'text-danger' : ''}>{x.noShow}</Td><Td align="right">{x.invoices}</Td><Td align="right" className="font-semibold tabular">{money(x.revenueMinor)}</Td></Tr>
                ))}</tbody>
              </Table>
            </Panel>
            <Panel title="Revenue by doctor">
              <BarChart label="Revenue by doctor" data={d!.doctors.map((x) => ({ key: x.doctorId, label: x.name.replace(/^Dr\.?\s*/, '').split(' ').slice(-1)[0] ?? x.name, value: x.revenueMinor, sub: x.name }))} />
            </Panel>
          </div>
          <Panel title="Per service" flush>
            {!d!.services.length ? <EmptyState title="Nothing billed in this period" /> : (
              <Table>
                <thead><tr><Th>Service</Th><Th align="right">Count</Th><Th align="right">Taxable value</Th><Th align="right">Billed (incl. GST)</Th></tr></thead>
                <tbody>{d!.services.map((s) => <Tr key={s.productId}><Td className="font-medium">{s.name}</Td><Td align="right">{s.count.toLocaleString('en-IN')}</Td><Td align="right" className="tabular">{money(s.taxableMinor)}</Td><Td align="right" className="font-semibold tabular">{money(s.revenueMinor)}</Td></Tr>)}</tbody>
              </Table>
            )}
          </Panel>
        </div>
      )}
    </>
  );
}
