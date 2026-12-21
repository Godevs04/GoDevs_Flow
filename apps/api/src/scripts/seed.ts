import './seed/env';
/**
 * Development seed. Synthetic data only.
 *
 *   pnpm db:seed            idempotent: creates platform admin, plans and demo organisations if missing
 *   pnpm db:seed:reset      DROPS the database first (refused unless the URI is a local host)
 *   pnpm db:seed:industry   only the industry demo organisations
 *
 * Platform: plans, the published module catalogue and platform operators.
 * Each demo business: profile, branches, staff, catalogue, customers, suppliers, employees, and
 * ~45 days of history (purchases, sales, returns, registers, expenses, attendance, payroll,
 * industry workflows) recorded through the real API on the days they happened — see ./seed/.
 */
import mongoose from 'mongoose';
import { config } from '../config';
import { connectDb, syncIndexes } from '../db';
import { hashPassword } from '../lib/auth-tokens';
import { MODULE_CATALOG } from '@godevsflow/shared/modules';
import { ModuleDefinition, Organization, PlatformUser, SubscriptionPlan } from '../models';
import { syncModuleCatalog } from '../modules/platform/catalog-sync';
import { installClock } from './seed/clock';
import { seedOrganisation } from './seed/engine';
import { startApi, stopApi } from './seed/http';
import { ORGS } from './seed/orgs';
// ---- SaaS billing & platform operations demo (platform work package) ----
import { setClock } from './seed/clock';
import { seedPlatformBilling } from './seed/platform-billing';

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

const BUSINESS = ['catalog', 'crm', 'inventory', 'pos', 'purchasing', 'accounting'];
const INDUSTRY_PACKS = MODULE_CATALOG.filter((m) => m.implemented && m.category === 'industry').map((m) => m.id);
const PRICES: Record<string, [number, number]> = { catalog: [0, 0], crm: [0, 0], inventory: [49_900, 499_000], pos: [49_900, 499_000], purchasing: [39_900, 399_000], accounting: [59_900, 599_000], hrm: [29_900, 299_000], payroll: [39_900, 399_000] };

const PLANS = [
  {
    code: 'starter', name: 'Starter', description: 'Single outlet billing and stock.',
    priceMonthlyMinor: 99_900, priceAnnualMinor: 999_000, trialDays: 14,
    includedModules: ['catalog', 'crm', 'inventory', 'pos'], limits: { users: 3, branches: 1, warehouses: 2 },
  },
  {
    code: 'growth', name: 'Growth', description: 'Multi-branch operations with purchasing and accounts.',
    priceMonthlyMinor: 249_900, priceAnnualMinor: 2_499_000, trialDays: 14,
    includedModules: [...BUSINESS, 'hrm', 'documents'], limits: { users: 15, branches: 5, warehouses: 10 },
  },
  {
    code: 'enterprise', name: 'Enterprise', description: 'All modules, custom limits and dedicated deployment option.',
    priceMonthlyMinor: 999_900, priceAnnualMinor: 9_999_000, trialDays: 30,
    includedModules: [...BUSINESS, 'hrm', 'payroll', ...INDUSTRY_PACKS, 'projects', 'documents'],
    limits: { users: 200, branches: 50, warehouses: 100 },
  },
];

async function seedPlatform() {
  await syncModuleCatalog();
  for (const p of PLANS) await SubscriptionPlan.updateOne({ code: p.code }, { $set: { includedModules: p.includedModules }, $setOnInsert: { ...p, includedModules: undefined } }, { upsert: true });
  // Publish every implemented module with a list price; unimplemented ones stay in draft.
  for (const m of MODULE_CATALOG.filter((x) => x.implemented && !x.alwaysOn)) {
    const [monthly, annual] = PRICES[m.id] ?? [69_900, 699_000];
    await ModuleDefinition.updateOne({ moduleId: m.id, lifecycle: { $in: ['draft', 'published'] } }, { $set: { lifecycle: 'published', priceMonthlyMinor: monthly, priceAnnualMinor: annual } });
  }
  const email = 'admin@teamgodevs.demo';
  if (!(await PlatformUser.exists({ email }))) {
    await PlatformUser.create({ email, name: 'TeamGoDevs Admin', role: 'super_admin', passwordHash: await hashPassword(PASSWORD) });
    await PlatformUser.create({ email: 'support@teamgodevs.demo', name: 'TeamGoDevs Support', role: 'support', passwordHash: await hashPassword(PASSWORD) });
  }
  console.log('✓ platform: plans, module catalogue, platform users');
}

async function main() {
  assertSafeTarget();
  await connectDb(config.MONGODB_URI, config.MONGO_DB_NAME);
  if (args.has('--reset')) {
    await mongoose.connection.dropDatabase();
    console.log('✓ database dropped');
  }
  await syncIndexes();
  if (!args.has('--industry')) await seedPlatform();
  else await syncModuleCatalog();
  installClock();
  await startApi();
  const t0 = performance.now();
  try {
    for (const o of ORGS) await seedOrganisation(o, PASSWORD);
  } finally {
    await stopApi();
  }
  // Suspend one tenant so the platform console shows a realistic mix.
  for (const o of ORGS.filter((x) => x.suspended)) {
    await Organization.updateOne({ name: o.name, status: 'active' }, { $set: { status: 'suspended', suspendedReason: 'Demo: suspended to illustrate tenant suspension' } });
  }
  // ---- SaaS billing & platform operations demo (platform work package); works with SEED_ONLY ----
  setClock(null);
  await seedPlatformBilling();
  console.log(`\nSeeded ${ORGS.length} organisations in ${((performance.now() - t0) / 1000).toFixed(0)}s.`);
  console.log(`\nAll demo accounts use the password from SEED_PASSWORD (default documented in docs/local-dev-credentials.md).`);
  await mongoose.disconnect();
}

main().catch(async (e) => {
  console.error(e instanceof Error ? e.message : e);
  await mongoose.disconnect().catch(() => undefined);
  process.exit(1);
});
