import { experienceFor, experienceModules, mayChoose, modulesToActivate, wordsFor } from '@godevsflow/shared/industry';
import { getModule, requiredChain, type INDUSTRIES } from '@godevsflow/shared/modules';
import { db, inTransaction, Prisma, rawQuery } from '../../db/client';
import type { IndustryChangeBasis } from '../../generated/prisma/enums';
import { AppError, notFound } from '../../lib/errors';
import { applyPlanEntitlements, getBillingSettings, loadKeptPlan, lockSubscription, planModulesFor } from '../platform/billing.service';
import { applyExperience, setupReview } from './experience.service';

/**
 * Moving a business to another trade. It changes words, menu, dashboard and which of the plan's trade modules are on.
 * It never deletes or rewrites a record: a module that no longer belongs is switched off, and its records return with it.
 * Everything here runs inside the organisation's tenant context.
 */
export type Industry = (typeof INDUSTRIES)[number];

const nameOf = (industry: string) => experienceFor(industry)?.name ?? industry.replace(/[-_]/g, ' ').replace(/^./, (c) => c.toUpperCase());
const moduleName = (id: string) => getModule(id)?.name ?? id;

export interface ChangeRule { allowed: boolean; basis: IndustryChangeBasis | null; reason: string; /** When the next free change comes. */ nextFreeAt: Date | null }

/** Free while the trial runs; then one free change in the period TeamGoDevs has set; beyond that its policy decides. */
export async function changeRule(now = new Date()): Promise<ChangeRule> {
  const [org, sub, policy] = await Promise.all([
    db().organization.findFirstOrThrow({ select: { extraIndustryChanges: true } }), db().subscription.findFirst({ select: { status: true, trialEndsAt: true } }), getBillingSettings(),
  ]);
  if (sub?.status === 'trialing' && sub.trialEndsAt && sub.trialEndsAt > now) return { allowed: true, basis: 'trial', reason: 'Changes are free during your trial.', nextFreeAt: null };
  const months = policy.industryChangeMonths;
  const last = await db().industryChange.findFirst({ where: { basis: 'free' }, orderBy: { at: 'desc' }, select: { at: true } });
  const nextFreeAt = last ? new Date(last.at) : null;
  nextFreeAt?.setMonth(nextFreeAt.getMonth() + months);
  if (!nextFreeAt || nextFreeAt <= now) return { allowed: true, basis: 'free', reason: `This uses your one free change in ${months} months.`, nextFreeAt: null };
  if (org.extraIndustryChanges > 0 && policy.industryChangeExtra !== 'never') return { allowed: true, basis: 'granted', reason: 'TeamGoDevs has allowed this change for you.', nextFreeAt };
  if (policy.industryChangeExtra === 'always') return { allowed: true, basis: 'policy', reason: 'More changes are allowed at present.', nextFreeAt };
  const day = nextFreeAt.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
  return { allowed: false, basis: null, nextFreeAt, reason: `You have used your free change. The next one is on ${day}.${policy.industryChangeExtra === 'granted' ? ' If you need it sooner, ask TeamGoDevs from Help.' : ''}` };
}

interface OpenWork { module: string; count: number; message: string }
/** Work that would be stranded behind a menu that is no longer there. */
export async function openWorkIn(modules: string[]): Promise<OpenWork[]> {
  const checks: Record<string, [() => Promise<number>, string][]> = {
    retail: [[() => db().alteration.count({ where: { status: { in: ['received', 'in_progress', 'ready'] } } }), 'alteration or stitching orders not delivered']],
    electronics: [[() => db().supplierClaim.count({ where: { status: { not: 'closed' } } }), 'claims with suppliers not closed']],
    wholesale: [[() => db().salesOrder.count({ where: { status: { in: ['draft', 'confirmed', 'part_fulfilled'] } } }), 'sales orders not finished']],
    services: [
      [() => db().jobCard.count({ where: { status: { notIn: ['delivered', 'cancelled'] } } }), 'job cards not delivered'],
      [() => db().appointment.count({ where: { status: { in: ['booked', 'confirmed', 'arrived'] } } }), 'appointments still to come'],
    ],
    purchasing: [
      [() => db().purchaseOrder.count({ where: { status: { in: ['draft', 'pending_approval', 'approved', 'partially_received'] } } }), 'purchase orders not finished'],
      [() => db().purchaseReceipt.count({ where: { kind: 'receipt', status: 'posted', balanceMinor: { gt: 0 } } }), 'supplier bills not paid'],
      [() => db().openingBill.count({ where: { supplierId: { not: null }, kind: 'bill', undoneAt: null, balanceMinor: { gt: 0 } } }), 'old supplier bills not paid'],
    ],
  };
  const found = await Promise.all(modules.flatMap((m) => (checks[m] ?? []).map(async ([count, message]) => ({ module: moduleName(m), count: await count(), message }))));
  return found.filter((f) => f.count);
}

const recordCounts = async () => {
  const [bills, items, customers, stockMovements, journals] = await Promise.all([db().salesInvoice.count(), db().product.count(), db().customer.count(), db().stockMovement.count(), db().journalEntry.count()]);
  return { bills, items, customers, stockMovements, journals };
};

/** A trade that is still in trial can be chosen only when TeamGoDevs has opened it. */
export async function assertTradeOpen(industry: string) {
  if (!mayChoose(industry, (await getBillingSettings()).openIndustries)) throw new AppError('VALIDATION_FAILED', `${nameOf(industry)} is not open yet. Ask TeamGoDevs from Help if you would like to try it.`, { fields: { 'organization.industry': 'Not open yet', industry: 'Not open yet' } });
}

async function planned(to: Industry) {
  await assertTradeOpen(to);
  const org = await db().organization.findFirstOrThrow({ select: { id: true, industry: true } });
  if (org.industry === to) throw new AppError('VALIDATION_FAILED', `Your business is already set up as ${nameOf(to)}`, { fields: { industry: 'Choose another kind of business' } });
  const sub = await db().subscription.findFirst({ select: { planId: true, features: true, usersLimit: true, branchesLimit: true, warehousesLimit: true, priceMonthlyMinor: true, priceAnnualMinor: true } });
  // As this customer has it, not as it is sold today.
  const plan = sub ? await loadKeptPlan(sub) : null;
  if (!plan) throw notFound('Subscription');
  const included = new Set(planModulesFor(plan, to));
  const ents = await db().moduleEntitlement.findMany({ select: { moduleId: true, source: true, status: true } });
  const statusOf = new Map(ents.map((e) => [e.moduleId, e.status]));
  const active = ents.filter((e) => e.status === 'activated');
  // Only what came with the old trade goes. What was bought, or what a remaining module needs, stays on.
  const old = new Set(experienceModules(org.industry));
  const leaving = active.filter((e) => e.source === 'plan' && old.has(e.moduleId) && !included.has(e.moduleId)).map((e) => e.moduleId);
  const staying = active.map((e) => e.moduleId).filter((m) => !leaving.includes(m));
  const needed = new Set(staying.flatMap((m) => requiredChain(m)));
  const off = leaving.filter((m) => !needed.has(m));
  // The trade's own modules come on even if switched off before; an optional one the business switched off stays off.
  const own = experienceModules(to);
  const turnOn = modulesToActivate(plan.includedModules, to).filter((m) => !['activated', 'suspended', ...(own.includes(m) ? [] : ['deactivated'])].includes(statusOf.get(m) ?? ''));
  return { org, plan, off, turnOn, blocked: own.filter((m) => statusOf.get(m) === 'suspended') };
}

/** What would change, what stays, and what has to be finished first. Writes nothing. */
export async function previewIndustryChange(to: Industry) {
  const p = await planned(to);
  const [rule, blockers, records, review] = await Promise.all([changeRule(), openWorkIn(p.off), recordCounts(), setupReview(to)]);
  if (p.blocked.length) blockers.push({ module: p.blocked.map(moduleName).join(', '), count: 1, message: 'part of this setup is suspended by TeamGoDevs' });
  const from = wordsFor(p.org.industry);
  const next = wordsFor(to);
  return {
    from: { key: p.org.industry, name: nameOf(p.org.industry) }, to: { key: to, name: nameOf(to), ready: Boolean(experienceFor(to)) },
    rule, blockers, canChange: rule.allowed && !blockers.length,
    modulesOn: p.turnOn.map((id) => ({ id, name: moduleName(id) })), modulesOff: p.off.map((id) => ({ id, name: moduleName(id) })),
    words: (['items', 'categories'] as const).filter((k) => from[k] !== next[k]).map((k) => ({ from: from[k], to: next[k] })),
    categories: review?.categories ?? [], rolesMissing: review?.roles.missing.map((r) => r.name) ?? [],
    /** Kept exactly as they are. */
    records,
  };
}

/** Makes the change, or nothing. The rule and the open work are checked again with the business locked. */
export async function changeIndustry(actor: { userId?: string; userName?: string }, input: { from: string; to: Industry }) {
  return inTransaction(async (tx) => {
    // Payments and renewals lock the subscription first as well.
    await lockSubscription((await tx.organization.findFirstOrThrow({ select: { id: true } })).id);
    await rawQuery(Prisma.sql`SELECT id FROM organizations WHERE id = NULLIF(current_setting('app.org_id', true), '')::uuid FOR UPDATE`);
    const p = await planned(input.to);
    if (p.org.industry !== input.from) throw new AppError('CONFLICT', 'The kind of business was changed meanwhile. Look at the changes again.');
    const rule = await changeRule();
    if (!rule.allowed || !rule.basis) throw new AppError('FORBIDDEN', rule.reason, { nextFreeAt: rule.nextFreeAt });
    const blockers = await openWorkIn(p.off);
    if (blockers.length || p.blocked.length) throw new AppError('INVALID_STATE', blockers.length ? `Finish these first: ${blockers.map((b) => `${b.count} ${b.message}`).join(', ')}` : 'Part of this setup is suspended by TeamGoDevs', { blockers });

    await tx.organization.update({ where: { id: p.org.id }, data: { industry: input.to, industrySetup: Prisma.DbNull, ...(rule.basis === 'granted' ? { extraIndustryChanges: { decrement: 1 } } : {}) } });
    if (p.off.length) await tx.moduleEntitlement.updateMany({ where: { moduleId: { in: p.off }, status: 'activated' }, data: { status: 'deactivated', deactivatedAt: new Date() } });
    await applyPlanEntitlements(p.org.id, p.plan, await tx.subscription.findFirst());
    // The preview said these come on, also when they were switched off before.
    if (p.turnOn.length) await tx.moduleEntitlement.updateMany({ where: { moduleId: { in: p.turnOn }, status: 'deactivated' }, data: { status: 'available' } });
    const applied = await applyExperience(actor.userId);
    const summary = { modulesOn: applied?.activated ?? [], modulesOff: p.off };
    await tx.industryChange.create({ data: { fromIndustry: p.org.industry, toIndustry: input.to, basis: rule.basis, summary, changedBy: actor.userId, changedByName: actor.userName } });
    return { industry: input.to, name: nameOf(input.to), from: nameOf(p.org.industry), basis: rule.basis, ...summary };
  });
}

export const industryHistory = () => db().industryChange.findMany({ orderBy: { at: 'desc' }, take: 20, select: { id: true, fromIndustry: true, toIndustry: true, basis: true, changedByName: true, at: true } })
  .then((rows) => rows.map((r) => ({ ...r, from: nameOf(r.fromIndustry), to: nameOf(r.toIndustry) })));
