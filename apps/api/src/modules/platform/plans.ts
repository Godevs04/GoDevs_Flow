import type { FeatureValues } from '@godevsflow/shared/entitlements';
import type { Prisma } from '../../db/client';

/** Plans a customer can see, try and buy alone. Creating or activating a plan never makes it one; publishing does. */
export const FOR_SALE = { status: 'active', publishedAt: { not: null }, selfService: true } satisfies Prisma.SubscriptionPlanWhereInput;
export const isForSale = (p: { status: string; publishedAt: Date | null; selfService: boolean }) => p.status === 'active' && p.publishedAt !== null && p.selfService;

interface Copy { features: Prisma.JsonValue; usersLimit: number | null; branchesLimit: number | null; warehousesLimit: number | null }

/** What a subscription keeps of its plan, so that a later change of the plan neither takes anything away nor changes the agreed price. */
export const copyOfPlan = (p: Copy & { priceMonthlyMinor: number; priceAnnualMinor: number }) =>
  ({ features: p.features as Prisma.InputJsonValue, usersLimit: p.usersLimit, branchesLimit: p.branchesLimit, warehousesLimit: p.warehousesLimit, priceMonthlyMinor: p.priceMonthlyMinor, priceAnnualMinor: p.priceAnnualMinor });

/** What `plan` has more of than the customer's copy, merged into it; null when there is nothing to add. */
export function addedTo(copy: Copy, plan: Copy): Omit<ReturnType<typeof copyOfPlan>, 'priceMonthlyMinor' | 'priceAnnualMinor'> | null {
  const more = (a: number | null | undefined, b: number | null | undefined) => (a === null || b === null ? null : Math.max(a ?? 0, b ?? 0));
  const features = { ...(copy.features as FeatureValues) } as Record<string, boolean | number | null>;
  for (const [id, v] of Object.entries(plan.features as Record<string, boolean | number | null>)) {
    const own = features[id];
    if (typeof v === 'boolean') { if (v) features[id] = true; } else features[id] = more(own as number | null | undefined, v);
  }
  const next = { features: features as Prisma.InputJsonValue, usersLimit: more(copy.usersLimit, plan.usersLimit), branchesLimit: more(copy.branchesLimit, plan.branchesLimit), warehousesLimit: more(copy.warehousesLimit, plan.warehousesLimit) };
  const sorted = (o: object) => JSON.stringify(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));
  const same = next.usersLimit === copy.usersLimit && next.branchesLimit === copy.branchesLimit && next.warehousesLimit === copy.warehousesLimit && sorted(features) === sorted(copy.features as object);
  return same ? null : next;
}
