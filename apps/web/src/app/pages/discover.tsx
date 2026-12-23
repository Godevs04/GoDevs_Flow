import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Sparkles } from 'lucide-react';
import { motion } from 'motion/react';
import { Link } from 'react-router';
import { getModule } from '@godevsflow/shared/modules';
import { tenantApi } from '../../lib/api';
import { INDUSTRY_LABEL, money } from '../../lib/format';
import { useCan, useTenant } from '../../lib/session';
import { Badge } from '../../ui';

interface Offer {
  moduleId: string; name: string; description: string | null; category: string | null;
  priceMinor: number; entitlement: unknown; unavailableReason: string | null;
  openOrder: { number: string; status: 'awaiting_payment' | 'payment_submitted' } | null;
}

const ORDER = ['industry', 'operations', 'finance', 'people', 'foundation', 'platform'];

/**
 * In-app store front on the home dashboard: modules this business does not have yet, its own industry's pack
 * first, at the price it would pay. Buying happens on the Modules screen, which opens straight on the order.
 */
export function DiscoverModules() {
  const can = useCan();
  const industry = useTenant((s) => s.session?.organization.industry) ?? 'other';
  const market = useQuery({
    queryKey: ['marketplace'],
    queryFn: () => tenantApi.get<{ interval: 'monthly' | 'annual'; items: Offer[] }>('/marketplace'),
    enabled: can('core.module.view'),
  });
  if (!can('core.module.view') || !market.data) return null;
  const forTrade = (id: string) => (getModule(id)?.industries ?? []).includes(industry);
  // Your own trade's pack first, then modules every business uses; never another trade's pack.
  // Everything the trade's pack needs, directly or through another module (the order quote adds them anyway).
  const needed = new Set<string>();
  const want = market.data.items.filter((o) => o.category === 'industry' && forTrade(o.moduleId)).map((o) => o.moduleId);
  while (want.length) for (const d of getModule(want.pop()!)?.dependencies ?? []) if (!needed.has(d)) { needed.add(d); want.push(d); }
  const rank = (o: Offer) => (o.category === 'industry' ? 0 : needed.has(o.moduleId) ? 1 : 2);
  const offers = market.data.items
    .filter((o) => !o.entitlement && !o.unavailableReason && (o.category !== 'industry' || forTrade(o.moduleId)))
    .sort((a, b) => rank(a) - rank(b) || ORDER.indexOf(a.category ?? '') - ORDER.indexOf(b.category ?? ''))
    .slice(0, 3);
  if (!offers.length) return null;
  const per = market.data.interval === 'annual' ? 'year' : 'month';

  return (
    <section className="glass overflow-hidden rounded-panel" aria-labelledby="discover-title">
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
        <h2 id="discover-title" className="flex items-center gap-2 text-[14px] font-semibold"><Sparkles className="size-4 text-brand" /> Recommended for your business</h2>
        <Link to="/app/modules" className="text-[12.5px] font-medium text-brand hover:underline">All modules</Link>
      </div>
      <ul className="grid grid-cols-1 divide-y divide-line md:grid-cols-3 md:divide-x md:divide-y-0">
        {offers.map((o, i) => (
          <motion.li key={o.moduleId} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }} className="flex flex-col p-4">
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="font-semibold">{o.name}</p>
              {forTrade(o.moduleId) && <Badge tone="info">For {(INDUSTRY_LABEL[industry] ?? industry).toLowerCase()}</Badge>}
            </div>
            <p className="mt-1 line-clamp-2 text-[12.5px] text-ink-3">{o.description}</p>
            <div className="mt-auto flex items-center justify-between gap-2 pt-3">
              {o.openOrder ? (
                <Badge tone="warning">{o.openOrder.status === 'payment_submitted' ? 'Payment being confirmed' : 'Ordered · awaiting payment'}</Badge>
              ) : (
                <span className="text-[13px]"><span className="font-semibold">{money(o.priceMinor)}</span><span className="text-ink-3"> / {per}</span></span>
              )}
              <Link to={`/app/modules?focus=${o.moduleId}`} className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-brand hover:underline">
                {o.openOrder ? 'View' : can('core.subscription.manage') ? 'Buy' : 'Details'} <ArrowRight className="size-3.5" />
              </Link>
            </div>
          </motion.li>
        ))}
      </ul>
    </section>
  );
}
