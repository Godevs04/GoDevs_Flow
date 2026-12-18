export type Standing = 'good' | 'grace' | 'lapsed';

interface SubLike {
  status: string;
  trialEndsAt?: Date | null;
  currentPeriodEnd: Date;
  graceEndsAt?: Date | null;
}

export const GRACE_DAYS = 7;

/**
 * Derives whether paid modules may be used right now. Computed at request time so an
 * expired trial is enforced even if the renewal job has not run yet.
 */
export function subscriptionStanding(sub: SubLike | null | undefined, now = new Date()): Standing {
  if (!sub) return 'lapsed';
  if (sub.status === 'suspended' || sub.status === 'cancelled') return 'lapsed';
  if (sub.status === 'trialing') return sub.trialEndsAt && sub.trialEndsAt > now ? 'good' : 'lapsed';
  const graceEnd = sub.graceEndsAt ?? new Date(sub.currentPeriodEnd.getTime() + GRACE_DAYS * 86_400_000);
  if (sub.status === 'active' && sub.currentPeriodEnd > now) return 'good';
  if ((sub.status === 'active' || sub.status === 'past_due') && graceEnd > now) return 'grace';
  return 'lapsed';
}
