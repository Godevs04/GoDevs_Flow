import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, TicketPercent } from 'lucide-react';
import { useState } from 'react';
import { ApiError, tenantApi } from '../../../lib/api';
import { date, money } from '../../../lib/format';
import { useCan } from '../../../lib/session';
import { Badge, Button, Checkbox, Drawer, EmptyState, ErrorState, Field, Input, MoneyInput, PageHeader, Panel, SearchInput, Select, Table, TableSkeleton, Td, Th, toast, useDebounced, type Tone } from '../../../ui';

interface Coupon { _id: string; code: string; description?: string; kind: 'percent' | 'flat'; rate: number; flatMinor: number; maxDiscountMinor: number; minOrderMinor: number; validFrom?: string; validTo?: string; usageLimit: number; perCustomerLimit: number; usedCount: number; active: boolean; state: 'live' | 'inactive' | 'expired' | 'scheduled' | 'exhausted' }

const STATE: Record<Coupon['state'], { label: string; tone: Tone }> = { live: { label: 'Live', tone: 'positive' }, scheduled: { label: 'Scheduled', tone: 'info' }, expired: { label: 'Expired', tone: 'neutral' }, exhausted: { label: 'Fully used', tone: 'warning' }, inactive: { label: 'Off', tone: 'neutral' } };

const localDay = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const offer = (c: Coupon) => (c.kind === 'percent' ? `${c.rate / 100}% off${c.maxDiscountMinor ? ` up to ${money(c.maxDiscountMinor)}` : ''}` : `${money(c.flatMinor)} off`);

export function CouponsPage() {
  const can = useCan();
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<Coupon | 'new' | null>(null);
  const dq = useDebounced(q);
  const list = useQuery({ queryKey: ['coupons', dq], queryFn: () => tenantApi.get<{ items: Coupon[] }>('/coupons', { q: dq }) });
  const items = list.data?.items ?? [];
  return (
    <>
      <PageHeader title="Coupons" description="Codes shoppers enter at checkout. Discounts are worked out on the server and shown on the GST invoice; shipping is never discounted."
        actions={can('ecommerce.coupon.manage') && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>New coupon</Button>} />
      <Panel flush>
        <div className="border-b border-line px-4 py-3"><SearchInput value={q} onChange={setQ} placeholder="Code or description" /></div>
        {list.isLoading ? <TableSkeleton cols={6} />
          : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} />
          : !items.length ? <EmptyState icon={<TicketPercent className="size-6" />} title={q ? `No coupon matches “${q}”` : 'No coupons yet'} body="Create festive or first-order codes with a percentage or flat discount, a validity window and usage limits." action={can('ecommerce.coupon.manage') && <Button variant="primary" onClick={() => setEditing('new')}>New coupon</Button>} />
          : (
            <Table>
              <thead><tr><Th>Code</Th><Th>Offer</Th><Th>Minimum order</Th><Th>Valid</Th><Th align="right">Redeemed</Th><Th>Status</Th></tr></thead>
              <tbody>
                {items.map((c) => (
                  <tr key={c._id} tabIndex={can('ecommerce.coupon.manage') ? 0 : -1} onClick={() => can('ecommerce.coupon.manage') && setEditing(c)} onKeyDown={(e) => e.key === 'Enter' && can('ecommerce.coupon.manage') && setEditing(c)} className={can('ecommerce.coupon.manage') ? 'cursor-pointer hover:bg-brand-soft/40 focus-visible:bg-brand-soft focus-visible:outline-none' : ''}>
                    <Td><span className="rounded-[7px] border border-dashed border-brand/40 bg-brand-soft/50 px-2 py-0.5 font-mono text-[12.5px] font-semibold text-brand-strong">{c.code}</span>{c.description && <span className="mt-0.5 block text-2xs text-ink-3">{c.description}</span>}</Td>
                    <Td className="font-medium">{offer(c)}</Td>
                    <Td className="text-ink-2">{c.minOrderMinor ? money(c.minOrderMinor) : '—'}</Td>
                    <Td className="whitespace-nowrap text-ink-2">{c.validFrom || c.validTo ? `${c.validFrom ? date(c.validFrom) : 'now'} – ${c.validTo ? date(c.validTo) : 'open'}` : 'Always'}</Td>
                    <Td align="right">{c.usedCount}{c.usageLimit ? <span className="text-ink-3"> / {c.usageLimit}</span> : ''}{c.perCustomerLimit ? <span className="block text-2xs text-ink-3">{c.perCustomerLimit} per customer</span> : null}</Td>
                    <Td><Badge tone={STATE[c.state].tone}>{STATE[c.state].label}</Badge></Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
      </Panel>
      {editing && <CouponDrawer coupon={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function CouponDrawer({ coupon, onClose }: { coupon: Coupon | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [c, setC] = useState({
    code: coupon?.code ?? '', description: coupon?.description ?? '', kind: coupon?.kind ?? 'percent', rate: coupon?.rate ?? 1000, flatMinor: coupon?.flatMinor ?? 0, maxDiscountMinor: coupon?.maxDiscountMinor ?? 0, minOrderMinor: coupon?.minOrderMinor ?? 0,
    validFrom: localDay(coupon?.validFrom), validTo: localDay(coupon?.validTo), usageLimit: coupon?.usageLimit ?? 0, perCustomerLimit: coupon?.perCustomerLimit ?? 1, active: coupon?.active ?? true,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (p: Partial<typeof c>) => setC({ ...c, ...p });
  const save = useMutation({
    mutationFn: () => {
      const body = { ...c, description: c.description || undefined, validFrom: c.validFrom || undefined, validTo: c.validTo || undefined };
      return coupon ? tenantApi.patch(`/coupons/${coupon._id}`, body) : tenantApi.post('/coupons', body);
    },
    onSuccess: () => (toast.success(`Coupon ${c.code.toUpperCase()} saved`), qc.invalidateQueries({ queryKey: ['coupons'] }), onClose()),
    onError: (e) => (e instanceof ApiError && e.details?.fields ? setErrors(e.details.fields) : undefined, toast.error(e)),
  });
  return (
    <Drawer open onClose={onClose} width={480} title={coupon ? `Edit ${coupon.code}` : 'New coupon'} subtitle={coupon ? `Redeemed ${coupon.usedCount} times` : 'Shoppers type the code at checkout.'}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>Save coupon</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Code" error={errors.code} className="col-span-2">{(f) => <Input {...f} value={c.code} onChange={(e) => set({ code: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '') })} placeholder="PONGAL10" className="font-mono" />}</Field>
        <Field label="Description" optional className="col-span-2">{(f) => <Input {...f} value={c.description} onChange={(e) => set({ description: e.target.value })} placeholder="Pongal festive offer" />}</Field>
        <Field label="Discount type">{(f) => <Select {...f} value={c.kind} onChange={(e) => set({ kind: e.target.value as 'percent' | 'flat' })}><option value="percent">Percentage</option><option value="flat">Flat amount</option></Select>}</Field>
        {c.kind === 'percent'
          ? <Field label="Percent off" error={errors.rate}>{(f) => <Input {...f} type="number" min={1} max={90} step={0.5} value={c.rate / 100} onChange={(e) => set({ rate: Math.round((Number(e.target.value) || 0) * 100) })} />}</Field>
          : <Field label="Amount off" error={errors.flatMinor}>{(f) => <MoneyInput {...f} value={c.flatMinor || null} onChange={(v) => set({ flatMinor: v ?? 0 })} />}</Field>}
        {c.kind === 'percent' && <Field label="Maximum discount" optional hint="Empty = no cap">{(f) => <MoneyInput {...f} value={c.maxDiscountMinor || null} onChange={(v) => set({ maxDiscountMinor: v ?? 0 })} />}</Field>}
        <Field label="Minimum order" optional>{(f) => <MoneyInput {...f} value={c.minOrderMinor || null} onChange={(v) => set({ minOrderMinor: v ?? 0 })} />}</Field>
        <Field label="Valid from" optional>{(f) => <Input {...f} type="date" value={c.validFrom} onChange={(e) => set({ validFrom: e.target.value })} />}</Field>
        <Field label="Valid until" optional error={errors.validTo}>{(f) => <Input {...f} type="date" value={c.validTo} onChange={(e) => set({ validTo: e.target.value })} />}</Field>
        <Field label="Total uses" optional hint="0 = unlimited">{(f) => <Input {...f} type="number" min={0} value={c.usageLimit} onChange={(e) => set({ usageLimit: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} />}</Field>
        <Field label="Uses per customer" optional hint="By mobile number; 0 = unlimited">{(f) => <Input {...f} type="number" min={0} value={c.perCustomerLimit} onChange={(e) => set({ perCustomerLimit: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} />}</Field>
        <Checkbox className="col-span-2" checked={c.active} onChange={(e) => set({ active: e.target.checked })} label="Active" description="Switch off to stop new redemptions immediately." />
      </div>
    </Drawer>
  );
}
