/**
 * Development seed. Synthetic data only.
 *
 *   pnpm db:seed            idempotent: creates platform admin, plans and demo organisations if missing
 *   pnpm db:seed:reset      DROPS the database first (refused unless the URI is a local host)
 *   pnpm db:seed:industry   only the industry demo organisations
 *
 * Phase 1 seeds the platform foundation (orgs, branches, warehouses, users, roles, subscriptions).
 * Products, invoices, stock and ledgers are seeded by the Phase 2/3 modules once they exist.
 */
import mongoose, { Types } from 'mongoose';
import { config } from '../config';
import { connectDb, syncIndexes } from '../db';
import { hashPassword } from '../lib/auth-tokens';
import { runWithTenant, withoutTenant } from '../lib/tenant-context';
import { AuditLog, Branch, Organization, PlatformUser, Role, SubscriptionPlan, User, Warehouse } from '../models';
import { registerOrganization } from '../modules/core/onboarding.service';
import { syncModuleCatalog } from '../modules/platform/catalog-sync';

const args = new Set(process.argv.slice(2));
const PASSWORD = process.env.SEED_PASSWORD || 'GoDevs-demo-2026';

function assertSafeTarget() {
  const host = new URL(config.MONGODB_URI.replace('mongodb+srv://', 'https://').replace('mongodb://', 'http://')).hostname;
  // SEED_ALLOW_HOSTS lets a dev container stack name its database host (e.g. `mongo`).
  // It never overrides NODE_ENV=production.
  const allowed = ['127.0.0.1', 'localhost', '::1', ...(process.env.SEED_ALLOW_HOSTS ?? '').split(',').map((h) => h.trim()).filter(Boolean)];
  const local = allowed.includes(host);
  if (config.isProd || !local) {
    throw new Error(`Refusing to ${args.has('--reset') ? 'reset' : 'seed'} a non-local database (${host}, NODE_ENV=${config.NODE_ENV})`);
  }
}

const PLANS = [
  {
    code: 'starter', name: 'Starter', description: 'Single outlet billing and stock.',
    priceMonthlyMinor: 99_900, priceAnnualMinor: 999_000, trialDays: 14,
    includedModules: ['catalog', 'crm', 'inventory', 'pos'], limits: { users: 3, branches: 1, warehouses: 2 },
  },
  {
    code: 'growth', name: 'Growth', description: 'Multi-branch operations with purchasing and accounts.',
    priceMonthlyMinor: 249_900, priceAnnualMinor: 2_499_000, trialDays: 14,
    includedModules: ['catalog', 'crm', 'inventory', 'pos', 'purchasing', 'accounting', 'documents'], limits: { users: 15, branches: 5, warehouses: 10 },
  },
  {
    code: 'enterprise', name: 'Enterprise', description: 'All modules, custom limits and dedicated deployment option.',
    priceMonthlyMinor: 999_900, priceAnnualMinor: 9_999_000, trialDays: 30,
    includedModules: ['catalog', 'crm', 'inventory', 'pos', 'purchasing', 'accounting', 'hrm', 'payroll', 'projects', 'documents'],
    limits: { users: 200, branches: 50, warehouses: 100 },
  },
];

interface DemoOrg {
  name: string;
  industry: string;
  ownerEmail: string;
  ownerName: string;
  city: string;
  state: string;
  gstin?: string;
  branches: { name: string; code: string; city: string; warehouses: { name: string; code: string; type: 'store' | 'warehouse' | 'kitchen' | 'production' }[] }[];
  staff: { name: string; email: string; role: string; branches: string[] | 'all' }[];
}

const ORGS: DemoOrg[] = [
  {
    name: 'Annapoorna Kitchens', industry: 'restaurant', ownerEmail: 'owner@annapoorna.demo', ownerName: 'Meenakshi Sundaram', city: 'Coimbatore', state: 'Tamil Nadu', gstin: '33AAKCA1234F1Z5',
    branches: [{ name: 'RS Puram', code: 'RSP', city: 'Coimbatore', warehouses: [{ name: 'RS Puram kitchen', code: 'RSP-KIT', type: 'kitchen' }] }],
    staff: [
      { name: 'Karthik Rajan', email: 'manager@annapoorna.demo', role: 'branch_manager', branches: ['MAIN', 'RSP'] },
      { name: 'Divya Prakash', email: 'cashier@annapoorna.demo', role: 'cashier', branches: ['RSP'] },
      { name: 'Senthil Kumar', email: 'accounts@annapoorna.demo', role: 'accountant', branches: 'all' },
    ],
  },
  {
    name: 'Vastra Boutique', industry: 'boutique', ownerEmail: 'owner@vastra.demo', ownerName: 'Priya Venkatesh', city: 'Chennai', state: 'Tamil Nadu', gstin: '33AAFCV5678K1Z2',
    branches: [{ name: 'T Nagar', code: 'TNR', city: 'Chennai', warehouses: [{ name: 'T Nagar floor', code: 'TNR-ST', type: 'store' }] }],
    staff: [
      { name: 'Lakshmi Narayanan', email: 'store@vastra.demo', role: 'branch_manager', branches: ['TNR'] },
      { name: 'Arun Bose', email: 'cashier@vastra.demo', role: 'cashier', branches: ['TNR'] },
    ],
  },
  {
    name: 'Nilgiri Fresh Mart', industry: 'supermarket', ownerEmail: 'owner@nilgirifresh.demo', ownerName: 'Ramesh Iyer', city: 'Bengaluru', state: 'Karnataka', gstin: '29AAGCN4321M1Z8',
    branches: [
      { name: 'Indiranagar', code: 'IND', city: 'Bengaluru', warehouses: [{ name: 'Indiranagar store', code: 'IND-ST', type: 'store' }] },
      { name: 'Central DC', code: 'DC1', city: 'Bengaluru', warehouses: [{ name: 'Hoskote DC', code: 'DC1-WH', type: 'warehouse' }] },
    ],
    staff: [
      { name: 'Sowmya Rao', email: 'inventory@nilgirifresh.demo', role: 'inventory_manager', branches: ['DC1', 'IND'] },
      { name: 'Imran Khan', email: 'cashier@nilgirifresh.demo', role: 'cashier', branches: ['IND'] },
      { name: 'Gopal Hegde', email: 'purchase@nilgirifresh.demo', role: 'purchase_manager', branches: 'all' },
    ],
  },
  {
    name: 'Cauvery Traders', industry: 'wholesale', ownerEmail: 'owner@cauverytraders.demo', ownerName: 'Abdul Rahman', city: 'Madurai', state: 'Tamil Nadu', gstin: '33AAHFC9876P1Z4',
    branches: [{ name: 'Godown', code: 'GDN', city: 'Madurai', warehouses: [{ name: 'Main godown', code: 'GDN-WH', type: 'warehouse' }] }],
    staff: [
      { name: 'Vijay Anand', email: 'sales@cauverytraders.demo', role: 'sales_executive', branches: 'all' },
      { name: 'Revathi S', email: 'accounts@cauverytraders.demo', role: 'accountant', branches: 'all' },
    ],
  },
  {
    name: 'Kongu Precision Components', industry: 'manufacturing', ownerEmail: 'owner@kongu.demo', ownerName: 'Balasubramaniam K', city: 'Tiruppur', state: 'Tamil Nadu', gstin: '33AAJCK2468Q1Z1',
    branches: [{ name: 'Plant 1', code: 'PL1', city: 'Tiruppur', warehouses: [{ name: 'Raw material store', code: 'PL1-RM', type: 'warehouse' }, { name: 'Shop floor', code: 'PL1-SF', type: 'production' }] }],
    staff: [
      { name: 'Nithya Krishnan', email: 'stores@kongu.demo', role: 'inventory_manager', branches: ['PL1'] },
      { name: 'Hari Prasad', email: 'hr@kongu.demo', role: 'hr_manager', branches: 'all' },
    ],
  },
  {
    name: 'CoolCare Services', industry: 'services', ownerEmail: 'owner@coolcare.demo', ownerName: 'Joseph Mathew', city: 'Kochi', state: 'Kerala', gstin: '32AAKFC1357R1Z6',
    branches: [],
    staff: [{ name: 'Anjali Menon', email: 'auditor@coolcare.demo', role: 'auditor', branches: 'all' }],
  },
];

async function seedPlatform() {
  await syncModuleCatalog();
  for (const p of PLANS) await SubscriptionPlan.updateOne({ code: p.code }, { $setOnInsert: p }, { upsert: true });
  const email = 'admin@teamgodevs.demo';
  if (!(await PlatformUser.exists({ email }))) {
    await PlatformUser.create({ email, name: 'TeamGoDevs Admin', role: 'super_admin', passwordHash: await hashPassword(PASSWORD) });
    await PlatformUser.create({ email: 'support@teamgodevs.demo', name: 'TeamGoDevs Support', role: 'support', passwordHash: await hashPassword(PASSWORD) });
  }
  console.log('✓ platform: plans, module catalogue, platform users');
}

async function seedOrg(o: DemoOrg) {
  const exists = await withoutTenant('seed: idempotency check', () => User.exists({ email: o.ownerEmail }));
  if (exists) {
    console.log(`· ${o.name} already seeded`);
    return;
  }
  const { organization } = await registerOrganization({
    organization: { name: o.name, industry: o.industry as never, gstin: o.gstin, city: o.city, state: o.state },
    owner: { name: o.ownerName, email: o.ownerEmail, password: PASSWORD },
  });
  const orgId = organization._id as Types.ObjectId;
  await runWithTenant({ organizationId: orgId }, async () => {
    const codeToId = new Map<string, Types.ObjectId>();
    const main = await Branch.findOne({ code: 'MAIN' });
    codeToId.set('MAIN', main!._id);
    await Branch.updateOne({ _id: main!._id }, { $set: { name: `${o.city} main`, 'address.city': o.city, 'address.state': o.state } });
    for (const b of o.branches) {
      const br = await Branch.create({ name: b.name, code: b.code, gstin: o.gstin, address: { city: b.city, state: o.state } });
      codeToId.set(b.code, br._id);
      for (const w of b.warehouses) await Warehouse.create({ ...w, branchId: br._id });
    }
    const pwHash = await hashPassword(PASSWORD);
    for (const s of o.staff) {
      const role = await Role.findOne({ key: s.role });
      await User.create({
        email: s.email, name: s.name, passwordHash: pwHash, roleIds: [role!._id],
        branchAccess: s.branches === 'all' ? { all: true, branchIds: [] } : { all: false, branchIds: s.branches.map((c) => codeToId.get(c)!) },
      });
    }
    await AuditLog.create({ actorType: 'system', action: 'seed.completed', summary: 'Demo data created by seed script' });
  });
  console.log(`✓ ${o.name} (${o.industry}) — owner ${o.ownerEmail}`);
}

async function main() {
  assertSafeTarget();
  await connectDb(config.MONGODB_URI);
  if (args.has('--reset')) {
    await mongoose.connection.dropDatabase();
    console.log('✓ database dropped');
  }
  await syncIndexes();
  if (!args.has('--industry')) await seedPlatform();
  else await syncModuleCatalog();
  for (const o of ORGS) await seedOrg(o);
  // Suspend one tenant so the platform console shows a realistic mix.
  await Organization.updateOne({ name: 'CoolCare Services', status: 'active' }, { $set: { status: 'suspended', suspendedReason: 'Demo: suspended to illustrate tenant suspension' } });
  console.log(`\nAll demo accounts use the password from SEED_PASSWORD (default documented in docs/local-dev-credentials.md).`);
  await mongoose.disconnect();
}

main().catch(async (e) => {
  console.error(e instanceof Error ? e.message : e);
  await mongoose.disconnect().catch(() => undefined);
  process.exit(1);
});
