import { experienceFor, modulesToActivate, setupTitle, wordsFor, type SetupStepKey, type TradeSetup } from '@godevsflow/shared/industry';
import { getModule, missingDependencies, requiredChain } from '@godevsflow/shared/modules';
import { can, evaluate, SYSTEM_ROLES } from '@godevsflow/shared/permissions';
import { db } from '../../db/client';
import type { TenantAuth } from '../../middleware/auth';

/** Everything here runs inside the organisation's tenant context. */

export type Answers = Partial<Pick<TradeSetup, 'sells' | 'shops' | 'alterations'>>;
/** Without a key: the trade has no ready setup, but its owner was asked something. */
export interface Applied { key?: string; version?: number; appliedAt?: string; /** What the owner answered, at sign-up or later. */ answers?: Answers }
/** What nothing else in the business shows. The other answers are kept where they take effect. */
export const answersOf = (s: Partial<TradeSetup>): Answers => ({ ...(s.sells ? { sells: s.sells } : {}), ...(s.shops ? { shops: s.shops } : {}), ...(s.alterations ? { alterations: s.alterations } : {}) });
const orgNow = () => db().organization.findFirstOrThrow({ select: { id: true, industry: true, industrySetup: true, legalName: true, gstin: true, address: true } });

/** Switches on what was never switched on or off before, in the given order, and says which. */
async function switchOn(wanted: string[], actorId: string | undefined) {
  const published = new Set((await db().moduleDefinition.findMany({ where: { lifecycle: 'published', moduleId: { in: wanted } }, select: { moduleId: true } })).map((m) => m.moduleId));
  const ents = await db().moduleEntitlement.findMany();
  const active = ents.filter((e) => e.status === 'activated').map((e) => e.moduleId);
  const activated: string[] = [];
  const now = { status: 'activated' as const, activatedAt: new Date(), activatedBy: actorId ?? null };
  for (const moduleId of wanted) {
    if (!published.has(moduleId) || missingDependencies(moduleId, active).length) continue;
    const e = ents.find((y) => y.moduleId === moduleId);
    if (e && e.status !== 'available') continue;
    if (e) await db().moduleEntitlement.update({ where: { id: e.id }, data: now });
    else await db().moduleEntitlement.create({ data: { moduleId, source: 'plan', ...now } });
    active.push(moduleId);
    activated.push(moduleId);
  }
  return activated;
}

/** Dealer functions are what Professional is bought for, so they are on from the start, whatever the trade. On Growth the business switches them on when it sells to dealers. */
export const switchOnDealers = async (plan: { features: unknown }, actorId?: string) => ((plan.features as Record<string, unknown> | null)?.['wholesale.advanced'] === true ? switchOn([...requiredChain('wholesale'), 'wholesale'].filter((m) => m !== 'core'), actorId) : []);

/** For a new business of a trade without its own setup: everything its plan includes, so that it can start to work. Trade packs are left out. */
export async function switchOnPlan(planModules: readonly string[], actorId: string) {
  const wanted = [...new Set(planModules.filter((m) => getModule(m)?.category !== 'industry').flatMap((m) => [...requiredChain(m), m]))].filter((m) => m !== 'core');
  return switchOn(wanted, actorId);
}

/**
 * Sets a business up for its trade: switches on the modules its plan and its industry experience include, and starts its item groups.
 * Safe to repeat. It switches on only what was never switched on or off before, and adds groups only to an empty list, so a
 * customer's own choices stay. Call inside a transaction.
 */
export async function applyExperience(actorId: string | undefined, setup?: Partial<TradeSetup>) {
  const org = await orgNow();
  const x = experienceFor(org.industry);
  if (!x) return null;
  const before = org.industrySetup as unknown as Applied | null;
  if (before?.key === x.key && (before.version ?? 0) >= x.version) return { key: x.key, version: before.version ?? 0, activated: [] as string[], changed: false };

  const sub = await db().subscription.findFirst({ select: { planId: true } });
  const plan = sub ? await db().subscriptionPlan.findUnique({ where: { id: sub.planId }, select: { includedModules: true } }) : null;
  const answers = setup ? answersOf(setup) : !before?.key || before.key === x.key ? before?.answers : undefined;
  const wanted = modulesToActivate(plan?.includedModules ?? [], org.industry, answers);
  const activated = await switchOn(wanted, actorId);
  if (!(await db().category.count())) await db().category.createMany({ data: x.categories.map((name) => ({ name })) });
  await db().organization.update({ where: { id: org.id }, data: { industrySetup: { key: x.key, version: x.version, appliedAt: new Date().toISOString(), ...(answers ? { answers } : {}) } } });
  return { key: x.key, version: x.version, activated, changed: true };
}

/** Sets a new business up: for its trade, or with everything in its plan, and in both cases as its owner answered. */
export async function startSetup(planModules: readonly string[], actorId: string, setup?: Partial<TradeSetup>) {
  if (await applyExperience(actorId, setup)) return;
  await switchOnPlan(planModules, actorId);
  if (!setup) return;
  if (setup.sells === 'retail_wholesale') await switchOn([...requiredChain('wholesale'), 'wholesale'].filter((m) => m !== 'core'), actorId);
  const answers = answersOf(setup);
  if (Object.keys(answers).length) await db().organization.updateMany({ data: { industrySetup: { answers } } });
}

/** Whether a role already allows something, by its own line or a wider one (`pos.*`). */
const allows = (permissions: string[], p: string) => evaluate({ grants: permissions, activeModules: [p.split('.')[0]!] } as never, p).allowed || permissions.includes('*');

/**
 * What applying the trade's setup would do, for the person to see first. Built-in roles that are missing are added. A role that
 * exists may have been changed on purpose, so what the standard role has beyond it is only offered.
 */
export async function setupReview(industry?: string) {
  const org = await orgNow();
  const x = experienceFor(industry ?? org.industry);
  const before = org.industrySetup as unknown as Applied | null;
  const [roles, groups] = await Promise.all([db().role.findMany({ where: { archivedAt: null }, include: { permissions: { select: { permission: true } } } }), db().category.count()]);
  const missing = SYSTEM_ROLES.filter((r) => !roles.some((h) => h.key === r.key)).map((r) => ({ key: r.key, name: r.name, description: r.description }));
  const behind = SYSTEM_ROLES.flatMap((r) => {
    const have = roles.find((h) => h.key === r.key && h.system && !h.locked);
    if (!have) return [];
    const mine = have.permissions.map((p) => p.permission);
    const adds = r.permissions.filter((p) => !p.includes('*') && !allows(mine, p));
    return adds.length ? [{ key: r.key, name: have.name, adds }] : [];
  });
  return {
    industry: x ? { key: x.key, name: x.name } : null,
    isNew: Boolean(x && (before?.key !== x.key || (before.version ?? 0) < x.version)),
    categories: x && !groups ? [...x.categories] : [],
    roles: { missing, behind },
  };
}

/** Adds the missing built-in roles, and to the roles named, what the standard role has beyond them. Nothing is ever taken away. */
export async function applyRoles(updateRoles: string[]) {
  const { roles } = await setupReview();
  for (const m of roles.missing) {
    const r = SYSTEM_ROLES.find((d) => d.key === m.key)!;
    await db().role.create({ data: { name: r.name, key: r.key, description: r.description, system: true, locked: Boolean(r.locked), permissions: { create: [...new Set(r.permissions)].map((permission) => ({ permission })) } } });
  }
  const updated = roles.behind.filter((b) => updateRoles.includes(b.key));
  for (const u of updated) {
    const role = await db().role.findFirstOrThrow({ where: { key: u.key }, select: { id: true } });
    await db().rolePermission.createMany({ data: u.adds.map((permission) => ({ roleId: role.id, permission })), skipDuplicates: true });
  }
  return { added: roles.missing.map((r) => r.name), updated: updated.map((u) => ({ name: u.name, adds: u.adds })) };
}

interface Step { title: string; detail: string; path: string; permission: string; optional?: boolean; done: () => Promise<boolean> }
const some = async (n: Promise<number>) => (await n) > 0;

/** Each step is ticked by the business's own records, never by a click. */
function stepsFor(org: Awaited<ReturnType<typeof orgNow>>): Record<SetupStepKey | 'branches' | 'modules', Step> {
  const w = wordsFor(org.industry);
  const items = w.items.toLowerCase();
  const variants = experienceFor(org.industry)?.newItem.variants.map((v) => v.toLowerCase()).join(' and ') || 'size';
  return {
    profile: {
      title: 'Complete the business profile', detail: 'The legal name, address and GSTIN are printed on every invoice.', path: '/app/settings', permission: 'core.organization.configure',
      done: async () => Boolean(org.legalName && (org.gstin || (org.address as { line1?: string } | null)?.line1)),
    },
    branches: {
      title: 'Review branches and stores', detail: 'Each branch keeps its own stock and bill numbers.', path: '/app/branches', permission: 'core.branch.view', optional: true,
      done: async () => { const b = await db().branch.findMany({ where: { archivedAt: null }, select: { address: true } }); return b.length > 1 || b.some((x) => (x.address as { line1?: string } | null)?.line1); },
    },
    modules: {
      title: 'Switch on the modules you need', detail: 'Only modules that are on appear in the menu.', path: '/app/modules', permission: 'core.module.configure',
      done: () => some(db().moduleEntitlement.count({ where: { status: 'activated' } })),
    },
    items: {
      title: `Add your ${items}`, detail: 'Add them one by one, or bring them all in from a spreadsheet.', path: '/app/products', permission: 'catalog.product.create',
      done: () => some(db().product.count({ where: { status: 'active' } })),
    },
    sizes: {
      title: `Add ${variants}`, detail: `Open one of your ${items} and create every ${variants} at once. Each gets its own barcode and stock.`, path: '/app/products', permission: 'catalog.product.create', optional: true,
      done: () => some(db().product.count({ where: { variantGroupId: { not: null } } })),
    },
    weighed: {
      title: 'Mark loose items', detail: 'Items sold by weight get a 6-digit code, so the label from your scale can be scanned.', path: '/app/products', permission: 'catalog.product.edit', optional: true,
      done: () => some(db().product.count({ where: { isWeighed: true } })),
    },
    reorder_levels: {
      title: 'Set when to reorder', detail: 'With a reorder level on an item, you see what to buy before the shelf is empty.', path: '/app/products', permission: 'catalog.product.edit', optional: true,
      done: () => some(db().product.count({ where: { reorderLevelMilli: { gt: 0 } } })),
    },
    serials: {
      title: 'Track serial numbers or IMEI', detail: 'Choose "Serial" on the products that carry one. Each unit is then followed from purchase to repair.', path: '/app/products', permission: 'catalog.product.edit',
      done: () => some(db().product.count({ where: { tracking: 'serial' } })),
    },
    warranty: {
      title: 'Set warranty periods', detail: 'Enter the months on each product. The warranty then starts on the day of sale.', path: '/app/products', permission: 'catalog.product.edit', optional: true,
      done: () => some(db().product.count({ where: { warrantyMonths: { gt: 0 } } })),
    },
    suppliers: {
      title: 'Add a supplier', detail: 'The people you buy from, with their GSTIN and what you owe them.', path: '/app/suppliers', permission: 'purchasing.supplier.create',
      done: () => some(db().supplier.count()),
    },
    stock: {
      title: 'Bring in your stock', detail: 'Receive goods against a supplier bill, or enter what is on the shelf today as opening stock.', path: '/app/purchases/new', permission: 'purchasing.receipt.create',
      done: () => some(db().stockBalance.count({ where: { qtyMilli: { gt: 0 } } })),
    },
    team: {
      title: 'Add your team', detail: 'Give each person a role and the branches they work at.', path: '/app/users', permission: 'core.user.create', optional: true,
      done: async () => (await db().user.count()) > 1,
    },
    shift: {
      title: 'Open a cash shift', detail: 'Count the cash in the drawer when you start. At closing, the app tells you how much should be there.', path: '/app/registers', permission: 'pos.register.view',
      done: () => some(db().registerShift.count()),
    },
    first_bill: {
      title: 'Make your first bill', detail: 'Scan or search, take the payment and print.', path: '/app/pos', permission: 'pos.sale.create',
      done: () => some(db().salesInvoice.count({ where: { kind: 'invoice' } })),
    },
  };
}

/** The steps this person may do, for their trade. */
export async function setupGuide(auth: TenantAuth) {
  const org = await orgNow();
  const x = experienceFor(org.industry);
  const all = stepsFor(org);
  const several = (org.industrySetup as unknown as Applied | null)?.answers?.shops === 'several';
  const place = setupTitle(org.industry) === 'About your shop' ? 'shop' : 'branch';
  if (several) all.branches = { ...all.branches, title: `Add your other ${place === 'shop' ? 'shops' : 'branches'}`, detail: `Each ${place} keeps its own stock and bill numbers. Your plan says how many you can have.`, done: async () => (await db().branch.count({ where: { archivedAt: null } })) > 1 };
  const keys: (keyof typeof all)[] = x ? x.steps.flatMap((k) => (k === 'profile' && several ? [k, 'branches' as const] : [k])) : ['profile', 'branches', 'team', 'modules'];
  const mine = keys.filter((k) => can(auth, all[k].permission));
  const steps = await Promise.all(mine.map(async (key) => { const { done, permission: _p, ...s } = all[key]; return { key, ...s, optional: Boolean(s.optional), done: await done() }; }));
  const applied = org.industrySetup as unknown as Applied | null;
  return {
    industry: x ? { key: x.key, name: x.name, roles: x.roles } : null,
    /** The trade's setup was not applied yet, or something was added to it since. */
    canApply: Boolean(x && (applied?.key !== x.key || (applied.version ?? 0) < x.version) && can(auth, 'core.module.configure')),
    /** Whether this person may also add and update roles. */
    mayChangeRoles: can(auth, 'core.role.manage'),
    steps,
    complete: steps.every((s) => s.done || s.optional),
  };
}
