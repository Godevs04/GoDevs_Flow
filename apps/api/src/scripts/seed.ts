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
import pg from 'pg';
import { config } from '../config';
import { connectDb, db, disconnectDb } from '../db/client';
import { hashPassword } from '../lib/auth-tokens';
import { newId } from '../lib/ids';
import { seal } from '../lib/secret-box';
import { withoutTenant } from '../lib/tenant-context';
import { APPROVED_FEATURES } from '@godevsflow/shared/entitlements';
import { MODULE_CATALOG } from '@godevsflow/shared/modules';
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
/** Authenticator key of the demo staff. Published on purpose: it exists only in demo data. */
const DEMO_MFA_KEY = 'GODEVSFLOWDEMOSECRETKEYONLYLOCAL';

/** The owner connection, used only to empty the tables on --reset (the app role cannot TRUNCATE). */
const OWNER_URL = process.env.DATABASE_MIGRATE_URL ?? '';

function assertSafeTarget() {
  // SEED_ALLOW_HOSTS lets a dev container stack name its database host (e.g. `postgres`).
  // It never overrides NODE_ENV=production.
  const allowed = ['127.0.0.1', 'localhost', '::1', ...(process.env.SEED_ALLOW_HOSTS ?? '').split(',').map((h) => h.trim()).filter(Boolean)];
  const urls = [config.DATABASE_URL, ...(args.has('--reset') ? [OWNER_URL] : [])];
  for (const url of urls) {
    if (!url) throw new Error('--reset needs DATABASE_MIGRATE_URL (the schema owner) to empty the tables');
    const host = new URL(url).hostname;
    if (config.isProd || !allowed.includes(host)) {
      throw new Error(`Refusing to ${args.has('--reset') ? 'reset' : 'seed'} a non-local database (${host}, NODE_ENV=${config.NODE_ENV})`);
    }
  }
}

/** Empties every application table (schema and migrations stay). Owner connection, one statement. */
async function resetDatabase() {
  const c = new pg.Client({ connectionString: OWNER_URL });
  await c.connect();
  try {
    const { rows } = await c.query<{ t: string }>("SELECT quote_ident(tablename) AS t FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'");
    if (rows.length) await c.query(`TRUNCATE ${rows.map((r) => r.t).join(', ')} RESTART IDENTITY CASCADE`);
  } finally {
    await c.end();
  }
}

const BUSINESS = ['catalog', 'crm', 'inventory', 'pos', 'purchasing', 'accounting'];
const INDUSTRY_PACKS = MODULE_CATALOG.filter((m) => m.implemented && m.category === 'industry').map((m) => m.id);
const PRICES: Record<string, [number, number]> = { catalog: [0, 0], crm: [0, 0], inventory: [49_900, 499_000], pos: [49_900, 499_000], purchasing: [39_900, 399_000], accounting: [59_900, 599_000], hrm: [29_900, 299_000], payroll: [39_900, 399_000] };

const PLANS = [
  {
    code: 'starter', name: 'Starter', description: 'Single outlet billing and stock.',
    priceMonthlyMinor: 99_900, priceAnnualMinor: 999_000, trialDays: 14,
    includedModules: ['catalog', 'crm', 'inventory', 'pos', 'purchasing'], limits: { users: 3, branches: 1, warehouses: 2 }, features: APPROVED_FEATURES.starter, selfService: true,
  },
  {
    code: 'growth', name: 'Growth', description: 'Multi-branch operations with purchasing and accounts.',
    priceMonthlyMinor: 199_900, priceAnnualMinor: 1_999_000, trialDays: 14,
    includedModules: [...BUSINESS, 'hrm', 'payroll', 'projects', 'documents', 'wholesale'], limits: { users: 15, branches: 5, warehouses: 10 }, features: APPROVED_FEATURES.growth, selfService: true,
  },
  {
    code: 'professional', name: 'Professional', description: 'Advanced wholesale, public API and webhooks for larger teams.',
    priceMonthlyMinor: 399_900, priceAnnualMinor: 3_999_000, trialDays: 14,
    includedModules: [...BUSINESS, 'hrm', 'payroll', 'projects', 'documents', 'wholesale'], limits: { users: 30, branches: 10, warehouses: 20 }, features: APPROVED_FEATURES.professional, selfService: true,
  },
  {
    code: 'enterprise', name: 'Enterprise', description: 'All modules, custom limits and dedicated deployment option.',
    priceMonthlyMinor: 999_900, priceAnnualMinor: 9_999_000, trialDays: 30,
    includedModules: [...BUSINESS, 'hrm', 'payroll', ...INDUSTRY_PACKS, 'projects', 'documents'],
    limits: { users: 200, branches: 50, warehouses: 100 }, features: APPROVED_FEATURES.enterprise, selfService: false,
  },
];

async function seedPlatform() {
  await syncModuleCatalog();
  for (const { limits, ...p } of PLANS) {
    const caps = { usersLimit: limits.users, branchesLimit: limits.branches, warehousesLimit: limits.warehouses };
    await db().subscriptionPlan.upsert({ where: { code: p.code }, update: { includedModules: p.includedModules, features: p.features }, create: { ...p, ...caps, publishedAt: p.selfService ? new Date() : null } });
  }
  // Publish every implemented module with a list price; unimplemented ones stay in draft.
  for (const m of MODULE_CATALOG.filter((x) => x.implemented && !x.alwaysOn)) {
    const [monthly, annual] = PRICES[m.id] ?? [69_900, 699_000];
    await db().moduleDefinition.updateMany({ where: { moduleId: m.id, lifecycle: { in: ['draft', 'published'] } }, data: { lifecycle: 'published', priceMonthlyMinor: monthly, priceAnnualMinor: annual } });
  }
  const email = 'admin@teamgodevs.demo';
  if (!(await db().platformUser.findUnique({ where: { email }, select: { id: true } }))) {
    // Demo staff share one published authenticator key, so a demo or a browser test can sign in. Demo data only.
    for (const u of [{ email, name: 'TeamGoDevs Admin', role: 'super_admin' as const }, { email: 'support@teamgodevs.demo', name: 'TeamGoDevs Support', role: 'support' as const }]) {
      const id = newId();
      await db().platformUser.create({ data: { ...u, id, passwordHash: await hashPassword(PASSWORD), mfaSecret: seal(DEMO_MFA_KEY, id), mfaEnabledAt: new Date() } });
    }
  }
  console.log('✓ platform: plans, module catalogue, platform users');
}

async function main() {
  assertSafeTarget();
  if (args.has('--reset')) {
    await resetDatabase();
    console.log('✓ database emptied');
  }
  await connectDb(config.DATABASE_URL);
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
    await withoutTenant('seed: demo suspension', () => db().organization.updateMany({ where: { name: o.name, status: 'active' }, data: { status: 'suspended', suspendedReason: 'Demo: suspended to illustrate tenant suspension' } }));
  }
  // ---- SaaS billing & platform operations demo (platform work package); works with SEED_ONLY ----
  setClock(null);
  await seedPlatformBilling();
  console.log(`\nSeeded ${ORGS.length} organisations in ${((performance.now() - t0) / 1000).toFixed(0)}s.`);
  console.log(`\nAll demo accounts use the password from SEED_PASSWORD (default documented in docs/local-dev-credentials.md).`);
  await disconnectDb();
}

main().catch(async (e) => {
  console.error(e instanceof Error ? e.message : e);
  await disconnectDb().catch(() => undefined);
  process.exit(1);
});
