import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Hash, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { financialYear } from '@godevsflow/shared/billing';
import { ApiError, tenantApi } from '../../lib/api';
import { useCan } from '../../lib/session';
import { Button, EmptyState, ErrorState, Field, Input, Panel, Select, Skeleton, toast } from '../../ui';

type Series = 'INV' | 'CN';
interface Rule { series: Series; branchId?: string | null; pattern: string; pad: number }
interface Settings { fyStartMonth: number; numberRules?: Rule[] }
interface Branch { id: string; name: string; code?: string }

const SERIES_LABEL: Record<Series, string> = { INV: 'Invoices', CN: 'Credit notes' };
/** What a new rule starts with: the same as a new business gets. */
const DEFAULT = (s: Series) => `${s}/{FY}/{SEQ}`;
/** Used where there is no rule, by businesses that started before these existed. */
const NO_RULE = (s: Series) => `${s}/{BRANCH}/{FY}/{SEQ}`;
/** GST rule 46: the number of an invoice has at most 16 characters. */
const GST_MAX = 16;

/** Same rules as the server's patternProblem (modules/sales/numbering.ts), for instant feedback. */
function problem(p: string): string | null {
  if (!p.trim()) return 'Enter a pattern';
  if (p.length > 40) return 'Keep the pattern under 40 characters';
  const literal = p.replace(/\{(BRANCH|FY|SEQ)\}/g, '');
  if (/[{}]/.test(literal)) return 'Use only the tokens {BRANCH}, {FY} and {SEQ}';
  if (!/^[A-Za-z0-9/\-_.]*$/.test(literal)) return 'Use letters, digits and / - _ . only';
  if ((p.match(/\{SEQ\}/g) ?? []).length !== 1) return 'Include {SEQ} exactly once';
  if ((p.match(/\{BRANCH\}/g) ?? []).length > 1 || (p.match(/\{FY\}/g) ?? []).length > 1) return 'Use each token at most once';
  return null;
}

function preview(r: Rule, branchCode: string, fyStartMonth: number) {
  const fy = financialYear(new Date(), fyStartMonth);
  return r.pattern.replace('{BRANCH}', branchCode).replace('{FY}', `${fy.slice(2, 4)}-${fy.slice(5)}`).replace('{SEQ}', '1'.padStart(r.pad, '0'));
}

/**
 * Invoice / credit-note number patterns per branch. Saved with the business settings; only numbers
 * issued after saving use a rule. Without a rule the original INV/{BRANCH}/{FY}/{SEQ} format continues,
 * which is longer than GST allows for most branch codes: the panel says so and offers a shorter one.
 */
export function NumberingPanel() {
  const can = useCan();
  const qc = useQueryClient();
  const editable = can('core.organization.configure');
  const q = useQuery({ queryKey: ['business-settings'], queryFn: () => tenantApi.get<Settings>('/settings/business') });
  const branches = useQuery({ queryKey: ['branches'], queryFn: () => tenantApi.get<{ items: Branch[] }>('/branches'), enabled: can('core.branch.view') });
  const [rules, setRules] = useState<Rule[] | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const strip = (rs: Rule[] = []) => rs.map((r) => ({ series: r.series, branchId: r.branchId ?? null, pattern: r.pattern, pad: r.pad }));
  useEffect(() => { if (q.data) setRules(strip(q.data.numberRules)); }, [q.data]);
  const save = useMutation({
    mutationFn: () => tenantApi.patch<Settings>('/settings/business', { numberRules: rules }),
    onSuccess: (s) => { qc.setQueryData(['business-settings'], s); setErrors({}); toast.success('Numbering saved. New bills use it from now on.'); },
    onError: (e) => (e instanceof ApiError && e.details?.fields ? (setErrors(e.details.fields), toast.error(e)) : toast.error(e)),
  });
  if (q.isError) return <Panel title="Bill numbering" className="mt-4"><ErrorState error={q.error} onRetry={() => q.refetch()} /></Panel>;
  const list = branches.data?.items ?? [];
  const codeOf = (id?: string | null) => (id ? list.find((b) => b.id === id)?.code : list[0]?.code) ?? 'MAIN';
  const dirty = !!rules && !!q.data && JSON.stringify(strip(q.data.numberRules)) !== JSON.stringify(rules);
  const invalid = rules?.some((r) => problem(r.pattern)) ?? false;
  /** The longest number a rule gives, over the branches it is used for. */
  const longest = (r: Rule) => [...(r.branchId ? [codeOf(r.branchId)] : [codeOf(null), ...list.filter((b) => !rules?.some((x) => x.series === r.series && x.branchId === b.id)).map((b) => b.code ?? 'MAIN')])]
    .map((code) => preview(r, code, q.data!.fyStartMonth)).sort((a, b) => b.length - a.length)[0]!;
  const inUse = rules && q.data ? [...(['INV', 'CN'] as const).filter((s) => !rules.some((r) => r.series === s && !r.branchId)).map((series) => ({ series, branchId: null, pattern: NO_RULE(series), pad: 5 })), ...rules.filter((r) => !problem(r.pattern))] : [];
  const tooLong = inUse.map(longest).filter((n) => n.length > GST_MAX).sort((a, b) => b.length - a.length)[0];
  const shorten = () => setRules((['INV', 'CN'] as const).map((series) => ({ series, branchId: null, pattern: DEFAULT(series), pad: 5 })));
  const upd = (i: number, p: Partial<Rule>) => setRules((rs) => rs!.map((r, j) => (j === i ? { ...r, ...p } : r)));
  return (
    <Panel title="Bill numbering" className="mt-4"
      actions={editable && <>
        <Button size="sm" icon={<Plus className="size-3.5" />} disabled={!rules} onClick={() => setRules((rs) => [...(rs ?? []), { series: 'INV', branchId: null, pattern: DEFAULT('INV'), pad: 5 }])}>Add rule</Button>
        <Button size="sm" variant="primary" disabled={!dirty || invalid} loading={save.isPending} onClick={() => save.mutate()}>Save numbering</Button>
      </>}>
      {!rules ? <Skeleton className="h-24 w-full" /> : (
        <fieldset disabled={!editable} className="space-y-3">
          <p className="text-[13px] text-ink-2">
            Build numbers from <code className="font-mono">{'{BRANCH}'}</code> (branch code), <code className="font-mono">{'{FY}'}</code> (financial year, e.g. 26-27) and <code className="font-mono">{'{SEQ}'}</code> (running number) plus letters, digits and / - _ . —
            a branch rule wins over an all-branch rule. Bills already issued keep their numbers; a pattern without <code className="font-mono">{'{FY}'}</code> never restarts its count.
          </p>
          {tooLong && (
            <div role="alert" className="flex flex-wrap items-center gap-3 rounded-control bg-warning-soft px-3 py-2.5 text-[13px]">
              <p className="min-w-0 grow basis-64"><b className="font-mono font-medium">{tooLong}</b> has {tooLong.length} characters. GST allows at most {GST_MAX} on an invoice, and the GST portal refuses longer ones. Bills you have already made keep their numbers.</p>
              {editable && <Button size="sm" onClick={shorten}>Use {preview({ series: 'INV', pattern: DEFAULT('INV'), pad: 5 }, '', q.data!.fyStartMonth)}</Button>}
            </div>
          )}
          {!rules.length ? (
            <EmptyState icon={<Hash className="size-5" />} title="Using the standard format" body={`Invoices: ${preview({ series: 'INV', pattern: NO_RULE('INV'), pad: 5 }, codeOf(null), q.data!.fyStartMonth)} · credit notes: ${preview({ series: 'CN', pattern: NO_RULE('CN'), pad: 5 }, codeOf(null), q.data!.fyStartMonth)}`} />
          ) : rules.map((r, i) => {
            const err = errors[`numberRules.${i}.pattern`] ?? problem(r.pattern) ?? undefined;
            return (
              <div key={i} className="grid grid-cols-1 items-start gap-3 rounded-control border border-line p-3 md:grid-cols-[140px_180px_minmax(0,1fr)_90px_minmax(0,1fr)_36px]">
                <Field label="For">{(f) => <Select {...f} value={r.series} onChange={(e) => upd(i, { series: e.target.value as Series, pattern: r.pattern === DEFAULT(r.series) ? DEFAULT(e.target.value as Series) : r.pattern })}>{(['INV', 'CN'] as const).map((s) => <option key={s} value={s}>{SERIES_LABEL[s]}</option>)}</Select>}</Field>
                <Field label="Branch" error={errors[`numberRules.${i}.branchId`]}>{(f) => (
                  <Select {...f} value={r.branchId ?? ''} onChange={(e) => upd(i, { branchId: e.target.value || null })}>
                    <option value="">All branches</option>
                    {list.map((b) => <option key={b.id} value={b.id}>{b.name}{b.code ? ` (${b.code})` : ''}</option>)}
                  </Select>
                )}</Field>
                <Field label="Pattern" error={err}>{(f) => <Input {...f} className="font-mono" maxLength={40} value={r.pattern} onChange={(e) => upd(i, { pattern: e.target.value })} />}</Field>
                <Field label="Digits" error={errors[`numberRules.${i}.pad`]}>{(f) => <Input {...f} type="number" min={1} max={8} value={r.pad} onChange={(e) => upd(i, { pad: Math.min(8, Math.max(1, Number(e.target.value) || 1)) })} />}</Field>
                <div className="text-[13px]"><p className="mb-1.5 text-[12.5px] font-medium text-ink-2">Next looks like</p><p className="font-mono">{err ? '—' : preview(r, codeOf(r.branchId), q.data!.fyStartMonth)}</p></div>
                <Button size="sm" variant="ghost" className="mt-6" aria-label="Remove rule" icon={<Trash2 className="size-3.5" />} onClick={() => setRules((rs) => rs!.filter((_, j) => j !== i))} />
              </div>
            );
          })}
        </fieldset>
      )}
    </Panel>
  );
}
