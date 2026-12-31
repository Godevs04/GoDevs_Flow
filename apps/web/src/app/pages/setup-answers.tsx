import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { hintOf, setupTitle, type SetupQuestion } from '@godevsflow/shared/industry';
import { refresh, tenantApi } from '../../lib/api';
import { useCan, useTenant } from '../../lib/session';
import { Button, ErrorState, Field, Panel, Select, Skeleton, toast } from '../../ui';

/** The questions about a business, the same at sign-up and in the settings. */
export function SetupFields({ questions, values, onChange, disabled }: { questions: readonly (SetupQuestion & { locked?: string | null })[]; values: Readonly<Record<string, string>>; onChange: (key: string, value: string) => void; disabled?: boolean }) {
  return questions.map((q) => (
    <Field key={q.key} label={q.label} hint={q.locked ?? hintOf(q, values[q.key] ?? '')}>
      {({ invalid: _, ...p }) => (
        <Select {...p} value={values[q.key]} disabled={disabled || Boolean(q.locked)} onChange={(e) => onChange(q.key, e.target.value)}>
          {q.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </Select>
      )}
    </Field>
  ));
}

type Answer = SetupQuestion & { value: string; locked: string | null };
/** These two have their place in "Returns, dates and sizes", right below. */
const BELOW = ['sizeSystem', 'expiryDays'];

/** The answers of sign-up, to be changed at any time. */
export function SetupAnswersPanel() {
  const qc = useQueryClient();
  const editable = useCan()('core.organization.configure');
  const title = setupTitle(useTenant((s) => s.session?.organization.industry));
  const q = useQuery({ queryKey: ['setup-answers'], queryFn: () => tenantApi.get<{ items: Answer[] }>('/setup/answers'), enabled: editable });
  const [mine, setMine] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: (changes: Record<string, string>) => tenantApi.patch('/setup/answers', changes),
    // The menu follows the modules, which come with the session.
    onSuccess: async () => { await refresh('tenant'); await qc.invalidateQueries(); setMine({}); toast.success('Saved'); },
    onError: toast.error,
  });
  if (!editable) return null;
  if (q.isError) return <Panel title={title} className="mt-4"><ErrorState error={q.error} onRetry={() => q.refetch()} /></Panel>;
  const all = q.data?.items;
  const items = all?.filter((x) => !BELOW.includes(x.key));
  if (all && !all.length) return null;
  const changes = Object.fromEntries((items ?? []).filter((x) => mine[x.key] !== undefined && mine[x.key] !== x.value).map((x) => [x.key, mine[x.key]!]));
  const left = new Set(Object.values(changes));
  return (
    <Panel title={title} className="mt-4" actions={<Button size="sm" variant="primary" disabled={!Object.keys(changes).length} loading={save.isPending} onClick={() => save.mutate(changes)}>Save answers</Button>}>
      {!items ? <Skeleton className="h-20 w-full" /> : (
        <div className="space-y-4">
          <p className="text-[13px] text-ink-2">What you answered at sign-up. Change it when your business changes: screens are shown or hidden, and no record is ever removed.</p>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"><SetupFields questions={items} values={Object.fromEntries(items.map((x) => [x.key, mine[x.key] ?? x.value]))} onChange={(k, v) => setMine({ ...mine, [k]: v })} /></div>
          {left.has('stock_room') && <p className="text-[13px] text-ink-2">A second stock location, "Stock room", is added to your main branch.</p>}
          {items.some((x) => x.locked) && <p className="text-[13px] text-ink-2"><Link className="font-medium text-brand hover:underline" to="/app/branches">Open branches</Link></p>}
        </div>
      )}
    </Panel>
  );
}
