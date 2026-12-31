import { randomBytes } from 'node:crypto';
import { includedModulesFor, SYSTEM_ROLES, type RegisterInput } from '@godevsflow/shared';
import { dealersFor, onlyAsked, setupQuestions } from '@godevsflow/shared/industry';
import { db, inTransaction, type Prisma } from '../../db/client';
import { hashPassword } from '../../lib/auth-tokens';
import { AppError, conflict } from '../../lib/errors';
import { newId } from '../../lib/ids';
import { runWithTenant, withoutTenant } from '../../lib/tenant-context';
import { copyOfPlan, FOR_SALE } from '../platform/plans';
import { FIRST_RULES } from '../sales/numbering';
import { startSetup, switchOnDealers } from './experience.service';
import { assertTradeOpen } from './industry-change.service';
import { readInvitation } from './trade-invitation';

export const DEFAULT_PLAN_CODE = 'growth';

function slugify(name: string) {
  const base = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'org';
  return `${base}-${randomBytes(3).toString('hex')}`;
}

/** Checks an invitation and that this owner has not used one for the trade before. */
export async function acceptInvitation(text: string, email: string) {
  const industry = readInvitation(text, email);
  const used = await withoutTenant('register: an invitation opens one business', () => db().user.count({ where: { email, organization: { industry: industry as never } } }));
  if (used) throw new AppError('VALIDATION_FAILED', 'This invitation was used already. Sign in to your business instead.', { fields: { invitation: 'Used already' } });
  return industry;
}

/**
 * Creates a complete, usable organisation in one transaction:
 * organisation → default branch → default warehouse → system roles → owner → trial subscription → entitlements → its trade's setup, or everything in the plan.
 * The organisation id is chosen up front so the whole transaction runs as that tenant (row-level security
 * lets it insert its own organisation row and nothing else).
 */
export async function registerOrganization(input: RegisterInput, opts: { planCode?: string; /** For businesses that TeamGoDevs sets up: any active plan, also one arranged by contract. Never from a request. */ arranged?: boolean; /** A closed trade this owner was invited to. */ invited?: string } = {}) {
  if (!opts.arranged && opts.invited !== input.organization.industry) await assertTradeOpen(input.organization.industry);
  const passwordHash = await hashPassword(input.owner.password);
  const plan = await db().subscriptionPlan.findFirst({ where: { code: opts.planCode ?? DEFAULT_PLAN_CODE, ...(opts.arranged ? { status: 'active' } : FOR_SALE) } });
  if (!plan && opts.planCode) throw new AppError('VALIDATION_FAILED', 'That plan is not available. Choose another plan.', { fields: { planCode: 'This plan is not available' } });
  if (!plan) throw conflict('Registration is temporarily unavailable: no active trial plan is configured');
  const published = await db().moduleDefinition.findMany({ where: { lifecycle: 'published' }, select: { moduleId: true } });
  const publishedIds = new Set(published.map((m) => m.moduleId));
  const orgId = newId();
  const { industry } = input.organization;
  const asked = setupQuestions(industry, { dealers: publishedIds.has('wholesale') && dealersFor(plan.includedModules, industry), branches: plan.branchesLimit, places: plan.warehousesLimit });
  const setup = input.setup && onlyAsked(asked, input.setup);
  const rules = { ...(setup?.sizeSystem ? { sizeSystem: setup.sizeSystem } : {}), ...(setup?.expiryDays ? { nearExpiryDays: Number(setup.expiryDays) } : {}) };

  return runWithTenant({ organizationId: orgId }, () =>
    inTransaction(async (tx) => {
      const org = await tx.organization.create({
        data: {
          id: orgId,
          name: input.organization.name,
          slug: slugify(input.organization.name),
          industry: input.organization.industry,
          gstin: input.organization.gstin,
          phone: input.organization.phone,
          address: { city: input.organization.city, state: input.organization.state, country: 'IN' },
        },
      });
      const branch = await tx.branch.create({
        data: { name: 'Main branch', code: 'MAIN', isDefault: true, gstin: input.organization.gstin, address: { city: input.organization.city, state: input.organization.state } },
      });
      await tx.warehouse.create({ data: { name: 'Main store', code: 'MAIN-ST', branchId: branch.id, type: 'store' } });
      // By name after the main store, which stays the usual place to sell from. Left out where the plan allows only one place.
      if (setup?.stock === 'stock_room') await tx.warehouse.create({ data: { name: 'Stock room', code: 'STOCK', branchId: branch.id, type: 'warehouse' } });
      await tx.businessSettings.create({ data: { ...(Object.keys(rules).length ? { tradeConfig: rules } : {}), numberRules: FIRST_RULES as unknown as Prisma.InputJsonValue } });
      const roles = await Promise.all(
        SYSTEM_ROLES.map((r) =>
          tx.role.create({
            data: { name: r.name, key: r.key, description: r.description, system: true, locked: Boolean(r.locked), permissions: { create: r.permissions.map((permission) => ({ permission })) } },
          }),
        ),
      );
      const ownerRole = roles.find((r) => r.key === 'owner')!;
      const owner = await tx.user.create({
        data: { email: input.owner.email, passwordHash, name: input.owner.name, allBranches: true, roles: { create: [{ roleId: ownerRole.id }] } },
      });
      await tx.organization.update({ where: { id: orgId }, data: { ownerUserId: owner.id } });

      const now = new Date();
      const trialEnds = new Date(now.getTime() + plan.trialDays * 86_400_000);
      await tx.subscription.create({
        data: {
          planId: plan.id, planCode: plan.code, status: 'trialing', interval: 'monthly', currentPeriodStart: now, currentPeriodEnd: trialEnds, trialEndsAt: trialEnds,
          ...copyOfPlan(plan),
        },
      });
      const available = includedModulesFor(plan.includedModules, input.organization.industry).filter((m) => publishedIds.has(m));
      if (available.length) await tx.moduleEntitlement.createMany({ data: available.map((moduleId) => ({ moduleId, status: 'available' as const, source: 'plan' as const })) });
      await startSetup(plan.includedModules, owner.id, setup);
      await switchOnDealers(plan, owner.id);
      return { organization: org, owner, branch };
    }),
  );
}
