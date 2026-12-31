import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Download, FileDown, Loader2, RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { dateTime, relative } from '../../../lib/format';
import { Badge, Button, Drawer, EmptyState, ErrorState, Skeleton, toast, type Tone } from '../../../ui';
import { downloadRun, fileSize, getRun, isActive, listRuns, startExport, type ExportParams, type JobRun } from './api';

const STATUS: Record<JobRun['status'], { label: string; tone: Tone }> = {
  queued: { label: 'Waiting', tone: 'neutral' },
  running: { label: 'Working', tone: 'info' },
  succeeded: { label: 'Ready', tone: 'positive' },
  failed: { label: 'Failed', tone: 'danger' },
};

/**
 * Starts a server-side CSV export as a background job, shows its progress in a drawer and offers
 * the file when it is ready. The same drawer lists the user's recent exports for re-download.
 *
 * `kind` is `report:<key>` or `statement:<kind>`; `params` are the filters on screen.
 */
export function ExportButton({ kind, params, disabled, label = 'Export CSV', size = 'md' }: { kind: string; params: ExportParams; disabled?: boolean; label?: string; size?: 'sm' | 'md' }) {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState<string | null>(null);
  const qc = useQueryClient();
  const start = useMutation({
    mutationFn: (again?: JobRun) => (again?.input?.kind ? startExport(again.input.kind, again.input.params ?? {}) : startExport(kind, params)),
    onSuccess: (run) => {
      setCurrent(run.id);
      setOpen(true);
      void qc.invalidateQueries({ queryKey: ['job-runs'] });
    },
    onError: toast.error,
  });
  return (
    <>
      <Button size={size} icon={<Download className={size === 'sm' ? 'size-3.5' : 'size-4'} />} loading={start.isPending} disabled={disabled} onClick={() => start.mutate(undefined)}>{label}</Button>
      <ExportsDrawer open={open} onClose={() => setOpen(false)} currentId={current} onAgain={(run) => start.mutate(run)} starting={start.isPending} />
    </>
  );
}

interface Again { onAgain: (run: JobRun) => void; starting: boolean }

function ExportsDrawer({ open, onClose, currentId, ...again }: { open: boolean; onClose: () => void; currentId: string | null } & Again) {
  const qc = useQueryClient();
  const current = useQuery({
    queryKey: ['job-runs', 'one', currentId],
    queryFn: () => getRun(currentId!),
    enabled: Boolean(currentId),
    refetchInterval: (q) => (q.state.data && !isActive(q.state.data) ? false : 1_000),
  });
  const recent = useQuery({ queryKey: ['job-runs', 'list'], queryFn: listRuns, enabled: open });

  // Tell the user once when the job they started finishes, even if the drawer was closed.
  const announced = useRef<string | null>(null);
  const run = current.data;
  useEffect(() => {
    if (!run || isActive(run) || announced.current === run.id) return;
    announced.current = run.id;
    if (run.status === 'succeeded') toast.success(`${run.label} is ready to download`);
    else toast.error(new Error(run.error ?? 'The export failed'));
    void qc.invalidateQueries({ queryKey: ['job-runs', 'list'] });
  }, [run, qc]);

  const others = (recent.data?.items ?? []).filter((r) => r.id !== currentId);
  return (
    <Drawer open={open} onClose={onClose} title="Exports" subtitle="Large files are prepared in the background. Files stay available for 24 hours.">
      {currentId && (
        <section aria-label="Current export" className="mb-5">
          {current.isLoading ? <Skeleton className="h-24 w-full" /> : current.isError ? <ErrorState error={current.error} onRetry={() => current.refetch()} /> : run && <RunCard run={run} highlight {...again} />}
        </section>
      )}
      <h3 className="mb-2 text-[12px] font-semibold tracking-[0.04em] text-ink-3 uppercase">Recent exports</h3>
      {recent.isLoading ? (
        <div className="space-y-2"><Skeleton className="h-16 w-full" /><Skeleton className="h-16 w-full" /></div>
      ) : recent.isError ? (
        <ErrorState error={recent.error} onRetry={() => recent.refetch()} />
      ) : !others.length ? (
        <EmptyState icon={<FileDown className="size-6" />} title="No other exports yet" body="Exports you start from reports and statements appear here." />
      ) : (
        <ul className="space-y-2">{others.map((r) => <li key={r.id}><RunCard run={r} {...again} /></li>)}</ul>
      )}
    </Drawer>
  );
}

function RunCard({ run, highlight, onAgain, starting }: { run: JobRun; highlight?: boolean } & Again) {
  const download = useMutation({ mutationFn: () => downloadRun(run.id), onError: toast.error });
  const s = STATUS[run.status];
  const canDownload = run.status === 'succeeded' && run.file && !run.file.expired;
  return (
    <div className={`rounded-control border px-3.5 py-3 ${highlight ? 'border-brand/30 bg-brand-soft/30' : 'border-line bg-solid/70'}`}>
      <div className="flex items-start gap-2">
        <span className="mt-0.5" aria-hidden>
          {isActive(run) ? <Loader2 className="size-4 animate-spin text-info" /> : run.status === 'succeeded' ? <CheckCircle2 className="size-4 text-positive" /> : <AlertTriangle className="size-4 text-danger" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13.5px] font-medium" title={run.label}>{run.label}</p>
          <p className="text-2xs text-ink-3" title={dateTime(run.createdAt)}>Started {relative(run.createdAt)}{run.summary ? ` · ${run.summary}` : ''}{run.file ? ` · ${fileSize(run.file.sizeBytes)}` : ''}</p>
        </div>
        <Badge tone={s.tone}>{s.label}</Badge>
      </div>
      {isActive(run) && (
        <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-sunken" role="progressbar" aria-label={`${run.label} progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={run.progress}>
          <div className="h-full rounded-full bg-brand transition-[width] duration-500" style={{ width: `${Math.max(run.progress, 5)}%` }} />
        </div>
      )}
      {run.status === 'failed' && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {run.error && <p className="min-w-0 flex-1 text-[12.5px] text-danger">{run.error}</p>}
          {run.input?.kind && <Button size="sm" icon={<RotateCcw className="size-3.5" />} loading={starting} onClick={() => onAgain(run)} aria-label={`Try again: ${run.label}`}>Try again</Button>}
        </div>
      )}
      {run.status === 'succeeded' && (
        <div className="mt-2.5 flex items-center gap-2">
          {canDownload ? (
            <Button size="sm" variant={highlight ? 'primary' : 'secondary'} icon={<Download className="size-3.5" />} loading={download.isPending} onClick={() => download.mutate()} aria-label={`Download ${run.file!.filename}`}>Download</Button>
          ) : (
            <span className="text-[12.5px] text-ink-3">The file has expired. Run the export again.</span>
          )}
          {canDownload && <span className="truncate text-2xs text-ink-3">{run.file!.filename}</span>}
        </div>
      )}
    </div>
  );
}
