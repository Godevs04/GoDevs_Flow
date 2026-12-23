import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LifeBuoy, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { ApiError, tenantApi } from '../../lib/api';
import { dateTime } from '../../lib/format';
import { useCan } from '../../lib/session';
import { Badge, Button, Dialog, EmptyState, ErrorState, Field, Input, PageHeader, Panel, Select, Skeleton, Table, Td, Th, toast, Tr } from '../../ui';

interface Grant {
  id: string;
  reason: string;
  hours: number;
  grantedBy?: { name?: string };
  startsAt: string;
  expiresAt: string;
  revokedAt?: string;
  revokedBy?: { name?: string };
  accessCount: number;
  lastAccessAt?: string;
}

const HOURS = [1, 2, 4, 8, 12, 24, 48, 72];

function grantState(g: Grant): { label: string; tone: 'info' | 'neutral' | 'danger' } {
  if (g.revokedAt) return { label: 'Revoked', tone: 'danger' };
  if (new Date(g.expiresAt).getTime() <= Date.now()) return { label: 'Expired', tone: 'neutral' };
  return { label: 'Active', tone: 'info' };
}

/** The owner lets TeamGoDevs support read (never change) this organisation’s data for a few hours. */
export function SupportAccessPage() {
  const can = useCan();
  const qc = useQueryClient();
  const data = useQuery({ queryKey: ['support-access'], queryFn: () => tenantApi.get<{ active: Grant | null; items: Grant[]; maxHours: number; isOwner: boolean }>('/support-access') });
  const [hours, setHours] = useState(4);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const grant = useMutation({
    mutationFn: () => tenantApi.post('/support-access', { hours, reason: reason.trim() }),
    onSuccess: async () => (setReason(''), await qc.invalidateQueries({ queryKey: ['support-access'] }), toast.success(`TeamGoDevs support can read your data for ${hours} hour${hours === 1 ? '' : 's'}`)),
    onError: (e) => (e instanceof ApiError && e.details?.fields?.reason ? setError(e.details.fields.reason) : toast.error(e)),
  });
  const revoke = useMutation({
    mutationFn: (id: string) => tenantApi.post(`/support-access/${id}/revoke`),
    onSuccess: async () => (setConfirmRevoke(false), await qc.invalidateQueries({ queryKey: ['support-access'] }), toast.success('Support access revoked')),
    onError: (e) => toast.error(e),
  });

  if (data.isLoading) return <div className="space-y-3"><Skeleton className="h-7 w-56" /><Skeleton className="h-32 w-full" /></div>;
  if (data.isError) return <Panel><ErrorState error={data.error} onRetry={() => data.refetch()} /></Panel>;
  const d = data.data!;
  const manage = can('core.support.manage');

  return (
    <div>
      <PageHeader title="Support access" description="TeamGoDevs cannot see your business records unless you allow it. Access is read-only, time-limited and every look is recorded in your audit log." />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex flex-col gap-4">
          {d.active ? (
            <Panel title="Access is open" actions={<Badge tone="info">Until {dateTime(d.active.expiresAt)}</Badge>}>
              <p className="text-[13px]">{d.active.reason}</p>
              <p className="mt-1 text-[12px] text-ink-3">Granted by {d.active.grantedBy?.name ?? 'the owner'} on {dateTime(d.active.startsAt)} · {d.active.accessCount} screen{d.active.accessCount === 1 ? '' : 's'} viewed so far · <Link className="text-brand hover:underline" to="/app/audit">see each one in the audit log</Link></p>
              {manage && <Button className="mt-3" variant="danger" onClick={() => setConfirmRevoke(true)}>Revoke now</Button>}
            </Panel>
          ) : (
            <Panel>
              <EmptyState icon={<ShieldCheck className="size-5" />} title="TeamGoDevs has no access to your data" body="If support asks to look at something, grant access below for only as long as they need." />
            </Panel>
          )}
          <Panel flush title="History">
            {d.items.length === 0 ? <p className="px-4 py-5 text-[13px] text-ink-3">No access has ever been granted.</p> : (
              <Table>
                <thead><tr><Th>Granted</Th><Th>Reason</Th><Th>By</Th><Th>Ends</Th><Th align="right">Views</Th><Th>Status</Th></tr></thead>
                <tbody>
                  {d.items.map((g) => {
                    const s = grantState(g);
                    return (
                      <Tr key={g.id}>
                        <Td className="tabular text-ink-2">{dateTime(g.startsAt)}</Td>
                        <Td className="max-w-[320px] truncate" title={g.reason}>{g.reason}</Td>
                        <Td className="text-ink-2">{g.grantedBy?.name ?? '—'}</Td>
                        <Td className="tabular text-ink-2">{dateTime(g.revokedAt ?? g.expiresAt)}</Td>
                        <Td align="right">{g.accessCount}</Td>
                        <Td><Badge tone={s.tone}>{s.label}</Badge></Td>
                      </Tr>
                    );
                  })}
                </tbody>
              </Table>
            )}
          </Panel>
        </div>
        <Panel title="Grant access">
          {!manage ? <p className="text-[13px] text-ink-3">Your role cannot grant support access.</p> : !d.isOwner ? (
            <p className="text-[13px] text-ink-3">Only the organisation owner can grant TeamGoDevs access to your data. You can revoke an active grant.</p>
          ) : d.active ? (
            <p className="text-[13px] text-ink-3">Access is already open. Revoke it first if you want to change the duration.</p>
          ) : (
            <form className="flex flex-col gap-3" onSubmit={(e) => (e.preventDefault(), grant.mutate())}>
              <Field label="For how long">{(p) => <Select {...p} value={hours} onChange={(e) => setHours(Number(e.target.value))}>{HOURS.filter((h) => h <= d.maxHours).map((h) => <option key={h} value={h}>{h} hour{h === 1 ? '' : 's'}</option>)}</Select>}</Field>
              <Field label="Reason" hint="What should support look at? Shown to them and kept in your audit log." error={error}>{(p) => <Input {...p} value={reason} onChange={(e) => (setReason(e.target.value), setError(undefined))} maxLength={300} placeholder="e.g. GST report totals do not match" />}</Field>
              <ul className="list-disc pl-5 text-[12px] text-ink-3">
                <li>Support can only view records — never create, change or delete.</li>
                <li>Access ends automatically; you can revoke it earlier.</li>
              </ul>
              <Button type="submit" variant="primary" icon={<LifeBuoy className="size-4" />} disabled={reason.trim().length < 5} loading={grant.isPending}>Grant read-only access</Button>
            </form>
          )}
        </Panel>
      </div>
      <Dialog open={confirmRevoke} onClose={() => setConfirmRevoke(false)} title="Revoke support access?"
        footer={<><Button onClick={() => setConfirmRevoke(false)}>Keep access</Button><Button variant="danger" loading={revoke.isPending} onClick={() => d.active && revoke.mutate(d.active.id)}>Revoke</Button></>}>
        TeamGoDevs support loses access immediately.
      </Dialog>
    </div>
  );
}
