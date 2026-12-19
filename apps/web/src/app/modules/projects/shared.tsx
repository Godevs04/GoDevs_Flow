import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { useState, type ReactNode } from 'react';
import { ApiError, tenantApi } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { money } from '../../../lib/format';
import { useCan } from '../../../lib/session';
import { Button, Dialog, Field, Input, Select, toast, type Tone } from '../../../ui';

export interface Person { kind: 'user' | 'employee'; id: string; name: string; detail?: string; hourlyCostMinor?: number }
export interface Actuals { hoursMilli: number; labourMinor: number; siteLabourMinor: number; materialMinor: number; subcontractMinor: number; expenseMinor: number; costMinor: number; billedMinor: number; unbilledMinor: number }
export interface Budget { labourMinor: number; materialMinor: number; subcontractMinor: number; expenseMinor: number }
export interface ProjectLite {
  _id: string; code: string; name: string; kind: 'general' | 'construction'; branchId: string; status: string; customerId?: string; customer?: { name: string; phone?: string };
  manager?: { kind: string; id: string; name: string }; startDate?: string; endDate?: string; budgetMinor: number; budget?: Budget; contractValueMinor: number; description?: string;
  site?: { warehouseId?: string; name?: string; address?: string; city?: string };
}

export const PROJECT_STATUS: Record<string, { label: string; tone: Tone }> = {
  planning: { label: 'Planning', tone: 'info' }, active: { label: 'Active', tone: 'positive' }, on_hold: { label: 'On hold', tone: 'warning' },
  completed: { label: 'Completed', tone: 'brand' }, cancelled: { label: 'Cancelled', tone: 'neutral' },
};

export const isoDay = (d = new Date()) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
export const daysAgo = (n: number) => isoDay(new Date(Date.now() - n * 86_400_000));
export const acres = (milli?: number | null) => (milli == null ? '—' : `${(milli / 1000).toLocaleString('en-IN', { maximumFractionDigits: 2 })} ac`);
/** Whole rupees for headline figures (exact amounts stay in tables). */
export const rupees = (minor?: number | null) => (minor == null ? '—' : `${minor < 0 ? '−' : ''}₹${Math.round(Math.abs(minor) / 100).toLocaleString('en-IN')}`);
export const personKey = (p?: { kind: string; id: string } | null) => (p ? `${p.kind}:${p.id}` : '');

/** Users and employees who can be assigned work or book time. */
export function usePeople() {
  return useQuery({ queryKey: ['projects', 'people'], queryFn: () => tenantApi.get<{ users: Person[]; employees: Person[] }>('/projects/people'), staleTime: 300_000 });
}

export function PersonSelect({ value, onChange, id, allowEmpty = true, placeholder = 'Unassigned', invalid }: { value: string; onChange: (key: string, p: Person | null) => void; id?: string; allowEmpty?: boolean; placeholder?: string; invalid?: boolean }) {
  const people = usePeople();
  const all = [...(people.data?.employees ?? []), ...(people.data?.users ?? [])];
  return (
    <Select id={id} invalid={invalid} value={value} onChange={(e) => onChange(e.target.value, all.find((p) => personKey(p) === e.target.value) ?? null)} disabled={people.isLoading}>
      {allowEmpty && <option value="">{people.isLoading ? 'Loading…' : placeholder}</option>}
      {!!people.data?.employees.length && <optgroup label="Employees">{people.data.employees.map((p) => <option key={personKey(p)} value={personKey(p)}>{p.name}{p.detail ? ` — ${p.detail}` : ''}</option>)}</optgroup>}
      {!!people.data?.users.length && <optgroup label="Users">{people.data.users.map((p) => <option key={personKey(p)} value={personKey(p)}>{p.name}</option>)}</optgroup>}
    </Select>
  );
}
export const toPerson = (key: string) => (key ? { kind: key.split(':')[0] as 'user' | 'employee', id: key.split(':')[1]! } : null);

/** Projects the user can see (optionally construction only), for selectors. */
export function useProjects(kind?: 'construction', status = 'planning,active,on_hold') {
  return useQuery({ queryKey: ['projects', 'options', kind, status], queryFn: () => tenantApi.get<{ items: ProjectLite[] }>('/projects', { kind, status, limit: 200 }), staleTime: 60_000 });
}

export function ProjectSelect({ value, onChange, kind, id, all, invalid, requireSite }: { value: string; onChange: (id: string, p: ProjectLite | null) => void; kind?: 'construction'; id?: string; all?: string; invalid?: boolean; requireSite?: boolean }) {
  const list = useProjects(kind);
  const items = (list.data?.items ?? []).filter((p) => !requireSite || p.site?.warehouseId);
  return (
    <Select id={id} invalid={invalid} value={value} onChange={(e) => onChange(e.target.value, items.find((p) => p._id === e.target.value) ?? null)} disabled={list.isLoading}>
      <option value="">{list.isLoading ? 'Loading projects…' : all ?? 'Choose a project'}</option>
      {items.map((p) => <option key={p._id} value={p._id}>{p.code} · {p.name}</option>)}
    </Select>
  );
}

/** Budget vs actual bar: the track is the budget, the fill is spend (turns amber near and red over budget). */
export function BudgetBar({ label, budgetMinor, actualMinor, detail, compact }: { label?: ReactNode; budgetMinor: number; actualMinor: number; detail?: string; compact?: boolean }) {
  const ratio = budgetMinor > 0 ? actualMinor / budgetMinor : actualMinor > 0 ? 1.01 : 0;
  const tone = ratio > 1 ? 'bg-danger' : ratio > 0.85 ? 'bg-warning' : 'bg-gradient-to-r from-[#5146e5] to-[#0ea5a0]';
  return (
    <div className={cn(compact ? 'space-y-1' : 'space-y-1.5')}>
      {label !== undefined && (
        <div className="flex items-baseline justify-between gap-2 text-[12.5px]">
          <span className="font-medium text-ink">{label}{detail && <span className="ml-1.5 font-normal text-ink-3">{detail}</span>}</span>
          <span className="tabular text-ink-2"><b className={cn('font-semibold', ratio > 1 && 'text-danger')}>{money(actualMinor)}</b> <span className="text-ink-3">/ {budgetMinor ? money(budgetMinor) : 'no budget'}</span></span>
        </div>
      )}
      <div className={cn('relative overflow-hidden rounded-full bg-sunken', compact ? 'h-1.5' : 'h-2.5')} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(Math.min(ratio, 9.99) * 100)} aria-label={typeof label === 'string' ? `${label} budget used` : 'Budget used'}>
        <motion.div className={cn('h-full rounded-full', tone)} initial={{ width: 0 }} animate={{ width: `${Math.min(ratio, 1) * 100}%` }} transition={{ duration: 0.6, ease: [0.2, 0.8, 0.2, 1] }} />
      </div>
    </div>
  );
}

/** Percentage progress bar (0–100). */
export function Progress({ value, className, label }: { value: number; className?: string; label?: string }) {
  return (
    <div className={cn('h-1.5 overflow-hidden rounded-full bg-sunken', className)} role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100} aria-label={label ?? 'Progress'}>
      <motion.div className="h-full rounded-full bg-gradient-to-r from-[#0ea5a0] to-[#22c55e]" initial={{ width: 0 }} animate={{ width: `${Math.max(0, Math.min(100, value))}%` }} transition={{ duration: 0.6 }} />
    </div>
  );
}

export function useCostAccess() {
  const can = useCan();
  return can('projects.cost.view');
}

/** Big-number row for money summaries. */
export function Figure({ label, value, tone, sub }: { label: string; value: ReactNode; tone?: 'positive' | 'danger' | 'warning'; sub?: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-[11.5px] font-medium tracking-[0.02em] text-ink-3 uppercase">{label}</p>
      <p className={cn('text-[17px] leading-tight font-semibold tabular whitespace-nowrap', tone === 'positive' && 'text-positive', tone === 'danger' && 'text-danger', tone === 'warning' && 'text-warning')}>{value}</p>
      {sub && <p className="text-[11.5px] text-ink-3">{sub}</p>}
    </div>
  );
}

/**
 * Asks for the reason behind a reversal (or other correction) and posts it. The server does the real work:
 * it puts stock and the books back and records who did it, when and why.
 */
export function ReasonDialog({ title, body, path, confirm = 'Reverse', invalidate, onClose, extra }: { title: string; body: ReactNode; path: string; confirm?: string; invalidate: string[]; onClose: () => void; extra?: Record<string, unknown> }) {
  const qc = useQueryClient();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string>();
  const save = useMutation({
    mutationFn: () => tenantApi.post(path, { ...extra, reason: reason.trim() }),
    onSuccess: () => { toast.success(`${confirm} done`); for (const k of invalidate) void qc.invalidateQueries({ queryKey: [k] }); onClose(); },
    onError: (e) => { if (e instanceof ApiError && e.details?.fields?.reason) setError(e.details.fields.reason); toast.error(e); },
  });
  return (
    <Dialog open tone="danger" onClose={onClose} title={title}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="danger" loading={save.isPending} disabled={reason.trim().length < 3} onClick={() => save.mutate()}>{confirm}</Button></>}>
      <div className="space-y-3 text-[13px]">
        <div>{body}</div>
        <Field label="Reason" error={error} hint="Kept in the audit log">{(p) => <Input {...p} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Entered twice" maxLength={300} />}</Field>
      </div>
    </Dialog>
  );
}
