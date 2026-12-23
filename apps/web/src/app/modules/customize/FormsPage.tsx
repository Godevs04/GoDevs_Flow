import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardPen, Download, Send } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { formatCustomValue, visibleFormFields } from '@godevsflow/shared/customization';
import { API_ORIGIN, ApiError, ensureAccessToken } from '../../../lib/api';
import { tenantApi } from '../../../lib/api';
import { dateTime, relative } from '../../../lib/format';
import { useCan, useTenant } from '../../../lib/session';
import { Badge, Button, EmptyState, ErrorState, PageHeader, Pager, Panel, Skeleton, Table, Td, Th, Tr, Tabs, toast } from '../../../ui';
import type { FormDef, FormSummary } from './api';
import { ConfiguredField } from './CustomFields';

export function FormsPage() {
  const can = useCan();
  const q = useQuery({ queryKey: ['forms'], queryFn: () => tenantApi.get<{ items: FormSummary[] }>('/forms') });
  return (
    <div>
      <PageHeader title="Forms" description="Forms your organisation has set up. Fill one in, or review the answers." actions={can('core.customization.view') && <Link to="/app/customization?tab=forms" className="text-[13px] font-medium text-brand hover:underline">Design forms</Link>} />
      {q.isLoading ? <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-28 rounded-panel" />)}</div>
        : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} />
        : !q.data!.items.length ? <Panel><EmptyState icon={<ClipboardPen className="size-5" />} title="No forms yet" body={can('core.customization.configure') ? 'Create one under Customisation → Forms: a site inspection, a customer feedback slip, a delivery checklist.' : 'Your admin has not set up any forms.'} /></Panel>
        : (
          <ul className="divide-y divide-line overflow-hidden rounded-panel border border-line bg-panel shadow-[var(--shadow-glass)]">
            {q.data!.items.map((f) => (
              <li key={f.key}>
                <Link to={`/app/forms/${f.key}`} className="flex items-center gap-4 px-4 py-3 hover:bg-brand-soft/40">
                  <span className="flex size-9 items-center justify-center rounded-control bg-brand-soft text-brand"><ClipboardPen className="size-4" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] font-medium">{f.name}</span>
                    <span className="block truncate text-[12.5px] text-ink-3">{f.description ?? `${f.fieldCount} questions`}</span>
                  </span>
                  <span className="text-right text-[12.5px] text-ink-3"><span className="block font-semibold text-ink tabular">{f.submissions}</span>{f.lastSubmittedAt ? `last ${relative(f.lastSubmittedAt)}` : 'no answers yet'}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
    </div>
  );
}

interface Submission { id: string; number: string; values: Record<string, unknown>; submittedByName?: string; createdAt: string; formVersion: number }

export function FormPage() {
  const { key } = useParams();
  const can = useCan();
  const canFill = can('core.form.create');
  const canView = can('core.form.view');
  const [tab, setTab] = useState<'fill' | 'answers'>(canFill ? 'fill' : 'answers');
  const q = useQuery({ queryKey: ['form', key], queryFn: () => tenantApi.get<FormDef>(`/forms/${key}`) });
  if (q.isLoading) return <Skeleton className="h-64 rounded-panel" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const form = q.data!;
  return (
    <div>
      <PageHeader title={form.name} description={form.description} meta={<><Badge>v{form.version}</Badge><Link to="/app/forms" className="text-[12.5px] text-brand hover:underline">All forms</Link></>} />
      {canFill && canView && <Tabs value={tab} onChange={setTab} items={[{ value: 'fill', label: 'Fill in' }, { value: 'answers', label: 'Answers' }]} className="mb-4" />}
      {tab === 'fill' && canFill ? <Fill form={form} /> : <Answers form={form} />}
    </div>
  );
}

function Fill({ form }: { form: FormDef }) {
  const qc = useQueryClient();
  const branchId = useTenant((s) => s.branchId);
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const visible = visibleFormFields(form.fields, values);
  const submit = useMutation({
    mutationFn: () => tenantApi.post<{ number: string }>(`/forms/${form.key}/submissions`, { values: Object.fromEntries(visible.map((f) => [f.key, values[f.key]]).filter(([, v]) => v !== undefined && v !== '')), branchId: branchId ?? undefined }),
    onSuccess: (r) => (toast.success(`Submitted — ${r.number}`), setValues({}), setErrors({}), qc.invalidateQueries({ queryKey: ['form-submissions', form.key] }), qc.invalidateQueries({ queryKey: ['forms'] })),
    onError: (e) => (e instanceof ApiError && e.details?.fields ? setErrors(Object.fromEntries(Object.entries(e.details.fields).map(([k, v]) => [k.replace(/^values\./, ''), v]))) : null, toast.error(e)),
  });
  return (
    <Panel className="max-w-2xl">
      <form onSubmit={(e) => (e.preventDefault(), submit.mutate())} className="space-y-4" noValidate>
        {visible.map((f) => <ConfiguredField key={f.key} def={f} value={values[f.key]} error={errors[f.key]} onChange={(v) => (setValues((s) => ({ ...s, [f.key]: v })), setErrors((s) => ({ ...s, [f.key]: '' })))} />)}
        <div className="flex justify-end border-t border-line pt-3"><Button type="submit" variant="primary" icon={<Send className="size-4" />} loading={submit.isPending}>{form.submitLabel ?? 'Submit'}</Button></div>
      </form>
    </Panel>
  );
}

function Answers({ form }: { form: FormDef }) {
  const can = useCan();
  const [page, setPage] = useState(1);
  const [downloading, setDownloading] = useState(false);
  const q = useQuery({ queryKey: ['form-submissions', form.key, page], queryFn: () => tenantApi.get<{ items: Submission[]; total: number; limit: number }>(`/forms/${form.key}/submissions`, { page, limit: 25 }), placeholderData: keepPreviousData });
  const cols = form.fields.slice(0, 6);
  const download = async () => {
    setDownloading(true);
    try {
      const token = await ensureAccessToken('tenant');
      const res = await fetch(`${API_ORIGIN}/api/v1/forms/${form.key}/submissions/export`, { headers: { authorization: `Bearer ${token}` }, credentials: 'include' });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error?.message ?? 'Export failed');
      const blob = await res.blob();
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `${form.key}-${new Date().toISOString().slice(0, 10)}.csv` });
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e) {
      toast.error(e);
    } finally {
      setDownloading(false);
    }
  };
  return (
    <Panel flush title={`${q.data?.total ?? '…'} answers`} actions={can('core.form.export') && <Button size="sm" icon={<Download className="size-3.5" />} loading={downloading} disabled={!q.data?.total} onClick={download}>Export CSV</Button>}>
      {q.isLoading ? <div className="p-4"><Skeleton className="h-24" /></div> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data!.items.length ? <EmptyState title="No answers yet" body="Submissions appear here as soon as someone fills in the form." /> : (
        <>
          <Table>
            <thead><tr><Th>No.</Th>{cols.map((c) => <Th key={c.key}>{c.label}</Th>)}<Th>By</Th><Th>When</Th></tr></thead>
            <tbody>
              {q.data!.items.map((s) => (
                <Tr key={s.id}>
                  <Td className="whitespace-nowrap font-mono text-[12px]">{s.number}</Td>
                  {cols.map((c) => <Td key={c.key} className="max-w-[220px] truncate">{s.values[c.key] === undefined ? <span className="text-ink-3">—</span> : formatCustomValue(c, s.values[c.key])}</Td>)}
                  <Td className="whitespace-nowrap">{s.submittedByName}</Td>
                  <Td className="whitespace-nowrap text-ink-3">{dateTime(s.createdAt)}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
          {q.data!.total > q.data!.limit && <div className="border-t border-line p-2"><Pager page={page} total={q.data!.total} limit={q.data!.limit} onPage={setPage} /></div>}
        </>
      )}
    </Panel>
  );
}
