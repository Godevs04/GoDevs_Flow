/**
 * Seeds one demo organisation: platform-side setup directly (registration, plan, module
 * entitlements, staff accounts), then master data and ~45 days of business history through the
 * real HTTP API so every ledger, stock balance, report and audit entry is produced by the same
 * code paths a real business uses.
 */
import { copyOfPlan } from '../../modules/platform/plans';
import { calculateDocument, needsWholeQty } from '@godevsflow/shared/billing';
import { MODULE_CATALOG } from '@godevsflow/shared/modules';
import { hashPassword } from '../../lib/auth-tokens';
import { runWithTenant, withoutTenant } from '../../lib/tenant-context';
import { db, inTransaction } from '../../db/client';
import { registerOrganization } from '../../modules/core/onboarding.service';
import { realNow, setClock } from './clock';
import { scheduleBooks } from './books';
import { type Api, login, SeedHttpError } from './http';
import { rng } from './rng';
import { rs, units, type Doc, type H, type OrgSpec } from './types';

const SCHEDULED = new Set(['H', 'H1', 'X']);
const DOCTORS = ['Dr. R. Lakshmi', 'Dr. S. Karthikeyan', 'Dr. Anitha Mohan', 'Dr. P. Venkatraman', 'Dr. Farida Begum'];
const PATIENTS = ['Selvi R', 'Manoj K', 'Gowri S', 'Ibrahim A', 'Kavya N', 'Rajendran P', 'Shalini V'];

function startOfToday() {
  const d = realNow();
  d.setHours(0, 0, 0, 0);
  return d;
}

export function dayAt(offset: number, hour: number, minute = 0) {
  const d = startOfToday();
  d.setDate(d.getDate() + offset);
  d.setHours(hour, minute, 0, 0);
  return d;
}

/** Today's trading window so far: from 08:00 (or six hours ago) to two minutes ago. */
export function todayAt(frac: number) {
  const now = realNow().getTime() - 2 * 60_000;
  // Never before midnight: a step "today" that lands on yesterday is refused, a check-in for example.
  const start = Math.max(Math.min(Math.max(dayAt(0, 8).getTime(), now - 6 * 3_600_000), now - 30 * 60_000), startOfToday().getTime());
  return new Date(start + (now - start) * Math.min(Math.max(frac, 0), 1));
}

function moduleClosure(ids: string[]) {
  const out = new Set<string>();
  const add = (id: string) => {
    if (out.has(id)) return;
    const m = MODULE_CATALOG.find((x) => x.id === id);
    if (!m || !m.implemented) throw new Error(`Module ${id} is not implemented`);
    out.add(id);
    m.dependencies.forEach(add);
  };
  ids.forEach(add);
  out.delete('core');
  return [...out];
}

// ------------------------------------------------------------------ platform side

async function createTenant(spec: OrgSpec, password: string) {
  setClock(dayAt(-62, 10));
  const { organization } = await registerOrganization({
    organization: { name: spec.name, industry: spec.industry as never, gstin: spec.gstin, city: spec.address.city, state: spec.address.state },
    owner: { name: spec.ownerName, email: spec.ownerEmail, password },
  }, { planCode: spec.plan, arranged: true });
  const orgId = organization.id;
  const branch = new Map<string, string>();
  const wh = new Map<string, string>();
  await runWithTenant({ organizationId: orgId }, async () => {
    const main = await db().branch.findFirst({ where: { code: 'MAIN' } });
    branch.set('MAIN', main!.id);
    await db().branch.update({ where: { id: main!.id }, data: { name: spec.mainBranchName, phone: spec.phone, address: { line1: spec.address.line1, line2: spec.address.line2, city: spec.address.city, state: spec.address.state, postalCode: spec.address.postalCode, country: 'IN' } } });
    const mainWh = await db().warehouse.findFirst({ where: { branchId: main!.id } });
    wh.set('MAIN-ST', mainWh!.id);
    for (const b of spec.branches) {
      const br = await db().branch.create({ data: { name: b.name, code: b.code, gstin: spec.gstin, phone: spec.phone, address: { line1: b.line1, city: b.city, state: spec.address.state, postalCode: b.postalCode, country: 'IN' } } });
      branch.set(b.code, br.id);
      for (const w of b.warehouses) {
        const x = await db().warehouse.create({ data: { ...w, branchId: br.id } });
        wh.set(w.code, x.id);
      }
    }
    const pwHash = await hashPassword(password);
    for (const s of spec.staff) {
      const role = await db().role.findFirst({ where: { key: s.role } });
      if (!role) throw new Error(`Role ${s.role} missing`);
      await db().user.create({
        data: {
          email: s.email, name: s.name, passwordHash: pwHash, allBranches: s.branches === 'all',
          roles: { create: [{ roleId: role.id }] },
          branches: { create: s.branches === 'all' ? [] : s.branches.map((c) => ({ branchId: branch.get(c)! })) },
        },
      });
    }
    // A paying customer: active subscription on the chosen plan, renewed for the year.
    const plan = await withoutTenant('seed: plan lookup', () => db().subscriptionPlan.findUnique({ where: { code: spec.plan } }));
    const start = dayAt(-62, 10);
    const end = dayAt(303, 10);
    const trial = spec.key === 'sanjeevani';
    await db().subscription.updateMany({
      data: {
        planId: plan!.id, planCode: spec.plan, status: trial ? 'trialing' : 'active', interval: trial ? 'monthly' : 'annual',
        currentPeriodStart: start, currentPeriodEnd: trial ? dayAt(9, 10) : end, trialEndsAt: trial ? dayAt(9, 10) : null,
        ...copyOfPlan(plan!),
        ...(spec.agreed ? { features: { ...(plan!.features as Record<string, boolean>), ...Object.fromEntries(spec.agreed.map((f) => [f, true])) } } : {}),
      },
    });
    for (const moduleId of moduleClosure(spec.modules)) {
      const inPlan = plan!.includedModules.includes(moduleId);
      const data = { status: 'activated' as const, source: inPlan ? ('plan' as const) : ('addon' as const), activatedAt: dayAt(-62, 10, 30) };
      await db().moduleEntitlement.upsert({ where: { organizationId_moduleId: { organizationId: orgId, moduleId } }, update: data, create: { moduleId, ...data } });
    }
    await db().auditLog.create({ data: { actorType: 'system', action: 'seed.completed', summary: 'Demo data created by seed script' } });
  });
  return { orgId, branch, wh };
}

// ------------------------------------------------------------------ the organisation run

export async function seedOrganisation(spec: OrgSpec, password: string) {
  const exists = await withoutTenant('seed: idempotency check', () => db().user.findFirst({ where: { email: spec.ownerEmail }, select: { id: true } }));
  if (exists) {
    console.log(`· ${spec.name} already seeded`);
    return;
  }
  const t0 = performance.now();
  const { orgId, branch, wh } = await createTenant(spec, password);
  const r = rng(spec.seed);
  const setupAt = dayAt(-60, 9);
  setClock(setupAt);
  const owner = await login(spec.ownerEmail, password, setupAt);
  const apis = new Map<string, Api>([[spec.ownerEmail, owner]]);
  for (const s of spec.staff) apis.set(s.email, await login(s.email, password, setupAt));

  const events: { at: number; seq: number; label: string; run: () => Promise<unknown> }[] = [];
  let seq = 0;
  const stats: Record<string, number> = {};
  const h: H = {
    spec, r, orgId, owner,
    user: (email) => apis.get(email) ?? owner,
    branch, wh,
    products: new Map(), spec4: new Map(), customers: new Map(), suppliers: new Map(), employees: new Map(), accounts: new Map(),
    sales: [],
    at: (when, label, run) => events.push({ at: when.getTime(), seq: seq++, label, run }),
    day: dayAt,
    today: todayAt,
    pay: (lines, method, tier) => {
      const calc = calculateDocument(lines.map((l) => {
        const p = [...h.products.values()].find((x) => x.id === l.productId)!;
        const s = h.spec4.get(p.id);
        const wholesale = tier === 'wholesale' ? (p.wholesalePriceMinor as number | undefined) : undefined;
        return { qtyMilli: l.qtyMilli, unitPriceMinor: s?.offer ? rs(s.offer) : wholesale || p.salePriceMinor, taxRate: p.taxRate, priceIncludesTax: p.priceIncludesTax };
      }), { roundToRupee: true });
      return [{ method, amountMinor: calc.totalMinor }];
    },
    stats,
    leftOn: new Map(),
  };

  if (spec.noHistory) {
    await masterData(h);
    setClock(null);
    console.log(`✓ ${spec.name} (${spec.industry}) — setup only`);
    return;
  }
  await masterData(h);
  scheduleCommon(h);
  scheduleBooks(h);
  await spec.extra?.(h);

  events.sort((a, b) => a.at - b.at || a.seq - b.seq);
  // An event scheduled later than the moment of seeding (a fixed-hour step "today" while seeding just after
  // midnight) would run on a clock ahead of the sign-in token and of real time. Such events keep their order
  // and are moved into the minute before now, after every todayAt() event (which ends two minutes ago).
  const latest = realNow().getTime() - 60_000;
  const late = events.filter((e) => e.at > latest);
  late.forEach((e, i) => { e.at = latest - 50_000 + Math.floor(((i + 1) / late.length) * 50_000); });
  if (late.length) stats.movedToNow = late.length;
  for (const e of events) {
    setClock(new Date(e.at));
    try {
      await e.run();
    } catch (err) {
      if (err instanceof SeedHttpError && ['INSUFFICIENT_STOCK'].includes(err.code ?? '')) {
        stats.skippedForStock = (stats.skippedForStock ?? 0) + 1;
        continue;
      }
      throw new Error(`${spec.name}: event "${e.label}" at ${new Date(e.at).toISOString()} failed: ${(err as Error).message}`, { cause: err });
    }
  }
  setClock(null);
  await verify(h);
  const secs = ((performance.now() - t0) / 1000).toFixed(1);
  console.log(`✓ ${spec.name} (${spec.industry}) — ${h.sales.length} bills, ${events.length} events, ${secs}s${stats.skippedForStock ? `, ${stats.skippedForStock} skipped (stock)` : ''}${stats.movedToNow ? `, ${stats.movedToNow} later-today events moved to now` : ''}`);
}

// ------------------------------------------------------------------ master data

async function masterData(h: H) {
  const { spec, owner } = h;
  await owner.patch('/organization', { legalName: spec.legalName, pan: spec.pan, phone: spec.phone, email: spec.email, address: { line1: spec.address.line1, line2: spec.address.line2, city: spec.address.city, state: spec.address.state, postalCode: spec.address.postalCode } });
  await owner.patch('/settings/business', { upiId: spec.upiId, invoiceTerms: spec.invoiceTerms, loyaltyPointsPer100: 1, loyaltyPointValueMinor: 100 });
  const accounts = await owner.get<{ items: { id: string; code: string }[] }>('/accounts');
  for (const a of accounts.items) h.accounts.set(a.code, a.id);

  const cats = new Map<string, string>();
  // A business starts with the usual groups of its trade: use those where the names match.
  for (const c of (await owner.get<{ items: { id: string; name: string }[] }>('/categories')).items) cats.set(c.name, c.id);
  for (const c of spec.categories.filter((x) => !cats.has(x))) cats.set(c, (await owner.post<Doc>('/categories', { name: c })).id);

  for (const p of spec.products) {
    const body: Record<string, unknown> = {
      name: p.name, kind: p.kind ?? 'standard', categoryId: p.cat ? cats.get(p.cat) : undefined, brand: p.brand, unit: p.unit ?? 'pcs', hsn: p.hsn,
      taxRate: p.gst * 100, priceIncludesTax: p.incl ?? true, salePriceMinor: rs(p.price), mrpMinor: p.mrp ? rs(p.mrp) : undefined, wholesalePriceMinor: p.wholesale ? rs(p.wholesale) : undefined,
      purchasePriceMinor: rs(p.cost), tracking: p.tracking ?? 'none', reorderLevelMilli: units(p.reorder ?? 0), reorderQtyMilli: units((p.reorder ?? 0) * 2),
      trackInventory: p.kind === 'menu_item' || p.kind === 'service' ? false : true,
      isWeighed: Boolean(p.plu), pluCode: p.plu, warrantyMonths: p.warranty, details: p.details, drug: p.drug, offer: p.offer ? { priceMinor: rs(p.offer), from: dayAt(-60, 0).toISOString().slice(0, 10), to: dayAt(30, 0).toISOString().slice(0, 10) } : undefined,
      menu: p.menu ? { station: p.menu.station, foodType: p.menu.foodType, modifiers: (p.menu.modifiers ?? []).map((m) => ({ name: m.name, priceMinor: rs(m.price) })) } : undefined,
    };
    const doc = await owner.post<H['products'] extends Map<string, infer D> ? D : never>('/products', body);
    if (p.variants) {
      const v = await owner.post<{ items: (typeof doc)[] }>(`/products/${doc.id}/variants`, { attributes: p.variants });
      const share = (p.w ?? 1) / v.items.length;
      for (const x of v.items) {
        h.products.set(x.name as string, x);
        h.spec4.set(x.id, { ...p, name: x.name as string, w: share, variants: undefined });
      }
      h.products.set(p.name, doc);
      h.spec4.set(doc.id, { ...p, w: 0, open: 0 });
    } else {
      h.products.set(p.name, doc);
      h.spec4.set(doc.id, p);
    }
  }
  for (const p of spec.products) {
    if (!p.recipe?.length) continue;
    await owner.put(`/products/${h.products.get(p.name)!.id}/recipe`, { ingredients: p.recipe.map(([n, q, w]) => ({ productId: must(h.products.get(n), n).id, qtyMilli: units(q), ...(w ? { wastageRate: Math.round(w * 100) } : {}) })) });
  }

  for (const c of spec.customers) {
    h.customers.set(c.name, await owner.post<Doc>('/customers', {
      name: c.name, phone: c.phone, email: c.email, gstin: c.gstin, address: c.city ? { city: c.city, state: c.state ?? spec.address.state } : undefined,
      priceTier: c.tier ?? 'retail', creditLimitMinor: rs(c.credit ?? 0), creditDays: c.creditDays ?? 0, group: c.group, measurements: c.measurements,
    }));
  }
  for (const s of spec.suppliers) {
    h.suppliers.set(s.name, await owner.post<Doc>('/suppliers', { name: s.name, gstin: s.gstin, phone: s.phone, address: { city: s.city, state: s.state }, paymentTermsDays: s.terms ?? 15 }));
  }
  for (const [i, e] of spec.employees.entries()) {
    const [first] = e.name.split(' ');
    h.employees.set(e.name, await owner.post<Doc>('/employees', {
      name: e.name, gender: e.gender, joinDate: e.joined, designation: e.designation, department: e.department, branchId: e.branch ? h.branch.get(e.branch) : h.branch.get(spec.sellBranch),
      phone: e.phone ?? `9${String(8_400_000_000 + spec.seed * 1000 + i * 37).slice(0, 9)}`, monthlyCtcMinor: rs(e.ctc), esiApplicable: e.esi ?? e.ctc <= 21_000, pfApplicable: true, ptApplicable: true,
      bank: { accountName: e.name, accountNo: `5010${String(spec.seed).padStart(4, '0')}${String(i + 1).padStart(4, '0')}`, ifsc: 'IDIB0000123' },
      email: `${first!.toLowerCase()}.${i + 1}@staff.${spec.key}.demo`,
    }));
  }
  for (const [date, name] of [['2026-12-25', 'Christmas'], ['2027-01-01', "New Year's Day"], ['2027-01-14', 'Pongal'], ['2027-01-15', 'Thiruvalluvar Day'], ['2027-01-26', 'Republic Day'], ['2026-11-08', 'Deepavali']] as const) {
    await owner.post('/holidays', { date, name }).catch(() => undefined);
  }
}

/** Books must balance and stock must not be negative (every demo org blocks negative stock). */
async function verify(h: H) {
  const tb = await h.owner.get<{ totals: { debitMinor: number; creditMinor: number; balanced: boolean } }>('/financials/trial-balance');
  if (!tb.totals.balanced) throw new Error(`${h.spec.name}: trial balance does not balance (${tb.totals.debitMinor} vs ${tb.totals.creditMinor})`);
  const negative = await runWithTenant({ organizationId: h.orgId }, () => db().stockBalance.count({ where: { qtyMilli: { lt: 0 } } }));
  if (negative) throw new Error(`${h.spec.name}: ${negative} stock balances are negative`);
  // the branch where the business actually trades opens first for everyone
  const sell = h.branch.get(h.spec.sellBranch);
  if (sell) {
    await runWithTenant({ organizationId: h.orgId }, () => inTransaction(async () => {
      await db().branch.updateMany({ data: { isDefault: false } });
      await db().branch.update({ where: { id: sell }, data: { isDefault: true } });
    }));
  }
}

function must<T>(v: T | undefined, what: string): T {
  if (!v) throw new Error(`Seed data refers to unknown "${what}"`);
  return v;
}

// ------------------------------------------------------------------ common history

function scheduleCommon(h: H) {
  const { spec, r, owner } = h;
  const sellBranch = h.branch.get(spec.sellBranch)!;
  const sellWh = h.wh.get(spec.sellWarehouse)!;
  const buyWh = h.wh.get(spec.buyWarehouse)!;
  const buyBranch = h.branch.get(spec.branches.find((b) => b.warehouses.some((w) => w.code === spec.buyWarehouse))?.code ?? 'MAIN')!;
  const stockable = [...h.products.values()].filter((p) => {
    const s = h.spec4.get(p.id)!;
    return p.kind !== 'service' && p.kind !== 'menu_item' && s.tracking !== 'serial' && (s.open ?? 0) > 0;
  });

  // capital and opening stock
  h.at(dayAt(-41, 9, 30), 'capital', () => owner.post('/journals', { date: dayAt(-41, 12).toISOString().slice(0, 10), memo: "Owner's capital introduced into the business bank account", lines: [{ accountId: h.accounts.get('1010'), debitMinor: rs(spec.capital) }, { accountId: h.accounts.get('3000'), creditMinor: rs(spec.capital) }] }));
  const split = buyWh !== sellWh;
  for (const [target, share] of split ? ([[sellWh, 0.7], [buyWh, 0.3]] as const) : ([[sellWh, 1]] as const)) {
    h.at(dayAt(-40, 10), 'opening stock', () => owner.post('/stock/adjustments', {
      warehouseId: target, reason: 'opening', note: 'Opening stock carried over from the previous billing system',
      lines: stockable.flatMap((p) => {
        const s = h.spec4.get(p.id)!;
        if (s.fresh) return [];
        const whole = needsWholeQty({ unit: p.unit, kind: p.kind });
        const raw = (s.open ?? 0) * share;
        const qty = units(Math.max(s.q?.[0] ?? 1, whole ? Math.round(raw) : Math.round(raw * 1000) / 1000));
        if (qty <= 0) return [];
        if (s.tracking !== 'batch') return [{ productId: p.id, qtyMilli: qty, unitCostMinor: rs(s.cost) }];
        // Counted goods split into whole units between the near-expiry and the fresh batch.
        const near = whole ? Math.round((qty / 1000) * 0.35) * 1000 : Math.round(qty * 0.35);
        const code = (p.name as string).replace(/[^A-Z]/gi, '').slice(0, 3).toUpperCase();
        return [
          { productId: p.id, qtyMilli: near, unitCostMinor: rs(s.cost), batchNo: `${code}${r.int(2100, 2499)}A`, expiryDate: dayAt(r.int(12, 70), 0).toISOString().slice(0, 10) },
          { productId: p.id, qtyMilli: qty - near, unitCostMinor: rs(s.cost), batchNo: `${code}${r.int(2500, 2899)}B`, expiryDate: dayAt(Math.max(s.shelf ?? 365, 120), 0).toISOString().slice(0, 10) },
        ].filter((l) => l.qtyMilli > 0);
      }),
    }));
  }

  // stock transfers between locations (one received, one still in transit)
  if (split) {
    const movable = stockable.filter((p) => h.spec4.get(p.id)!.tracking !== 'batch').slice(0, 8);
    for (const [d, receive] of [[-20, true], [-1, false]] as const) {
      h.at(dayAt(d, 8, 30), 'transfer', async () => {
        const t = await owner.post<Doc>('/stock/transfers', { fromWarehouseId: buyWh, toWarehouseId: sellWh, note: receive ? 'Weekly replenishment' : 'Replenishment for the weekend', lines: movable.map((p) => ({ productId: p.id, qtyMilli: units(Math.max(1, Math.round((h.spec4.get(p.id)!.open ?? 4) * (receive ? 0.2 : 0.08)))) })) });
        if (receive) {
          setClock(dayAt(d, 12, 15));
          await owner.post(`/stock/transfers/${t.id}/receive`);
        }
      });
    }
  }

  // purchases (some through purchase orders) and supplier payments
  const suppliers = spec.suppliers;
  const purchaseDays = [-36, -29, -22, -15, -8, -3];
  const receipts: { supplierId: string; total: number }[] = [];
  purchaseDays.forEach((d, i) => {
    const s = suppliers[i % suppliers.length]!;
    const lines = [...h.products.values()].filter((p) => {
      const ps = h.spec4.get(p.id)!;
      return p.kind !== 'service' && p.kind !== 'menu_item' && !ps.fresh && (ps.open ?? 0) + (ps.tracking === 'serial' ? 1 : 0) > 0 && (s.supplies.includes(ps.cat ?? '') || s.supplies.includes(ps.name) || s.supplies.includes(p.name as string));
    }).slice(0, 28);
    if (!lines.length) return;
    const viaPo = i === 0 || i === 3;
    const lineBody = (batchDay: number) => lines.map((p) => {
      const ps = h.spec4.get(p.id)!;
      const restock = (ps.open ?? 2) * 0.4;
      // Counted goods are bought in whole units; measured ones (kg, ltr…) keep three decimals.
      const n = ps.tracking === 'serial' ? Math.max(2, Math.round((ps.open ?? 4) / 2)) : needsWholeQty({ unit: p.unit, kind: p.kind }) ? Math.max(1, Math.round(restock)) : Math.max(1, Math.round(restock * 1000) / 1000);
      const out: Record<string, unknown> = { productId: p.id, qtyMilli: units(n), unitPriceMinor: rs(ps.cost) };
      if (ps.tracking === 'batch') Object.assign(out, { batchNo: `${(p.name as string).replace(/[^A-Z]/gi, '').slice(0, 3).toUpperCase()}${3000 + batchDay * -7 + i}`, expiryDate: dayAt(batchDay + Math.max(ps.shelf ?? 365, 90), 0).toISOString().slice(0, 10) });
      if (ps.tracking === 'serial') out.serialNos = Array.from({ length: n }, (_, k) => `${(ps.brand ?? 'SN').slice(0, 2).toUpperCase()}${spec.seed}${String(1000 + i * 50 + k + lines.indexOf(p) * 7)}${r.int(100, 999)}`);
      return out;
    });
    const supplierId = h.suppliers.get(s.name)!.id;
    if (viaPo) {
      h.at(dayAt(d - 3, 11), 'purchase order', async () => {
        const po = await owner.post<Doc>('/purchase-orders', { supplierId, branchId: buyBranch, warehouseId: buyWh, expectedDate: dayAt(d, 0).toISOString().slice(0, 10), lines: lineBody(d).map((l) => ({ productId: l.productId, qtyMilli: l.qtyMilli, unitPriceMinor: l.unitPriceMinor })), submit: true, note: 'Monthly replenishment' });
        setClock(dayAt(d - 2, 10, 20));
        await owner.post(`/purchase-orders/${po.id}/approve`);
        setClock(dayAt(d, 11, 40));
        const rc = await owner.post<Doc & { totalMinor: number }>('/purchases', { supplierId, branchId: buyBranch, warehouseId: buyWh, purchaseOrderId: po.id, supplierInvoiceNo: `${s.name.replace(/[^A-Z]/g, '').slice(0, 3)}/${2600 + i * 13}`, supplierInvoiceDate: dayAt(d - 1, 0).toISOString().slice(0, 10), lines: lineBody(d) });
        receipts.push({ supplierId, total: rc.totalMinor });
      });
    } else {
      h.at(dayAt(d, 11, 40), 'goods receipt', async () => {
        const rc = await owner.post<Doc & { totalMinor: number }>('/purchases', { supplierId, branchId: sellBranch, warehouseId: sellWh, supplierInvoiceNo: `${s.name.replace(/[^A-Z]/g, '').slice(0, 3)}/${2600 + i * 13}`, supplierInvoiceDate: dayAt(d, 0).toISOString().slice(0, 10), lines: lineBody(d), ...(i === 5 ? {} : {}) });
        receipts.push({ supplierId, total: rc.totalMinor });
        if (i === 2) {
          // damaged on arrival: a small purchase return
          setClock(dayAt(d + 1, 10, 5));
          const first = (rc as unknown as { lines: { qtyMilli: number }[] }).lines[0]!;
          if (first.qtyMilli >= 2000 && h.spec4.get(lines[0]!.id)!.tracking !== 'serial') await owner.post(`/purchases/${rc.id}/return`, { lines: [{ index: 0, qtyMilli: 1000 }], reason: 'Damaged in transit — returned with the delivery van' });
        }
      });
    }
  });
  for (const d of [-25, -12, -4]) {
    h.at(dayAt(d, 16), 'supplier payments', async () => {
      const list = await owner.get<{ items: { id: string; balanceMinor: number }[] }>('/suppliers?limit=100');
      for (const s of list.items.filter((x) => x.balanceMinor > 0).slice(0, d === -4 ? 1 : 3)) {
        await owner.post(`/suppliers/${s.id}/payments`, { amountMinor: d === -4 ? Math.round(s.balanceMinor / 2) : s.balanceMinor, method: 'bank', reference: `NEFT${r.int(100000, 999999)}`, note: 'Bill settlement' });
      }
    });
  }

  // daily counter sales with cash register shifts
  if (spec.sales) scheduleCounter(h, sellBranch);
  if (spec.b2b) scheduleB2b(h, sellBranch);

  // a stock count and the occasional correction
  h.at(dayAt(-6, 20, 30), 'stock count', async () => {
    const c = await owner.post<{ id: string; lines: { productId: string; systemQtyMilli?: number; expectedQtyMilli?: number }[] }>('/stock/counts', { warehouseId: sellWh, note: 'Monthly cycle count' });
    const plain = c.lines.map((l, index) => ({ l, index })).filter(({ l }) => h.spec4.get(l.productId)?.tracking === undefined).slice(0, 12);
    const counted = plain.map(({ l, index }, k) => {
      const sys = (l.systemQtyMilli ?? l.expectedQtyMilli ?? 0) as number;
      return { index, countedQtyMilli: Math.max(0, k === 2 || k === 7 ? sys - 1000 : sys) };
    });
    setClock(dayAt(-6, 21, 10));
    await owner.patch(`/stock/counts/${c.id}`, { lines: counted });
    setClock(dayAt(-5, 9, 40));
    await owner.post(`/stock/counts/${c.id}/post`);
  });

  // expenses
  for (const e of spec.expenses) {
    h.at(dayAt(e.day, 17, 30), 'expense', () => owner.post('/expenses', { date: dayAt(e.day, 12).toISOString().slice(0, 10), accountId: h.accounts.get(e.code), payee: e.payee, amountMinor: rs(e.amount), taxMinor: rs(e.tax ?? 0), method: e.method, note: e.note, branchId: sellBranch }));
  }

  scheduleHr(h);
}

function pickLines(h: H, n: number) {
  const pool = [...h.products.values()].filter((p) => {
    const s = h.spec4.get(p.id)!;
    return (s.w ?? 1) > 0 && p.kind !== 'ingredient' && p.kind !== 'raw_material' && p.kind !== 'menu_item' && s.tracking !== 'serial' && (p.kind === 'service' || (s.open ?? 0) > 0);
  });
  const chosen = new Set<string>();
  const lines: { productId: string; qtyMilli: number }[] = [];
  for (let i = 0; i < n * 3 && lines.length < n && pool.length; i++) {
    const p = h.r.weighted(pool, (x) => h.spec4.get(x.id)!.w ?? 1);
    if (chosen.has(p.id)) continue;
    chosen.add(p.id);
    const [a, b] = h.spec4.get(p.id)!.q ?? [1, 2];
    const qty = a % 1 || b % 1 ? Math.round((a + h.r.next() * (b - a)) * 20) / 20 : h.r.int(a, b);
    lines.push({ productId: p.id, qtyMilli: units(qty) });
  }
  return lines;
}

function rx(h: H, lines: { productId: string }[]) {
  const needs = lines.some((l) => SCHEDULED.has(h.spec4.get(l.productId)?.drug?.schedule ?? ''));
  return needs ? { prescription: { doctorName: h.r.pick(DOCTORS), rxNo: `RX-${h.r.int(10000, 99999)}`, patientName: h.r.pick(PATIENTS) } } : {};
}

/** Creates a bill; non-cash payments are computed exactly and fall back to cash with change if rounding differs. */
export async function sell(h: H, api: Api, body: Record<string, unknown>, method: 'cash' | 'upi' | 'card', day: number) {
  const lines = body.lines as { productId: string; qtyMilli: number }[];
  const est = h.pay(lines, method);
  const payments = method === 'cash' ? [{ method: 'cash', amountMinor: Math.ceil((est[0]!.amountMinor + 1) / 10_000) * 10_000 + (h.r.chance(0.4) ? 0 : 10_000) }] : est;
  let inv: Doc & { number: string; totalMinor: number };
  try {
    inv = await api.post('/sales', { ...body, ...rx(h, lines), payments });
  } catch (e) {
    if (!(e instanceof SeedHttpError) || !['VALIDATION_FAILED', 'CREDIT_LIMIT'].includes(e.code ?? '') || method === 'cash') throw e;
    inv = await api.post('/sales', { ...body, ...rx(h, lines), payments: [{ method: 'cash', amountMinor: Math.ceil((est[0]!.amountMinor + 1) / 10_000) * 10_000 + 10_000 }] });
  }
  h.sales.push({ id: inv.id, number: inv.number, totalMinor: inv.totalMinor, customerId: body.customerId as string | undefined, day, lineCount: lines.length });
  return inv;
}

function scheduleCounter(h: H, branchId: string) {
  const { spec, r } = h;
  const s = spec.sales!;
  const cashier = h.user(spec.cashier);
  const retail = spec.customers.filter((c) => !c.gstin);
  for (let d = -30; d <= 0; d++) {
    const date = dayAt(d, 12);
    const weekend = date.getDay() === 0 || date.getDay() === 6;
    const n = Math.round(r.int(s.perDay[0], s.perDay[1]) * (weekend ? 1.35 : 1) * (d === 0 ? 0.6 : 1));
    const time = (k: number) => (d === 0 ? todayAt(0.08 + (0.9 * (k + 1)) / (n + 1)) : dayAt(d, s.open[0], 0 + Math.floor(((s.open[1] - s.open[0]) * 60 * (k + 0.5)) / n)));
    let shiftId = '';
    h.at(d === 0 ? todayAt(0.02) : dayAt(d, s.open[0] - 1, 40), 'open register', async () => {
      shiftId = (await cashier.post<Doc>('/registers/open', { branchId, register: 'Counter 1', openingFloatMinor: rs(2000) })).id;
    });
    for (let k = 0; k < n; k++) {
      const withCustomer = retail.length && r.chance(s.customerShare);
      const roll = r.next();
      const method = roll < s.payMix[0] ? 'cash' : roll < s.payMix[0] + s.payMix[1] ? 'upi' : 'card';
      const lines = pickLines(h, r.int(s.lines[0], s.lines[1]));
      const cust = withCustomer ? h.customers.get(r.pick(retail).name)!.id : undefined;
      const est = lines.length ? h.pay(lines, 'cash')[0]!.amountMinor : 0;
      const disc = r.chance(0.08) && est >= 50_000 ? { billDiscountMinor: Math.min(rs(r.pick([10, 20, 50])), Math.floor((est * 0.05) / 100) * 100) } : {};
      h.at(time(k), 'counter sale', () => sell(h, cashier, { branchId, lines, customerId: cust, ...(method === 'cash' ? {} : disc) }, method, d));
    }
    if (d < 0) {
      h.at(dayAt(d, s.open[1], 25), 'close register', async () => {
        const v = await cashier.get<{ expectedCashMinor: number }>(`/registers/${shiftId}`);
        const diff = r.chance(0.75) ? 0 : r.pick([-5000, -2000, 1000, 3000]);
        await cashier.post(`/registers/${shiftId}/close`, { countedCashMinor: Math.max(0, v.expectedCashMinor + diff), note: diff ? (diff < 0 ? 'Short — checked twice' : 'Excess — customer left change') : undefined });
      });
    }
    if (d === -16 || d === -7) {
      h.at(dayAt(d, s.open[0] + 3, 10), 'petty cash', async () => {
        await cashier.post(`/registers/${shiftId}/cash`, { kind: 'out', amountMinor: rs(r.pick([150, 220, 300])), reason: 'Tea and snacks for staff' });
      });
    }
  }
  // returns and a void, handled by the owner/manager
  for (const d of [-21, -9]) {
    h.at(dayAt(d, s.open[1] - 1, 5), 'sales return', async () => {
      const candidate = h.sales.filter((x) => x.day >= d - 3 && x.day <= d).at(-1);
      if (!candidate) return;
      const inv = await h.owner.get<{ invoice: { lines: { qtyMilli: number }[]; customerId?: string } }>(`/sales/${candidate.id}`);
      const i = inv.invoice.lines.findIndex((l) => l.qtyMilli >= 1000);
      if (i < 0) return;
      // Cash is given back from the drawer that is open at the counter, so the owner takes a drawer of their own for it.
      const cash = !inv.invoice.customerId;
      const drawer = cash ? await h.owner.post<Doc>('/registers/open', { branchId, register: 'Counter 2', openingFloatMinor: rs(5000) }) : null;
      await h.owner.post(`/sales/${candidate.id}/return`, { lines: [{ index: i, qtyMilli: 1000, ...(spec.inspectsReturns ? { condition: 'saleable' } : {}) }], refundMethod: inv.invoice.customerId ? 'store_credit' : 'cash', reason: d === -21 ? 'Customer changed mind — unopened, returned within 3 days' : 'Size/variant exchange requested by customer' });
      if (drawer) {
        const v = await h.owner.get<{ expectedCashMinor: number }>(`/registers/${drawer.id}`);
        await h.owner.post(`/registers/${drawer.id}/close`, { countedCashMinor: v.expectedCashMinor });
      }
    });
  }
  h.at(dayAt(-14, s.open[0] + 4, 30), 'void', async () => {
    const candidate = h.sales.filter((x) => x.day === -14).at(-1);
    if (candidate) await h.owner.post(`/sales/${candidate.id}/void`, { reason: 'Billed twice by mistake — duplicate of the next bill' });
  });
}

function scheduleB2b(h: H, branchId: string) {
  const { spec, r } = h;
  const b = spec.b2b!;
  const trade = spec.customers.filter((c) => c.gstin || c.tier === 'wholesale');
  const seller = h.user(spec.staff.find((s) => s.role === 'sales_executive')?.email ?? spec.ownerEmail);
  const days: number[] = [];
  for (let d = -30; d <= 0; d++) if (dayAt(d, 12).getDay() !== 0) days.push(d);
  const count = Math.round((b.perWeek * 31) / 7);
  for (let k = 0; k < count; k++) {
    const d = days[Math.floor((k * days.length) / count)]!;
    const c = r.pick(trade);
    const lines = pickLines(h, r.int(b.lines[0], b.lines[1])).map((l) => ({ ...l, qtyMilli: Math.max(1000, Math.round((l.qtyMilli * b.qtyScale) / 1000) * 1000) }));
    const roll = r.next();
    h.at(d === 0 ? todayAt(0.3 + k * 0.01) : dayAt(d, 11 + (k % 6), 15), 'b2b sale', async () => {
      const cust = h.customers.get(c.name)!.id;
      const body = { branchId, customerId: cust, lines, notes: `PO ref ${c.name.split(' ')[0]!.toUpperCase()}/${r.int(100, 999)}` };
      let inv: Doc & { number: string; totalMinor: number };
      const api = roll < 0.55 ? h.owner : seller;
      if (roll < 0.55) inv = await h.owner.post('/sales', { ...body, payments: [] });
      else {
        try {
          inv = await api.post('/sales', { ...body, payments: [{ method: 'bank', amountMinor: Math.round(h.pay(lines, 'card', c.tier)[0]!.amountMinor * (roll < 0.8 ? 1 : 0.5)), reference: `RTGS${r.int(1000, 9999)}` }] });
        } catch {
          inv = await h.owner.post('/sales', { ...body, payments: [] });
        }
      }
      h.sales.push({ id: inv.id, number: inv.number, totalMinor: inv.totalMinor, customerId: cust, day: d, lineCount: lines.length });
    });
  }
  for (const d of [-23, -16, -9, -2]) {
    h.at(dayAt(d, 15, 45), 'customer receipts', async () => {
      const list = await h.owner.get<{ items: { id: string; balanceMinor: number }[] }>('/customers?due=true&sort=balance&limit=20');
      for (const c of list.items.slice(0, 3)) {
        await h.owner.post(`/customers/${c.id}/receipts`, { amountMinor: Math.round(c.balanceMinor * (d === -2 ? 0.3 : 0.6)), method: r.chance(0.7) ? 'bank' : 'upi', reference: `UTR${r.int(100000000, 999999999)}`, branchId });
      }
    });
  }
}

// ------------------------------------------------------------------ people

function iso(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function scheduleHr(h: H) {
  const { spec, r, owner } = h;
  const today = dayAt(0, 12);
  const prevStart = new Date(today.getFullYear(), today.getMonth() - 1, 1, 12);
  const firstOfMonth = new Date(today.getFullYear(), today.getMonth(), 1, 12);
  const period = iso(prevStart).slice(0, 7);
  const emps = [...h.employees.values()];
  const names = [...h.employees.keys()];
  const offDay = new Map(emps.map((e, i) => [e.id, spec.industry === 'restaurant' ? (i % 6) + 1 : 0]));
  const onLeave = new Map<string, Set<string>>();
  const leave = (who: number, type: string, from: Date, to: Date, reason: string, decision: 'approve' | 'reject' | null, createdAt: Date) => {
    const e = emps[who % emps.length]!;
    if (decision === 'approve') {
      const set = onLeave.get(e.id) ?? new Set<string>();
      for (let d = new Date(from); d <= to; d.setDate(d.getDate() + 1)) set.add(iso(d));
      onLeave.set(e.id, set);
    }
    h.at(createdAt, 'leave request', async () => {
      const l = await owner.post<Doc>('/leave', { employeeId: e.id, type, from: iso(from), to: iso(to), reason });
      if (decision) {
        setClock(new Date(createdAt.getTime() + 3 * 3_600_000));
        await owner.post(`/leave/${l.id}/${decision}`, { note: decision === 'reject' ? 'Stock audit that week — please pick another date' : undefined });
      }
    });
  };
  const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12);
  leave(1, 'casual', addDays(prevStart, 9), addDays(prevStart, 10), 'Family function in Erode', 'approve', addDays(prevStart, 4));
  leave(3, 'sick', addDays(firstOfMonth, 4), addDays(firstOfMonth, 4), 'Fever — doctor advised rest', 'approve', addDays(firstOfMonth, 4));
  leave(4, 'casual', addDays(today, 7), addDays(today, 9), 'Travelling home for Christmas', null, dayAt(-2, 11));
  leave(2, 'casual', addDays(today, 3), addDays(today, 3), 'Personal work at the bank', 'reject', dayAt(-3, 10));
  leave(5, 'earned', addDays(today, 15), addDays(today, 19), 'Pongal holidays with family', null, dayAt(-1, 16));

  for (let d = new Date(prevStart); d <= today; d = addDays(d, 1)) {
    const isToday = iso(d) === iso(today);
    const day = new Date(d);
    const when = isToday ? todayAt(0.15) : new Date(day.getFullYear(), day.getMonth(), day.getDate(), 19, 30);
    h.at(when, 'attendance', async () => {
      const entries = emps.flatMap((e, i) => {
        const date = iso(day);
        if (onLeave.get(e.id)?.has(date)) return [];
        const left = h.leftOn.get(e.id);
        if (left && date > left) return [];
        const off = offDay.get(e.id)!;
        if (day.getDay() === off) return [{ employeeId: e.id, status: 'week_off' }];
        if (date === '2026-11-08') return [{ employeeId: e.id, status: 'holiday' }];
        if (isToday && i % 4 === 3) return [];
        const roll = r.next();
        if (!isToday && roll < 0.035) return [{ employeeId: e.id, status: 'absent', note: 'No information' }];
        if (!isToday && roll < 0.06) return [{ employeeId: e.id, status: 'half_day', checkIn: '09:20', checkOut: '13:30' }];
        const inM = r.int(0, 25);
        return [{ employeeId: e.id, status: 'present', checkIn: `09:${String(inM).padStart(2, '0')}`, ...(isToday ? {} : { checkOut: `18:${String(r.int(0, 45)).padStart(2, '0')}`, overtimeMinutes: r.chance(0.1) ? 60 : 0 }) }];
      });
      if (entries.length) await owner.post('/attendance', { date: iso(day), entries });
    });
  }

  // payroll for last month: prepared on the 1st, approved and paid the next working day
  const runAt = dayAt(0, 12) < addDays(firstOfMonth, 2) ? dayAt(-1, 11) : new Date(firstOfMonth.getFullYear(), firstOfMonth.getMonth(), firstOfMonth.getDate() + 1, 11);
  h.at(runAt, 'payroll run', async () => {
    const run = await owner.post<Doc>('/payroll/runs', { period });
    setClock(new Date(runAt.getTime() + 4 * 3_600_000));
    await owner.post(`/payroll/runs/${run.id}/approve`);
    setClock(new Date(runAt.getTime() + 22 * 3_600_000));
    await owner.post(`/payroll/runs/${run.id}/pay`, { method: 'bank' });
  });
  if (emps.length > 6) {
    h.at(dayAt(-10, 12), 'salary advance', () => owner.post('/payroll/advances', { employeeId: emps[6]!.id, amountMinor: rs(5000), monthlyRecoveryMinor: rs(1000), method: 'bank', note: `Advance for ${names[6]} — medical expense at home` }));
  }
}
