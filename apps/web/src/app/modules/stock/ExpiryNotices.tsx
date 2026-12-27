import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { tenantApi } from '../../../lib/api';
import { countOf, date, dateTime } from '../../../lib/format';
import { useCan } from '../../../lib/session';
import { Button, Checkbox, Dialog, ErrorState, Pager, Select, Skeleton, Tabs, qty, toast } from '../../../ui';

interface Choice { branchId: string | null; inApp: boolean; email: boolean }
interface Person extends Choice { userId: string; name: string; emailConfirmed: boolean }
interface State { enabled: boolean; days: number[]; onExpiry: boolean; emailConfirmed: boolean; mine: Choice[]; people?: Person[] }
interface Notice { id: string; stepDays: number; expiryDate: string; qtyMilli: number; recipients: number; createdAt: string; batch: { batchNo: string; product: { name: string; unit?: string } }; warehouse: { name: string } }

/** Who is told about batches that expire, and what was told so far. The days themselves are a setting of the business. */
export function ExpiryNoticesDialog({ onClose }: { onClose: () => void }) {
  const manage = useCan()('core.organization.configure');
  const [tab, setTab] = useState<'mine' | 'people' | 'sent'>('mine');
  const q = useQuery({ queryKey: ['expiry-notices', 'settings'], queryFn: () => tenantApi.get<State>('/stock/expiry-notices/settings') });
  const s = q.data;
  return (
    <Dialog open wide onClose={onClose} title="Expiry notices" footer={<Button onClick={onClose}>Close</Button>}>
      {q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !s ? <Skeleton className="h-40" /> : <>
        <p className="mb-3 text-[13px] text-ink-2">{!s.enabled ? 'Notices are switched off for this business. ' : `Each batch is told once ${[s.days.length ? `${s.days.join(', ')} days before its last day` : '', s.onExpiry ? 'when that day is over' : ''].filter(Boolean).join(' and ')}. `}
          {manage && <Link to="/app/settings" className="text-brand hover:underline">{s.enabled ? 'Change the days' : 'Switch them on in the settings'}</Link>}</p>
        <Tabs value={tab} onChange={setTab} items={[{ value: 'mine', label: 'For me' }, ...(s.people ? [{ value: 'people' as const, label: 'Everybody' }] : []), { value: 'sent', label: 'Sent so far' }]} />
        <div className="mt-4">{tab === 'mine' ? <Choices key="mine" path="mine" rows={s.mine} emailConfirmed={s.emailConfirmed} /> : tab === 'people' ? <Choices key="people" path="people" rows={s.people!} people /> : <Sent />}</div>
      </>}
    </Dialog>
  );
}

type Row = Choice & { key: number; userId?: string };
function Choices({ path, rows, people, emailConfirmed = true }: { path: 'mine' | 'people'; rows: (Choice & { userId?: string })[]; people?: boolean; emailConfirmed?: boolean }) {
  const qc = useQueryClient();
  const [d, setD] = useState<Row[]>([]);
  useEffect(() => setD(rows.map((r) => ({ ...r, key: Math.random() }))), [rows]);
  const branches = useQuery({ queryKey: ['branches'], queryFn: () => tenantApi.get<{ items: { id: string; name: string }[] }>('/branches') });
  const users = useQuery({ queryKey: ['users', 'names'], queryFn: () => tenantApi.get<{ items: { id: string; name: string; status: string }[] }>('/users', { pageSize: 100 }), enabled: Boolean(people) });
  const save = useMutation({
    mutationFn: () => tenantApi.put<State>(`/stock/expiry-notices/${path}`, { items: d.map(({ branchId, inApp, email, userId }) => ({ branchId, inApp, email, ...(people ? { userId } : {}) })) }),
    onSuccess: (r) => { toast.success('Saved'); qc.setQueryData(['expiry-notices', 'settings'], r); }, onError: toast.error,
  });
  const upd = (key: number, p: Partial<Row>) => setD((x) => x.map((r) => (r.key === key ? { ...r, ...p } : r)));
  const wrong = d.some((r) => (!r.inApp && !r.email) || (people && !r.userId));
  return (
    <div>
      {!d.length && <p className="text-[13px] text-ink-3">{people ? 'Nobody is chosen, so the owner is told in the app.' : 'You get no notices.'}</p>}
      <ul className="divide-y divide-line">{d.map((r) => (
        <li key={r.key} className="flex flex-wrap items-center gap-x-2.5 gap-y-2 py-2.5">
          {people && <Select aria-label="Person" className="w-44" value={r.userId ?? ''} onChange={(e) => upd(r.key, { userId: e.target.value })}><option value="">Choose a person…</option>{users.data?.items.filter((u) => u.status === 'active' || u.id === r.userId).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select>}
          <Select aria-label="Branch" className="w-40" value={r.branchId ?? ''} onChange={(e) => upd(r.key, { branchId: e.target.value || null })}><option value="">Every branch</option>{branches.data?.items.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select>
          <Checkbox checked={r.inApp} onChange={(e) => upd(r.key, { inApp: e.target.checked })} label="In the app" />
          <Checkbox checked={r.email} onChange={(e) => upd(r.key, { email: e.target.checked })} label="By email" />
          <Button size="sm" variant="ghost" className="ml-auto" aria-label="Take off" icon={<Trash2 className="size-3.5" />} onClick={() => setD(d.filter((x) => x !== r))} />
        </li>
      ))}</ul>
      {!emailConfirmed && d.some((r) => r.email) && <p className="mt-2 text-[12.5px] text-warning">Your email address is not confirmed yet. Until then you are told in the app only.</p>}
      <div className="mt-3 flex justify-between"><Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => setD([...d, { key: Math.random(), branchId: null, inApp: true, email: false }])}>{people ? 'Add a person' : 'Add'}</Button><Button variant="primary" disabled={wrong} loading={save.isPending} onClick={() => save.mutate()}>Save</Button></div>
    </div>
  );
}

function Sent() {
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: ['expiry-notices', 'sent', page], queryFn: () => tenantApi.get<{ items: Notice[]; total: number; limit: number }>('/stock/expiry-notices', { page }) });
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data) return <Skeleton className="h-32" />;
  if (!q.data.items.length) return <p className="text-[13px] text-ink-3">Nothing was sent yet.</p>;
  return <><ul className="divide-y divide-line text-[13px]">{q.data.items.map((n) => (
    <li key={n.id} className="py-2"><span className="font-medium">{n.batch.product.name}</span>, batch {n.batch.batchNo}, {n.warehouse.name}: {qty(n.qtyMilli, n.batch.product.unit)}, last day {date(n.expiryDate)}
      <span className="block text-ink-3">{dateTime(n.createdAt)}, {n.stepDays ? `${n.stepDays} days before` : 'after the last day'}, {countOf(n.recipients, 'person', 'people')} told</span></li>
  ))}</ul><Pager page={page} total={q.data.total} limit={q.data.limit} onPage={setPage} /></>;
}
