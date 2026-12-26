import { useMutation, useQuery } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import { useState } from 'react';
import { featureDef, type AddonGrants, type FeatureId } from '@godevsflow/shared/entitlements';
import { postOnce, tenantApi } from '../../lib/api';
import { date, money, plusGst } from '../../lib/format';
import { useCan } from '../../lib/session';
import { Button, Dialog, ErrorState, Field, Input, Panel, RecommendationCard, Skeleton, toast, useRecommendations } from '../../ui';

interface Entitlements {
  period: string;
  features: { id: FeatureId; name: string; benefit: string; on: boolean; forSale: boolean }[];
  limits: { id: FeatureId; name: string; unit: string; kind: 'limit' | 'allowance'; used: number; limit: number | null; level: 'ok' | 'near' | 'full'; atLimit: 'refuse' | 'tell' }[];
  addons: { id: string; name: string; quantity: number; billing: 'recurring' | 'one_time' | 'contract'; source: 'purchase' | 'contract'; endsAt: string | null; removeAtPeriodEnd: boolean }[];
  exceptions: { id: string; name: string; value: boolean | number | null; endsAt: string | null }[];
}
export const count = (v: number) => v.toLocaleString('en-IN');

/** Notes about full limits and missing features, on pages where they matter. Nothing for people who do not see the subscription. */
export function PlanNotes({ only, link = true }: { only?: FeatureId[]; link?: boolean }) {
  const q = useRecommendations(useCan()('core.subscription.view'));
  const items = (q.data?.items ?? []).filter((r) => !only || only.includes(r.key));
  return items.length ? <div className="mb-4 flex flex-col gap-2">{items.map((r) => <RecommendationCard key={r.key} r={r} link={link} />)}</div> : null;
}

export function UsagePanel() {
  const q = useQuery({ queryKey: ['billing', 'entitlements'], queryFn: () => tenantApi.get<Entitlements>('/billing/entitlements') });
  if (q.isError) return <Panel title="What you use"><ErrorState error={q.error} onRetry={() => q.refetch()} /></Panel>;
  const d = q.data;
  return (
    <Panel title="What you use">
      {!d ? <Skeleton className="h-32 w-full" /> : (
        <>
          <ul className="flex flex-col gap-3 text-[13px]">
            {d.limits.map((l) => (
              <li key={l.id}>
                <div className="flex justify-between gap-3"><span>{l.name}{l.kind === 'allowance' && <span className="text-ink-3"> this month</span>}</span><span className="tabular">{count(l.used)}{l.limit === null ? '' : ` of ${count(l.limit)}`}{l.id === 'storage.files_mb' ? ' MB' : ''}</span></div>
                {l.limit !== null && (
                  <div role="meter" aria-label={l.name} aria-valuemin={0} aria-valuemax={l.limit} aria-valuenow={Math.min(l.used, l.limit)} className="mt-1 h-1.5 rounded-full bg-sunken">
                    <div className={`h-full rounded-full ${l.level === 'ok' || l.limit === 1 ? 'bg-brand' : l.level === 'near' ? 'bg-warning' : 'bg-danger'}`} style={{ width: `${l.limit ? Math.min(100, (l.used / l.limit) * 100) : 100}%` }} />
                  </div>
                )}
                {l.level === 'near' && <p className="mt-0.5 text-[12px] text-warning">Nearly full</p>}
                {l.level === 'full' && l.limit !== 1 && <p className="mt-0.5 text-[12px] text-danger">{l.atLimit === 'tell' ? 'Above what your plan includes. It goes on working.' : 'Full. What you have goes on working; more cannot be added.'}</p>}
              </li>
            ))}
          </ul>
          <ul className="mt-4 flex flex-col gap-1.5 border-t border-line pt-3 text-[13px]">
            {d.features.filter((f) => f.on || f.forSale).map((f) => (
              <li key={f.id} className="flex items-center gap-2">
                {f.on ? <Check className="size-4 text-positive" aria-hidden /> : <span className="w-4 text-center text-ink-3" aria-hidden>–</span>}
                <span className={f.on ? '' : 'text-ink-3'}>{f.name}{f.on ? '' : ' (not in your plan)'}</span>
              </li>
            ))}
          </ul>
          {d.exceptions.length > 0 && (
            <div className="mt-4 border-t border-line pt-3 text-[13px]">
              <p className="font-medium">Agreed with TeamGoDevs</p>
              {d.exceptions.map((x) => <p key={x.id} className="text-ink-2">{x.name}: {x.value === true ? 'on' : x.value === false ? 'off' : x.value === null ? 'unlimited' : count(x.value)}{x.endsAt ? `, until ${date(x.endsAt)}` : ''}</p>)}
            </div>
          )}
        </>
      )}
    </Panel>
  );
}

interface CatalogueAddon { id: string; name: string; description: string | null; billing: 'recurring' | 'one_time'; grants: AddonGrants; priceMonthlyMinor: number | null; priceAnnualMinor: number | null; priceOnceMinor: number | null; validDays: number | null; maxQuantity: number }
export const grantsText = (g: AddonGrants) => (Object.entries(g) as [FeatureId, true | number][]).map(([id, v]) => (v === true ? featureDef(id).name : `+${count(v)} ${featureDef(id).unit}`)).join(', ');

/** Extra capacity and features: what the business has, and what it can buy on top of its plan. */
export function ExtrasPanel({ interval, canBuy, gstRate, onDone }: { interval: 'monthly' | 'annual'; canBuy: boolean; gstRate: number; onDone: () => Promise<void> }) {
  const mine = useQuery({ queryKey: ['billing', 'entitlements'], queryFn: () => tenantApi.get<Entitlements>('/billing/entitlements') });
  const shop = useQuery({ queryKey: ['billing', 'addon-catalogue'], queryFn: () => tenantApi.get<{ items: CatalogueAddon[] }>('/billing/addon-catalogue') });
  const manage = useCan()('core.subscription.manage');
  const [buying, setBuying] = useState<CatalogueAddon | null>(null);
  const change = useMutation({
    mutationFn: ({ id, remove }: { id: string; remove: boolean }) => tenantApi.post(`/billing/extras/${id}/${remove ? 'remove' : 'keep'}`),
    onSuccess: async (_r, v) => (await onDone(), toast.success(v.remove ? 'It ends with the current period. Your data is kept.' : 'Kept')),
    onError: toast.error,
  });
  const have = mine.data?.addons ?? [];
  const items = shop.data?.items ?? [];
  if (!have.length && !items.length) return null;
  return (
    <Panel title="Extra capacity and features">
      {have.length > 0 && (
        <ul className="mb-3 flex flex-col gap-2 text-[13px]">
          {have.map((a) => (
            <li key={a.id} className="flex items-center gap-2">
              <span className="flex-1">{a.quantity > 1 && `${a.quantity} × `}{a.name}
                <span className="block text-[12px] text-ink-3">{a.source === 'contract' ? 'From your contract' : a.billing === 'recurring' ? 'Renewed with your plan' : 'Paid once'}{a.endsAt ? `, ends on ${date(a.endsAt)}` : a.removeAtPeriodEnd ? ', ends with this period' : ''}</span>
              </span>
              {manage && a.source === 'purchase' && a.billing === 'recurring' && <Button size="sm" variant={a.removeAtPeriodEnd ? 'secondary' : 'ghost'} loading={change.isPending && change.variables?.id === a.id} onClick={() => change.mutate({ id: a.id, remove: !a.removeAtPeriodEnd })}>{a.removeAtPeriodEnd ? 'Keep' : 'Remove'}</Button>}
            </li>
          ))}
        </ul>
      )}
      {items.length > 0 && (
        <ul className="flex flex-col gap-3 text-[13px]">
          {items.map((a) => {
            const price = a.billing === 'one_time' ? a.priceOnceMinor : interval === 'annual' ? a.priceAnnualMinor : a.priceMonthlyMinor;
            return (
              <li key={a.id} className="flex items-start gap-2">
                <span className="flex-1"><span className="font-medium">{a.name}</span>
                  <span className="block text-[12px] text-ink-3">{a.description ?? grantsText(a.grants)}</span>
                  {price !== null && <span className="block text-[12px] text-ink-2">{money(price)} {a.billing === 'one_time' ? `once${a.validDays ? `, for ${a.validDays} days` : ''}` : interval === 'annual' ? 'a year' : 'a month'}{plusGst(gstRate)}</span>}
                </span>
                {manage && canBuy && <Button size="sm" onClick={() => setBuying(a)}>Add</Button>}
              </li>
            );
          })}
        </ul>
      )}
      {items.length > 0 && !canBuy && <p className="mt-2 text-[12px] text-ink-3">These can be added once your subscription has started.</p>}
      {buying && <BuyDialog addon={buying} onClose={() => setBuying(null)} onDone={onDone} />}
    </Panel>
  );
}

function BuyDialog({ addon, onClose, onDone }: { addon: CatalogueAddon; onClose: () => void; onDone: () => Promise<void> }) {
  const [quantity, setQuantity] = useState(1);
  const body = { addonId: addon.id, quantity };
  const quote = useQuery({ queryKey: ['billing', 'addon-quote', body], queryFn: () => tenantApi.post<{ charge: { description: string; amountMinor: number }; totals: { taxMinor: number; creditAppliedMinor: number; totalMinor: number } }>('/billing/addon-quote', body), retry: false });
  const buy = useMutation({
    mutationFn: () => postOnce<{ invoice: { number: string; totalMinor: number; status: string } | null }>('/billing/addon-orders', body),
    onSuccess: async (r) => { onClose(); await onDone(); toast.success(r.invoice && r.invoice.status !== 'paid' ? `Invoice ${r.invoice.number} is ready to pay. ${addon.name} starts when the payment has arrived.` : `${addon.name} added`); },
    onError: toast.error,
  });
  const q = quote.data;
  return (
    <Dialog open onClose={onClose} title={`Add ${addon.name}`} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!q} loading={buy.isPending} onClick={() => buy.mutate()}>{q ? `Order · ${money(q.totals.totalMinor)}` : 'Order'}</Button></>}>
      <div className="flex flex-col gap-3 text-[13px]">
        <p>Each brings {grantsText(addon.grants)}.</p>
        {addon.maxQuantity > 1 && <Field label="How many">{(p) => <Input {...p} type="number" min={1} max={addon.maxQuantity} value={quantity} onChange={(e) => setQuantity(Math.min(addon.maxQuantity, Math.max(1, Number(e.target.value) || 1)))} />}</Field>}
        {quote.isError ? <p role="alert" className="text-danger">{quote.error.message}</p> : !q ? <Skeleton className="h-16 w-full" /> : (
          <ul className="flex flex-col gap-1 rounded-control border border-line p-3">
            <li className="flex justify-between gap-4"><span>{q.charge.description}</span><span className="tabular">{money(q.charge.amountMinor)}</span></li>
            {q.totals.creditAppliedMinor > 0 && <li className="flex justify-between text-positive"><span>Credit applied</span><span className="tabular">− {money(q.totals.creditAppliedMinor)}</span></li>}
            {q.totals.taxMinor > 0 && <li className="flex justify-between"><span>GST</span><span className="tabular">{money(q.totals.taxMinor)}</span></li>}
            <li className="flex justify-between border-t border-line pt-1 font-semibold"><span>To pay now</span><span className="tabular">{money(q.totals.totalMinor)}</span></li>
          </ul>
        )}
        {addon.billing === 'recurring' && <p className="text-ink-3">It is renewed with your subscription. You can remove it at any time; it then ends with the period you have paid for.</p>}
      </div>
    </Dialog>
  );
}

