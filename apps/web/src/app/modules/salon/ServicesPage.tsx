import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Scissors } from 'lucide-react';
import { useEffect, useState } from 'react';
import { slabsWith, gstRule } from '@godevsflow/shared/billing';
import { ApiError, tenantApi } from '../../../lib/api';
import { money } from '../../../lib/format';
import { useCan } from '../../../lib/session';
import { Badge, Button, Dialog, EmptyState, ErrorState, Field, Input, MoneyInput, PageHeader, Panel, SearchInput, Select, Table, TableSkeleton, Td, Th, Tr, pct, toast } from '../../../ui';
import { useSalonServices, type SalonService } from './shared';

export function SalonServicesPage() {
  const can = useCan();
  const list = useSalonServices();
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<SalonService | 'new' | null>(null);
  const items = (list.data?.items ?? []).filter((s) => s.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <>
      <PageHeader title="Service menu" description="What the salon offers: duration (sets the booking length), price including GST, and the stylist's commission on each service."
        meta={list.data && <Badge tone="brand">{list.data.items.length} services</Badge>}
        actions={can('salon.service.manage') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEdit('new')}>Add service</Button>} />
      <div className="mb-3"><SearchInput value={q} onChange={setQ} placeholder="Find a service" /></div>
      <Panel flush>
        {list.isLoading ? <TableSkeleton cols={6} /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !items.length ? (
          <EmptyState icon={<Scissors className="size-6" />} title={q ? 'No service matches' : 'No services yet'} body={q ? undefined : 'Add haircuts, colour, facials, spa treatments and so on.'} action={!q && can('salon.service.manage') && <Button variant="primary" onClick={() => setEdit('new')}>Add service</Button>} />
        ) : (
          <Table>
            <thead><tr><Th>Service</Th><Th align="right">Duration</Th><Th align="right">Price (incl. GST)</Th><Th align="right">GST</Th><Th>SAC</Th><Th align="right">Commission</Th><Th /></tr></thead>
            <tbody>{items.map((s) => (
              <Tr key={s.id}>
                <Td className="font-medium">{s.name}<span className="ml-2 font-mono text-2xs text-ink-3">{s.sku}</span></Td>
                <Td align="right">{s.minutes} min</Td>
                <Td align="right" className="tabular">{money(s.salePriceMinor)}</Td>
                <Td align="right">{pct(s.taxRate)}</Td>
                <Td className="tabular">{s.hsn ?? '—'}</Td>
                <Td align="right">{s.commissionRate != null ? pct(s.commissionRate) : <span className="text-ink-3">stylist's rate</span>}</Td>
                <Td align="right">{can('salon.service.manage') && <Button size="sm" variant="ghost" onClick={() => setEdit(s)}>Edit</Button>}</Td>
              </Tr>
            ))}</tbody>
          </Table>
        )}
      </Panel>
      <ServiceDialog state={edit} onClose={() => setEdit(null)} />
    </>
  );
}

function ServiceDialog({ state, onClose }: { state: SalonService | 'new' | null; onClose: () => void }) {
  const qc = useQueryClient();
  const s = state && state !== 'new' ? state : null;
  const [f, setF] = useState({ name: '', minutes: '30', taxRate: String(gstRule('usual').rate), sac: '999721', commission: '' });
  const [price, setPrice] = useState<number | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!state) return;
    setErrors({});
    setF(s ? { name: s.name, minutes: String(s.minutes), taxRate: String(s.taxRate), sac: s.hsn ?? '', commission: s.commissionRate != null ? String(s.commissionRate / 100) : '' } : { name: '', minutes: '30', taxRate: String(gstRule('usual').rate), sac: '999721', commission: '' });
    setPrice(s?.salePriceMinor ?? null);
  }, [state]); // eslint-disable-line react-hooks/exhaustive-deps
  const commission = f.commission.trim() === '' ? null : Math.round(Number(f.commission) * 100);
  const save = useMutation({
    mutationFn: () => s
      ? tenantApi.patch(`/salon/services/${s.id}`, { priceMinor: price ?? 0, minutes: Number(f.minutes), taxRate: Number(f.taxRate), commissionRate: commission })
      : tenantApi.post('/salon/services', { name: f.name, priceMinor: price ?? 0, minutes: Number(f.minutes), taxRate: Number(f.taxRate), sac: f.sac, commissionRate: commission ?? undefined }),
    onSuccess: () => { toast.success('Saved'); void qc.invalidateQueries({ queryKey: ['salon-services'] }); onClose(); },
    onError: (e) => { if (e instanceof ApiError && e.details?.fields) setErrors(e.details.fields); toast.error(e); },
  });
  if (!state) return null;
  return (
    <Dialog open onClose={onClose} title={s ? s.name : 'Add a service'}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={(!s && f.name.trim().length < 2) || price == null || (commission != null && (isNaN(commission) || commission < 0 || commission > 10_000))} loading={save.isPending} onClick={() => save.mutate()}>Save</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        {!s && <Field label="Name" className="col-span-2" error={errors.name}>{(p) => <Input {...p} autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />}</Field>}
        <Field label="Duration" error={errors.minutes}>{(p) => <Select {...p} value={f.minutes} onChange={(e) => setF({ ...f, minutes: e.target.value })}>{[15, 20, 30, 45, 60, 75, 90, 120, 150, 180, 240].map((m) => <option key={m} value={m}>{m} min</option>)}</Select>}</Field>
        <Field label="Price incl. GST" error={errors.priceMinor}>{(p) => <MoneyInput {...p} value={price} onChange={setPrice} />}</Field>
        <Field label="GST rate">{(p) => <Select {...p} value={f.taxRate} onChange={(e) => setF({ ...f, taxRate: e.target.value })}>{slabsWith(Number(f.taxRate)).map((r) => <option key={r} value={r}>{r / 100}%</option>)}</Select>}</Field>
        {!s && <Field label="SAC" error={errors.sac}>{(p) => <Input {...p} inputMode="numeric" value={f.sac} onChange={(e) => setF({ ...f, sac: e.target.value })} />}</Field>}
        <Field label="Commission %" optional hint="Blank uses each stylist's own rate" className={s ? '' : 'col-span-2'} error={errors.commissionRate}>{(p) => <Input {...p} inputMode="decimal" value={f.commission} placeholder="e.g. 12.5" onChange={(e) => setF({ ...f, commission: e.target.value })} />}</Field>
      </div>
    </Dialog>
  );
}
