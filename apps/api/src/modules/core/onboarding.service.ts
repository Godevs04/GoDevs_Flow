import { randomBytes } from 'node:crypto';
import { Types } from 'mongoose';
import { SYSTEM_ROLES, type RegisterInput } from '@godevsflow/shared';
import { hashPassword } from '../../lib/auth-tokens';
import { conflict } from '../../lib/errors';
import { inTransaction } from '../../lib/http';
import { runWithTenant } from '../../lib/tenant-context';
import { Branch, ModuleDefinition, Organization, Role, Subscription, SubscriptionPlan, User, Warehouse, ModuleEntitlement } from '../../models';

export const DEFAULT_PLAN_CODE = 'growth';

function slugify(name: string) {
  const base = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'org';
  return `${base}-${randomBytes(3).toString('hex')}`;
}

/**
 * Creates a complete, usable organisation in one transaction:
 * organisation → default branch → default warehouse → system roles → owner → trial subscription → entitlements.
 */
export async function registerOrganization(input: RegisterInput, opts: { planCode?: string } = {}) {
  const passwordHash = await hashPassword(input.owner.password);
  const plan = await SubscriptionPlan.findOne({ code: opts.planCode ?? DEFAULT_PLAN_CODE, status: 'active' }).lean();
  if (!plan) throw conflict('Registration is temporarily unavailable: no active trial plan is configured');
  const published = await ModuleDefinition.find({ lifecycle: 'published' }, { moduleId: 1 }).lean();
  const publishedIds = new Set(published.map((m) => m.moduleId));

  return inTransaction(async (session) => {
    const orgId = new Types.ObjectId();
    const [org] = await Organization.create(
      [
        {
          _id: orgId,
          name: input.organization.name,
          slug: slugify(input.organization.name),
          industry: input.organization.industry,
          gstin: input.organization.gstin,
          phone: input.organization.phone,
          address: { city: input.organization.city, state: input.organization.state, country: 'IN' },
        },
      ],
      { session },
    );

    return runWithTenant({ organizationId: orgId }, async () => {
      const [branch] = await Branch.create(
        [{ name: 'Main branch', code: 'MAIN', isDefault: true, gstin: input.organization.gstin, address: { city: input.organization.city, state: input.organization.state } }],
        { session },
      );
      await Warehouse.create([{ name: 'Main store', code: 'MAIN-ST', branchId: branch!._id, type: 'store' }], { session });
      const roles = await Role.insertMany(
        SYSTEM_ROLES.map((r) => ({ organizationId: orgId, name: r.name, key: r.key, description: r.description, permissions: r.permissions, system: true, locked: Boolean(r.locked) })),
        { session },
      );
      const ownerRole = roles.find((r) => r.key === 'owner')!;
      const [owner] = await User.create(
        [{ email: input.owner.email, passwordHash, name: input.owner.name, roleIds: [ownerRole._id], branchAccess: { all: true, branchIds: [] } }],
        { session },
      );
      await Organization.updateOne({ _id: orgId }, { $set: { ownerUserId: owner!._id } }, { session });

      const now = new Date();
      const trialEnds = new Date(now.getTime() + plan.trialDays * 86_400_000);
      await Subscription.create(
        [{ planId: plan._id, planCode: plan.code, status: 'trialing', interval: 'monthly', currentPeriodStart: now, currentPeriodEnd: trialEnds, trialEndsAt: trialEnds, limits: plan.limits }],
        { session },
      );
      const available = (plan.includedModules ?? []).filter((m) => publishedIds.has(m));
      if (available.length) {
        await ModuleEntitlement.insertMany(available.map((moduleId) => ({ organizationId: orgId, moduleId, status: 'available', source: 'plan' })), { session });
      }
      return { organization: org!, owner: owner!, branch: branch! };
    });
  });
}
