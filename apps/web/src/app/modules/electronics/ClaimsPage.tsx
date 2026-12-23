import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PackageX, Plus } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { ApiError, postOnce, tenantApi } from '../../../lib/api';
import { date, dateTime, money } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import { Badge, Button, Drawer, EmptyState, ErrorState, Field, Input, Meta, MoneyInput, PageHeader, Pager, Panel, PartyPicker, ProductPicker, SearchInput, Select, Skeleton, Table, TableSkeleton, Tabs, Td, Th, Tr, toast, useDebounced, type PartyLite, type ProductLite, type Tone } from '../../../ui';

type Status = 'open' | 'sent' | 'approved' | 'rejected' | 'closed';
interface Claim {
  id: string; number: string; status: Status; supplierId: string; supplierName: string; productName: string; serialNo?: string | null; jobNumber?: string | null; problem: string; reference?: string | null; expectedAt?: string | null; createdAt: string; createdByName?: string | null;
  result?: string | null; replacementSerialNo?: string | null; creditMinor?: number | null; next: Status[]; history: { at: string; byName?: string; status: Status; note?: string }[];
}
const LABEL: Record<Status, string> = { open: 'Open', sent: 'Sent to supplier', approved: 'Approved', rejected: 'Rejected', closed: 'Closed' };
const TONE: Record<Status, Tone> = { open: 'warning', sent: 'info', approved: 'positive', rejected: 'danger', closed: 'neutral' };
const RESULT: Record<string, string> = { repaired: 'Repaired', replaced: 'Replaced', credit: 'Credit given', refused: 'Refused' };
const late = (c: Claim) => c.status !== 'closed' && !!c.expectedAt && +new Date(c.expectedAt) < Date.now();

export function ClaimsPage() {
  const can = useCan();
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState('open,sent,approved,rejected');
  const [q, setQ] = useState('');
  const [pageNo, setPageNo] = useState(1);
  const branchId = useTenant((s) => s.branchId) ?? undefined;
  const dq = useDebounced(q);
  const list = useQuery({ queryKey: ['claims', dq, tab, pageNo, branchId], queryFn: () => tenantApi.get<{ items: Claim[]; total: number; limit: number }>('/claims', { q: dq, status: tab || undefined, page: pageNo, branchId }), placeholderData: (p) => p });
  const openId = params.get('id');
  const creating = params.get('new') === '1' && can('electronics.claim.create');
  const close = () => setParams({}, { replace: true });
  return (
    <>
      <PageHeader title="Supplier claims" description="Faulty units you send back under the maker's or supplier's warranty, and what came of each."
        actions={can('electronics.claim.create') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setParams({ new: '1' })}>New claim</Button>} />
      <Panel flush>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <SearchInput value={q} onChange={(v) => (setQ(v), setPageNo(1))} placeholder="Claim, serial, product or supplier" />
          <Tabs value={tab} onChange={(v) => (setTab(v), setPageNo(1))} items={[{ value: 'open,sent,approved,rejected', label: 'In progress' }, { value: 'closed', label: 'Closed' }, { value: '', label: 'All' }]} />
        </div>
        {list.isLoading ? <TableSkeleton cols={6} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data!.items.length ? (
          <EmptyState icon={<PackageX className="size-6" />} title={q ? `Nothing matches “${q}”` : 'No claims here'} body="Start a claim when a unit is faulty and the supplier or maker should repair or replace it." />
        ) : (
          <Table>
            <thead><tr><Th>Claim</Th><Th>Product</Th><Th>Supplier</Th><Th>Fault</Th><Th>Expected</Th><Th>Status</Th></tr></thead>
            <tbody>
              {list.data!.items.map((c) => (
                <Tr key={c.id} onClick={() => setParams({ id: c.id })}>
                  <Td><span className="font-mono">{c.number}</span><span className="block text-2xs text-ink-3">{date(c.createdAt)}</span></Td>
                  <Td><span className="font-medium">{c.productName}</span>{c.serialNo && <span className="block font-mono text-2xs text-ink-3">{c.serialNo}</span>}</Td>
                  <Td>{c.supplierName}</Td><Td className="max-w-[260px] truncate">{c.problem}</Td>
                  <Td className={late(c) ? 'font-semibold text-danger' : undefined}>{c.expectedAt ? date(c.expectedAt) : '—'}</Td>
                  <Td><Badge tone={TONE[c.status]}>{LABEL[c.status]}</Badge>{c.result && <span className="ml-2 text-[12.5px] text-ink-3">{RESULT[c.result]}</span>}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
        {list.data && <Pager page={pageNo} total={list.data.total} limit={list.data.limit} onPage={setPageNo} />}
      </Panel>
      {creating && <NewClaim serial={params.get('serial') ?? ''} job={params.get('job') ?? undefined} onClose={close} onCreated={(id) => setParams({ id }, { replace: true })} />}
      {openId && <ClaimDrawer id={openId} onClose={close} />}
    </>
  );
}

function NewClaim({ serial, job, onClose, onCreated }: { serial: string; job?: string; onClose: () => void; onCreated: (id: string) => void }) {
  const qc = useQueryClient();
  const branchId = useTenant((s) => s.branchId);
  const [supplier, setSupplier] = useState<PartyLite | null>(null);
  const [product, setProduct] = useState<ProductLite | null>(null);
  const [f, setF] = useState({ serialNo: serial, problem: '', reference: '', expectedAt: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: () => postOnce<Claim>('/claims', { branchId, supplierId: supplier?.id, productId: product?.id, serialNo: f.serialNo || undefined, jobId: job, problem: f.problem, reference: f.reference || undefined, expectedAt: f.expectedAt || undefined }),
    onSuccess: (c) => { toast.success(`Claim ${c.number} started`); void qc.invalidateQueries({ queryKey: ['claims'] }); void qc.invalidateQueries({ queryKey: ['insights'] }); onCreated(c.id); },
    onError: (e) => { if (e instanceof ApiError && e.details?.fields) setErrors(e.details.fields); else toast.error(e); },
  });
  return (
    <Drawer open onClose={onClose} title="New claim" subtitle="A record of the claim. It changes no stock and no money." footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} disabled={!branchId || !supplier || f.problem.trim().length < 3} onClick={() => save.mutate()}>Start claim</Button></>}>
      <div className="space-y-3">
        <Field label="Serial / IMEI" optional hint="Finds the product by itself" error={errors.serialNo}>{(p) => <Input {...p} data-autofocus className="font-mono uppercase" value={f.serialNo} onChange={(e) => setF({ ...f, serialNo: e.target.value })} />}</Field>
        {!f.serialNo && <Field label="Product" error={errors.productId}>{(p) => <ProductPicker id={p.id} invalid={p.invalid} value={product} onChange={setProduct} />}</Field>}
        <Field label="Supplier or service centre" error={errors.supplierId}>{(p) => <PartyPicker id={p.id} invalid={p.invalid} kind="suppliers" value={supplier} onChange={setSupplier} />}</Field>
        <Field label="What is wrong" error={errors.problem}>{(p) => <Input {...p} value={f.problem} onChange={(e) => setF({ ...f, problem: e.target.value })} placeholder="Does not charge, screen flickers…" />}</Field>
        <Field label="Their reference" optional>{(p) => <Input {...p} value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} />}</Field>
        <Field label="Expected back" optional>{(p) => <Input {...p} type="date" value={f.expectedAt} onChange={(e) => setF({ ...f, expectedAt: e.target.value })} />}</Field>
      </div>
    </Drawer>
  );
}

function ClaimDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const can = useCan();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['claims', 'one', id], queryFn: () => tenantApi.get<Claim>(`/claims/${id}`) });
  const [to, setTo] = useState<Status | null>(null);
  const [f, setF] = useState({ note: '', reference: '', expectedAt: '', result: '', replacementSerialNo: '', creditMinor: null as number | null });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const move = useMutation({
    mutationFn: () => tenantApi.post<Claim>(`/claims/${id}/status`, { status: to, note: f.note || undefined, reference: f.reference || undefined, expectedAt: f.expectedAt || undefined, ...(to === 'closed' ? { result: f.result || undefined, replacementSerialNo: f.replacementSerialNo || undefined, creditMinor: f.creditMinor ?? undefined } : {}) }),
    onSuccess: (c) => { toast.success(`Claim ${c.number}: ${LABEL[c.status].toLowerCase()}`); setTo(null); setErrors({}); setF({ ...f, note: '' }); void qc.invalidateQueries({ queryKey: ['claims'] }); void qc.invalidateQueries({ queryKey: ['insights'] }); },
    onError: (e) => { if (e instanceof ApiError && e.details?.fields) setErrors(e.details.fields); else toast.error(e); },
  });
  const c = q.data;
  const actions = c && can('electronics.claim.edit') ? c.next : [];
  return (
    <Drawer open onClose={onClose} width={560} title={c ? `Claim ${c.number}` : 'Claim'} subtitle={c?.supplierName}
      footer={to ? <><Button onClick={() => (setTo(null), setErrors({}))}>Back</Button><Button variant="primary" loading={move.isPending} onClick={() => move.mutate()}>Save as {LABEL[to].toLowerCase()}</Button></> : actions.length ? <>{actions.map((s) => <Button key={s} variant={s === 'closed' ? 'secondary' : 'primary'} onClick={() => setTo(s)}>{s === 'closed' ? 'Close claim' : LABEL[s]}</Button>)}</> : undefined}>
      {q.isLoading ? <Skeleton className="h-60" /> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : c && (
        <div className="space-y-5">
          <Badge tone={TONE[c.status]}>{LABEL[c.status]}</Badge>
          {to && (
            <div className="space-y-3 rounded-panel border border-line bg-sunken/50 p-4">
              {to === 'closed' && <Field label="How it ended" error={errors.result}>{(p) => <Select {...p} value={f.result} onChange={(e) => setF({ ...f, result: e.target.value })}><option value="">Choose</option>{Object.entries(RESULT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>}</Field>}
              {to === 'closed' && f.result === 'replaced' && <Field label="Serial of the new unit" optional hint="Receive it into stock separately">{(p) => <Input {...p} className="font-mono uppercase" value={f.replacementSerialNo} onChange={(e) => setF({ ...f, replacementSerialNo: e.target.value })} />}</Field>}
              {to === 'closed' && f.result === 'credit' && <Field label="Credit given" error={errors.creditMinor} hint="For the accounts, post a return to the supplier as well">{(p) => <MoneyInput {...p} value={f.creditMinor} onChange={(v) => setF({ ...f, creditMinor: v })} />}</Field>}
              {to === 'sent' && <><Field label="Their reference" optional>{(p) => <Input {...p} value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} />}</Field><Field label="Expected back" optional>{(p) => <Input {...p} type="date" value={f.expectedAt} onChange={(e) => setF({ ...f, expectedAt: e.target.value })} />}</Field></>}
              <Field label="Note" optional>{(p) => <Input {...p} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />}</Field>
            </div>
          )}
          <Meta items={[
            ['Product', c.productName], ['Serial / IMEI', c.serialNo ?? '—'], ['Fault', c.problem], ['Their reference', c.reference ?? '—'], ['Expected back', c.expectedAt ? date(c.expectedAt) : '—'], ['Job card', c.jobNumber ?? '—'],
            ...(c.result ? [['Result', RESULT[c.result]] as [string, React.ReactNode]] : []), ...(c.replacementSerialNo ? [['New unit', c.replacementSerialNo] as [string, React.ReactNode]] : []), ...(c.creditMinor ? [['Credit', money(c.creditMinor)] as [string, React.ReactNode]] : []),
          ]} />
          <ol className="space-y-2 border-l border-line pl-4 text-[13px]">
            {c.history.map((h, i) => <li key={i}><span className="font-medium">{LABEL[h.status]}</span> <span className="text-ink-3">· {dateTime(h.at)}{h.byName ? ` · ${h.byName}` : ''}</span>{h.note && <span className="block text-ink-2">{h.note}</span>}</li>)}
          </ol>
        </div>
      )}
    </Drawer>
  );
}
