import { useInfiniteQuery } from '@tanstack/react-query';
import { ChevronRight, ScrollText, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { tenantApi } from '../../lib/api';
import { dateTime } from '../../lib/format';
import { Button, EmptyState, ErrorState, Input, PageHeader, Panel, Select, TableSkeleton } from '../../ui';
import type { AuditEvent } from '../types';

const CATEGORIES = [
  ['', 'All events'],
  ['auth.', 'Sign-ins'],
  ['user.', 'Users'],
  ['role.', 'Roles & permissions'],
  ['branch.', 'Branches'],
  ['warehouse.', 'Warehouses'],
  ['module.', 'Modules'],
  ['organization.', 'Organisation'],
] as const;

function fmt(v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  if (Array.isArray(v)) return v.length ? v.join(', ') : '—';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

function EventRow({ e }: { e: AuditEvent }) {
  const [open, setOpen] = useState(false);
  const hasChanges = e.changes && Object.keys(e.changes).length > 0;
  const failed = e.action.endsWith('_failed');
  return (
    <li className="border-b border-line last:border-0">
      <button
        className="grid w-full grid-cols-[130px_1fr_auto] items-start gap-4 px-4 py-2.5 text-left text-[13px] hover:bg-canvas disabled:cursor-default disabled:hover:bg-transparent"
        onClick={() => setOpen((o) => !o)}
        disabled={!hasChanges}
        aria-expanded={hasChanges ? open : undefined}
      >
        <span className="text-ink-3 tabular">{dateTime(e.at)}</span>
        <span className="min-w-0">
          <span className="font-medium">{e.actorName ?? (e.actorType === 'system' ? 'System' : 'Unknown')}</span>{' '}
          <span className={failed ? 'text-danger' : 'text-ink-2'}>{e.summary ?? e.action}</span>
          <span className="mt-0.5 block font-mono text-2xs text-ink-3">{e.action}{e.ip ? ` · ${e.ip}` : ''}</span>
        </span>
        {hasChanges && <ChevronRight className={`mt-0.5 size-4 text-ink-3 transition-transform duration-150 ${open ? 'rotate-90' : ''}`} />}
      </button>
      {open && hasChanges && (
        <div className="anim-fade px-4 pb-3 pl-[162px]">
          <table className="w-full max-w-2xl text-[12px]">
            <thead><tr className="text-left text-ink-3"><th className="py-1 pr-4 font-medium">Field</th><th className="py-1 pr-4 font-medium">Before</th><th className="py-1 font-medium">After</th></tr></thead>
            <tbody>
              {Object.entries(e.changes!).map(([k, c]) => (
                <tr key={k} className="border-t border-line align-top">
                  <td className="py-1.5 pr-4 font-mono text-ink-2">{k}</td>
                  <td className="py-1.5 pr-4 break-all text-danger/80">{fmt(c?.from)}</td>
                  <td className="py-1.5 break-all text-positive">{fmt(c?.to)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </li>
  );
}

export function AuditPage() {
  const [action, setAction] = useState('');
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setSearch(q), 300);
    return () => clearTimeout(t);
  }, [q]);

  const logs = useInfiniteQuery({
    queryKey: ['audit', { action, search }],
    queryFn: ({ pageParam }) => tenantApi.get<{ items: AuditEvent[]; nextBefore: string | null }>('/audit-logs', { action, q: search, before: pageParam, limit: 50 }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextBefore ?? undefined,
  });
  const items = logs.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <div>
      <PageHeader title="Audit log" description="Every security and configuration change, who made it and when. Entries cannot be edited or deleted." />
      <Panel flush>
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          <Select value={action} onChange={(e) => setAction(e.target.value)} aria-label="Event type" className="w-48">
            {CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </Select>
          <div className="relative w-full max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ink-3" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search person or description" aria-label="Search audit log" className="pl-8" />
          </div>
        </div>
        {logs.isLoading ? (
          <TableSkeleton rows={8} cols={3} />
        ) : logs.isError ? (
          <ErrorState error={logs.error} onRetry={() => logs.refetch()} />
        ) : items.length === 0 ? (
          <EmptyState icon={<ScrollText className="size-5" />} title="No matching events" />
        ) : (
          <ul>{items.map((e) => <EventRow key={e._id} e={e} />)}</ul>
        )}
        {logs.hasNextPage && (
          <div className="border-t border-line p-3 text-center">
            <Button size="sm" loading={logs.isFetchingNextPage} onClick={() => logs.fetchNextPage()}>Load older events</Button>
          </div>
        )}
      </Panel>
    </div>
  );
}
