import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { Building2, MapPin, Pencil, Plus, Warehouse as WarehouseIcon } from 'lucide-react';
import { useLayoutEffect, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { type z } from 'zod';
import { branchSchema, warehouseSchema, WAREHOUSE_TYPES } from '@godevsflow/shared/schemas';
import { tenantApi } from '../../lib/api';
import { applyServerErrors, cleared } from '../../lib/forms';
import { useCan } from '../../lib/session';
import { GstinChangeFields, useGstinChange } from './gstin-change';
import { PlanNotes } from './plan-usage';
import { Badge, Button, Dialog, Drawer, EmptyState, ErrorState, Field, Input, Meta, PageHeader, Panel, Select, Skeleton, Table, Td, Th, toast, Tr } from '../../ui';
import type { Branch, Warehouse } from '../types';

const TYPE_LABEL: Record<Warehouse['type'], string> = { store: 'Store', warehouse: 'Warehouse', kitchen: 'Kitchen', transit: 'In transit', production: 'Production' };

type BranchForm = z.input<typeof branchSchema>;

function BranchDrawer({ open, onClose, branch }: { open: boolean; onClose: () => void; branch?: Branch }) {
  const qc = useQueryClient();
  const form = useForm<BranchForm>({ resolver: zodResolver(branchSchema) });
  const { register, handleSubmit, formState, reset, setError, control } = form;
  const change = useGstinChange(branch, { gstin: useWatch({ control, name: 'gstin' }) });
  // Layout effect: the reset re-registers the fields, so it must finish before the drawer accepts input.
  useLayoutEffect(() => {
    if (open)
      reset({
        name: branch?.name ?? '',
        code: branch?.code ?? '',
        gstin: branch?.gstin ?? '',
        phone: branch?.phone ?? '',
        address: { line1: branch?.address?.line1 ?? '', city: branch?.address?.city ?? '', state: branch?.address?.state ?? '', postalCode: branch?.address?.postalCode ?? '' },
      });
  }, [open, branch, reset]);

  const save = handleSubmit(async (v) => {
    try {
      if (branch) await tenantApi.patch(`/branches/${branch.id}`, { ...v, ...cleared(v, ['gstin', 'phone']), ...change.sent });
      else await tenantApi.post('/branches', v);
      change.clear();
      await Promise.all([qc.invalidateQueries({ queryKey: ['branches'] }), qc.invalidateQueries({ queryKey: ['organization', 'gst-registrations'] })]);
      toast.success(branch ? 'Branch updated' : `Branch ${v.name} created`);
      onClose();
    } catch (e) {
      applyServerErrors(e, setError, { gstinFrom: 'gstin' });
    }
  });

  const e = formState.errors;
  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={branch ? `Edit ${branch.name}` : 'New branch'}
      subtitle="A branch is a place you trade from. It can have several stock locations."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save} loading={formState.isSubmitting}>
            {branch ? 'Save changes' : 'Create branch'}
          </Button>
        </>
      }
    >
      <form onSubmit={save} className="flex flex-col gap-4" noValidate>
        <div className="grid grid-cols-[minmax(0,1fr)_140px] gap-3">
          <Field label="Name" error={e.name?.message}>{(p) => <Input {...p} {...register('name')} data-autofocus />}</Field>
          <Field label="Code" error={e.code?.message} hint="Used in document numbers">{(p) => <Input {...p} {...register('code')} className="font-mono uppercase" maxLength={16} />}</Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="GSTIN" optional error={e.gstin?.message} hint="Empty: the organisation’s GSTIN is used">{(p) => <Input {...p} {...register('gstin')} className="font-mono uppercase" maxLength={15} />}</Field>
          <Field label="Phone" optional error={e.phone?.message}>{(p) => <Input {...p} {...register('phone')} type="tel" />}</Field>
        </div>
        {branch && <GstinChangeFields change={change} />}
        <Field label="Address" optional error={e.address?.line1?.message}>{(p) => <Input {...p} {...register('address.line1')} placeholder="Street, building" />}</Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="City" optional>{(p) => <Input {...p} {...register('address.city')} />}</Field>
          <Field label="State" optional>{(p) => <Input {...p} {...register('address.state')} />}</Field>
          <Field label="PIN code" optional>{(p) => <Input {...p} {...register('address.postalCode')} inputMode="numeric" maxLength={6} />}</Field>
        </div>
        <button type="submit" hidden />
      </form>
    </Drawer>
  );
}

type WarehouseForm = z.input<typeof warehouseSchema>;

function WarehouseDrawer({ open, onClose, branch }: { open: boolean; onClose: () => void; branch: Branch }) {
  const qc = useQueryClient();
  const { register, handleSubmit, formState, reset, setError } = useForm<WarehouseForm>({ resolver: zodResolver(warehouseSchema) });
  const { id: forBranch, code: branchCode } = branch;
  useLayoutEffect(() => {
    if (open) reset({ name: '', code: `${branchCode}-`, branchId: forBranch, type: 'store' });
  }, [open, forBranch, branchCode, reset]);
  const save = handleSubmit(async (v) => {
    try {
      await tenantApi.post('/warehouses', v);
      await Promise.all([qc.invalidateQueries({ queryKey: ['warehouses'] }), qc.invalidateQueries({ queryKey: ['branches'] })]);
      toast.success(`${v.name} added to ${branch.name}`);
      onClose();
    } catch (err) {
      applyServerErrors(err, setError);
    }
  });
  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="New stock location"
      subtitle={`In ${branch.name}`}
      width={420}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save} loading={formState.isSubmitting}>Add location</Button>
        </>
      }
    >
      <form onSubmit={save} className="flex flex-col gap-4" noValidate>
        <Field label="Name" error={formState.errors.name?.message}>{(p) => <Input {...p} {...register('name')} data-autofocus placeholder="Back store, cold room…" />}</Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Code" error={formState.errors.code?.message}>{(p) => <Input {...p} {...register('code')} className="font-mono uppercase" maxLength={16} />}</Field>
          <Field label="Type" error={formState.errors.type?.message}>
            {(p) => (
              <Select {...p} {...register('type')}>
                {WAREHOUSE_TYPES.map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
              </Select>
            )}
          </Field>
        </div>
        <button type="submit" hidden />
      </form>
    </Drawer>
  );
}

export function BranchesPage() {
  const can = useCan();
  const qc = useQueryClient();
  const branches = useQuery({ queryKey: ['branches'], queryFn: () => tenantApi.get<{ items: Branch[] }>('/branches') });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drawer, setDrawer] = useState<'new' | 'edit' | 'warehouse' | null>(null);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const selected = branches.data?.items.find((b) => b.id === selectedId) ?? branches.data?.items[0];
  const warehouses = useQuery({
    queryKey: ['warehouses', selected?.id],
    queryFn: () => tenantApi.get<{ items: Warehouse[] }>('/warehouses', { branchId: selected!.id }),
    enabled: Boolean(selected) && can('core.warehouse.view'),
  });
  const archive = useMutation({
    mutationFn: (b: Branch) => tenantApi.patch(`/branches/${b.id}`, { archived: true }),
    onSuccess: async () => {
      setSelectedId(null);
      setConfirmArchive(false);
      await qc.invalidateQueries({ queryKey: ['branches'] });
      toast.success('Branch archived. Its history is kept.');
    },
    onError: (e) => toast.error(e),
  });

  return (
    <div>
      <PageHeader
        title="Branches & warehouses"
        description="Where you trade and where stock is kept."
        actions={can('core.branch.create') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setDrawer('new')}>New branch</Button>}
      />
      <PlanNotes only={['branches', 'warehouses']} />
      {branches.isError ? (
        <Panel><ErrorState error={branches.error} onRetry={() => branches.refetch()} /></Panel>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[300px_1fr]">
          <Panel flush className="self-start">
            {branches.isLoading ? (
              <div className="space-y-4 p-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-8 w-full" />)}</div>
            ) : (
              <ul role="listbox" aria-label="Branches" className="p-1">
                {branches.data!.items.map((b) => (
                  <li key={b.id}>
                    <button
                      role="option"
                      aria-selected={selected?.id === b.id}
                      onClick={() => setSelectedId(b.id)}
                      className={clsx('flex w-full items-center gap-3 rounded-control px-3 py-2.5 text-left transition-colors', selected?.id === b.id ? 'bg-brand-soft' : 'hover:bg-canvas')}
                    >
                      <Building2 className={clsx('size-4 shrink-0', selected?.id === b.id ? 'text-brand' : 'text-ink-3')} strokeWidth={1.75} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{b.name}</span>
                        <span className="block text-[12px] text-ink-3">
                          <span className="font-mono">{b.code}</span> · {b.warehouseCount} location{b.warehouseCount === 1 ? '' : 's'}
                        </span>
                      </span>
                      {b.isDefault && <Badge tone="brand">Default</Badge>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          {selected && (
            <div className="flex flex-col gap-4">
              <Panel
                title={<span className="flex items-center gap-2">{selected.name}<span className="font-mono text-[12px] font-normal text-ink-3">{selected.code}</span></span>}
                actions={
                  <div className="flex gap-1.5">
                    {can('core.branch.edit') && !selected.isDefault && (
                      <Button size="sm" variant="ghost" onClick={() => setConfirmArchive(true)}>Archive</Button>
                    )}
                    {can('core.branch.edit') && <Button size="sm" icon={<Pencil className="size-3.5" />} onClick={() => setDrawer('edit')}>Edit</Button>}
                  </div>
                }
              >
                <Meta
                  items={[
                    ['GSTIN', selected.gstin ? <span className="font-mono">{selected.gstin}</span> : <span className="text-ink-3">Not set — uses organisation GSTIN</span>],
                    ['Phone', selected.phone || <span className="text-ink-3">—</span>],
                    [
                      'Address',
                      [selected.address?.line1, selected.address?.city, selected.address?.state, selected.address?.postalCode].filter(Boolean).join(', ') || (
                        <span className="text-ink-3">No address yet</span>
                      ),
                    ],
                  ]}
                />
              </Panel>
              {can('core.warehouse.view') && (
                <Panel
                  flush
                  title="Stock locations"
                  actions={can('core.warehouse.create') && <Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => setDrawer('warehouse')}>Add location</Button>}
                >
                  {warehouses.isLoading ? (
                    <div className="space-y-3 p-4"><Skeleton className="h-3 w-1/2" /><Skeleton className="h-3 w-1/3" /></div>
                  ) : warehouses.isError ? (
                    <ErrorState error={warehouses.error} onRetry={() => warehouses.refetch()} />
                  ) : warehouses.data!.items.length === 0 ? (
                    <EmptyState icon={<WarehouseIcon className="size-5" />} title="No stock locations" body="Add a store, kitchen or warehouse to hold stock for this branch." />
                  ) : (
                    <Table>
                      <thead><tr><Th>Name</Th><Th>Code</Th><Th>Type</Th></tr></thead>
                      <tbody>
                        {warehouses.data!.items.map((w) => (
                          <Tr key={w.id}>
                            <Td className="font-medium"><span className="flex items-center gap-2"><MapPin className="size-3.5 text-ink-3" />{w.name}</span></Td>
                            <Td className="font-mono text-[13px] text-ink-2">{w.code}</Td>
                            <Td><Badge>{TYPE_LABEL[w.type]}</Badge></Td>
                          </Tr>
                        ))}
                      </tbody>
                    </Table>
                  )}
                </Panel>
              )}
            </div>
          )}
        </div>
      )}
      <BranchDrawer open={drawer === 'new' || drawer === 'edit'} onClose={() => setDrawer(null)} branch={drawer === 'edit' ? selected : undefined} />
      {selected && (
        <Dialog
          open={confirmArchive}
          onClose={() => setConfirmArchive(false)}
          title={`Archive ${selected.name}?`}
          footer={
            <>
              <Button onClick={() => setConfirmArchive(false)}>Keep branch</Button>
              <Button variant="danger" loading={archive.isPending} onClick={() => archive.mutate(selected)}>Archive branch</Button>
            </>
          }
        >
          The branch disappears from menus and pickers. Its documents and history are retained and remain visible in reports.
        </Dialog>
      )}
      {selected && <WarehouseDrawer open={drawer === 'warehouse'} onClose={() => setDrawer(null)} branch={selected} />}
    </div>
  );
}
