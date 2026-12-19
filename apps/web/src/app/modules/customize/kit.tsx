import { cn as clsx } from '../../../lib/cn';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, GripVertical, History, RotateCcw, Save } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { ConfigKind } from '@godevsflow/shared/customization';
import { ApiError, tenantApi } from '../../../lib/api';
import { dateTime, relative } from '../../../lib/format';
import { useCan } from '../../../lib/session';
import { Badge, Button, Drawer, EmptyState, ErrorState, Input, Skeleton, toast } from '../../../ui';
import type { VersionRow } from './api';

/** Moves item `from` to index `to` (immutable). */
export function move<T>(list: readonly T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length || from === to) return [...list];
  const out = [...list];
  const [x] = out.splice(from, 1);
  out.splice(to, 0, x!);
  return out;
}

/**
 * Drag-and-drop reordering for a vertical list, with a keyboard alternative: focus the grip and use
 * ↑/↓ (or Alt+↑/↓ anywhere in the row via the move buttons).
 */
export function useReorder<T>(items: readonly T[], onChange: (next: T[]) => void) {
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const rowProps = (i: number) => ({
    draggable: true,
    onDragStart: (e: React.DragEvent) => {
      setDragging(i);
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', String(i));
    },
    onDragOver: (e: React.DragEvent) => {
      e.preventDefault();
      if (over !== i) setOver(i);
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      if (dragging !== null) onChange(move(items, dragging, i));
      setDragging(null);
      setOver(null);
    },
    onDragEnd: () => (setDragging(null), setOver(null)),
    'data-dragging': dragging === i || undefined,
    'data-over': over === i && dragging !== i ? true : undefined,
  });
  const grip = (i: number, label: string) => (
    <button type="button" aria-label={`Reorder ${label}. Use arrow keys to move.`} title="Drag, or focus and press ↑/↓"
      onKeyDown={(e) => {
        if (e.key === 'ArrowUp' && i > 0) { e.preventDefault(); onChange(move(items, i, i - 1)); requestAnimationFrame(() => focusGrip(e.currentTarget, -1)); }
        if (e.key === 'ArrowDown' && i < items.length - 1) { e.preventDefault(); onChange(move(items, i, i + 1)); requestAnimationFrame(() => focusGrip(e.currentTarget, 1)); }
      }}
      className="cursor-grab rounded p-1 text-ink-3 hover:bg-sunken hover:text-ink focus-visible:bg-brand-soft active:cursor-grabbing">
      <GripVertical className="size-4" />
    </button>
  );
  return { rowProps, grip };
}

function focusGrip(el: HTMLElement, dir: number) {
  const list = el.closest('[data-reorder-list]');
  if (!list) return;
  const grips = [...list.querySelectorAll<HTMLButtonElement>('button[aria-label^="Reorder"]')];
  const idx = grips.indexOf(el as HTMLButtonElement);
  (grips[idx] ?? grips[Math.max(0, idx + dir)])?.focus();
}

export function MoveButtons({ index, count, onMove, label }: { index: number; count: number; onMove: (to: number) => void; label: string }) {
  return (
    <span className="inline-flex">
      <button type="button" aria-label={`Move ${label} up`} disabled={index === 0} onClick={() => onMove(index - 1)} className="rounded p-1 text-ink-3 hover:bg-sunken hover:text-ink disabled:opacity-30"><ArrowUp className="size-3.5" /></button>
      <button type="button" aria-label={`Move ${label} down`} disabled={index === count - 1} onClick={() => onMove(index + 1)} className="rounded p-1 text-ink-3 hover:bg-sunken hover:text-ink disabled:opacity-30"><ArrowDown className="size-3.5" /></button>
    </span>
  );
}

/** Sticky footer of a builder: version, dirty state, change note and save. */
export function SaveBar({ version, updatedByName, updatedAt, dirty, saving, onSave, onDiscard, onHistory, extra }: {
  version?: number; updatedByName?: string; updatedAt?: string; dirty: boolean; saving: boolean; onSave: (note: string) => void; onDiscard: () => void; onHistory?: () => void; extra?: ReactNode;
}) {
  const can = useCan();
  const [note, setNote] = useState('');
  const canSave = can('core.customization.configure');
  return (
    <div className="sticky bottom-0 z-[2] flex flex-wrap items-center gap-2 border-t border-line bg-solid/85 px-4 py-2.5 backdrop-blur-xl">
      <span className="flex items-center gap-2 text-[12.5px] text-ink-3">
        {version ? <Badge tone="brand">v{version}</Badge> : <Badge>Not saved yet</Badge>}
        {updatedAt && <span>saved {relative(updatedAt)}{updatedByName ? ` by ${updatedByName}` : ''}</span>}
        {dirty && <Badge tone="warning">Unsaved changes</Badge>}
      </span>
      {extra}
      <span className="ml-auto flex items-center gap-2">
        {onHistory && version ? <Button size="sm" variant="ghost" icon={<History className="size-3.5" />} onClick={onHistory}>History</Button> : null}
        {canSave && dirty && (
          <>
            <Input aria-label="Change note (optional)" placeholder="What changed? (optional)" value={note} onChange={(e) => setNote(e.target.value)} className="h-7 w-56 text-[13px]" maxLength={200} />
            <Button size="sm" variant="ghost" onClick={onDiscard}>Discard</Button>
          </>
        )}
        {canSave ? (
          <Button size="sm" variant="primary" disabled={!dirty} loading={saving} icon={<Save className="size-3.5" />} onClick={() => (onSave(note), setNote(''))}>Save as v{(version ?? 0) + 1}</Button>
        ) : <span className="text-[12px] text-ink-3">View only — you need core.customization.configure to change this.</span>}
      </span>
    </div>
  );
}

/** Version history with a readable preview of any version and one-click rollback. */
export function HistoryDrawer<T>({ kind, configKey, open, onClose, describe, title }: { kind: ConfigKind; configKey: string; open: boolean; onClose: () => void; describe: (data: T) => ReactNode; title: string }) {
  const qc = useQueryClient();
  const can = useCan();
  const [selected, setSelected] = useState<number | null>(null);
  const q = useQuery({ queryKey: ['customization-versions', kind, configKey], queryFn: () => tenantApi.get<{ items: VersionRow<T>[] }>(`/customization/${kind}/${configKey}/versions`), enabled: open });
  const rollback = useMutation({
    mutationFn: (version: number) => tenantApi.post<{ version: number }>(`/customization/${kind}/${configKey}/rollback`, { version }),
    onSuccess: (r, v) => {
      toast.success(`Rolled back to v${v} — saved as v${r.version}`);
      void qc.invalidateQueries({ queryKey: ['customization'] });
      void qc.invalidateQueries({ queryKey: ['customization-versions', kind, configKey] });
      void qc.invalidateQueries({ queryKey: ['custom-fields'] });
      setSelected(null);
    },
    onError: (e) => toast.error(e),
  });
  const current = q.data?.items[0]?.version;
  const sel = q.data?.items.find((v) => v.version === (selected ?? current));
  const label = { save: 'Saved', rollback: 'Rolled back', archive: 'Archived', restore: 'Restored' } as const;
  return (
    <Drawer open={open} onClose={onClose} width={720} title={`History — ${title}`} subtitle="Every save is kept. Rolling back creates a new version; nothing is overwritten.">
      {q.isLoading ? <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-10" />)}</div> : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.items.length ? <EmptyState title="No versions yet" body="Save once to start the history." /> : (
        <div className="grid grid-cols-[230px_1fr] gap-4">
          <ol className="space-y-1" aria-label="Versions">
            {q.data.items.map((v) => (
              <li key={v.version}>
                <button onClick={() => setSelected(v.version)} aria-current={sel?.version === v.version || undefined}
                  className={clsx('w-full rounded-[10px] border px-3 py-2 text-left text-[12.5px] transition-colors', sel?.version === v.version ? 'border-brand/40 bg-brand-soft/60' : 'border-transparent hover:bg-sunken')}>
                  <span className="flex items-center gap-1.5 font-semibold">v{v.version} {v.version === current && <Badge tone="positive">Live</Badge>}</span>
                  <span className="block text-ink-2">{label[v.action]}{v.fromVersion ? ` from v${v.fromVersion}` : ''} · {v.summary}</span>
                  <span className="block text-2xs text-ink-3">{v.createdByName ?? 'System'} · {dateTime(v.createdAt)}</span>
                  {v.note && <span className="mt-0.5 block truncate text-2xs text-ink-3 italic">“{v.note}”</span>}
                </button>
              </li>
            ))}
          </ol>
          <div className="min-w-0 rounded-[12px] border border-line bg-sunken/40 p-3">
            {sel && (
              <>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="text-[13px] font-semibold">Version {sel.version}</p>
                  {can('core.customization.configure') && sel.version !== current && sel.data && sel.action !== 'archive' && (
                    <Button size="sm" icon={<RotateCcw className="size-3.5" />} loading={rollback.isPending} onClick={() => rollback.mutate(sel.version)}>Roll back to v{sel.version}</Button>
                  )}
                </div>
                <div className="text-[13px]">{sel.data ? describe(sel.data) : <p className="text-ink-3">No content.</p>}</div>
              </>
            )}
          </div>
        </div>
      )}
    </Drawer>
  );
}

/** Left-hand list of a builder (entities, forms, workflows…). */
export function ListPane({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <aside className="flex min-h-0 flex-col border-r border-line">
      <div className="flex h-11 items-center justify-between gap-2 border-b border-line px-3">
        <h2 className="text-[11.5px] font-semibold tracking-[0.06em] text-ink-3 uppercase">{title}</h2>
        {action}
      </div>
      <ul className="flex-1 space-y-0.5 overflow-y-auto p-1.5">{children}</ul>
    </aside>
  );
}

export function ListItem({ active, onClick, title, meta, badge }: { active: boolean; onClick: () => void; title: ReactNode; meta?: ReactNode; badge?: ReactNode }) {
  return (
    <li>
      <button onClick={onClick} aria-current={active || undefined}
        className={clsx('flex w-full items-start gap-2 rounded-[9px] px-2.5 py-2 text-left transition-colors', active ? 'bg-brand-soft text-brand-strong' : 'hover:bg-sunken')}>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium">{title}</span>
          {meta && <span className="block truncate text-2xs text-ink-3">{meta}</span>}
        </span>
        {badge}
      </button>
    </li>
  );
}

/** Inspector section heading. */
export function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="border-b border-line px-4 py-3 last:border-b-0">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-[11.5px] font-semibold tracking-[0.06em] text-ink-3 uppercase">{title}</h3>
        {aside}
      </div>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

export function fieldErrors(e: unknown): Record<string, string> {
  return e instanceof ApiError && e.details?.fields ? e.details.fields : {};
}

/** First error message for a path prefix (e.g. "fields.2"). */
export function errorAt(errors: Record<string, string>, prefix: string) {
  return Object.entries(errors).find(([k]) => k === prefix || k.startsWith(`${prefix}.`))?.[1];
}

export const slug = (s: string, sep = '_') => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, sep).replace(new RegExp(`^${sep}+|${sep}+$`, 'g'), '').replace(/^(\d)/, 'f$1').slice(0, 40) || 'field';
