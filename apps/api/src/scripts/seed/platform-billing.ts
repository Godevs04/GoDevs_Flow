/**
 * Demo data for TeamGoDevs' own SaaS billing and platform operations. Synthetic data only.
 *
 * Works on whatever demo tenants exist (so `SEED_ONLY=…` runs get it too) and is idempotent:
 * every part checks for what it created before.
 *   - seller settings (TeamGoDevs, Tamil Nadu, SAC 998315, GST 18 %)
 *   - subscription invoices: one paid, one due, one overdue inside the grace period
 *   - one marketplace order whose bank-transfer reference awaits platform confirmation
 *   - one active support-access grant
 *   - releases and two dedicated deployments (one behind the latest release)
 */
import type { Types } from 'mongoose';
import { inTransaction } from '../../lib/http';
import { runWithTenant, withoutTenant } from '../../lib/tenant-context';
import { AuditLog, ModuleDefinition, ModuleEntitlement, Organization, Subscription, SubscriptionPlan, User } from '../../models';
import { DedicatedDeployment, MarketplaceOrder, PlatformBillingSettings, PlatformRelease, SaasInvoice, SupportGrant } from '../../models/platform-billing';
import {
  addInterval, confirmPayment, createMarketplaceOrder, DAY_MS, getBillingSettings, issueInvoice, marketplaceQuote, priceFor, submitPayment, type Actor, type Interval,
} from '../../modules/platform/billing.service';
import { getModule } from '@godevsflow/shared/modules';

const ADMIN: Actor = { kind: 'platform', name: 'TeamGoDevs Admin' };

async function ownerOf(orgId: Types.ObjectId): Promise<Actor> {
  const org = await Organization.findById(orgId, { ownerUserId: 1 }).lean();
  const u = org?.ownerUserId ? await runWithTenant({ organizationId: orgId }, () => User.findById(org.ownerUserId, { name: 1 }).lean()) : null;
  return { kind: 'tenant', id: u?._id, name: u?.name ?? 'Owner' };
}

async function seedSettings() {
  await PlatformBillingSettings.updateOne(
    { key: 'default' },
    {
      $setOnInsert: {
        key: 'default', legalName: 'TeamGoDevs Technologies Private Limited', gstin: '33AAKCT4821M1Z7', pan: 'AAKCT4821M', state: 'Tamil Nadu',
        address: { line1: '4th Floor, Tidel Park', line2: 'Peelamedu', city: 'Coimbatore', state: 'Tamil Nadu', postalCode: '641014', country: 'IN' },
        email: 'billing@teamgodevs.demo', phone: '+91 422 400 1200', sac: '998315', gstRate: 1800, invoicePrefix: 'TGD', paymentTermsDays: 7, graceDays: 7,
        bank: { accountName: 'TeamGoDevs Technologies Pvt Ltd', bankName: 'Demo Bank, Coimbatore', accountNumber: '50200012345678', ifsc: 'DEMO0001234', upiId: 'teamgodevs@demobank' },
      },
    },
    { upsert: true },
  );
}

async function seedInvoices(orgIds: Types.ObjectId[]) {
  if (await SaasInvoice.exists({ dedupeKey: /^seed:/ })) return 'invoices already seeded';
  const settings = await getBillingSettings();
  const now = new Date();
  const at = (i: number) => orgIds[i % orgIds.length]!;

  // 1. Paid: the current annual period of the first tenant.
  const paidOrg = at(0);
  const sub0 = await runWithTenant({ organizationId: paidOrg }, () => Subscription.findOne({}).lean());
  const plan0 = sub0 ? await SubscriptionPlan.findById(sub0.planId).lean() : null;
  if (sub0 && plan0) {
    const interval = (sub0.interval ?? 'annual') as Interval;
    const inv = await inTransaction((session) => issueInvoice(paidOrg, {
      reason: 'renewal', issueDate: sub0.currentPeriodStart, periodStart: sub0.currentPeriodStart, periodEnd: sub0.currentPeriodEnd, planCode: plan0.code, interval,
      charges: [{ kind: 'plan', code: plan0.code, description: `${plan0.name} plan (${interval})`, amountMinor: priceFor(plan0, interval), periodStart: sub0.currentPeriodStart, periodEnd: sub0.currentPeriodEnd }],
      dedupeKey: `seed:paid:${String(paidOrg)}`, applyCredit: false,
    }, session));
    if (inv && inv.status === 'due') {
      await confirmPayment(inv._id, { method: 'bank_transfer', reference: 'NEFT-DEMO-240101' }, ADMIN);
      const paidAt = new Date(sub0.currentPeriodStart.getTime() + 2 * DAY_MS);
      await SaasInvoice.updateOne({ _id: inv._id }, { $set: { paidAt, 'payments.0.paidOn': paidAt, 'payments.0.confirmedAt': paidAt } });
    }
  }

  // 2. Due: a monthly tenant renewed two days ago.
  // 3. Overdue in grace: a monthly tenant whose renewal fell due three days ago.
  for (const [i, kind, ageDays] of [[1, 'due', 2], [2, 'overdue', 10]] as const) {
    const orgId = at(i);
    const sub = await runWithTenant({ organizationId: orgId }, () => Subscription.findOne({}).lean());
    const plan = sub ? await SubscriptionPlan.findById(sub.planId).lean() : null;
    if (!sub || !plan) continue;
    const start = new Date(now.getTime() - ageDays * DAY_MS);
    const end = addInterval(start, 'monthly');
    const inv = await inTransaction((session) => issueInvoice(orgId, {
      reason: 'renewal', issueDate: start, periodStart: start, periodEnd: end, planCode: plan.code, interval: 'monthly',
      charges: [{ kind: 'plan', code: plan.code, description: `${plan.name} plan (monthly)`, amountMinor: priceFor(plan, 'monthly'), periodStart: start, periodEnd: end }],
      dedupeKey: `seed:${kind}:${String(orgId)}`, applyCredit: false,
    }, session));
    const overdue = kind === 'overdue';
    const graceEndsAt = inv ? new Date(inv.dueDate.getTime() + settings.graceDays * DAY_MS) : undefined;
    await runWithTenant({ organizationId: orgId }, () => Subscription.updateOne({}, {
      $set: { status: overdue ? 'past_due' : 'active', interval: 'monthly', currentPeriodStart: start, currentPeriodEnd: end, ...(overdue ? { graceEndsAt } : {}) },
      ...(overdue ? {} : { $unset: { graceEndsAt: 1 } }),
    }));
    if (overdue && inv) {
      await runWithTenant({ organizationId: orgId }, () => AuditLog.create({ actorType: 'system', actorName: 'Subscription renewal job', action: 'subscription.past_due', entity: 'subscription', summary: `Invoice ${inv.number} is overdue. Pay within the grace period to avoid suspension.` }));
    }
  }
  return 'paid, due and overdue (in grace) invoices';
}

async function seedMarketplaceOrder(orgIds: Types.ObjectId[]) {
  if (await MarketplaceOrder.exists({ idempotencyKey: 'seed-demo-order' })) return 'order already seeded';
  const published = await ModuleDefinition.find({ lifecycle: 'published' }, { moduleId: 1 }).lean();
  for (const orgId of orgIds) {
    const entitled = new Set((await runWithTenant({ organizationId: orgId }, () => ModuleEntitlement.find({}, { moduleId: 1 }).lean())).map((e) => e.moduleId));
    for (const { moduleId } of published) {
      if (entitled.has(moduleId) || getModule(moduleId)?.alwaysOn) continue;
      try {
        await marketplaceQuote(orgId, moduleId);
      } catch {
        continue;
      }
      const owner = await ownerOf(orgId);
      const r = await createMarketplaceOrder(orgId, moduleId, owner, 'seed-demo-order');
      if (r.invoice && r.invoice.status === 'due') await submitPayment(orgId, r.invoice._id, { method: 'bank_transfer', reference: 'UTR-DEMO-778899' }, owner);
      return `${r.order.number} (${getModule(moduleId)?.name ?? moduleId}) awaiting confirmation`;
    }
  }
  return 'no tenant had a module left to buy';
}

async function seedSupportGrant(orgId: Types.ObjectId) {
  if (await SupportGrant.exists({ revokedAt: null, expiresAt: { $gt: new Date() } })) return 'active grant already present';
  const owner = await ownerOf(orgId);
  const startsAt = new Date(Date.now() - 60 * 60_000);
  const g = await SupportGrant.create({ organizationId: orgId, reason: 'Stock count variance on the last GRN — please check the batch entries', hours: 48, grantedBy: { id: owner.id, name: owner.name }, startsAt, expiresAt: new Date(startsAt.getTime() + 48 * 3_600_000) });
  await runWithTenant({ organizationId: orgId }, () => AuditLog.create({ actorType: 'user', actorId: owner.id, actorName: owner.name, action: 'support.granted', entity: 'supportGrant', entityId: String(g._id), summary: 'TeamGoDevs support granted read-only access for 48 hours: stock count variance on the last GRN' }));
  return '48-hour grant';
}

async function seedDeployments() {
  const releases = [
    { version: '1.0.0', title: 'General availability', releasedAt: new Date('2026-09-15'), notes: 'POS, inventory, purchasing, accounting, HRM and payroll.' },
    { version: '1.1.0', title: 'Industry packs', releasedAt: new Date('2026-11-10'), notes: 'Hotel, clinic, salon, workshop, logistics, education and real estate packs.' },
    { version: '1.2.0', title: 'SaaS billing & marketplace', releasedAt: new Date('2026-12-15'), notes: 'Subscription invoices, module marketplace checkout, support access grants and the deployment registry.' },
  ];
  for (const r of releases) await PlatformRelease.updateOne({ version: r.version }, { $setOnInsert: r }, { upsert: true });
  const kongu = await Organization.findOne({ name: /Kongu/i }, { _id: 1 }).lean();
  const kanchi = await Organization.findOne({ name: /Kanchi/i }, { _id: 1 }).lean();
  const deployments = [
    { customerName: 'Kongu Precision Components', organizationId: kongu?._id, environment: 'production' as const, url: 'https://erp.kongu-precision.demo', region: 'ap-south-1 (Mumbai)', appVersion: '1.1.0', dbHostLabel: 'mongo-kongu-prod-1', notes: 'On-premise mirror for the plant network.', lastDeployedAt: new Date('2026-11-18') },
    { customerName: 'Kanchi Kalanjiyam', organizationId: kanchi?._id, environment: 'production' as const, url: 'https://erp.kanchi-kalanjiyam.demo', region: 'ap-south-2 (Hyderabad)', appVersion: '1.2.0', dbHostLabel: 'mongo-kanchi-prod-1', lastDeployedAt: new Date('2026-12-16') },
  ];
  for (const d of deployments) {
    await DedicatedDeployment.updateOne({ customerName: d.customerName, environment: d.environment }, { $setOnInsert: { ...d, status: 'active', history: [{ version: d.appVersion, at: d.lastDeployedAt, by: 'TeamGoDevs Admin' }] } }, { upsert: true });
  }
  return `${releases.length} releases, ${deployments.length} deployments`;
}

export async function seedPlatformBilling() {
  await seedSettings();
  const orgs = await Organization.find({ status: 'active' }, { _id: 1 }).sort({ createdAt: 1 }).lean();
  const subs = await withoutTenant('seed: paying tenants', () => Subscription.find({ organizationId: { $in: orgs.map((o) => o._id) }, status: { $in: ['active', 'past_due'] } }, { organizationId: 1 }).lean());
  const paying = orgs.map((o) => o._id).filter((id) => subs.some((s) => String(s.organizationId) === String(id)));
  const parts = [await seedDeployments()];
  if (paying.length) {
    parts.push(await seedInvoices(paying));
    parts.push(await seedMarketplaceOrder(paying));
    parts.push(await seedSupportGrant(paying[0]!));
  } else parts.push('no paying tenants: skipped invoices, orders and support grant');
  console.log(`✓ platform billing: ${parts.join('; ')}`);
}
