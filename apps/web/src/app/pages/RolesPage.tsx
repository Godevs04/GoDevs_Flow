import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { Lock, Plus, ShieldAlert, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { ACTIONS, hasGrant, isPermissionActive, type Action, type ResourceDef } from '@godevsflow/shared/permissions';
import { getModule } from '@godevsflow/shared/modules';
import { tenantApi } from '../../lib/api';
import { useCan, useTenant } from '../../lib/session';
import { Badge, Button, Dialog, Drawer, ErrorState, Field, Input, PageHeader, Panel, Skeleton, toast } from '../../ui';
import type { Role } from '../types';

interface Catalog {
  modules: Record<string, ResourceDef[]>;
  activeModules: string[];
}

const ACTION_LABEL: Record<Action, string> = {
  view: 'View', create: 'Create', edit: 'Edit', delete: 'Delete', approve: 'Approve', reject: 'Reject',
  export: 'Export', print: 'Print', refund: 'Refund', void: 'Void', manage: 'Manage', configure: 'Configure',
};

function PermissionMatrix({ catalog, grants, onChange, readOnly }: { catalog: Catalog; grants: Set<string>; onChange: (next: Set<string>) => void; readOnly: boolean }) {
  const myGrants = useTenant((s) => s.session!.grants);
  // Columns: only actions used by any resource, in canonical order.
  const columns = useMemo(() => ACTIONS.filter((a) => Object.values(catalog.modules).some((rs) => rs.some((r) => r.actions.includes(a)))), [catalog]);
  const toggle = (key: string) => {
    const next = new Set(grants);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    onChange(next);
  };

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-[13px]">
        <thead>
          <tr>
            <th scope="col" className="sticky left-0 z-10 h-9 min-w-[200px] border-b border-line bg-canvas px-4 text-left text-[12px] font-medium text-ink-3">Resource</th>
            {columns.map((a) => (
              <th key={a} scope="col" className="h-9 border-b border-line bg-canvas px-1 text-center text-2xs font-medium text-ink-3">{ACTION_LABEL[a]}</th>
            ))}
          </tr>
        </thead>
        {Object.entries(catalog.modules).map(([moduleId, resources]) => {
          const wildcard = `${moduleId}.*`;
          const full = grants.has(wildcard);
          const on = (r: ResourceDef) => isPermissionActive(catalog.activeModules, `${moduleId}.${r.key}.${r.actions[0]}`);
          const active = resources.some(on);
          const canGrantModule = hasGrant(myGrants, wildcard);
          return (
            <tbody key={moduleId} className={clsx(!active && 'opacity-60')}>
              <tr>
                <th colSpan={columns.length + 1} scope="colgroup" className="border-b border-line bg-panel px-4 pt-4 pb-2 text-left">
                  <div className="flex items-center gap-3">
                    <span className="text-[13px] font-semibold">{getModule(moduleId)?.name ?? moduleId}</span>
                    {!active && <Badge>Module not active</Badge>}
                    <label className={clsx('ml-auto flex items-center gap-1.5 text-[12px] font-normal text-ink-2', (readOnly || !canGrantModule) && 'opacity-50')}>
                      <input type="checkbox" className="size-3.5 accent-brand" checked={full} disabled={readOnly || !canGrantModule} onChange={() => toggle(wildcard)} />
                      Full access
                    </label>
                  </div>
                </th>
              </tr>
              {resources.map((r) => (
                <tr key={r.key} className={clsx('hover:bg-canvas', active && !on(r) && 'opacity-60')}>
                  <th scope="row" className="sticky left-0 border-b border-line bg-inherit px-4 py-2 text-left font-normal">
                    <span className="flex items-center gap-1.5">
                      {r.label}
                      {r.sensitive && <ShieldAlert className="size-3.5 text-warning" aria-label="Sensitive data" />}
                    </span>
                  </th>
                  {columns.map((a) => {
                    if (!r.actions.includes(a)) return <td key={a} className="border-b border-line" />;
                    const key = `${moduleId}.${r.key}.${a}`;
                    const checked = full || grants.has(key);
                    const disabled = readOnly || full || !hasGrant(myGrants, key);
                    return (
                      <td key={a} className="border-b border-line text-center">
                        <input
                          type="checkbox"
                          aria-label={`${r.label}: ${ACTION_LABEL[a]}`}
                          className="size-4 cursor-pointer accent-brand disabled:cursor-not-allowed"
                          checked={checked}
                          disabled={disabled}
                          onChange={() => toggle(key)}
                        />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          );
        })}
      </table>
    </div>
  );
}

function NewRoleDrawer({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (id: string) => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string>();
  useEffect(() => {
    if (open) { setName(''); setDescription(''); setError(undefined); }
  }, [open]);
  const create = useMutation({
    mutationFn: () => tenantApi.post<Role>('/roles', { name, description, permissions: [] }),
    onSuccess: async (r) => {
      await qc.invalidateQueries({ queryKey: ['roles'] });
      onCreated(r.id);
      onClose();
      toast.success(`Role ${r.name} created. Choose its permissions.`);
    },
    onError: (e) => setError(e.message),
  });
  return (
    <Drawer
      open={open}
      onClose={onClose}
      width={420}
      title="New role"
      subtitle="Start empty, then tick the permissions in the matrix."
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={create.isPending} onClick={() => (name.trim().length < 2 ? setError('Enter a role name') : create.mutate())}>Create role</Button></>}
    >
      <div className="flex flex-col gap-4">
        <Field label="Role name" error={error}>{(p) => <Input {...p} value={name} onChange={(e) => setName(e.target.value)} data-autofocus placeholder="e.g. Night shift supervisor" />}</Field>
        <Field label="Description" optional>{(p) => <Input {...p} value={description} onChange={(e) => setDescription(e.target.value)} />}</Field>
      </div>
    </Drawer>
  );
}

export function RolesPage() {
  const can = useCan();
  const qc = useQueryClient();
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => tenantApi.get<{ items: Role[] }>('/roles') });
  const catalog = useQuery({ queryKey: ['permission-catalog'], queryFn: () => tenantApi.get<Catalog>('/permissions/catalog') });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Set<string> | null>(null);
  const [creating, setCreating] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const selected = roles.data?.items.find((r) => r.id === selectedId) ?? roles.data?.items[0];

  useEffect(() => setDraft(null), [selected?.id]);
  const grants = draft ?? new Set(selected?.permissions ?? []);
  const dirty = draft !== null;
  const readOnly = !can('core.role.manage') || Boolean(selected?.locked);

  const save = useMutation({
    mutationFn: () => tenantApi.patch<Role>(`/roles/${selected!.id}`, { permissions: [...grants].sort() }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['roles'] });
      setDraft(null);
      toast.success('Permissions saved. They apply on each user’s next action.');
    },
    onError: (e) => toast.error(e),
  });
  const remove = useMutation({
    mutationFn: () => tenantApi.del(`/roles/${selected!.id}`),
    onSuccess: async () => {
      setConfirmDelete(false);
      setSelectedId(null);
      await qc.invalidateQueries({ queryKey: ['roles'] });
      toast.success('Role deleted');
    },
    onError: (e) => (setConfirmDelete(false), toast.error(e)),
  });

  const error = roles.error ?? catalog.error;
  return (
    <div>
      <PageHeader
        title="Roles & permissions"
        description="A user’s access is the combination of all their roles, limited to their branches."
        actions={can('core.role.manage') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>New role</Button>}
      />
      {error ? (
        <Panel><ErrorState error={error} onRetry={() => (roles.refetch(), catalog.refetch())} /></Panel>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[260px_1fr]">
          <Panel flush className="self-start">
            {roles.isLoading ? (
              <div className="space-y-4 p-4">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-4 w-full" />)}</div>
            ) : (
              <ul role="listbox" aria-label="Roles" className="p-1">
                {roles.data!.items.map((r) => (
                  <li key={r.id}>
                    <button
                      role="option"
                      aria-selected={selected?.id === r.id}
                      onClick={() => setSelectedId(r.id)}
                      className={clsx('flex w-full items-center gap-2 rounded-control px-3 py-2 text-left', selected?.id === r.id ? 'bg-brand-soft' : 'hover:bg-canvas')}
                    >
                      <span className="min-w-0 flex-1 truncate font-medium">{r.name}</span>
                      {r.locked && <Lock className="size-3.5 text-ink-3" aria-label="Locked" />}
                      <span className="text-[12px] text-ink-3 tabular" title="Users with this role">{r.userCount}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          {selected && (
            <Panel
              flush
              title={
                <span className="flex items-center gap-2">
                  {selected.name}
                  {selected.system ? <Badge>Built-in</Badge> : <Badge tone="brand">Custom</Badge>}
                </span>
              }
              actions={
                <div className="flex items-center gap-1.5">
                  {!selected.system && can('core.role.manage') && (
                    <Button size="sm" variant="ghost" icon={<Trash2 className="size-3.5" />} onClick={() => setConfirmDelete(true)}>Delete</Button>
                  )}
                  {dirty && <Button size="sm" onClick={() => setDraft(null)}>Discard</Button>}
                  {!readOnly && <Button size="sm" variant="primary" disabled={!dirty} loading={save.isPending} onClick={() => save.mutate()}>Save permissions</Button>}
                </div>
              }
            >
              {selected.description && <p className="border-b border-line px-4 py-2.5 text-[13px] text-ink-3">{selected.description}</p>}
              {selected.locked ? (
                <div className="flex items-center gap-2 px-4 py-6 text-[13px] text-ink-2">
                  <Lock className="size-4 text-ink-3" /> The Owner role always has full access to every activated module and cannot be changed.
                </div>
              ) : catalog.isLoading ? (
                <div className="space-y-3 p-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-4 w-full" />)}</div>
              ) : (
                <PermissionMatrix catalog={catalog.data!} grants={grants} onChange={setDraft} readOnly={readOnly} />
              )}
            </Panel>
          )}
        </div>
      )}
      <NewRoleDrawer open={creating} onClose={() => setCreating(false)} onCreated={setSelectedId} />
      <Dialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title={`Delete ${selected?.name}?`}
        tone="danger"
        footer={<><Button onClick={() => setConfirmDelete(false)}>Cancel</Button><Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate()}>Delete role</Button></>}
      >
        {selected?.userCount ? `${selected.userCount} user(s) still have this role. Reassign them first.` : 'Nobody has this role. This cannot be undone.'}
      </Dialog>
    </div>
  );
}
