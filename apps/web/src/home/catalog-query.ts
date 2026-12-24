import { queryOptions } from '@tanstack/react-query';
import { API_ORIGIN } from '../lib/api';
import type { Catalog } from './pricing/catalog';
import { isPublicPlan } from './pricing/content';

/** The published plans and modules. Only plans the website may name are kept, whatever the server lists. */
export const catalogQuery = queryOptions({
  queryKey: ['public-catalog'],
  queryFn: async (): Promise<Catalog> => {
    const r = await fetch(`${API_ORIGIN}/api/v1/public/catalog`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(5_000) });
    if (!r.ok) throw new Error(`catalogue ${r.status}`);
    const all = (await r.json()) as Catalog;
    return { ...all, plans: all.plans.filter((p) => isPublicPlan(p.code)) };
  },
  staleTime: 5 * 60_000,
  // A visitor should not look at an empty place for long: after about ten seconds the plans offer the enquiry form instead.
  retry: 1,
});
