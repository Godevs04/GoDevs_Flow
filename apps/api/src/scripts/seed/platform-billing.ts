/**
 * Demo data for TeamGoDevs' own SaaS billing and platform operations. Synthetic data only.
 *
 * Works on whatever demo tenants exist (so `SEED_ONLY=…` runs get it too) and is idempotent:
 * every part checks for what it created before.
 *   - seller settings (TeamGoDevs, Tamil Nadu, SAC 998315, GST 18 %)
 *   - subscription invoices: one paid, one due, one overdue inside the grace period
 *   - one marketplace order that waits for its payment
 *   - one active support-access grant
 *   - releases and two dedicated deployments (one behind the latest release)
 */
import { db } from '../../db/client';
import { runWithTenant, withoutTenant } from '../../lib/tenant-context';
import {
  addInterval, confirmPayment, createMarketplaceOrder, DAY_MS, getBillingSettings, issueInvoice, marketplaceQuote, priceFor, type Actor, type Interval,
} from '../../modules/platform/billing.service';
import { DEMO_SELLER } from '../../modules/platform/payment-adapters';
import { getModule } from '@godevsflow/shared/modules';

const ADMIN: Actor = { kind: 'platform', name: 'TeamGoDevs Admin' };
const asTenant = <T>(organizationId: string, fn: () => Promise<T>) => runWithTenant({ organizationId }, fn);
const platformWide = <T>(why: string, fn: () => Promise<T>) => withoutTenant(why, fn);

async function ownerOf(orgId: string): Promise<Actor> {
  const org = await platformWide('seed: owner lookup', () => db().organization.findUnique({ where: { id: orgId }, select: { ownerUserId: true } }));
  const ownerId = org?.ownerUserId;
  const u = ownerId ? await asTenant(orgId, () => db().user.findFirst({ where: { id: ownerId }, select: { id: true, name: true } })) : null;
  return { kind: 'tenant', id: u?.id, name: u?.name ?? 'Owner' };
}

async function seedSettings() {
  await db().platformBillingSettings.upsert({
    where: { key: 'default' },
    update: {},
    create: {
      key: 'default', legalName: 'TeamGoDevs Technologies Private Limited', gstin: DEMO_SELLER.gstin, pan: DEMO_SELLER.pan, state: 'Tamil Nadu',
      address: { line1: '4th Floor, Tidel Park', line2: 'Peelamedu', city: 'Coimbatore', state: 'Tamil Nadu', postalCode: '641014', country: 'IN' },
      email: DEMO_SELLER.email, phone: '+91 422 400 1200', sac: '998315', gstRate: 1800, invoicePrefix: 'TGD', paymentTermsDays: 7, graceDays: 7,
      bank: { accountName: 'TeamGoDevs Technologies Pvt Ltd', bankName: 'Demo Bank, Coimbatore', accountNumber: '50200012345678', ifsc: 'DEMO0001234', upiId: 'teamgodevs@demobank' },
    },
  });
}

async function subscriptionAndPlan(orgId: string) {
  const sub = await asTenant(orgId, () => db().subscription.findFirst());
  const plan = sub ? await db().subscriptionPlan.findUnique({ where: { id: sub.planId } }) : null;
  return { sub, plan };
}

async function seedInvoices(orgIds: string[]) {
  if (await platformWide('seed: idempotency', () => db().saasInvoice.findFirst({ where: { dedupeKey: { startsWith: 'seed:' } }, select: { id: true } }))) return 'invoices already seeded';
  const settings = await getBillingSettings();
  const now = new Date();
  const at = (i: number) => orgIds[i % orgIds.length]!;

  // 1. Paid: the current annual period of the first tenant (payment dated two days into the period).
  const paidOrg = at(0);
  const { sub: sub0, plan: plan0 } = await subscriptionAndPlan(paidOrg);
  if (sub0 && plan0) {
    const interval = (sub0.interval ?? 'annual') as Interval;
    const inv = await issueInvoice(paidOrg, {
      reason: 'renewal', issueDate: sub0.currentPeriodStart, periodStart: sub0.currentPeriodStart, periodEnd: sub0.currentPeriodEnd, planCode: plan0.code, interval,
      charges: [{ kind: 'plan', code: plan0.code, description: `${plan0.name} plan (${interval})`, amountMinor: priceFor(plan0, interval), periodStart: sub0.currentPeriodStart, periodEnd: sub0.currentPeriodEnd }],
      dedupeKey: `seed:paid:${paidOrg}`, applyCredit: false,
    });
    if (inv && inv.status === 'due') {
      const paidOn = new Date(sub0.currentPeriodStart.getTime() + 2 * DAY_MS);
      // A bank transfer from before online payment, as history shows them.
      const p = await asTenant(paidOrg, () => db().saasPayment.create({ data: { invoiceId: inv.id, method: 'bank_transfer', reference: 'NEFT-DEMO-240101', amountMinor: inv.totalMinor, paidOn, submittedAt: paidOn, status: 'submitted' } }));
      await confirmPayment(paidOrg, inv.id, p.id, ADMIN);
    }
  }

  // 2. Due: a monthly tenant renewed two days ago.
  // 3. Overdue in grace: a monthly tenant whose renewal fell due three days ago.
  for (const [i, kind, ageDays] of [[1, 'due', 2], [2, 'overdue', 10]] as const) {
    const orgId = at(i);
    const { sub, plan } = await subscriptionAndPlan(orgId);
    if (!sub || !plan) continue;
    const start = new Date(now.getTime() - ageDays * DAY_MS);
    const end = addInterval(start, 'monthly');
    const inv = await issueInvoice(orgId, {
      reason: 'renewal', issueDate: start, periodStart: start, periodEnd: end, planCode: plan.code, interval: 'monthly',
      charges: [{ kind: 'plan', code: plan.code, description: `${plan.name} plan (monthly)`, amountMinor: priceFor(plan, 'monthly'), periodStart: start, periodEnd: end }],
      dedupeKey: `seed:${kind}:${orgId}`, applyCredit: false,
    });
    const overdue = kind === 'overdue';
    const graceEndsAt = inv && overdue ? new Date(inv.dueDate.getTime() + settings.graceDays * DAY_MS) : null;
    await asTenant(orgId, () => db().subscription.updateMany({
      data: { status: overdue ? 'past_due' : 'active', interval: 'monthly', currentPeriodStart: start, currentPeriodEnd: end, graceEndsAt },
    }));
    if (overdue && inv) {
      await asTenant(orgId, () => db().auditLog.create({ data: { actorType: 'system', actorName: 'Subscription renewal job', action: 'subscription.past_due', entity: 'subscription', summary: `Invoice ${inv.number} is overdue. Pay within the grace period to avoid suspension.` } }));
    }
  }
  return 'paid, due and overdue (in grace) invoices';
}

async function seedMarketplaceOrder(orgIds: string[]) {
  if (await platformWide('seed: idempotency', () => db().marketplaceOrder.findFirst({ where: { idempotencyKey: 'seed-demo-order' }, select: { id: true } }))) return 'order already seeded';
  const published = await db().moduleDefinition.findMany({ where: { lifecycle: 'published' }, select: { moduleId: true } });
  for (const orgId of orgIds) {
    const entitled = new Set((await asTenant(orgId, () => db().moduleEntitlement.findMany({ select: { moduleId: true } }))).map((e) => e.moduleId));
    for (const { moduleId } of published) {
      if (entitled.has(moduleId) || getModule(moduleId)?.alwaysOn) continue;
      try {
        await marketplaceQuote(orgId, moduleId);
      } catch {
        continue;
      }
      const owner = await ownerOf(orgId);
      const r = await createMarketplaceOrder(orgId, moduleId, owner, 'seed-demo-order');
      return `${r.order.number} (${getModule(moduleId)?.name ?? moduleId}) waiting for payment`;
    }
  }
  return 'no tenant had a module left to buy';
}

async function seedSupportGrant(orgId: string) {
  const active = await asTenant(orgId, () => db().supportGrant.findFirst({ where: { revokedAt: null, expiresAt: { gt: new Date() } }, select: { id: true } }));
  if (active) return 'active grant already present';
  const owner = await ownerOf(orgId);
  const startsAt = new Date(Date.now() - 60 * 60_000);
  await asTenant(orgId, async () => {
    const g = await db().supportGrant.create({ data: { reason: 'Stock count variance on the last GRN — please check the batch entries', hours: 48, grantedBy: { id: owner.id ?? null, name: owner.name }, startsAt, expiresAt: new Date(startsAt.getTime() + 48 * 3_600_000) } });
    await db().auditLog.create({ data: { actorType: 'user', actorId: owner.id, actorName: owner.name, action: 'support.granted', entity: 'supportGrant', entityId: g.id, summary: 'TeamGoDevs support granted read-only access for 48 hours: stock count variance on the last GRN' } });
  });
  return '48-hour grant';
}

async function seedDeployments() {
  const releases = [
    { version: '1.0.0', title: 'General availability', releasedAt: new Date('2026-09-15'), notes: 'POS, inventory, purchasing, accounting, HRM and payroll.' },
    { version: '1.1.0', title: 'Industry packs', releasedAt: new Date('2026-11-10'), notes: 'Hotel, clinic, salon, workshop, logistics, education and real estate packs.' },
    { version: '1.2.0', title: 'SaaS billing & marketplace', releasedAt: new Date('2026-12-15'), notes: 'Subscription invoices, module marketplace checkout, support access grants and the deployment registry.' },
  ];
  for (const r of releases) await db().platformRelease.upsert({ where: { version: r.version }, update: {}, create: r });
  const orgNamed = (part: string) => platformWide('seed: deployment owners', () => db().organization.findFirst({ where: { name: { contains: part, mode: 'insensitive' } }, select: { id: true } }));
  const kongu = await orgNamed('Kongu');
  const kanchi = await orgNamed('Kanchi');
  const deployments = [
    { customerName: 'Kongu Precision Components', organizationId: kongu?.id, environment: 'production' as const, url: 'https://erp.kongu-precision.demo', region: 'ap-south-1 (Mumbai)', appVersion: '1.1.0', dbHostLabel: 'pg-kongu-prod-1', notes: 'On-premise mirror for the plant network.', lastDeployedAt: new Date('2026-11-18') },
    { customerName: 'Kanchi Kalanjiyam', organizationId: kanchi?.id, environment: 'production' as const, url: 'https://erp.kanchi-kalanjiyam.demo', region: 'ap-south-2 (Hyderabad)', appVersion: '1.2.0', dbHostLabel: 'pg-kanchi-prod-1', lastDeployedAt: new Date('2026-12-16') },
  ];
  for (const d of deployments) {
    const exists = await db().dedicatedDeployment.findFirst({ where: { customerName: d.customerName, environment: d.environment }, select: { id: true } });
    if (exists) continue;
    await db().dedicatedDeployment.create({ data: { ...d, status: 'active', history: { create: [{ version: d.appVersion, at: d.lastDeployedAt, by: 'TeamGoDevs Admin' }] } } });
  }
  return `${releases.length} releases, ${deployments.length} deployments`;
}

/** These three get the paid, the due and the overdue invoice. An overdue one stops changes of plan, so it is not a business that shows those. */
const FIRST = ['Vastra Boutique', 'Velan Car Care', 'Mirror & Mane Unisex Salon'];
const rank = (name: string) => (FIRST.includes(name) ? FIRST.indexOf(name) : FIRST.length);

export async function seedPlatformBilling() {
  await seedSettings();
  const paying = await platformWide('seed: paying tenants', async () => {
    // By name: all demo businesses are made in the same moment, so an order by time would be a different one in every database.
    const orgs = (await db().organization.findMany({ where: { status: 'active' }, select: { id: true, name: true } })).sort((a, b) => rank(a.name) - rank(b.name) || (a.name < b.name ? -1 : 1));
    const subs = await db().subscription.findMany({ where: { organizationId: { in: orgs.map((o) => o.id) }, status: { in: ['active', 'past_due'] } }, select: { organizationId: true } });
    const withSub = new Set(subs.map((s) => s.organizationId));
    return orgs.map((o) => o.id).filter((id) => withSub.has(id));
  });
  const parts = [await seedDeployments()];
  if (paying.length) {
    parts.push(await seedInvoices(paying));
    parts.push(await seedMarketplaceOrder(paying));
    parts.push(await seedSupportGrant(paying[0]!));
  } else parts.push('no paying tenants: skipped invoices, orders and support grant');
  console.log(`✓ platform billing: ${parts.join('; ')}`);
}
