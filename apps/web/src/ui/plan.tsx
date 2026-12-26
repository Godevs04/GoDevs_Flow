import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Sparkles, X } from 'lucide-react';
import { Link } from 'react-router';
import type { FeatureId } from '@godevsflow/shared/entitlements';
import { ApiError, tenantApi } from '../lib/api';
import { money, plusGst } from '../lib/format';

export type Offer =
  | { kind: 'plan'; id?: string; name: string; priceMonthlyMinor?: number; priceAnnualMinor?: number; gstRate?: number }
  | { kind: 'addon'; id?: string; name: string; billing?: 'recurring' | 'one_time'; priceMonthlyMinor?: number | null; priceAnnualMinor?: number | null; priceOnceMinor?: number | null; gstRate?: number }
  | { kind: 'contact' };
interface Note { feature: FeatureId; name: string; benefit: string; offers: Offer[]; dataNote: string; canDecide: boolean }
export interface Recommendation { key: FeatureId; feature: FeatureId; state: string; reason: string; name: string; benefit: string; offers: Offer[]; dataNote: string }

/** "Growth plan, ₹1,999.00 a month", with "+ GST" when it is charged. The price only when it is known to this person. */
export function offerText(o: Offer) {
  if (o.kind === 'contact') return 'Write to us and we will help';
  const price = o.kind === 'addon' && o.billing === 'one_time' ? o.priceOnceMinor : o.priceMonthlyMinor;
  const every = o.kind === 'addon' && o.billing === 'one_time' ? 'once' : 'a month';
  return `${o.kind === 'plan' ? `${o.name} plan` : `${o.name} (add-on)`}${price != null ? `, ${money(price)} ${every}${plusGst(o.gstRate)}` : ''}`;
}

const followed = (feature: FeatureId) => void tenantApi.post(`/plan-offers/${feature}/followed`).catch(() => undefined);
const linkClass = 'inline-flex h-9 items-center gap-1.5 rounded-control bg-brand px-3.5 text-[13px] font-medium text-white hover:bg-brand-strong';

/** In place of a page that the plan does not include: what it is, what brings it, and that nothing is lost. */
export function UpgradeNotice({ feature }: { feature: FeatureId }) {
  const q = useQuery({ queryKey: ['billing', 'offer', feature], queryFn: () => tenantApi.get<Note>(`/plan-offers/${feature}`), staleTime: 60_000 });
  const n = q.data;
  // Not on sale to anyone yet, so there is nothing to compare.
  if (q.error instanceof ApiError && q.error.status === 404) return <p className="px-6 py-14 text-center text-[14px] text-ink-2">This is not available yet.</p>;
  return (
    <section aria-labelledby="plan-note" className="mx-auto flex max-w-md flex-col items-center gap-2 px-6 py-14 text-center">
      <Sparkles className="size-6 text-brand" aria-hidden />
      <h2 id="plan-note" className="text-[17px] font-semibold">{n ? `${n.name} ${/s$/.test(n.name) ? 'are' : 'is'} not part of your plan` : 'This is not part of your plan'}</h2>
      {n && (
        <>
          <p className="text-[14px] text-ink-2">{n.benefit}</p>
          <p className="text-[13px] text-ink-3">Available with: {n.offers.map(offerText).join(' · ')}</p>
          <p className="text-[13px] text-ink-3">{n.dataNote}</p>
          {n.offers[0]?.kind === 'contact' ? <Link to="/contact" className={`${linkClass} mt-2`}>Contact us</Link>
            : n.canDecide ? <Link to="/app/subscription" onClick={() => followed(feature)} className={`${linkClass} mt-2`}>Compare plans <ArrowRight className="size-4" /></Link>
              : <p className="text-[13px] text-ink-2">The owner of your business can change the plan.</p>}
        </>
      )}
    </section>
  );
}

export const useRecommendations = (enabled: boolean) => useQuery({ queryKey: ['billing', 'recommendations'], queryFn: () => tenantApi.get<{ items: Recommendation[] }>('/billing/recommendations'), enabled, staleTime: 60_000 });

/** One recommendation. Closing it keeps it closed until the situation changes. */
export function RecommendationCard({ r, link = true }: { r: Recommendation; link?: boolean }) {
  const qc = useQueryClient();
  const close = () => {
    qc.setQueryData<{ items: Recommendation[] }>(['billing', 'recommendations'], (d) => d && { items: d.items.filter((x) => x.key !== r.key) });
    void tenantApi.post(`/billing/recommendations/${r.key}/dismiss`, { state: r.state }).catch(() => undefined);
  };
  return (
    <div className="flex items-start gap-3 rounded-panel border border-line bg-panel px-4 py-3 text-[13px]">
      <Sparkles className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden />
      <div className="min-w-0 flex-1">
        <p><span className="font-semibold">{r.name}.</span> {r.reason}</p>
        <p className="mt-0.5 text-ink-2">{r.benefit}</p>
        <p className="mt-0.5 text-ink-3">{r.offers.map(offerText).join(' · ')}. {r.dataNote}</p>
        {link && <Link to="/app/subscription" onClick={() => followed(r.feature)} className="mt-1 inline-block font-medium text-brand hover:underline">See the options</Link>}
      </div>
      <button onClick={close} aria-label={`Close the note about ${r.name}`} className="-m-1 rounded p-1.5 text-ink-3 hover:text-ink"><X className="size-4" /></button>
    </div>
  );
}
