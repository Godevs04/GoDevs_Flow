import { PLAN_IDS, PLANS, TRIAL_DAYS } from './content';

/** The published catalogue (`GET /api/v1/public/catalog`), as far as the homepage needs it. */
export interface CatalogPlan {
  code: string; name: string; description: string | null;
  priceMonthlyMinor: number; priceAnnualMinor: number; setupFeeMinor: number; trialDays: number;
  usersLimit: number | null; branchesLimit: number | null; warehousesLimit: number | null; includedModules: string[];
}
export interface CatalogModule {
  moduleId: string; name: string; description: string | null; category: string | null; industries: string[];
  dependencies: string[]; priceMonthlyMinor: number; priceAnnualMinor: number;
}
export interface Catalog {
  defaultPlan: string;
  /** GST that comes on top of the prices, in basis points. 0: the seller charges none. */
  gstRate?: number;
  plans: CatalogPlan[]; modules: CatalogModule[];
}

/** The catalogue request, as the page's query reports it. */
export interface CatalogState { catalog?: Catalog; loading: boolean; failed: boolean }

/** Whether a plan can be started now. Only `open` may lead to registration. */
export type Offer = { state: 'loading' } | { state: 'open'; plan: CatalogPlan } | { state: 'closed' } | { state: 'failed' };

export function offerFor(code: string, { catalog, loading, failed }: CatalogState): Offer {
  const plan = catalog?.plans.find((p) => p.code === code);
  if (plan) return { state: 'open', plan };
  if (catalog) return { state: 'closed' };
  return failed || !loading ? { state: 'failed' } : { state: 'loading' };
}

/** Days of the free trial, for texts that name no plan. Undefined when the plans on sale differ. */
export function trialDaysOf(catalog?: Catalog): number | undefined {
  if (!catalog?.plans.length) return TRIAL_DAYS;
  const days = new Set(PLAN_IDS.filter((id) => PLANS[id].sale === 'trial').flatMap((id) => catalog.plans.find((p) => p.code === id)?.trialDays ?? []));
  return days.size === 1 ? [...days][0] || undefined : undefined;
}

/** List prices are whole rupees in practice; show paise only when there are any. */
export const rupees = (minor: number) =>
  `₹${(minor / 100).toLocaleString('en-IN', { minimumFractionDigits: minor % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
