import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { platformApi } from '../../lib/api';
import { date, INDUSTRY_LABEL, money } from '../../lib/format';
import { Badge, ErrorState, PageHeader, Panel, Skeleton, Table, Td, Th, Tr } from '../../ui';
import type { TenantRow } from '../types';

interface Overview {
  tenants: Record<string, number>;
  subscriptions: Record<string, number>;
  subscriptionsByPlan: Record<string, number>;
  trialsEndingSoon: number;
  mrrMinor: number;
}

function Figure({ label, value, note }: { label: string; value: React.ReactNode; note?: string }) {
  return (
    <div className="px-5 py-4">
      <p className="text-[12px] text-ink-3">{label}</p>
      <p className="mt-1 text-[22px] leading-7 font-semibold tabular">{value}</p>
      {note && <p className="mt-0.5 text-[12px] text-ink-3">{note}</p>}
    </div>
  );
}

export function OverviewPage() {
  const ov = useQuery({ queryKey: ['p', 'overview'], queryFn: () => platformApi.get<Overview>('/overview') });
  const recent = useQuery({ queryKey: ['p', 'tenants', { recent: true }], queryFn: () => platformApi.get<{ items: TenantRow[] }>('/tenants', { pageSize: 8 }) });

  const d = ov.data;
  const totalTenants = d ? Object.values(d.tenants).reduce((a, b) => a + b, 0) : 0;
  const planEntries = d ? Object.entries(d.subscriptionsByPlan).sort((a, b) => b[1] - a[1]) : [];
  const maxPlan = Math.max(1, ...planEntries.map(([, n]) => n));

  return (
    <div>
      <PageHeader title="Overview" description="Live figures from tenant and subscription records." />
      {ov.isError ? (
        <Panel><ErrorState error={ov.error} onRetry={() => ov.refetch()} /></Panel>
      ) : (
        <div className="grid grid-cols-2 divide-x divide-line rounded-panel border border-line bg-panel md:grid-cols-5 [&>*]:border-line [&>*:nth-child(n+3)]:border-t md:[&>*:nth-child(n+3)]:border-t-0">
          {!d ? (
            Array.from({ length: 5 }).map((_, i) => <div key={i} className="px-5 py-4"><Skeleton className="h-3 w-20" /><Skeleton className="mt-3 h-6 w-16" /></div>)
          ) : (
            <>
              <Figure label="Monthly recurring revenue" value={money(d.mrrMinor)} note="Active paid subscriptions" />
              <Figure label="Tenants" value={totalTenants} note={`${d.tenants.suspended ?? 0} suspended`} />
              <Figure label="On trial" value={d.subscriptions.trialing ?? 0} />
              <Figure label="Paying" value={d.subscriptions.active ?? 0} note={d.subscriptions.past_due ? `${d.subscriptions.past_due} past due` : undefined} />
              <Figure label="Trials ending in 7 days" value={d.trialsEndingSoon} />
            </>
          )}
        </div>
      )}

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Panel flush title="Newest tenants" actions={<Link to="/platform-admin/tenants" className="text-[12px] font-medium text-brand hover:underline">All tenants</Link>}>
          {recent.isLoading ? (
            <div className="space-y-3 p-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-4 w-full" />)}</div>
          ) : recent.isError ? (
            <ErrorState error={recent.error} />
          ) : (
            <Table>
              <thead><tr><Th>Organisation</Th><Th>Industry</Th><Th>Plan</Th><Th>Registered</Th></tr></thead>
              <tbody>
                {recent.data!.items.map((t) => (
                  <Tr key={t.id}>
                    <Td><Link to={`/platform-admin/tenants/${t.id}`} className="font-medium hover:text-brand hover:underline">{t.name}</Link></Td>
                    <Td className="text-ink-2">{INDUSTRY_LABEL[t.industry] ?? t.industry}</Td>
                    <Td>
                      {t.status === 'suspended' ? <Badge tone="danger">Suspended</Badge> : <span className="capitalize">{t.subscription?.planCode ?? '—'}{t.subscription?.status === 'trialing' && <span className="text-ink-3"> · trial</span>}</span>}
                    </Td>
                    <Td className="text-ink-2 tabular">{date(t.createdAt)}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          )}
        </Panel>
        <Panel title="Subscriptions by plan">
          {!d ? (
            <Skeleton className="h-20 w-full" />
          ) : planEntries.length === 0 ? (
            <p className="text-[13px] text-ink-3">No subscriptions yet.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {planEntries.map(([plan, n]) => (
                <li key={plan}>
                  <div className="flex justify-between text-[13px]"><span>{plan}</span><span className="tabular text-ink-2">{n}</span></div>
                  <div className="mt-1 h-1.5 rounded-full bg-sunken"><div className="h-full rounded-full bg-brand" style={{ width: `${(n / maxPlan) * 100}%` }} /></div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
