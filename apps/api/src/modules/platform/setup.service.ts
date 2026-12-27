/**
 * First-time setup of an empty database: the first TeamGoDevs administrator, the module catalogue and the plans.
 *
 * Safe to run again, and by two people at once: each part is written only while it is missing. An existing
 * administrator, plan, price or published module is never changed; those are managed in the platform console.
 * There is no default password and there are no default prices: both must be supplied.
 */
import { APPROVED_FEATURES, emailSchema, featureDef, getModule, missingDependencies, notForSale, passwordSchema, planSchema } from '@godevsflow/shared';
import { z } from 'zod';
import { db, inTransaction, Prisma, rawQuery } from '../../db/client';
import { hashPassword } from '../../lib/auth-tokens';
import { syncModuleCatalog } from './catalog-sync';

const price = z.number({ error: 'Set a price in paise (100 = ₹1)' }).int().min(0);
/** Plans on public sale. Enterprise is by enquiry, so it is not set up here. */
const LAUNCH_PLANS = ['starter', 'growth', 'professional'] as const;
const isLaunchPlan = (code: string): code is (typeof LAUNCH_PLANS)[number] => (LAUNCH_PLANS as readonly string[]).includes(code);

const catalogueSchema = z.strictObject({
  /** Modules on sale, with their price as an add-on. Everything else stays a draft that nobody can buy. */
  modules: z.record(z.string(), z.strictObject({ priceMonthlyMinor: price, priceAnnualMinor: price })),
  plans: z.array(planSchema.extend({
    priceMonthlyMinor: price, priceAnnualMinor: price, status: z.literal('active', { error: 'A launch plan must be active' }).default('active'),
    // Left out: the approved packaging of that plan.
    features: planSchema.shape.features.unwrap().optional(),
  }).strict()).min(1),
}).superRefine((c, ctx) => {
  const bad = (path: (string | number)[], message: string) => ctx.addIssue({ code: 'custom', path, message });
  for (const id of Object.keys(c.modules)) {
    const m = getModule(id);
    if (!m) bad(['modules', id], 'There is no such module');
    else if (!m.implemented) bad(['modules', id], 'This module is not built yet and cannot be sold');
  }
  const codes = c.plans.map((p) => p.code);
  for (const code of LAUNCH_PLANS) if (codes.filter((x) => x === code).length !== 1) bad(['plans'], `There must be exactly one "${code}" plan`);
  c.plans.forEach((p, i) => {
    if (!isLaunchPlan(p.code)) bad(['plans', i, 'code'], `Only ${LAUNCH_PLANS.slice(0, -1).join(', ')} and ${LAUNCH_PLANS.at(-1)} go on sale at launch. Add other plans later in the platform console`);
    const waiting = notForSale(p.features ?? {});
    if (waiting.length) bad(['plans', i, 'features'], `${waiting.map((f) => featureDef(f).name).join(', ')} may not be sold yet`);
    for (const id of p.includedModules) {
      if (id === 'core') continue;
      if (!c.modules[id]) bad(['plans', i, 'includedModules'], `"${id}" is not listed under modules`);
      if (!getModule(id)) continue;
      const missing = missingDependencies(id, p.includedModules);
      // Without them the customer could not switch the module on.
      if (missing.length) bad(['plans', i, 'includedModules'], `"${id}" does not work without ${missing.map((m) => `"${m}"`).join(', ')}`);
    }
  });
});
export type SetupCatalogue = z.infer<typeof catalogueSchema>;

/** Passwords printed in this repository, which was public until December 2026. */
const PUBLISHED_PASSWORDS = ['godevs-demo-2026', 'correct-horse-42'];
const adminSchema = z.object({ email: emailSchema, name: z.string().trim().min(2, 'Enter the administrator\'s name').max(100), password: passwordSchema.pipe(z.string().min(12, 'Use at least 12 characters')) })
  .refine((a) => !PUBLISHED_PASSWORDS.includes(a.password.toLowerCase()), { path: ['password'], message: 'This password is published. Choose another' })
  .refine((a) => !a.password.toLowerCase().includes(a.email.split('@')[0]!), { path: ['password'], message: 'The password must not contain the email name' });

export class SetupError extends Error {}
function check<S extends z.ZodType>(schema: S, value: unknown, what: string): z.infer<S> {
  const r = schema.safeParse(value);
  if (r.success) return r.data;
  throw new SetupError(`${what} cannot be used:\n${r.error.issues.map((i) => `  - ${i.path.join('.') || what}: ${i.message}`).join('\n')}`);
}
export const parseCatalogue = (value: unknown) => check(catalogueSchema, value, 'The catalogue file');

/** What is still missing, so the command asks only for that. */
export async function setupState() {
  const [admins, plans] = await Promise.all([db().platformUser.count({ where: { role: 'super_admin' } }), db().subscriptionPlan.count()]);
  return { needsAdmin: admins === 0, needsCatalogue: plans === 0 };
}

export interface SetupInput {
  admin?: { email: string; name: string; password: string };
  catalogue?: unknown;
  /** Puts the new plans on sale at once. Without it they wait for "Publish" in the platform console, and nobody can sign up. */
  publish?: boolean;
}

/** All or nothing: a failure leaves the database as it was. */
export async function runSetup(input: SetupInput) {
  const admin = input.admin && check(adminSchema, input.admin, 'The administrator');
  const catalogue = input.catalogue === undefined ? undefined : parseCatalogue(input.catalogue);
  const passwordHash = admin && (await hashPassword(admin.password));
  return inTransaction(async (tx) => {
    // A second run waits here, then finds everything done.
    await rawQuery(Prisma.sql`SELECT pg_advisory_xact_lock(hashtext('gdf:platform-setup'))::text`);
    const { needsAdmin, needsCatalogue } = await setupState();
    if (needsAdmin && !admin) throw new SetupError('There is no administrator yet. Give an email, a name and a password.');
    if (needsCatalogue && !catalogue) throw new SetupError('There are no plans yet. Give a catalogue file with --catalogue.');
    const log = (action: string, entity: string, summary: string, entityId?: string) =>
      tx.platformAuditLog.create({ data: { actorName: 'Setup command', action, entity, entityId, summary } });

    await syncModuleCatalog();
    if (needsCatalogue && catalogue) {
      for (const [moduleId, prices] of Object.entries(catalogue.modules)) {
        if (!getModule(moduleId)!.alwaysOn) await tx.moduleDefinition.update({ where: { moduleId }, data: { ...prices, lifecycle: 'published' } });
      }
      for (const { limits, features, ...p } of catalogue.plans) {
        const row = await tx.subscriptionPlan.create({ data: { ...p, features: features ?? (isLaunchPlan(p.code) ? APPROVED_FEATURES[p.code] : {}), publishedAt: input.publish ? new Date() : null, usersLimit: limits.users, branchesLimit: limits.branches, warehousesLimit: limits.warehouses } });
        await log('plan.created', 'plan', `Plan ${row.name} created during setup${input.publish ? ' and published' : ', not published'}`, row.id);
      }
    }
    if (needsAdmin && admin) {
      if (await tx.platformUser.findUnique({ where: { email: admin.email }, select: { id: true } })) throw new SetupError(`${admin.email} already has a platform account with fewer rights. Use another email.`);
      const u = await tx.platformUser.create({ data: { email: admin.email, name: admin.name, role: 'super_admin', passwordHash: passwordHash! } });
      await log('platform_user.created', 'platformUser', `First administrator ${u.name} created during setup`, u.id);
    }
    return { adminCreated: needsAdmin, catalogueCreated: needsCatalogue };
  }, { timeoutMs: 60_000 });
}
