import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { COLUMN_LIMITS, FEATURE_IDS, featureDef, type FeatureId, type FeatureValues } from '@godevsflow/shared/entitlements';
import { platformApi } from '../../lib/api';
import { date } from '../../lib/format';
import { Badge, Button, Checkbox, Dialog, Field, Input, toast } from '../../ui';
import type { Plan } from '../types';

export type FeatureDraft = Partial<Record<FeatureId, boolean | string>>;
/** What can be put into a plan here. Users, branches and stock locations have their own fields; what is not built is left out. */
const OFFERED = FEATURE_IDS.filter((id) => featureDef(id).state !== 'planned' && !(COLUMN_LIMITS as readonly string[]).includes(id));

export const draftFeatures = (v: FeatureValues): FeatureDraft =>
  Object.fromEntries(OFFERED.map((id) => [id, featureDef(id).kind === 'switch' ? v[id] === true : v[id] === undefined ? '0' : v[id] === null ? '' : String(v[id])]));

/** An empty amount is unlimited. Notes what cannot be read in `errors`. */
export function featuresOf(d: FeatureDraft, errors: Record<string, string>): FeatureValues {
  const out: FeatureValues = {};
  for (const id of OFFERED) {
    const v = d[id];
    if (typeof v === 'boolean') out[id] = v;
    else if (!v?.trim()) out[id] = null;
    else if (/^\d{1,12}$/.test(v.trim())) out[id] = Number(v);
    else errors[`features.${id}`] = 'Enter a whole number, or leave it empty';
  }
  return out;
}

export function FeatureFields({ value, onChange, errors }: { value: FeatureDraft; onChange: (v: FeatureDraft) => void; errors: Record<string, string> }) {
  const note = (id: FeatureId) => (featureDef(id).state === 'preview' ? 'Not approved for sale: a plan with it cannot be published' : undefined);
  return (
    <fieldset>
      <legend className="text-[13px] font-medium text-ink-2">Features and allowances</legend>
      <div className="mt-2 flex flex-col gap-3 rounded-control border border-line p-3">
        {OFFERED.filter((id) => featureDef(id).kind === 'switch').map((id) => <Checkbox key={id} checked={value[id] === true} onChange={(e) => onChange({ ...value, [id]: e.target.checked })} label={featureDef(id).name} description={note(id)} />)}
        <div className="grid grid-cols-2 gap-3">
          {OFFERED.filter((id) => featureDef(id).kind !== 'switch').map((id) => (
            <Field key={id} label={`${featureDef(id).name} (${featureDef(id).unit})`} hint={note(id) ?? 'Empty: unlimited'} error={errors[`features.${id}`]}>
              {(p) => <Input {...p} inputMode="numeric" value={String(value[id] ?? '')} onChange={(e) => onChange({ ...value, [id]: e.target.value })} className="tabular text-right" />}
            </Field>
          ))}
        </div>
      </div>
    </fieldset>
  );
}

interface Sellable { id: string; name: string; status: Plan['status']; publishedAt: string | null }
export function PublishBadge({ x }: { x: Sellable }) {
  if (x.publishedAt) return <Badge tone="positive">On sale since {date(x.publishedAt)}</Badge>;
  return <Badge tone={x.status === 'draft' ? 'info' : 'neutral'}>{x.status === 'draft' ? 'Draft' : x.status === 'archived' ? 'Archived' : 'Not published'}</Badge>;
}

/** Putting something on sale is its own step, and never a side effect of saving. */
export function PublishButton({ kind, x, canPublish }: { kind: 'plans' | 'addons'; x: Sellable; canPublish: boolean }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const act = useMutation({
    mutationFn: () => platformApi.post(`/${kind}/${x.id}/${x.publishedAt ? 'unpublish' : 'publish'}`, x.publishedAt ? {} : { confirmName: name.trim() }),
    onSuccess: async () => { setOpen(false); setName(''); await qc.invalidateQueries({ queryKey: ['p', kind] }); toast.success(x.publishedAt ? `${x.name} is off sale. Its customers keep it.` : `${x.name} is on sale`); },
    onError: toast.error,
  });
  if (!x.publishedAt && !canPublish) return null;
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>{x.publishedAt ? 'Take off sale' : 'Publish'}</Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={x.publishedAt ? `Take ${x.name} off sale?` : `Put ${x.name} on sale?`}
        footer={<><Button onClick={() => setOpen(false)}>Cancel</Button><Button variant="primary" disabled={!x.publishedAt && name.trim() !== x.name} loading={act.isPending} onClick={() => act.mutate()}>{x.publishedAt ? 'Take off sale' : 'Put on sale'}</Button></>}>
        <div className="flex flex-col gap-3 text-left text-[13px]">
          <p>{x.publishedAt ? 'New customers no longer see it. Present customers keep it and go on paying for it.' : `Everyone can see ${kind === 'plans' ? 'this plan on the website, start a trial with it' : 'this add-on in their subscription'} and buy it at the price you set.`}</p>
          {!x.publishedAt && <Field label={`Type ${x.name} to confirm`}>{(p) => <Input {...p} value={name} onChange={(e) => setName(e.target.value)} data-autofocus />}</Field>}
        </div>
      </Dialog>
    </>
  );
}

export function AdditionsButton({ plan }: { plan: Plan }) {
  const [open, setOpen] = useState(false);
  const act = useMutation({
    mutationFn: () => platformApi.post<{ customers: number; changed: number }>(`/plans/${plan.id}/apply-additions`),
    onSuccess: (r) => { setOpen(false); toast.success(`${r.changed} of ${r.customers} customers got something new`); },
    onError: toast.error,
  });
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>Give additions</Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={`Give additions to all ${plan.name} customers?`} footer={<><Button onClick={() => setOpen(false)}>Cancel</Button><Button variant="primary" loading={act.isPending} onClick={() => act.mutate()}>Give additions</Button></>}>
        <p className="text-left text-[13px]">Customers keep the plan as it was when they chose it. This gives them the features and higher limits you have added since. Nothing is taken away and no price changes.</p>
      </Dialog>
    </>
  );
}
