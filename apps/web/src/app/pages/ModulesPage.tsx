import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Blocks } from 'lucide-react';
import { useState } from 'react';
import { getModule } from '@godevsflow/shared/modules';
import { refresh, tenantApi } from '../../lib/api';
import { money } from '../../lib/format';
import { useCan } from '../../lib/session';
import { Badge, Button, Dialog, EmptyState, ErrorState, PageHeader, Panel, TableSkeleton, toast, type Tone } from '../../ui';
import type { ModuleRow } from '../types';

const CATEGORY_LABEL: Record<string, string> = { foundation: 'Foundation', operations: 'Operations', finance: 'Finance', people: 'People', industry: 'Industry packs' };

function statusOf(m: ModuleRow): { label: string; tone: Tone } {
  switch (m.entitlement?.status) {
    case 'activated': return { label: 'Active', tone: 'positive' };
    case 'available': return { label: 'Included in plan', tone: 'info' };
    case 'deactivated': return { label: 'Deactivated', tone: 'neutral' };
    case 'suspended': return { label: 'Suspended by TeamGoDevs', tone: 'danger' };
    default: return { label: 'Not in plan', tone: 'neutral' };
  }
}

export function ModulesPage() {
  const can = useCan();
  const qc = useQueryClient();
  const modules = useQuery({ queryKey: ['modules'], queryFn: () => tenantApi.get<{ items: ModuleRow[] }>('/modules') });
  const [confirm, setConfirm] = useState<{ m: ModuleRow; action: 'activate' | 'deactivate' } | null>(null);

  const mutate = useMutation({
    mutationFn: ({ m, action }: { m: ModuleRow; action: 'activate' | 'deactivate' }) => tenantApi.post(`/modules/${m.moduleId}/${action}`),
    onSuccess: async (_d, { m, action }) => {
      setConfirm(null);
      await qc.invalidateQueries({ queryKey: ['modules'] });
      await refresh('tenant'); // reload navigation and active modules
      toast.success(action === 'activate' ? `${m.name} is now active` : `${m.name} deactivated. Its data is kept.`);
    },
    onError: (e) => (setConfirm(null), toast.error(e)),
  });

  const groups = new Map<string, ModuleRow[]>();
  for (const m of modules.data?.items ?? []) groups.set(m.category, [...(groups.get(m.category) ?? []), m]);
  const names = new Map((modules.data?.items ?? []).map((m) => [m.moduleId, m.name]));

  return (
    <div>
      <PageHeader title="Modules" description="Switch on what your business uses. Deactivating a module hides it but never deletes its records." />
      {modules.isLoading ? (
        <Panel flush><TableSkeleton rows={4} cols={3} /></Panel>
      ) : modules.isError ? (
        <Panel><ErrorState error={modules.error} onRetry={() => modules.refetch()} /></Panel>
      ) : modules.data!.items.length === 0 ? (
        <Panel>
          <EmptyState
            icon={<Blocks className="size-5" />}
            title="No modules are released for activation yet"
            body="The core platform (organisation, branches, users, roles and audit) is active. Business modules such as billing, inventory and accounts appear here as TeamGoDevs releases them."
          />
        </Panel>
      ) : (
        <div className="flex flex-col gap-4">
          {[...groups.entries()].map(([cat, items]) => (
            <Panel key={cat} flush title={CATEGORY_LABEL[cat] ?? cat}>
              <ul className="divide-y divide-line">
                {items.map((m) => {
                  const s = statusOf(m);
                  const ent = m.entitlement?.status;
                  const canActivate = (ent === 'available' || ent === 'deactivated') && m.missingDependencies.length === 0;
                  return (
                    <li key={m.moduleId} className="flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
                      <div className="min-w-[240px] flex-1">
                        <p className="flex items-center gap-2 font-medium">{m.name}<span className="font-mono text-2xs font-normal text-ink-3">v{m.version}</span></p>
                        <p className="text-[13px] text-ink-3">{m.description}</p>
                        {m.dependencies.length > 0 && (
                          <p className="mt-1 text-[12px] text-ink-3">
                            Needs {m.dependencies.map((d) => names.get(d) ?? getModule(d)?.name ?? d).join(', ')}
                            {m.missingDependencies.length > 0 && ent !== 'activated' && (
                              <span className="text-warning"> — activate {m.missingDependencies.map((d) => names.get(d) ?? d).join(', ')} first</span>
                            )}
                          </p>
                        )}
                      </div>
                      <Badge tone={s.tone}>{s.label}</Badge>
                      {can('core.module.configure') && (
                        <div className="w-28 text-right">
                          {ent === 'activated' ? (
                            <Button size="sm" variant="ghost" onClick={() => setConfirm({ m, action: 'deactivate' })}>Deactivate</Button>
                          ) : (
                            <Button size="sm" variant="primary" disabled={!canActivate} onClick={() => setConfirm({ m, action: 'activate' })}>Activate</Button>
                          )}
                        </div>
                      )}
                      {!m.entitlement && m.priceMonthlyMinor > 0 && <span className="text-[12px] text-ink-3 tabular">{money(m.priceMonthlyMinor)}/mo add-on</span>}
                    </li>
                  );
                })}
              </ul>
            </Panel>
          ))}
        </div>
      )}
      <Dialog
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        title={confirm?.action === 'activate' ? `Activate ${confirm.m.name}?` : `Deactivate ${confirm?.m.name}?`}
        footer={
          <>
            <Button onClick={() => setConfirm(null)}>Cancel</Button>
            <Button variant={confirm?.action === 'activate' ? 'primary' : 'danger'} loading={mutate.isPending} onClick={() => confirm && mutate.mutate(confirm)}>
              {confirm?.action === 'activate' ? 'Activate' : 'Deactivate'}
            </Button>
          </>
        }
      >
        {confirm?.action === 'activate'
          ? 'Its screens appear in the menu for users whose roles include its permissions.'
          : 'Its screens disappear for everyone. All records are kept and come back if you reactivate.'}
      </Dialog>
    </div>
  );
}
