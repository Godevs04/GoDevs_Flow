import { onlyAsked, readTradeConfig, setupQuestions, type SetupKey, type SetupQuestion, type TradeSetup } from '@godevsflow/shared/industry';
import { requiredChain } from '@godevsflow/shared/modules';
import { can } from '@godevsflow/shared/permissions';
import { db, inTransaction, Prisma, rawQuery } from '../../db/client';
import { loadEntitlements } from '../../lib/entitlements';
import { AppError } from '../../lib/errors';
import type { TenantAuth } from '../../middleware/auth';
import { answersOf, type Applied } from './experience.service';
import { openWorkIn } from './industry-change.service';
import { assertRoomFor, holdPlan } from './limits';
import { activateModule, deactivateModule } from './module.service';

/**
 * The questions of sign-up, answered again later. What is shown is what the business has now, not what was once answered: a
 * module may have been switched on elsewhere, a branch added. Changing an answer adds or hides; it never removes a record, a
 * branch or a stock location. Everything here runs inside the organisation's tenant context.
 */
export interface SetupAnswer extends SetupQuestion { value: string; /** Why it cannot be changed here. */ locked: string | null }

/** The module behind an answer. */
const MODULE = { sells: 'wholesale', alterations: 'retail' } as const;
const ON = { sells: 'retail_wholesale', alterations: 'yes' } as const;
const isModuleKey = (k: SetupKey): k is keyof typeof MODULE => k in MODULE;

export async function setupAnswers(auth: TenantAuth): Promise<SetupAnswer[]> {
  const [org, ents, limits, branches, main, room, settings] = await Promise.all([
    db().organization.findFirstOrThrow({ select: { industry: true, industrySetup: true } }),
    db().moduleEntitlement.findMany({ select: { moduleId: true, status: true } }),
    loadEntitlements().then((e) => e.limits),
    db().branch.count({ where: { archivedAt: null } }),
    db().branch.findFirst({ where: { isDefault: true }, select: { id: true } }),
    db().warehouse.findFirst({ where: { archivedAt: null, type: 'warehouse' }, orderBy: { id: 'asc' }, select: { name: true } }),
    db().businessSettings.findFirst({ select: { tradeConfig: true } }),
  ]);
  const said = (org.industrySetup as unknown as Applied | null)?.answers;
  const status = new Map(ents.map((e) => [e.moduleId, e.status]));
  const rules = readTradeConfig(settings?.tradeConfig);
  const several = branches > 1;
  const now: TradeSetup = {
    sells: status.get('wholesale') === 'activated' ? 'retail_wholesale' : 'retail_only',
    alterations: status.get('retail') === 'activated' ? 'yes' : 'no',
    shops: several ? 'several' : (said?.shops ?? 'one'),
    stock: room ? 'stock_room' : 'shop',
    sizeSystem: rules.sizeSystem,
    expiryDays: String(rules.nearExpiryDays) as TradeSetup['expiryDays'],
  };
  const lock = (key: SetupKey): string | null => {
    if (isModuleKey(key)) {
      if (status.get(MODULE[key]) === 'suspended') return 'Suspended by TeamGoDevs. Ask from Help.';
      return can(auth, 'core.module.configure') ? null : 'Somebody who manages modules can change this.';
    }
    if (key === 'shops' && several) return `You have ${branches}. Add or close them under Branches.`;
    if (key === 'stock' && room) return `You have "${room.name}". Its stock and records stay; you find it under Branches.`;
    if (key === 'stock' && !can(auth, 'core.warehouse.create', { branchId: main?.id })) return 'Somebody who manages stock locations can change this.';
    return null;
  };
  // What is there already is shown even where the plan has no room for more.
  const questions = setupQuestions(org.industry, { dealers: status.has('wholesale'), branches: several ? null : limits.branches, places: room ? null : limits.warehouses });
  return questions.map((q) => {
    const value = now[q.key];
    // Any number of days may have been typed in the rules.
    const options = q.options.some((o) => o.value === value) ? q.options : [...q.options, { value, label: q.key === 'expiryDays' ? `${value} days before` : value }];
    return { ...q, options, value, locked: lock(q.key) };
  });
}

/** Puts the changed answers into effect, all or none, and says what was before. */
export async function changeAnswers(auth: TenantAuth, given: Partial<TradeSetup>) {
  return inTransaction(async (tx) => {
    // In the order a change of trade or of plan takes them.
    await holdPlan();
    await rawQuery(Prisma.sql`SELECT id FROM organizations WHERE id = NULLIF(current_setting('app.org_id', true), '')::uuid FOR UPDATE`);
    const now = await setupAnswers(auth);
    const asked = onlyAsked(now, given);
    const strange = Object.keys(given).filter((k) => !(k in asked));
    if (strange.length) throw new AppError('VALIDATION_FAILED', 'Your business is not asked this', { fields: Object.fromEntries(strange.map((k) => [k, 'Not asked for your trade and plan'])) });
    const todo = now.filter((q) => asked[q.key] !== undefined && asked[q.key] !== q.value);
    const held = todo.filter((q) => q.locked);
    if (held.length) throw new AppError('INVALID_STATE', `${held[0]!.label}: ${held[0]!.locked}`, { fields: Object.fromEntries(held.map((q) => [q.key, q.locked!])) });

    for (const { key } of todo) {
      if (isModuleKey(key)) await switchTo(MODULE[key], asked[key] === ON[key], auth.userId);
      else if (key === 'stock') await addStockRoom(auth.userId);
    }
    if (asked.sizeSystem || asked.expiryDays) {
      const s = await tx.businessSettings.findFirst({ select: { tradeConfig: true } });
      const tradeConfig = { ...readTradeConfig(s?.tradeConfig), ...(asked.sizeSystem ? { sizeSystem: asked.sizeSystem } : {}), ...(asked.expiryDays ? { nearExpiryDays: Number(asked.expiryDays) } : {}) };
      await tx.businessSettings.upsert({ where: { organizationId: auth.organizationId }, update: { tradeConfig }, create: { tradeConfig } });
    }
    const org = await tx.organization.findFirstOrThrow({ select: { id: true, industrySetup: true } });
    const before = org.industrySetup as unknown as Applied | null;
    await tx.organization.update({ where: { id: org.id }, data: { industrySetup: { ...before, answers: { ...before?.answers, ...answersOf(asked) } } } });
    const label = (q: SetupQuestion, v: string) => q.options.find((o) => o.value === v)?.label ?? v;
    return { items: await setupAnswers(auth), changed: todo.map((q) => ({ key: q.key, label: q.label, from: q.value, to: asked[q.key]!, text: `${q.label}: ${label(q, asked[q.key]!)}` })) };
  });
}

async function switchTo(moduleId: string, on: boolean, actorId: string) {
  if (on) {
    const active = new Set((await db().moduleEntitlement.findMany({ where: { status: 'activated' }, select: { moduleId: true } })).map((e) => e.moduleId));
    for (const m of [...requiredChain(moduleId), moduleId]) if (m !== 'core' && !active.has(m)) await activateModule(m, actorId);
    return;
  }
  const work = await openWorkIn([moduleId]);
  if (work.length) throw new AppError('INVALID_STATE', `Finish these first: ${work.map((w) => `${w.count} ${w.message}`).join(', ')}`, { blockers: work });
  await deactivateModule(moduleId);
}

async function addStockRoom(actorId: string) {
  await assertRoomFor('warehouses', actorId);
  const branch = await db().branch.findFirstOrThrow({ where: { isDefault: true }, select: { id: true } });
  const used = new Set((await db().warehouse.findMany({ where: { code: { startsWith: 'STOCK' } }, select: { code: true } })).map((w) => w.code));
  let code = 'STOCK';
  for (let n = 2; used.has(code); n++) code = `STOCK${n}`;
  await db().warehouse.create({ data: { name: 'Stock room', code, branchId: branch.id, type: 'warehouse' } });
}
