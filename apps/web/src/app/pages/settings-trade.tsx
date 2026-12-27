import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { experienceFor, REFUND_METHODS, SIZE_SYSTEMS, USUAL_SIZES, type TradeConfig } from '@godevsflow/shared/industry';
import { ApiError, tenantApi } from '../../lib/api';
import { useCan, useTenant } from '../../lib/session';
import { Button, Checkbox, Dialog, ErrorState, Field, Input, Panel, Select, Skeleton, toast } from '../../ui';
import { useSizeRuns, type SizeRun } from '../modules/stock/sizes';

const METHOD = { cash: 'Cash', upi: 'UPI', card: 'Card', bank: 'Bank transfer', store_credit: 'Store credit' } as const;
/** Goods that come back, dates of batches and shoe sizes. A business that never opens this works as before. */
export function TradeSettingsPanel() {
  const can = useCan();
  const qc = useQueryClient();
  const editable = can('core.organization.configure');
  const shoes = experienceFor(useTenant((s) => s.session?.organization.industry))?.newItem.details === 'footwear';
  const q = useQuery({ queryKey: ['business-settings'], queryFn: () => tenantApi.get<{ tradeConfig: TradeConfig }>('/settings/business') });
  const [d, setD] = useState<TradeConfig | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [days, setDays] = useState('');
  // A server one version behind (while a release is running) does not send these rules yet: the panel waits then.
  useEffect(() => { if (q.data?.tradeConfig?.expiryNotices) { setD(q.data.tradeConfig); setDays(q.data.tradeConfig.expiryNotices.days.join(', ')); } }, [q.data]);
  const save = useMutation({
    mutationFn: () => tenantApi.patch('/settings/business', { tradeConfig: { ...d!, returns: { ...d!.returns, reasons: d!.returns.reasons.map((r) => r.trim()).filter(Boolean) } } }),
    onSuccess: () => { setErrors({}); toast.success('Rules saved'); void qc.invalidateQueries({ queryKey: ['business-settings'] }); void qc.invalidateQueries({ queryKey: ['trade-rules'] }); },
    onError: (e) => { if (e instanceof ApiError && e.details?.fields) setErrors(e.details.fields); toast.error(e); },
  });
  if (q.isError) return <Panel title="Returns, dates and sizes" className="mt-4"><ErrorState error={q.error} onRetry={() => q.refetch()} /></Panel>;
  const r = d?.returns;
  const setR = (p: Partial<TradeConfig['returns']>) => setD((x) => x && { ...x, returns: { ...x.returns, ...p } });
  const number = (v: string) => (v.trim() === '' ? null : Math.max(0, Math.floor(Number(v) || 0)));
  const dirty = Boolean(d && q.data && JSON.stringify(d) !== JSON.stringify(q.data.tradeConfig));
  return (
    <Panel title="Returns, dates and sizes" className="mt-4" actions={editable && <Button size="sm" variant="primary" disabled={!dirty} loading={save.isPending} onClick={() => save.mutate()}>Save rules</Button>}>
      {!d || !r ? <Skeleton className="h-40 w-full" /> : (
        <fieldset disabled={!editable} className="grid grid-cols-1 gap-x-5 gap-y-4 md:grid-cols-3">
          <Field label="Goods are taken back within (days)" optional hint="Blank: no limit. Later needs a manager." error={errors['tradeConfig.returns.days']}>{(f) => <Input {...f} type="number" min={0} value={r.days ?? ''} onChange={(e) => setR({ days: number(e.target.value) })} />}</Field>
          <Field label="A batch expires soon from (days)" error={errors['tradeConfig.nearExpiryDays']}>{(f) => <Input {...f} type="number" min={1} max={365} value={d.nearExpiryDays} onChange={(e) => setD({ ...d, nearExpiryDays: Number(e.target.value) || 0 })} />}</Field>
          <Field label="Goods must still keep for (days) when received" optional hint="Blank: no check. 0: expired goods are refused." error={errors['tradeConfig.minDaysOnReceipt']}>{(f) => <Input {...f} type="number" min={0} value={d.minDaysOnReceipt ?? ''} onChange={(e) => setD({ ...d, minDaysOnReceipt: number(e.target.value) })} />}</Field>
          <Checkbox className="md:col-span-3" checked={r.inspect} onChange={(e) => setR({ inspect: e.target.checked })} label="Goods that come back must be looked at" description="The person says for each item whether it is fit for sale, damaged or to be checked." />
          <Checkbox className="md:col-span-3" checked={r.otherBranch} onChange={(e) => setR({ otherBranch: e.target.checked })} label="Goods may come back at another branch" description="Only between branches with the same GST registration." />
          <fieldset className="md:col-span-3"><legend className="mb-2 text-[13px] font-medium">Money may be given back as</legend>
            <div className="flex flex-wrap gap-x-5 gap-y-2">{REFUND_METHODS.map((m) => <Checkbox key={m} checked={r.methods.includes(m)} onChange={(e) => setR({ methods: REFUND_METHODS.filter((x) => (x === m ? e.target.checked : r.methods.includes(x))) })} label={METHOD[m]} />)}</div>
            {errors['tradeConfig.returns.methods'] && <p role="alert" className="mt-1 text-[12.5px] text-danger">{errors['tradeConfig.returns.methods']}</p>}
          </fieldset>
          <Field label="Reasons to choose from" optional className="md:col-span-3" hint="With commas between them. Another reason may still be typed.">{(f) => <Input {...f} value={r.reasons.join(', ')} onChange={(e) => setR({ reasons: e.target.value.split(',').map((x) => x.replace(/^ /, '')) })} />}</Field>
          <Checkbox className="md:col-span-3" checked={d.expiryNotices.enabled} onChange={(e) => setD({ ...d, expiryNotices: { ...d.expiryNotices, enabled: e.target.checked } })} label="Send notices about batches that expire" description="Once per batch for each step. Who is told is chosen under Batches & expiry, Notices." />
          {d.expiryNotices.enabled && <>
            <Field label="Days before the last day" hint="With commas between them, up to six" error={errors['tradeConfig.expiryNotices.days']}>{(f) => <Input {...f} inputMode="numeric" value={days} onChange={(e) => { setDays(e.target.value); setD({ ...d, expiryNotices: { ...d.expiryNotices, days: [...new Set(e.target.value.split(',').map((x) => Math.floor(Number(x))).filter((n) => n > 0))].sort((a, b) => b - a) } }); }} />}</Field>
            <Checkbox className="self-center md:col-span-2" checked={d.expiryNotices.onExpiry} onChange={(e) => setD({ ...d, expiryNotices: { ...d.expiryNotices, onExpiry: e.target.checked } })} label="And once more when the last day is over" />
          </>}
          {can('wholesale.dealer.view') && <Checkbox className="md:col-span-3" checked={d.wholesale.approvePrices} onChange={(e) => setD({ ...d, wholesale: { ...d.wholesale, approvePrices: e.target.checked } })} label="Changes of price lists need approval" description="A change waits until somebody who may approve prices says yes. Until then the old prices count." />}
          {shoes && <Field label="Shoe sizes are in" hint="For new designs. Each design can have its own.">{(f) => <Select {...f} value={d.sizeSystem} onChange={(e) => setD({ ...d, sizeSystem: e.target.value as TradeConfig['sizeSystem'] })}>{SIZE_SYSTEMS.map((s) => <option key={s}>{s}</option>)}</Select>}</Field>}
        </fieldset>
      )}
      {shoes && d && <SizeRuns system={d.sizeSystem} />}
    </Panel>
  );
}

/** Usual mixes: how many of each size are in one carton. */
function SizeRuns({ system }: { system: TradeConfig['sizeSystem'] }) {
  const qc = useQueryClient();
  const can = useCan();
  const may = can('catalog.product.edit');
  const q = useSizeRuns();
  const [edit, setEdit] = useState<{ id?: string; name: string; text: string } | null>(null);
  const sizes = (edit?.text ?? '').split(',').flatMap((x) => { const [size, n] = x.split(/[x×*:]/i).map((y) => y.trim()); return size && Number(n) > 0 ? [{ size, qty: Math.floor(Number(n)) }] : []; });
  const refresh = () => void qc.invalidateQueries({ queryKey: ['size-runs'] });
  const save = useMutation({ mutationFn: () => (edit!.id ? tenantApi.patch(`/size-runs/${edit!.id}`, { name: edit!.name, sizes }) : tenantApi.post('/size-runs', { name: edit!.name, sizes })), onSuccess: () => { toast.success('Mix saved'); refresh(); setEdit(null); }, onError: toast.error });
  const remove = useMutation({ mutationFn: (id: string) => tenantApi.del(`/size-runs/${id}`), onSuccess: refresh, onError: toast.error });
  const textOf = (r: SizeRun) => r.sizes.map((s) => `${s.size}×${s.qty}`).join(', ');
  return (
    <section className="mt-5 border-t border-line pt-4">
      <div className="flex items-center justify-between"><h3 className="text-[13.5px] font-semibold">Usual size mixes</h3>{can('catalog.product.create') && <Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => setEdit({ name: '', text: USUAL_SIZES[system].men.map((s, i) => `${s}×${[1, 2, 3, 3, 2, 1][i] ?? 1}`).join(', ') })}>Add a mix</Button>}</div>
      <p className="mt-0.5 text-[13px] text-ink-3">How many pairs of each size come in one carton. It fills an order in one step.</p>
      <ul className="mt-2 divide-y divide-line">{(q.data?.items ?? []).map((r) => (
        <li key={r.id} className="flex items-center gap-3 py-2 text-[13px]"><button type="button" disabled={!may} className="font-medium hover:text-brand" onClick={() => setEdit({ id: r.id, name: r.name, text: textOf(r) })}>{r.name}</button><span className="text-ink-2 tabular">{textOf(r)}</span><b className="ml-auto tabular">{r.sizes.reduce((a, s) => a + s.qty, 0)} pairs</b>
          {may && <Button size="sm" variant="ghost" aria-label={`Remove ${r.name}`} icon={<Trash2 className="size-3.5" />} onClick={() => remove.mutate(r.id)} />}</li>
      ))}</ul>
      {edit && <Dialog open onClose={() => setEdit(null)} title={edit.id ? 'Change the mix' : 'New size mix'} footer={<><Button onClick={() => setEdit(null)}>Cancel</Button><Button variant="primary" disabled={edit.name.trim().length < 2 || !sizes.length} loading={save.isPending} onClick={() => save.mutate()}>Save mix</Button></>}>
        <Field label="Name">{(f) => <Input {...f} data-autofocus value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="Men, carton of 12" />}</Field>
        <Field label="Sizes" className="mt-3" hint={`Size × pairs, with commas. ${sizes.reduce((a, s) => a + s.qty, 0)} pairs in all.`}>{(f) => <Input {...f} value={edit.text} onChange={(e) => setEdit({ ...edit, text: e.target.value })} />}</Field>
      </Dialog>}
    </section>
  );
}
