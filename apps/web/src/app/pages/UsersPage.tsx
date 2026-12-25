import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, UserRound } from 'lucide-react';
import { useEffect, useLayoutEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { experienceFor } from '@godevsflow/shared/industry';
import { emailSchema, passwordSchema } from '@godevsflow/shared/schemas';
import { tenantApi } from '../../lib/api';
import { applyServerErrors } from '../../lib/forms';
import { initials, relative, countOf } from '../../lib/format';
import { useCan, useTenant } from '../../lib/session';
import { PlanNotes } from './plan-usage';
import { Badge, Button, Checkbox, Drawer, EmptyState, ErrorState, Field, Input, PageHeader, Panel, PasswordInput, Select, StatusDot, Table, TableSkeleton, Td, Th, toast, Tr } from '../../ui';
import type { Branch, Paged, Role, UserRow } from '../types';

const baseShape = {
  name: z.string().trim().min(2, 'Enter a name').max(100),
  phone: z.string().trim().max(20).optional(),
  roleIds: z.array(z.string()).min(1, 'Choose at least one role'),
  allBranches: z.boolean(),
  branchIds: z.array(z.string()),
  status: z.enum(['active', 'disabled']),
};
const createSchema = z
  .object({ ...baseShape, email: emailSchema, password: passwordSchema })
  .refine((v) => v.allBranches || v.branchIds.length > 0, { path: ['branchIds'], message: 'Choose at least one branch or allow all' });
const editSchema = z
  .object({ ...baseShape, email: z.string().optional(), password: z.string().optional() })
  .refine((v) => v.allBranches || v.branchIds.length > 0, { path: ['branchIds'], message: 'Choose at least one branch or allow all' });
type FormValues = z.input<typeof createSchema>;

/** Roles a business of this kind usually hands out come first. */
function usualFirst(roles: Role[], industry?: string) {
  const usual = experienceFor(industry)?.roles ?? [];
  const place = (r: Role) => (usual.includes(r.key) ? usual.indexOf(r.key) : usual.length);
  return [...roles].sort((a, b) => place(a) - place(b));
}

function UserDrawer({ open, onClose, user, roles, branches }: { open: boolean; onClose: () => void; user?: UserRow; roles: Role[]; branches: Branch[] }) {
  const qc = useQueryClient();
  const me = useTenant((s) => s.session!.user.id);
  const industry = useTenant((s) => s.session!.organization.industry);
  const { register, handleSubmit, formState, reset, setError, watch } = useForm<FormValues>({ resolver: zodResolver(user ? (editSchema as unknown as typeof createSchema) : createSchema) });
  // Layout effect: the reset re-registers the fields, so it must finish before the drawer accepts input.
  useLayoutEffect(() => {
    if (open)
      reset({
        name: user?.name ?? '', email: user?.email ?? '', phone: user?.phone ?? '', password: '',
        roleIds: user?.roleIds ?? [], allBranches: user?.branchAccess.all ?? false, branchIds: user?.branchAccess.branchIds ?? [],
        status: user?.status ?? 'active',
      });
  }, [open, user, reset]);
  const allBranches = watch('allBranches');

  const save = handleSubmit(async (v) => {
    const branchAccess = { all: v.allBranches, branchIds: v.allBranches ? [] : v.branchIds };
    try {
      if (user) {
        await tenantApi.patch(`/users/${user.id}`, { name: v.name, phone: v.phone, roleIds: v.roleIds, branchAccess, ...(user.id !== me ? { status: v.status } : {}) });
      } else {
        await tenantApi.post('/users', { name: v.name, email: v.email, phone: v.phone, password: v.password, roleIds: v.roleIds, branchAccess });
      }
      await qc.invalidateQueries({ queryKey: ['users'] });
      await qc.invalidateQueries({ queryKey: ['roles'] });
      toast.success(user ? `${v.name} updated` : `${v.name} can now sign in`);
      onClose();
    } catch (e) {
      applyServerErrors(e, setError, { branchAccess: 'branchIds' });
    }
  });

  const e = formState.errors;
  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={user ? user.name : 'Add a team member'}
      subtitle={user ? user.email : 'They sign in with this email and the password you set.'}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save} loading={formState.isSubmitting}>{user ? 'Save changes' : 'Add user'}</Button>
        </>
      }
    >
      <form onSubmit={save} className="flex flex-col gap-5" noValidate>
        <div className="flex flex-col gap-4">
          <Field label="Full name" error={e.name?.message}>{(p) => <Input {...p} {...register('name')} data-autofocus />}</Field>
          {!user && (
            <>
              <Field label="Email" error={e.email?.message}>{(p) => <Input {...p} {...register('email')} type="email" autoComplete="off" />}</Field>
              <Field label="Initial password" error={e.password?.message} hint="Share it securely. At least 10 characters with a letter and a number.">
                {(p) => <PasswordInput {...p} {...register('password')} autoComplete="new-password" />}
              </Field>
            </>
          )}
          <Field label="Phone" optional error={e.phone?.message}>{(p) => <Input {...p} {...register('phone')} type="tel" />}</Field>
        </div>

        <fieldset>
          <legend className="text-[13px] font-medium text-ink-2">Roles</legend>
          <div className="mt-2 grid grid-cols-1 gap-2 rounded-control border border-line p-3 sm:grid-cols-2">
            {usualFirst(roles.filter((r) => r.key !== 'owner'), industry).map((r) => (
              <Checkbox key={r.id} value={r.id} {...register('roleIds')} label={r.name} description={r.system ? undefined : 'Custom role'} />
            ))}
          </div>
          {e.roleIds && <p role="alert" className="mt-1 text-[12px] text-danger">{e.roleIds.message}</p>}
        </fieldset>

        <fieldset>
          <legend className="text-[13px] font-medium text-ink-2">Branch access</legend>
          <div className="mt-2 rounded-control border border-line p-3">
            <Checkbox {...register('allBranches')} label="All branches" description="Including branches added later" />
            {!allBranches && (
              <div className="anim-fade mt-3 grid grid-cols-1 gap-2 border-t border-line pt-3 sm:grid-cols-2">
                {branches.map((b) => <Checkbox key={b.id} value={b.id} {...register('branchIds')} label={`${b.name}`} description={b.code} />)}
              </div>
            )}
          </div>
          {e.branchIds && <p role="alert" className="mt-1 text-[12px] text-danger">{e.branchIds.message}</p>}
        </fieldset>

        {user && user.id !== me && (
          <Field label="Status" hint="Disabled users are signed out everywhere immediately.">
            {(p) => (
              <Select {...p} {...register('status')}>
                <option value="active">Active</option>
                <option value="disabled">Disabled</option>
              </Select>
            )}
          </Field>
        )}
        <button type="submit" hidden />
      </form>
    </Drawer>
  );
}

export function UsersPage() {
  const can = useCan();
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<UserRow | 'new' | null>(null);
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(q);
      setPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  const users = useQuery({
    queryKey: ['users', { page, q: search, status }],
    queryFn: () => tenantApi.get<Paged<UserRow>>('/users', { page, pageSize: 25, q: search, status }),
    placeholderData: keepPreviousData,
  });
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => tenantApi.get<{ items: Role[] }>('/roles'), enabled: can('core.role.view') });
  const branches = useQuery({ queryKey: ['branches'], queryFn: () => tenantApi.get<{ items: Branch[] }>('/branches'), enabled: can('core.branch.view') });
  const roleName = new Map((roles.data?.items ?? []).map((r) => [r.id, r.name]));
  const branchCode = new Map((branches.data?.items ?? []).map((b) => [b.id, b.code]));
  const pages = users.data ? Math.max(1, Math.ceil(users.data.total / users.data.pageSize)) : 1;

  return (
    <div>
      <PageHeader
        title="Users"
        description="People who can sign in to this organisation."
        actions={can('core.user.create') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEditing('new')} disabled={!roles.data || !branches.data}>Add user</Button>}
      />
      <PlanNotes only={['users']} />
      <Panel flush>
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          <div className="relative w-full max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ink-3" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or email" aria-label="Search users" className="pl-8" />
          </div>
          <Select value={status} onChange={(e) => (setStatus(e.target.value), setPage(1))} aria-label="Filter by status" className="w-36">
            <option value="">All statuses</option>
            <option value="active">Active</option>
            <option value="disabled">Disabled</option>
          </Select>
          {users.data && <span className="ml-auto text-[12px] text-ink-3 tabular">{countOf(users.data.total, 'user')}</span>}
        </div>
        {users.isLoading ? (
          <TableSkeleton cols={4} />
        ) : users.isError ? (
          <ErrorState error={users.error} onRetry={() => users.refetch()} />
        ) : users.data!.items.length === 0 ? (
          <EmptyState icon={<UserRound className="size-5" />} title={search || status ? 'No users match these filters' : 'No users yet'} body={search ? 'Try a different name or email.' : undefined} />
        ) : (
          <Table>
            <thead>
              <tr><Th>Name</Th><Th>Roles</Th><Th>Branches</Th><Th>Last sign-in</Th><Th>Status</Th></tr>
            </thead>
            <tbody>
              {users.data!.items.map((u) => (
                <Tr key={u.id} onClick={can('core.user.edit') && roles.data && branches.data ? () => setEditing(u) : undefined}>
                  <Td>
                    <span className="flex items-center gap-2.5">
                      <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-sunken text-2xs font-semibold text-ink-2">{initials(u.name)}</span>
                      <span className="min-w-0">
                        <span className="block font-medium">{u.name}</span>
                        <span className="block text-[12px] text-ink-3">{u.email}</span>
                      </span>
                    </span>
                  </Td>
                  <Td><span className="flex flex-wrap gap-1">{u.roleIds.map((r) => <Badge key={r}>{roleName.get(r) ?? '…'}</Badge>)}</span></Td>
                  <Td className="text-[13px] text-ink-2">{u.branchAccess.all ? 'All branches' : u.branchAccess.branchIds.map((b) => branchCode.get(b) ?? '…').join(', ')}</Td>
                  <Td className="text-[13px] text-ink-2">{u.lastLoginAt ? relative(u.lastLoginAt) : <span className="text-ink-3">Never</span>}</Td>
                  <Td>
                    <span className="flex items-center gap-1.5 text-[13px]">
                      <StatusDot tone={u.status === 'active' ? 'positive' : 'neutral'} />
                      {u.status === 'active' ? 'Active' : 'Disabled'}
                    </span>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
        {pages > 1 && (
          <div className="flex items-center justify-end gap-2 border-t border-line px-3 py-2 text-[13px]">
            <span className="text-ink-3 tabular">Page {page} of {pages}</span>
            <Button size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
            <Button size="sm" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Next</Button>
          </div>
        )}
      </Panel>
      {roles.data && branches.data && (
        <UserDrawer
          open={editing !== null}
          onClose={() => setEditing(null)}
          user={editing && editing !== 'new' ? editing : undefined}
          roles={roles.data.items}
          branches={branches.data.items}
        />
      )}
    </div>
  );
}
