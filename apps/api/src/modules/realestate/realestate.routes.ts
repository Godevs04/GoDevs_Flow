/**
 * Real-estate pack: projects and unit inventory, holds and blocks, leads pipeline with site
 * visits, channel partners, bookings with a milestone payment schedule, demand notes, receipts,
 * commissions and a document checklist.
 *
 * Receivables are the ledger's: a demand note is a GST invoice raised through createSale on the
 * buyer's account (credit by design — the buyer pays against the demand), and a receipt is a CRM
 * customer receipt allocated to that demand through receivePayment. Bookings keep only references,
 * so a booking's paid and outstanding figures are always read from the invoices themselves.
 *
 * GST: each project carries the developer's own treatment (exempt, or taxable at the rate they
 * set, with their SAC); GST is charged over the milestone amount. No rate is assumed here.
 */
import { Router, type Request } from 'express';
import { z } from 'zod';
import { db, Prisma, rawExecute, rawQuery } from '../../db/client';
import { audit } from '../../lib/audit';
import { ctxFrom, type Ctx } from '../../lib/context';
import { AppError, notFound } from '../../lib/errors';
import { idParam, inTransaction, isDuplicateKey, parse, parsePatch } from '../../lib/http';
import { branchScope, search, uid } from '../../lib/list';
import { nextNumber } from '../../lib/sequence';
import { currentTenant } from '../../lib/tenant-context';
import { minor, uuid, optStr, PAY_METHOD, rate } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { METHOD_ACCOUNT, postJournal } from '../accounting/ledger.service';
import { ensurePackAccounts, PACK_ACCOUNTS } from '../projects/costing';
import { fyStart, loadPackSettings, savePackSettings } from '../projects/pack-settings';
import { createReturn, createSale, inCurrentGstMonth, quoteSale, receivePayment, voidSale } from '../sales/sales.service';
import { INVOICE_INCLUDE, invoiceOut, receiptOut } from '../sales/views';
import { activeEmployees, employeeById } from './employees';
import { BOOKING_INCLUDE, bookingHead, bookingOut, type BookingRow, commissionOut, findBooking, findLead, LEAD_INCLUDE, leadOut, NO_HOLD, payoutOut, PROJECT_INCLUDE, projectOut, scheduleOut, unitOut } from './views';

export const realEstateRouter = Router();
const bodyBranch = (req: Request) => (typeof req.body?.branchId === 'string' ? req.body.branchId : undefined);
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const rupees = (m: number) => `₹${(m / 100).toLocaleString('en-IN')}`;
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 18);
const unitLabel = (u: { block: string; number: string }) => `${u.block}-${u.number}`;
const orgId = () => currentTenant()!.organizationId;
const csv = <T extends string>(v: unknown) => (typeof v === 'string' && v ? (v.split(',').filter(Boolean) as T[]) : undefined);

export const BOOKING_DOCS = [
  { key: 'application', label: 'Booking application form' },
  { key: 'kyc_pan', label: 'KYC — PAN' },
  { key: 'kyc_address', label: 'KYC — address proof' },
  { key: 'photos', label: 'Photographs' },
  { key: 'allotment', label: 'Allotment letter issued' },
  { key: 'agreement', label: 'Agreement for sale' },
  { key: 'loan', label: 'Home-loan sanction (if financed)' },
  { key: 'sale_deed', label: 'Sale deed' },
] as const;
export const LEAD_SOURCES = ['walk_in', 'website', 'phone', 'referral', 'channel_partner', 'property_portal', 'hoarding', 'social', 'other'] as const;

/** Demand notes are credit by design; the developer's booking authority stands in for a credit limit. */
const demandCtx = (ctx: Ctx): Ctx => ({ ...ctx, can: (p) => p === 'wholesale.credit.approve' || ctx.can(p) });

// ---------------------------------------------------------------- projects

const milestoneSchema = z.object({ key: z.string().trim().min(1).max(30).regex(/^[a-z0-9_]+$/, 'Lower-case letters, digits, _'), label: z.string().trim().min(2).max(80), shareRate: rate.refine((v) => v > 0, 'Must be more than zero') });
const projectSchema = z.object({
  branchId: uuid, code: z.string().trim().min(2).max(12).regex(/^[A-Za-z0-9-]+$/, 'Letters, digits and dashes only'), name: z.string().trim().min(2).max(120),
  kind: z.enum(['apartments', 'villas', 'plots', 'commercial']).default('apartments'), location: optStr(200), city: optStr(80), registrationNo: optStr(60),
  blocks: z.array(z.string().trim().min(1).max(20)).min(1, 'Add at least one block or phase').max(40),
  gst: z.object({ mode: z.enum(['exempt', 'taxable']), rate: rate.default(0), sac: optStr(10) }),
  milestones: z.array(milestoneSchema).min(1, 'Add the payment plan').max(30),
  defaultBookingAmountMinor: minor.default(0),
  status: z.enum(['launched', 'under_construction', 'ready', 'closed']).default('under_construction'),
});

function checkProject(p: { gst: { mode: string; rate: number }; milestones: { shareRate: number; key: string }[] }) {
  if (p.gst.mode === 'taxable' && p.gst.rate <= 0) throw new AppError('VALIDATION_FAILED', 'Enter the GST rate you charge on demands', { fields: { 'gst.rate': 'Required when taxable' } });
  const sum = p.milestones.reduce((a, m) => a + m.shareRate, 0);
  if (sum !== 10_000) throw new AppError('VALIDATION_FAILED', `Milestone shares add up to ${sum / 100}%; they must add up to 100%`, { fields: { milestones: 'Must total 100%' } });
  if (new Set(p.milestones.map((m) => m.key)).size !== p.milestones.length) throw new AppError('VALIDATION_FAILED', 'Milestone keys must be unique', { fields: { milestones: 'Duplicate key' } });
}

const gstCols = (g: { mode: 'exempt' | 'taxable'; rate: number; sac?: string }) => ({ gstMode: g.mode, gstRate: g.rate, gstSac: g.sac ?? null });
const milestoneRows = (m: { key: string; label: string; shareRate: number }[]) => m.map((x, lineNo) => ({ lineNo, ...x }));

/** The service product demand notes are raised on; its GST setting follows the project. */
async function projectProduct(p: { id: string; code: string; name: string; gstMode: string; gstRate: number; gstSac: string | null; productId: string | null }) {
  const set = { name: `Unit consideration — ${p.name}`, kind: 'service' as const, unit: 'nos', taxRate: p.gstMode === 'taxable' ? p.gstRate : 0, priceIncludesTax: false, trackInventory: false, tracking: 'none' as const, hsn: p.gstSac || null, salePriceMinor: 0, status: 'active' as const };
  const sku = `RE-${p.code.toUpperCase()}`;
  const existing = p.productId
    ? await db().product.findFirst({ where: { id: p.productId }, select: { id: true } })
    : await db().product.findFirst({ where: { sku }, select: { id: true } });
  if (existing) {
    await db().product.update({ where: { id: existing.id }, data: set });
    if (!p.productId) await db().reProject.update({ where: { id: p.id }, data: { productId: existing.id } });
    return existing.id;
  }
  const x = await db().product.create({ data: { ...set, sku } });
  await db().reProject.update({ where: { id: p.id }, data: { productId: x.id } });
  return x.id;
}

/** Holds lapse on their own: expired holds return to available before any read or booking. */
async function releaseExpiredHolds() {
  await db().reUnit.updateMany({ where: { status: 'hold', holdUntil: { lt: new Date() } }, data: { status: 'available', ...NO_HOLD } });
}

realEstateRouter.get('/re/projects', requirePermission('real-estate.unit.view'), async (req, res) => {
  await releaseExpiredHolds();
  const projects = await db().reProject.findMany({ where: { ...branchScope(req) }, include: PROJECT_INCLUDE, orderBy: { name: 'asc' } });
  const counts = projects.length
    ? await db().reUnit.groupBy({ by: ['projectId', 'status'], where: { projectId: { in: projects.map((p) => p.id) } }, _count: { _all: true }, _sum: { basePriceMinor: true } })
    : [];
  res.json({
    items: projects.map((p) => {
      const mine = counts.filter((c) => c.projectId === p.id);
      return {
        ...projectOut(p), units: Object.fromEntries(mine.map((c) => [c.status, c._count._all])), totalUnits: mine.reduce((a, c) => a + c._count._all, 0),
        unsoldValueMinor: mine.filter((c) => c.status === 'available' || c.status === 'hold').reduce((a, c) => a + Number(c._sum.basePriceMinor ?? 0), 0),
      };
    }),
  });
});

realEstateRouter.post('/re/projects', requirePermission('real-estate.project.manage', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(projectSchema, req.body);
  checkProject(input);
  const { gst, milestones, ...rest } = input;
  const p = await inTransaction(async () => {
    const created = await db().reProject.create({ data: { ...rest, code: input.code.toUpperCase(), ...gstCols(gst), milestones: { create: milestoneRows(milestones) } } });
    await projectProduct(created);
    return created;
  }).catch((e: unknown) => {
    if (isDuplicateKey(e)) throw new AppError('VALIDATION_FAILED', 'Another project has this code', { fields: { code: 'Already used' } });
    throw e;
  });
  await audit(req, { action: 're.project.created', entity: 'project', entityId: p.id, summary: `Project ${p.name} created` });
  res.status(201).json(projectOut((await db().reProject.findFirst({ where: { id: p.id }, include: PROJECT_INCLUDE }))!));
});

realEstateRouter.patch('/re/projects/:id', requirePermission('real-estate.project.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Project');
  const input = parsePatch(projectSchema.omit({ branchId: true, code: true }).partial(), req.body);
  const before = await db().reProject.findFirst({ where: { id, ...branchScope(req) }, include: PROJECT_INCLUDE });
  if (!before) throw notFound('Project');
  checkProject({ gst: input.gst ?? { mode: before.gstMode, rate: before.gstRate }, milestones: input.milestones ?? before.milestones });
  const { gst, milestones, ...rest } = input;
  const p = await inTransaction(async () => {
    if (milestones) await db().reProjectMilestone.deleteMany({ where: { projectId: id } });
    const out = await db().reProject.update({ where: { id }, data: { ...rest, ...(gst ? gstCols(gst) : {}), ...(milestones ? { milestones: { create: milestoneRows(milestones) } } : {}) }, include: PROJECT_INCLUDE });
    await projectProduct(out);
    return out;
  });
  await audit(req, { action: 're.project.updated', entity: 'project', entityId: id, summary: `Project ${p.name} updated` });
  res.json(projectOut(p));
});

/** Adds a run of units: one block, a range of floors, N units a floor, with an optional floor rise. */
realEstateRouter.post('/re/projects/:id/units', requirePermission('real-estate.project.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Project');
  const input = parse(z.object({
    block: z.string().trim().min(1).max(20), fromFloor: z.number().int().min(0).max(80), toFloor: z.number().int().min(0).max(80), perFloor: z.number().int().min(1).max(30), startNo: z.number().int().min(1).max(60).default(1),
    type: z.string().trim().min(1).max(30), facing: optStr(30), carpetSqft: z.number().int().min(50).max(100_000), superSqft: z.number().int().min(50).max(150_000),
    ratePerSqftMinor: minor.refine((v) => v > 0, 'Enter the rate'), floorRiseMinor: minor.default(0),
  }), req.body);
  if (input.toFloor < input.fromFloor) throw new AppError('VALIDATION_FAILED', 'The last floor is below the first', { fields: { toFloor: 'Below first floor' } });
  const p = await db().reProject.findFirst({ where: { id, ...branchScope(req) } });
  if (!p) throw notFound('Project');
  if (!p.blocks.includes(input.block)) throw new AppError('VALIDATION_FAILED', `Block ${input.block} is not part of ${p.name}`, { fields: { block: 'Unknown block' } });
  const docs = [];
  for (let f = input.fromFloor; f <= input.toFloor; f++) {
    for (let n = input.startNo; n < input.startNo + input.perFloor; n++) {
      const number = `${f === 0 ? 'G' : f}${String(n).padStart(2, '0')}`;
      docs.push({ projectId: p.id, branchId: p.branchId, block: input.block, floor: f, number, type: input.type, facing: input.facing ?? null, carpetSqft: input.carpetSqft, superSqft: input.superSqft, basePriceMinor: input.superSqft * (input.ratePerSqftMinor + f * input.floorRiseMinor) });
    }
  }
  try {
    await db().reUnit.createMany({ data: docs });
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('VALIDATION_FAILED', 'Some of these unit numbers already exist in this block', { fields: { fromFloor: 'Overlaps existing units' } });
    throw e;
  }
  await audit(req, { action: 're.units.created', entity: 'project', entityId: id, summary: `${docs.length} units added to ${p.name} block ${input.block}` });
  res.status(201).json({ created: docs.length });
});

type UnitStatus = 'available' | 'hold' | 'blocked' | 'booked' | 'sold';

realEstateRouter.get('/re/units', requirePermission('real-estate.unit.view'), async (req, res) => {
  await releaseExpiredHolds();
  const projectId = uid(req.query.projectId);
  const status = csv<UnitStatus>(req.query.status);
  const items = await db().reUnit.findMany({
    where: { ...branchScope(req), ...(projectId ? { projectId } : {}), ...(status ? { status: { in: status } } : {}) },
    orderBy: [{ block: 'asc' }, { floor: 'desc' }, { number: 'asc' }], take: 3000,
  });
  res.json({ items: items.map(unitOut) });
});

/** Applies a conditional change to one unit in the user's branches; null when the condition did not hold. */
async function changeUnit(req: Request, id: string, where: Prisma.ReUnitWhereInput, data: Prisma.ReUnitUncheckedUpdateManyInput) {
  const r = await db().reUnit.updateMany({ where: { id, ...branchScope(req), ...where }, data });
  return r.count === 1 ? db().reUnit.findFirst({ where: { id } }) : null;
}

realEstateRouter.patch('/re/units/:id', requirePermission('real-estate.project.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Unit');
  const input = parse(z.object({ type: optStr(30), facing: optStr(30), carpetSqft: z.number().int().min(50).max(100_000).optional(), superSqft: z.number().int().min(50).max(150_000).optional(), basePriceMinor: minor.optional() }), req.body);
  const u = await changeUnit(req, id, { status: { in: ['available', 'hold', 'blocked'] } }, input);
  if (!u) throw new AppError('INVALID_STATE', 'Booked or sold units cannot be repriced');
  await audit(req, { action: 're.unit.updated', entity: 'unit', entityId: id, summary: `Unit ${unitLabel(u)} updated` });
  res.json(unitOut(u));
});

realEstateRouter.post('/re/units/:id/hold', requirePermission('real-estate.unit.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Unit');
  const input = parse(z.object({ hours: z.number().int().min(1).max(168).default(48), leadId: uuid.optional(), name: z.string().trim().min(2, 'Who is it held for?').max(120) }), req.body);
  await releaseExpiredHolds();
  if (input.leadId && !(await db().reLead.findFirst({ where: { id: input.leadId }, select: { id: true } }))) throw notFound('Lead');
  const until = new Date(Date.now() + input.hours * 3_600_000);
  const u = await changeUnit(req, id, { status: 'available' }, { status: 'hold', holdUntil: until, holdLeadId: input.leadId ?? null, holdName: input.name, holdBy: req.auth!.userName, holdAt: new Date() });
  if (!u) throw new AppError('CONFLICT', 'This unit is not available to hold');
  await audit(req, { action: 're.unit.hold', entity: 'unit', entityId: id, summary: `Unit ${unitLabel(u)} held for ${input.name} until ${until.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}` });
  res.json(unitOut(u));
});

realEstateRouter.post('/re/units/:id/release', requirePermission('real-estate.unit.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Unit');
  const u = await changeUnit(req, id, { status: 'hold' }, { status: 'available', ...NO_HOLD });
  if (!u) throw new AppError('INVALID_STATE', 'This unit is not on hold');
  await audit(req, { action: 're.unit.release', entity: 'unit', entityId: id, summary: `Hold on ${unitLabel(u)} released` });
  res.json(unitOut(u));
});

realEstateRouter.post('/re/units/:id/block', requirePermission('real-estate.project.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Unit');
  const { reason } = parse(z.object({ reason: z.string().trim().min(3, 'Give a reason').max(200) }), req.body);
  const u = await changeUnit(req, id, { status: 'available' }, { status: 'blocked', blockedReason: reason });
  if (!u) throw new AppError('INVALID_STATE', 'Only available units can be blocked');
  await audit(req, { action: 're.unit.block', entity: 'unit', entityId: id, summary: `Unit ${unitLabel(u)} blocked: ${reason}` });
  res.json(unitOut(u));
});

realEstateRouter.post('/re/units/:id/unblock', requirePermission('real-estate.project.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Unit');
  const u = await changeUnit(req, id, { status: 'blocked' }, { status: 'available', blockedReason: null });
  if (!u) throw new AppError('INVALID_STATE', 'This unit is not blocked');
  await audit(req, { action: 're.unit.unblock', entity: 'unit', entityId: id, summary: `Unit ${unitLabel(u)} released for sale` });
  res.json(unitOut(u));
});

// ---------------------------------------------------------------- channel partners

const partnerSchema = z.object({ name: z.string().trim().min(2).max(120), firm: optStr(120), phone: optStr(20), registrationNo: optStr(60), rate: rate.max(1000, 'Above 10% — check the rate'), status: z.enum(['active', 'inactive']).default('active') });

/** Channel partners work with one branch (sales office); each branch sees its own. */
realEstateRouter.get('/re/partners', requirePermission('real-estate.lead.view'), async (req, res) => {
  res.json({ items: await db().reChannelPartner.findMany({ where: { ...branchScope(req) }, orderBy: { name: 'asc' } }) });
});
realEstateRouter.post('/re/partners', requirePermission('real-estate.project.manage', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(partnerSchema.extend({ branchId: uuid }), req.body);
  if (!(await db().branch.findFirst({ where: { id: input.branchId, archivedAt: null }, select: { id: true } }))) throw notFound('Branch');
  const p = await db().reChannelPartner.create({ data: input });
  await audit(req, { action: 're.partner.created', entity: 'channelPartner', entityId: p.id, summary: `Channel partner ${p.name} at ${input.rate / 100}%` });
  res.status(201).json(p);
});
realEstateRouter.patch('/re/partners/:id', requirePermission('real-estate.project.manage'), async (req, res) => {
  const id = idParam(req, 'id', 'Channel partner');
  const r = await db().reChannelPartner.updateMany({ where: { id, ...branchScope(req) }, data: parsePatch(partnerSchema.partial(), req.body) });
  if (r.count !== 1) throw notFound('Channel partner');
  res.json(await db().reChannelPartner.findFirst({ where: { id } }));
});

// ---------------------------------------------------------------- leads

/** Partners usable in a branch: its own (and any created before partners were branch-scoped). */
const partnerOf = (branchId: string): Prisma.ReChannelPartnerWhereInput => ({ OR: [{ branchId }, { branchId: null }] });

const OPEN_STAGES = ['new', 'contacted', 'visit_scheduled', 'visited', 'negotiation'] as const;
const rank = (s: string) => OPEN_STAGES.indexOf(s as (typeof OPEN_STAGES)[number]);
const PHONE = z.string().trim().regex(/^[+\d][\d\s-]{6,15}$/, 'Enter a valid phone number');

realEstateRouter.get('/re/leads', requirePermission('real-estate.lead.view'), async (req, res) => {
  const projectId = uid(req.query.projectId);
  const assignedTo = uid(req.query.assignedTo);
  const closedSince = new Date(Date.now() - 60 * 86_400_000);
  const [items, staff, partners] = await Promise.all([
    db().reLead.findMany({
      where: {
        AND: [branchScope(req), search(req, ['name', 'phone', 'email', 'requirement']), { OR: [{ stage: { in: [...OPEN_STAGES] } }, { updatedAt: { gte: closedSince } }] }],
        ...(projectId ? { projectId } : {}), ...(assignedTo ? { assignedTo } : {}),
      },
      include: LEAD_INCLUDE, orderBy: [{ nextFollowUp: { sort: 'asc', nulls: 'first' } }, { updatedAt: 'desc' }], take: 1000,
    }),
    activeEmployees(),
    db().reChannelPartner.findMany({ where: { status: 'active', ...branchScope(req) }, select: { id: true, name: true, firm: true, rate: true, branchId: true }, orderBy: { name: 'asc' } }),
  ]);
  const now = Date.now();
  res.json({ items: items.map((l) => ({ ...leadOut(l), followUpDue: Boolean(l.nextFollowUp && +l.nextFollowUp < now && rank(l.stage) >= 0) })), staff, partners, sources: LEAD_SOURCES });
});

const leadSchema = z.object({
  branchId: uuid, projectId: uuid.optional(), name: z.string().trim().min(2, 'At least 2 characters').max(120), phone: PHONE.optional(), email: z.string().trim().email().optional().or(z.literal('').transform(() => undefined)),
  source: z.enum(LEAD_SOURCES).default('walk_in'), channelPartnerId: uuid.optional(), assignedTo: uuid.optional(), requirement: optStr(300), budgetMinor: minor.optional(),
  nextFollowUp: z.string().optional(), note: optStr(300),
});

async function employeeName(id?: string) {
  if (!id) return undefined;
  const e = await employeeById(id);
  if (!e) throw new AppError('VALIDATION_FAILED', 'Choose a salesperson from the employee list', { fields: { assignedTo: 'Unknown employee' } });
  return e.name;
}

const leadOutById = async (id: string) => leadOut((await findLead({ id }))!);

realEstateRouter.post('/re/leads', requirePermission('real-estate.lead.create', { branchFrom: bodyBranch }), async (req, res) => {
  const input = parse(leadSchema, req.body);
  if (input.source === 'channel_partner' && !input.channelPartnerId) throw new AppError('VALIDATION_FAILED', 'Choose the channel partner who brought this lead', { fields: { channelPartnerId: 'Required' } });
  if (input.channelPartnerId && !(await db().reChannelPartner.findFirst({ where: { id: input.channelPartnerId, ...partnerOf(input.branchId) }, select: { id: true } }))) throw new AppError('VALIDATION_FAILED', 'Choose a channel partner of this branch', { fields: { channelPartnerId: 'Not a partner of this branch' } });
  if (input.projectId && !(await db().reProject.findFirst({ where: { id: input.projectId }, select: { id: true } }))) throw notFound('Project');
  const { note, nextFollowUp, ...rest } = input;
  const l = await db().reLead.create({
    data: { ...rest, assignedName: await employeeName(input.assignedTo), nextFollowUp: nextFollowUp ? new Date(nextFollowUp) : null, createdBy: req.auth!.userId, history: { create: { at: new Date(), by: req.auth!.userName, stage: 'new', note } } },
  });
  await audit(req, { action: 're.lead.created', entity: 'lead', entityId: l.id, summary: `Lead ${l.name} (${input.source.replace('_', ' ')})` });
  res.status(201).json(await leadOutById(l.id));
});

realEstateRouter.patch('/re/leads/:id', requirePermission('real-estate.lead.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Lead');
  const input = parsePatch(leadSchema.omit({ branchId: true, note: true }).partial(), req.body);
  const { nextFollowUp, ...rest } = input;
  const data: Prisma.ReLeadUncheckedUpdateManyInput = { ...rest };
  if (input.assignedTo) data.assignedName = await employeeName(input.assignedTo);
  if (nextFollowUp) data.nextFollowUp = new Date(nextFollowUp);
  const r = await db().reLead.updateMany({ where: { id, ...branchScope(req) }, data });
  if (r.count !== 1) throw notFound('Lead');
  res.json(await leadOutById(id));
});

realEstateRouter.post('/re/leads/:id/stage', requirePermission('real-estate.lead.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Lead');
  const input = parse(z.object({ stage: z.enum([...OPEN_STAGES, 'lost']), note: optStr(300), lostReason: optStr(200) }), req.body);
  const l = await db().reLead.findFirst({ where: { id, ...branchScope(req) } });
  if (!l) throw notFound('Lead');
  if (l.stage === 'booked') throw new AppError('INVALID_STATE', 'This lead has booked; manage it from the booking');
  if (input.stage === 'lost' && !input.lostReason) throw new AppError('VALIDATION_FAILED', 'Why was this lead lost?', { fields: { lostReason: 'Required' } });
  if (l.stage === 'lost' && input.stage !== 'contacted' && input.stage !== 'new') throw new AppError('INVALID_STATE', 'Reopen a lost lead as new or contacted first');
  await inTransaction(async () => {
    const r = await db().reLead.updateMany({ where: { id, stage: l.stage }, data: { stage: input.stage, ...(input.stage === 'lost' ? { lostReason: input.lostReason } : {}) } });
    if (r.count !== 1) throw new AppError('CONFLICT', 'The lead changed; reload');
    await db().reLeadHistory.create({ data: { leadId: id, at: new Date(), by: req.auth!.userName, stage: input.stage, note: input.note ?? input.lostReason } });
  });
  await audit(req, { action: 're.lead.stage', entity: 'lead', entityId: id, summary: `${l.name}: ${l.stage.replace('_', ' ')} → ${input.stage.replace('_', ' ')}` });
  res.json(await leadOutById(id));
});

realEstateRouter.post('/re/leads/:id/visits', requirePermission('real-estate.lead.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Lead');
  const input = parse(z.object({ scheduledAt: z.string().min(10, 'Choose the visit time'), withName: optStr(80) }), req.body);
  const at = new Date(input.scheduledAt);
  if (isNaN(+at)) throw new AppError('VALIDATION_FAILED', 'Choose a valid time', { fields: { scheduledAt: 'Invalid' } });
  const l = await db().reLead.findFirst({ where: { id, ...branchScope(req) } });
  if (!l) throw notFound('Lead');
  if (rank(l.stage) < 0) throw new AppError('INVALID_STATE', `This lead is ${l.stage}`);
  const advance = rank(l.stage) < rank('visit_scheduled');
  await db().reLead.update({
    where: { id },
    data: {
      nextFollowUp: at, ...(advance ? { stage: 'visit_scheduled' as const } : {}),
      visits: { create: { scheduledAt: at, withName: input.withName ?? l.assignedName ?? null } },
      history: { create: { at: new Date(), by: req.auth!.userName, stage: advance ? 'visit_scheduled' : l.stage, note: `Site visit on ${at.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })}` } },
    },
  });
  res.status(201).json(await leadOutById(id));
});

realEstateRouter.post('/re/leads/:id/visits/:visitId', requirePermission('real-estate.lead.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Lead');
  const visitId = idParam(req, 'visitId', 'Site visit');
  const input = parse(z.object({ status: z.enum(['done', 'no_show', 'cancelled']), feedback: optStr(500), nextFollowUp: z.string().optional() }), req.body);
  const l = await db().reLead.findFirst({ where: { id, ...branchScope(req) } });
  const v = l ? await db().reSiteVisit.findFirst({ where: { id: visitId, leadId: l.id } }) : null;
  if (!l || !v) throw notFound('Site visit');
  if (v.status !== 'scheduled') throw new AppError('INVALID_STATE', 'This visit is already recorded');
  const advance = input.status === 'done' && rank(l.stage) >= 0 && rank(l.stage) < rank('visited');
  await inTransaction(async () => {
    const r = await db().reSiteVisit.updateMany({ where: { id: visitId, status: 'scheduled' }, data: { status: input.status, feedback: input.feedback ?? null, doneAt: new Date() } });
    if (r.count !== 1) throw new AppError('CONFLICT', 'The visit changed; reload');
    await db().reLead.update({
      where: { id },
      data: {
        ...(advance ? { stage: 'visited' as const } : {}), ...(input.nextFollowUp ? { nextFollowUp: new Date(input.nextFollowUp) } : {}),
        history: { create: { at: new Date(), by: req.auth!.userName, stage: advance ? 'visited' : l.stage, note: `Site visit ${input.status.replace('_', ' ')}${input.feedback ? `: ${input.feedback}` : ''}` } },
      },
    });
  });
  await audit(req, { action: 're.visit.recorded', entity: 'lead', entityId: id, summary: `Site visit by ${l.name}: ${input.status.replace('_', ' ')}` });
  res.json(await leadOutById(id));
});

// ---------------------------------------------------------------- bookings

type DemandInvoice = { id: string; number: string; totalMinor: number; taxableMinor: number; taxMinor: number; paidMinor: number; balanceMinor: number; status: string; date: Date };

/** Reads paid/outstanding for every demand of the given bookings from the invoices. */
async function demandState(bookings: { schedule: { demandInvoiceId: string | null }[] }[]) {
  const ids = bookings.flatMap((b) => b.schedule.map((s) => s.demandInvoiceId).filter((x): x is string => Boolean(x)));
  const invs: DemandInvoice[] = ids.length
    ? await db().salesInvoice.findMany({ where: { id: { in: ids } }, select: { id: true, number: true, totalMinor: true, taxableMinor: true, taxMinor: true, paidMinor: true, balanceMinor: true, status: true, date: true } })
    : [];
  return new Map(invs.map((i) => [i.id, i]));
}

function summarise(b: { schedule: { demandInvoiceId: string | null; amountMinor: number; dueDate: Date | null }[] }, inv: Map<string, DemandInvoice>) {
  let demanded = 0, paid = 0, outstanding = 0, overdue = 0;
  const now = new Date();
  for (const s of b.schedule) {
    const i = s.demandInvoiceId ? inv.get(s.demandInvoiceId) : undefined;
    if (!i || i.status === 'void') continue;
    demanded += i.totalMinor;
    paid += i.paidMinor;
    outstanding += i.balanceMinor;
    if (s.dueDate && s.dueDate < now) overdue += i.balanceMinor;
  }
  return { demandedMinor: demanded, paidMinor: paid, outstandingMinor: outstanding, overdueMinor: overdue, notDemandedMinor: b.schedule.filter((s) => !s.demandInvoiceId).reduce((a, s) => a + s.amountMinor, 0) };
}

realEstateRouter.get('/re/bookings', requirePermission('real-estate.booking.view'), async (req, res) => {
  const status = csv<'active' | 'sold' | 'cancelled'>(req.query.status);
  const projectId = uid(req.query.projectId);
  const items = await db().reBooking.findMany({
    where: { AND: [branchScope(req), search(req, ['number', 'customerName', 'customerPhone', 'unitLabel', 'projectName'])], ...(status ? { status: { in: status } } : {}), ...(projectId ? { projectId } : {}) },
    include: BOOKING_INCLUDE, orderBy: { bookedAt: 'desc' }, take: 500,
  });
  const inv = await demandState(items);
  res.json({ items: items.map((b) => ({ ...bookingOut(b), ...summarise(b, inv) })) });
});

realEstateRouter.get('/re/bookings/:id', requirePermission('real-estate.booking.view'), async (req, res) => {
  const b = await findBooking({ id: idParam(req, 'id', 'Booking'), ...branchScope(req) });
  if (!b) throw notFound('Booking');
  const inv = await demandState([b]);
  const demandIds = [...inv.keys()];
  const [receipts, unit, project, payer, fullInvoices, creditNotes] = await Promise.all([
    db().customerReceipt.findMany({ where: { allocations: { some: { invoiceId: { in: demandIds } } } }, include: { allocations: true }, orderBy: { date: 'asc' } }),
    db().reUnit.findFirst({ where: { id: b.unitId } }),
    db().reProject.findFirst({ where: { id: b.projectId }, select: { id: true, name: true, code: true, gstMode: true, gstRate: true, gstSac: true } }),
    db().customer.findFirst({ where: { id: b.customerId }, select: { id: true, name: true, phone: true, email: true, balanceMinor: true } }),
    db().salesInvoice.findMany({ where: { id: { in: demandIds } }, select: { id: true, number: true, date: true, payments: { select: { method: true, amountMinor: true, reference: true }, orderBy: { lineNo: 'asc' } } } }),
    db().salesInvoice.findMany({ where: { originalInvoiceId: { in: demandIds }, kind: 'credit_note' }, select: { id: true, number: true, date: true, totalMinor: true, status: true, payments: { select: { method: true, amountMinor: true, reference: true }, orderBy: { lineNo: 'asc' } } } }),
  ]);
  // Money received: payments taken on a demand when it was raised, plus receipts allocated to demands.
  const collections = [
    ...fullInvoices.flatMap((i) => i.payments.map((p) => ({ kind: 'with_demand', date: i.date, number: i.number, method: p.method as string | null, reference: p.reference, amountMinor: p.amountMinor, demandNumber: i.number }))),
    ...receipts.flatMap((r) => r.allocations.filter((a) => demandIds.includes(a.invoiceId)).map((a) => ({ kind: 'receipt', date: r.date, number: r.number, method: r.method as string | null, reference: r.reference, amountMinor: a.amountMinor, demandNumber: a.number }))),
  ].sort((x, y) => +x.date - +y.date);
  const collected = collectedTowardsValue(b, inv);
  const view = bookingOut(b);
  res.json({
    booking: { ...view, ...summarise(b, inv), collectedTowardsValueMinor: collected, commissions: b.commissions.map((c) => ({ ...commissionOut(c), ...commissionState(b, c, collected) })) },
    schedule: b.schedule.map((s) => { const i = s.demandInvoiceId ? inv.get(s.demandInvoiceId) : undefined; return { ...scheduleOut(s), demand: i ? { id: i.id, number: i.number, totalMinor: i.totalMinor, taxMinor: i.taxMinor, paidMinor: i.paidMinor, balanceMinor: i.balanceMinor, status: i.status } : null }; }),
    collections, creditNotes, unit: unit ? unitOut(unit) : null, project: project ? projectOut(project) : null, payer,
  });
});

const bookingSchema = z.object({
  unitId: uuid, customerId: uuid.optional(), customer: z.object({ name: z.string().trim().min(2).max(120), phone: PHONE, email: z.string().trim().email().optional().or(z.literal('').transform(() => undefined)) }).optional(),
  leadId: uuid.optional(), salesPersonId: uuid.optional(), channelPartnerId: uuid.optional(),
  discountMinor: minor.default(0), bookingAmountMinor: minor.refine((v) => v > 0, 'Enter the booking amount'),
  payments: z.array(z.object({ method: PAY_METHOD.exclude(['credit_note', 'loyalty']), amountMinor: minor, reference: optStr(80) })).max(6).default([]),
  notes: optStr(500), preview: z.boolean().optional(),
});

function buildSchedule(value: number, bookingAmount: number, milestones: { key: string; label: string; shareRate: number }[]) {
  const rest = value - bookingAmount;
  const rows = milestones.map((m) => ({ key: m.key, label: m.label, shareRate: m.shareRate, amountMinor: Math.floor((rest * m.shareRate) / 10_000) }));
  const diff = rest - rows.reduce((a, r) => a + r.amountMinor, 0);
  if (rows.length) rows[rows.length - 1]!.amountMinor += diff;
  return [{ key: 'booking', label: 'Booking amount', shareRate: 0, amountMinor: bookingAmount }, ...rows.filter((r) => r.amountMinor > 0)];
}

/** Raises the demand note for one schedule row inside the caller's transaction. */
async function raiseDemand(ctx: Ctx, b: { id: string; number: string; branchId: string; customerId: string; unitLabel: string | null; projectName: string | null }, row: { id: string; label: string; amountMinor: number }, productId: string, opts: { dueDays: number; payments: { method: string; amountMinor: number; reference?: string }[]; key?: string }) {
  const due = addDays(new Date(), opts.dueDays);
  const inv = await createSale(demandCtx(ctx), {
    branchId: b.branchId, customerId: b.customerId,
    lines: [{ productId, qtyMilli: 1000, unitPriceMinor: row.amountMinor, name: `${b.projectName} ${b.unitLabel} — ${row.label}`.slice(0, 160) }],
    payments: opts.payments, idempotencyKey: opts.key, trustedPrices: true,
    source: { kind: 're_demand', id: b.id, number: b.number }, notes: `Demand note · booking ${b.number} · ${row.label} · due ${due.toLocaleDateString('en-IN')}`,
  });
  const r = await db().reScheduleRow.updateMany({ where: { id: row.id, demandInvoiceId: null }, data: { demandInvoiceId: inv.id, demandNumber: inv.number, demandedAt: new Date(), dueDate: due } });
  if (r.count !== 1) throw new AppError('CONFLICT', `A demand for ${row.label} was already raised`);
  return inv;
}

realEstateRouter.post('/re/bookings', requirePermission('real-estate.booking.create'), async (req, res) => {
  const input = parse(bookingSchema, req.body);
  const key = req.get('idempotency-key')?.slice(0, 80);
  if (key && !input.preview) {
    const done = await db().salesInvoice.findFirst({ where: { idempotencyKey: key, sourceKind: 're_demand' }, select: { sourceId: true } });
    const prior = done?.sourceId ? await findBooking({ id: done.sourceId }) : null;
    if (prior) { res.status(200).json(bookingOut(prior)); return; }
  }
  await releaseExpiredHolds();
  const unit = await db().reUnit.findFirst({ where: { id: input.unitId, ...branchScope(req) } });
  if (!unit) throw notFound('Unit');
  const project = await db().reProject.findFirst({ where: { id: unit.projectId }, include: PROJECT_INCLUDE });
  if (!project) throw notFound('Project');
  if (input.discountMinor >= unit.basePriceMinor) throw new AppError('VALIDATION_FAILED', 'The discount is more than the price', { fields: { discountMinor: 'Too high' } });
  const value = unit.basePriceMinor - input.discountMinor;
  if (input.bookingAmountMinor > value) throw new AppError('VALIDATION_FAILED', 'The booking amount is more than the agreement value', { fields: { bookingAmountMinor: 'Too high' } });
  const productId = await projectProduct(project);
  if (input.preview) {
    const q = await quoteSale(await ctxFrom(req), { branchId: unit.branchId, customerId: input.customerId, lines: [{ productId, qtyMilli: 1000, unitPriceMinor: input.bookingAmountMinor }] });
    res.json({ ...q, agreementValueMinor: value, schedule: buildSchedule(value, input.bookingAmountMinor, project.milestones) });
    return;
  }
  if (!input.customerId && !input.customer) throw new AppError('VALIDATION_FAILED', 'Choose or enter the buyer', { fields: { customer: 'Required' } });
  const lead = input.leadId ? await db().reLead.findFirst({ where: { id: input.leadId, ...branchScope(req) } }) : null;
  if (input.leadId && !lead) throw notFound('Lead');
  if (lead && lead.stage === 'booked') throw new AppError('INVALID_STATE', `${lead.name} has already booked`);
  const partnerId = input.channelPartnerId ?? lead?.channelPartnerId ?? undefined;
  const [sales, partner] = await Promise.all([
    input.salesPersonId ? employeeById(input.salesPersonId) : null,
    partnerId ? db().reChannelPartner.findFirst({ where: { id: partnerId, ...partnerOf(unit.branchId) } }) : null,
  ]);
  if (input.salesPersonId && !sales) throw new AppError('VALIDATION_FAILED', 'Choose the salesperson from the employee list', { fields: { salesPersonId: 'Unknown' } });
  if (partnerId && !partner) throw new AppError('VALIDATION_FAILED', 'Choose a channel partner of this branch', { fields: { channelPartnerId: 'Not a partner of this branch' } });
  const branch = await db().branch.findFirst({ where: { id: unit.branchId }, select: { code: true } });

  const out = await inTransaction(async () => {
    const ctx = await ctxFrom(req);
    // The unit lock: only an available unit, or one held for this very lead (or whose hold lapsed), can be
    // booked. One conditional UPDATE: a concurrent booking waits on the row and then finds it booked.
    const took = await rawExecute(Prisma.sql`
      UPDATE re_units SET status = 'booked', "holdUntil" = NULL, "holdLeadId" = NULL, "holdName" = NULL, "holdBy" = NULL, "holdAt" = NULL, "updatedAt" = now()
      WHERE "organizationId" = ${orgId()}::uuid AND id = ${unit.id}::uuid
        AND (status = 'available' OR (status = 'hold' AND ("holdUntil" < now() ${lead ? Prisma.sql`OR "holdLeadId" = ${lead.id}::uuid` : Prisma.empty})))`);
    if (took !== 1) throw new AppError('CONFLICT', `Unit ${unitLabel(unit)} is no longer available`);
    let customer = input.customerId
      ? await db().customer.findFirst({ where: { id: input.customerId, archivedAt: null }, select: { id: true, name: true, phone: true } })
      : await db().customer.findFirst({ where: { phone: input.customer!.phone }, select: { id: true, name: true, phone: true } });
    if (input.customerId && !customer) throw notFound('Buyer');
    customer ??= await db().customer.create({ data: { name: input.customer!.name, phone: input.customer!.phone, email: input.customer!.email, group: 'Home buyers' }, select: { id: true, name: true, phone: true } });
    const number = await nextNumber('BKG', { scope: branch?.code, fyStartMonth: ctx.settings.fyStartMonth, pad: 4 });
    const salesRate = sales?.commissionRate ?? 0;
    const commissions = [
      ...(sales && salesRate > 0 ? [{ party: 'salesperson' as const, partyId: sales.id, name: sales.name, rate: salesRate, amountMinor: Math.round((value * salesRate) / 10_000) }] : []),
      ...(partner && partner.rate > 0 ? [{ party: 'channel_partner' as const, partyId: partner.id, name: partner.firm ? `${partner.name} (${partner.firm})` : partner.name, rate: partner.rate, amountMinor: Math.round((value * partner.rate) / 10_000) }] : []),
    ];
    let b: BookingRow;
    try {
      b = await db().reBooking.create({
        data: {
          number, branchId: unit.branchId, projectId: project.id, projectName: project.name, unitId: unit.id, unitLabel: unitLabel(unit),
          customerId: customer.id, customerName: customer.name, customerPhone: customer.phone, leadId: lead?.id, salesPersonId: sales?.id, salesPersonName: sales?.name,
          channelPartnerId: partner?.id, channelPartnerName: partner?.name, basePriceMinor: unit.basePriceMinor, discountMinor: input.discountMinor, agreementValueMinor: value,
          bookingAmountMinor: input.bookingAmountMinor, notes: input.notes, createdBy: req.auth!.userId,
          schedule: { create: buildSchedule(value, input.bookingAmountMinor, project.milestones).map((r, lineNo) => ({ lineNo, kind: 'milestone' as const, ...r })) },
          documents: { create: BOOKING_DOCS.map((d, lineNo) => ({ lineNo, key: d.key, label: d.label })) },
          commissions: { create: commissions.map((c, lineNo) => ({ lineNo, ...c, status: 'active' as const })) },
        },
        include: BOOKING_INCLUDE,
      });
    } catch (e) {
      if (isDuplicateKey(e)) throw new AppError('CONFLICT', `Unit ${unitLabel(unit)} is already booked`);
      throw e;
    }
    const inv = await raiseDemand(ctx, { id: b.id, number, branchId: b.branchId, customerId: customer.id, unitLabel: b.unitLabel, projectName: b.projectName }, b.schedule[0]!, productId, { dueDays: 0, payments: input.payments, key });
    await db().reUnit.update({ where: { id: unit.id }, data: { bookingId: b.id, bookingNumber: number, customerName: customer.name } });
    if (lead) {
      await db().reLead.update({
        where: { id: lead.id },
        data: { stage: 'booked', customerId: customer.id, bookingId: b.id, history: { create: { at: new Date(), by: req.auth!.userName, stage: 'booked', note: `Booked ${unitLabel(unit)} — ${number}` } } },
      });
    }
    return { booking: b, invoice: inv };
  });
  await audit(req, { action: 're.booking.created', entity: 'booking', entityId: out.booking.id, summary: `Booking ${out.booking.number}: ${out.booking.unitLabel} (${out.booking.projectName}) for ${out.booking.customerName}, ${rupees(value)}; demand ${out.invoice.number}` });
  res.status(201).json(bookingOut((await findBooking({ id: out.booking.id }))!));
});

realEstateRouter.post('/re/bookings/:id/demands', requirePermission('real-estate.booking.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Booking');
  const input = parse(z.object({ scheduleId: uuid, dueDays: z.number().int().min(0).max(90).default(15), preview: z.boolean().optional() }), req.body);
  const key = req.get('idempotency-key')?.slice(0, 80);
  if (key && !input.preview) {
    const done = await db().salesInvoice.findFirst({ where: { idempotencyKey: key }, include: INVOICE_INCLUDE });
    if (done) { res.status(200).json(invoiceOut(done)); return; }
  }
  const b = await findBooking({ id, ...branchScope(req) });
  if (!b) throw notFound('Booking');
  if (b.status === 'cancelled') throw new AppError('INVALID_STATE', 'This booking is cancelled');
  const row = b.schedule.find((s) => s.id === input.scheduleId);
  if (!row) throw notFound('Milestone');
  if (row.demandInvoiceId) throw new AppError('INVALID_STATE', `The demand for ${row.label} was already raised (${row.demandNumber})`);
  const project = await db().reProject.findFirst({ where: { id: b.projectId } });
  const productId = await projectProduct(project!);
  if (input.preview) {
    res.json(await quoteSale(await ctxFrom(req), { branchId: b.branchId, customerId: b.customerId, lines: [{ productId, qtyMilli: 1000, unitPriceMinor: row.amountMinor }] }));
    return;
  }
  const inv = await inTransaction(async () => raiseDemand(await ctxFrom(req), b, row, productId, { dueDays: input.dueDays, payments: [], key }));
  await audit(req, { action: 're.demand.raised', entity: 'booking', entityId: id, summary: `Demand ${inv.number} for ${row.label} on ${b.number}: ${rupees(inv.totalMinor ?? 0)}` });
  res.status(201).json(inv);
});

const receiptById = async (id: string) => {
  const r = await db().customerReceipt.findFirst({ where: { id }, include: { allocations: true } });
  return r ? receiptOut(r) : null;
};

realEstateRouter.post('/re/bookings/:id/receipts', requirePermission('real-estate.receipt.create'), async (req, res) => {
  const id = idParam(req, 'id', 'Booking');
  const input = parse(z.object({ scheduleId: uuid, amountMinor: minor.refine((v) => v > 0, 'Must be more than zero'), method: z.enum(['cash', 'upi', 'card', 'bank', 'other']), reference: optStr(80), note: optStr(300) }), req.body);
  const key = req.get('idempotency-key')?.slice(0, 80);
  const b = await findBooking({ id, ...branchScope(req) });
  if (!b) throw notFound('Booking');
  const done = key ? await db().reReceiptKey.findFirst({ where: { bookingId: b.id, key } }) : null;
  if (done) { res.status(200).json(await receiptById(done.receiptId)); return; }
  if (b.status === 'cancelled') throw new AppError('INVALID_STATE', 'This booking is cancelled');
  const row = b.schedule.find((s) => s.id === input.scheduleId);
  if (!row) throw notFound('Milestone');
  if (!row.demandInvoiceId) throw new AppError('INVALID_STATE', `Raise the demand for ${row.label} before collecting against it`);
  const inv = await db().salesInvoice.findFirst({ where: { id: row.demandInvoiceId }, select: { id: true, balanceMinor: true, number: true, status: true } });
  if (!inv || inv.status === 'void') throw new AppError('INVALID_STATE', 'This demand is void');
  if (input.amountMinor > inv.balanceMinor) throw new AppError('VALIDATION_FAILED', `Only ${rupees(inv.balanceMinor)} is due on ${inv.number}`, { fields: { amountMinor: 'More than due' } });
  const rc = await inTransaction(async () => {
    const ctx = await ctxFrom(req);
    const receipt = await receivePayment(ctx, { customerId: b.customerId, amountMinor: input.amountMinor, method: input.method, reference: input.reference, note: input.note ?? `${b.number} · ${row.label}`, branchId: b.branchId, invoiceIds: [inv.id] });
    const allocated = receipt.allocations.reduce((a, x) => a + (x.amountMinor ?? 0), 0);
    if (allocated !== input.amountMinor) throw new AppError('CONFLICT', 'The demand changed while recording; reload');
    if (key) {
      await db().reReceiptKey.create({ data: { bookingId: b.id, key, receiptId: receipt.id } }).catch((e: unknown) => {
        if (isDuplicateKey(e)) throw new AppError('CONFLICT', 'This receipt was already recorded');
        throw e;
      });
    }
    return receipt;
  });
  await audit(req, { action: 're.receipt', entity: 'booking', entityId: id, summary: `Receipt ${rc.number} ${rupees(input.amountMinor)} against ${inv.number} (${row.label}, ${b.number})` });
  res.status(201).json(rc);
});

realEstateRouter.post('/re/bookings/:id/documents', requirePermission('real-estate.booking.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Booking');
  const input = parse(z.object({ key: z.string().min(1).max(30), status: z.enum(['pending', 'received', 'verified', 'not_applicable']), note: optStr(200) }), req.body);
  const b = await db().reBooking.findFirst({ where: { id, ...branchScope(req) }, select: { id: true, number: true } });
  const r = b ? await db().reBookingDocument.updateMany({ where: { bookingId: b.id, key: input.key }, data: { status: input.status, note: input.note ?? null, at: new Date(), by: req.auth!.userName } }) : { count: 0 };
  if (!b || r.count !== 1) throw notFound('Document');
  await audit(req, { action: 're.document', entity: 'booking', entityId: id, summary: `${b.number}: ${input.key.replace('_', ' ')} → ${input.status.replace('_', ' ')}` });
  res.json(bookingOut((await findBooking({ id }))!));
});

/** Records the registered agreement for sale: the unit moves from booked to sold. The booking amount must be fully received. */
realEstateRouter.post('/re/bookings/:id/agreement', requirePermission('real-estate.booking.edit'), async (req, res) => {
  const id = idParam(req, 'id', 'Booking');
  const input = parse(z.object({ date: z.string().regex(DAY, 'Use YYYY-MM-DD'), note: optStr(200) }), req.body);
  const b = await findBooking({ id, ...branchScope(req) });
  if (!b) throw notFound('Booking');
  if (b.status !== 'active') throw new AppError('INVALID_STATE', `This booking is ${b.status}`);
  const first = b.schedule[0];
  const inv = first?.demandInvoiceId ? await db().salesInvoice.findFirst({ where: { id: first.demandInvoiceId }, select: { balanceMinor: true } }) : null;
  if (!inv || inv.balanceMinor > 0) throw new AppError('INVALID_STATE', 'Collect the booking amount in full before recording the agreement');
  await inTransaction(async () => {
    const r = await db().reBooking.updateMany({ where: { id, status: 'active' }, data: { status: 'sold', agreementDate: new Date(`${input.date}T12:00:00`) } });
    if (r.count !== 1) throw new AppError('CONFLICT', 'The booking changed; reload');
    await db().reBookingDocument.updateMany({ where: { bookingId: id, key: 'agreement', status: 'pending' }, data: { status: 'received', at: new Date(), by: req.auth!.userName, note: input.note ?? null } });
    const u = await db().reUnit.updateMany({ where: { id: b.unitId, status: 'booked', bookingId: b.id }, data: { status: 'sold' } });
    if (u.count !== 1) throw new AppError('CONFLICT', 'The unit is not in a booked state');
  });
  await audit(req, { action: 're.booking.sold', entity: 'booking', entityId: id, summary: `${b.number}: agreement for sale dated ${input.date}; ${b.unitLabel} sold` });
  res.json(bookingOut((await findBooking({ id }))!));
});

/**
 * Cancels a booking and frees the unit. Unpaid demands are voided; a demand paid only at the time it
 * was raised is voided too (its money is refunded the way it came); a fully paid demand gets a credit
 * note refunded by `refundMethod`. A part-paid demand with receipts against it must be settled first.
 */
realEstateRouter.post('/re/bookings/:id/cancel', requirePermission('real-estate.booking.void'), async (req, res) => {
  const id = idParam(req, 'id', 'Booking');
  const input = parse(z.object({ reason: z.string().trim().min(3, 'Give a reason').max(300), refundMethod: z.enum(['cash', 'bank', 'upi', 'store_credit']).default('bank') }), req.body);
  const b = await findBooking({ id, ...branchScope(req) });
  if (!b) throw notFound('Booking');
  if (b.status !== 'active') throw new AppError('INVALID_STATE', b.status === 'sold' ? 'The agreement is registered; cancel through a deed of cancellation outside this flow' : 'This booking is already cancelled');
  const demandIds = b.schedule.map((s) => s.demandInvoiceId).filter((x): x is string => Boolean(x));
  const demands = await db().salesInvoice.findMany({
    where: { id: { in: demandIds }, status: { not: 'void' } },
    select: { id: true, number: true, date: true, paidMinor: true, balanceMinor: true, totalMinor: true, lines: { select: { lineNo: true, qtyMilli: true, returnedQtyMilli: true }, orderBy: { lineNo: 'asc' } } },
  });
  const withReceipts = new Set((await db().customerReceiptAllocation.findMany({ where: { invoiceId: { in: demands.map((d) => d.id) } }, select: { invoiceId: true } })).map((a) => a.invoiceId));
  const blocked = demands.find((d) => d.paidMinor > 0 && d.balanceMinor > 0 && withReceipts.has(d.id));
  if (blocked) throw new AppError('INVALID_STATE', `Demand ${blocked.number} is part-paid (${rupees(blocked.paidMinor)} of ${rupees(blocked.totalMinor)}). Collect its balance before cancelling, so the full amount can be refunded by credit note.`);
  const result = await inTransaction(async () => {
    const ctx = await ctxFrom(req);
    const done: { demand: string; action: string; number?: string }[] = [];
    for (const d of demands) {
      // A demand from an earlier month stays in that month's GST figures; a credit note takes it back.
      if (inCurrentGstMonth(d.date) && (d.balanceMinor > 0 || d.paidMinor === 0)) {
        await voidSale(ctx, d.id, `Booking ${b.number} cancelled: ${input.reason}`);
        done.push({ demand: d.number, action: d.paidMinor > 0 ? 'voided_refunded' : 'voided' });
      } else {
        const cn = await createReturn(ctx, d.id, { lines: d.lines.map((l) => ({ index: l.lineNo - 1, qtyMilli: l.qtyMilli - l.returnedQtyMilli })).filter((l) => l.qtyMilli > 0), refundMethod: input.refundMethod, reason: `Booking ${b.number} cancelled: ${input.reason}`, restock: false });
        done.push({ demand: d.number, action: 'credit_note', number: cn.number });
      }
    }
    const r = await db().reBooking.updateMany({ where: { id, status: 'active' }, data: { status: 'cancelled', live: false, cancelAt: new Date(), cancelReason: input.reason, cancelBy: req.auth!.userName, cancelRefundMethod: input.refundMethod } });
    if (r.count !== 1) throw new AppError('CONFLICT', 'The booking changed; reload');
    await db().reCommission.updateMany({ where: { bookingId: id }, data: { status: 'reversed' } });
    await db().reUnit.updateMany({ where: { id: b.unitId, bookingId: b.id }, data: { status: 'available', bookingId: null, bookingNumber: null, customerName: null } });
    if (b.leadId) {
      await db().reLead.update({
        where: { id: b.leadId },
        data: { stage: 'negotiation', bookingId: null, history: { create: { at: new Date(), by: req.auth!.userName, stage: 'negotiation', note: `Booking ${b.number} cancelled: ${input.reason}` } } },
      });
    }
    return done;
  });
  await audit(req, { action: 're.booking.cancelled', entity: 'booking', entityId: id, summary: `${b.number} cancelled (${b.unitLabel}): ${input.reason}` });
  res.json({ ok: true, demands: result });
});

// ---------------------------------------------------------------- settings

/** Real-estate settings: TDS on commission (194H) and late-payment interest on demands. */
realEstateRouter.get('/re/settings', requirePermission('real-estate.booking.view'), async (_req, res) => {
  const s = await loadPackSettings();
  res.json({ tds194h: s.tds194h, lateInterest: s.lateInterest });
});
realEstateRouter.patch('/re/settings', requirePermission('real-estate.project.manage'), async (req, res) => {
  const s = await savePackSettings(req, ['tds194h', 'lateInterest']);
  res.json({ tds194h: s.tds194h, lateInterest: s.lateInterest });
});

// ---------------------------------------------------------------- commissions

type BookingLike = { agreementValueMinor: number; schedule: { kind: string; demandInvoiceId: string | null }[] };
type CommissionLike = { amountMinor: number; approvedMinor: number; paidMinor: number; status: string };

/**
 * Money received towards the consideration (GST and interest excluded): each milestone demand's
 * collections scaled by its pre-tax share. Commission is earned in the same proportion.
 */
function collectedTowardsValue(b: BookingLike, inv: Map<string, DemandInvoice>) {
  let got = 0;
  for (const s of b.schedule) {
    if (s.kind === 'interest' || !s.demandInvoiceId) continue;
    const i = inv.get(s.demandInvoiceId);
    if (!i || i.status === 'void' || !i.totalMinor) continue;
    got += Math.round((i.paidMinor * i.taxableMinor) / i.totalMinor);
  }
  return Math.min(got, b.agreementValueMinor);
}

function commissionState(b: BookingLike, c: CommissionLike, collected: number) {
  const amount = c.amountMinor;
  const accrued = b.agreementValueMinor > 0 ? Math.min(amount, Math.round((amount * collected) / b.agreementValueMinor)) : 0;
  const approved = c.approvedMinor;
  const paid = c.paidMinor;
  const stage = c.status === 'reversed' ? 'reversed' : paid >= amount && amount > 0 ? 'paid' : approved > paid ? 'payable' : accrued > paid ? 'accrued' : paid > 0 ? 'part_paid' : 'pending';
  return { accruedMinor: accrued, approvedMinor: approved, paidMinor: paid, payableMinor: Math.max(0, approved - paid), unapprovedMinor: Math.max(0, accrued - approved), stage };
}

realEstateRouter.get('/re/commissions', requirePermission('real-estate.commission.view'), async (req, res) => {
  const items = await db().reBooking.findMany({ where: { ...branchScope(req), commissions: { some: {} } }, include: BOOKING_INCLUDE, orderBy: { bookedAt: 'desc' }, take: 1000 });
  const inv = await demandState(items);
  const rows = items.flatMap((b) => {
    const collected = collectedTowardsValue(b, inv);
    const head = bookingHead(b);
    return b.commissions.map((c) => ({
      bookingId: b.id, number: b.number, bookedAt: b.bookedAt, unitLabel: b.unitLabel, projectName: b.projectName, customerName: head.customer.name, agreementValueMinor: b.agreementValueMinor, bookingStatus: b.status,
      collectedMinor: collected, ...commissionOut(c), ...commissionState(b, c, collected),
    }));
  });
  const byParty = new Map<string, { name: string; party: string; bookings: number; amountMinor: number; accruedMinor: number; paidMinor: number; payableMinor: number }>();
  for (const r of rows.filter((x) => x.status !== 'reversed')) {
    const k = `${r.party}:${r.partyId}`;
    const x = byParty.get(k) ?? { name: r.name, party: r.party, bookings: 0, amountMinor: 0, accruedMinor: 0, paidMinor: 0, payableMinor: 0 };
    x.bookings += 1;
    x.amountMinor += r.amountMinor;
    x.accruedMinor += r.accruedMinor;
    x.paidMinor += r.paidMinor;
    x.payableMinor += r.payableMinor;
    byParty.set(k, x);
  }
  res.json({ items: rows, byParty: [...byParty.values()].sort((a, b) => b.amountMinor - a.amountMinor) });
});

async function loadCommission(req: Request) {
  const b = await findBooking({ id: idParam(req, 'id', 'Booking'), ...branchScope(req) });
  if (!b) throw notFound('Booking');
  const cid = idParam(req, 'cid', 'Commission');
  const c = b.commissions.find((x) => x.id === cid);
  if (!c) throw notFound('Commission');
  if (c.status === 'reversed' || b.status === 'cancelled') throw new AppError('INVALID_STATE', `Booking ${b.number} is cancelled; its commission is reversed`);
  const state = commissionState(b, c, collectedTowardsValue(b, await demandState([b])));
  return { b, c, state };
}

/** Approves the commission earned so far (accrued on collections) for payment: accrued → payable. */
realEstateRouter.post('/re/bookings/:id/commissions/:cid/approve', requirePermission('real-estate.commission.approve'), async (req, res) => {
  const { b, c, state } = await loadCommission(req);
  if (state.accruedMinor <= state.approvedMinor) throw new AppError('INVALID_STATE', state.accruedMinor === 0 ? 'Nothing has been earned yet: commission accrues as the buyer pays' : 'Everything earned so far is already approved');
  const r = await db().reCommission.updateMany({ where: { id: c.id, approvedMinor: c.approvedMinor, status: { not: 'reversed' } }, data: { approvedMinor: state.accruedMinor } });
  if (r.count !== 1) throw new AppError('CONFLICT', 'The commission changed; reload');
  await audit(req, { action: 're.commission.approved', entity: 'booking', entityId: b.id, summary: `${b.number}: commission of ${c.name} approved up to ${rupees(state.accruedMinor)} (${rupees(state.accruedMinor - state.approvedMinor)} now payable)` });
  res.json({ ...state, approvedMinor: state.accruedMinor, payableMinor: state.accruedMinor - state.paidMinor, stage: 'payable' });
});

/**
 * Pays the approved, unpaid commission: commission expense against the bank (or cash), less TDS u/s
 * 194H for a channel partner once the year's commission to them crosses the limit. TDS is worked out
 * on the year's total so earlier payments below the limit are caught up. Salesperson commission is
 * paid without 194H (it is part of their pay).
 */
realEstateRouter.post('/re/bookings/:id/commissions/:cid/pay', requirePermission('real-estate.commission.create'), async (req, res) => {
  const input = parse(z.object({ method: z.enum(['cash', 'bank', 'upi']), reference: optStr(80) }), req.body);
  const key = req.get('idempotency-key')?.slice(0, 80);
  const { b, c, state } = await loadCommission(req);
  const done = key ? c.payouts.find((x) => x.idempotencyKey === key) : undefined;
  if (done) { res.status(200).json(payoutOut(done)); return; }
  const gross = state.payableMinor;
  if (gross <= 0) throw new AppError('INVALID_STATE', 'Nothing is payable: approve the commission earned first');
  const out = await inTransaction(async () => {
    const ctx = await ctxFrom(req);
    let tds = 0;
    if (c.party === 'channel_partner') {
      const cfg = (await loadPackSettings()).tds194h;
      if (cfg.enabled && cfg.rate > 0) {
        const from = fyStart(new Date(), ctx.settings.fyStartMonth);
        const year = await db().reCommissionPayout.aggregate({ where: { commission: { partyId: c.partyId }, at: { gte: from } }, _sum: { grossMinor: true, tdsMinor: true } });
        const paidYear = Number(year._sum.grossMinor ?? 0);
        const tdsYear = Number(year._sum.tdsMinor ?? 0);
        if (paidYear + gross > cfg.annualThresholdMinor) tds = Math.max(0, Math.round(((paidYear + gross) * cfg.rate) / 10_000) - tdsYear);
      }
    }
    const net = gross - tds;
    await ensurePackAccounts(ctx);
    const je = await postJournal(ctx, {
      memo: `Commission — ${c.name} on ${b.number} (${b.unitLabel})${tds ? ` · TDS 194H ${rupees(tds)}` : ''}`, source: { kind: 're_commission', id: b.id, number: b.number },
      postingKey: `re-commission:${c.id}:${c.payouts.length + 1}`, branchId: b.branchId,
      lines: [{ account: PACK_ACCOUNTS.salesCommission.code, debit: gross }, { account: PACK_ACCOUNTS.tds194h.code, credit: tds }, { account: METHOD_ACCOUNT[input.method]!, credit: net }],
    });
    const r = await db().reCommission.updateMany({ where: { id: c.id, paidMinor: c.paidMinor, approvedMinor: state.approvedMinor }, data: { paidMinor: { increment: gross }, tdsMinor: { increment: tds } } });
    if (r.count !== 1) throw new AppError('CONFLICT', 'The commission changed; reload');
    return db().reCommissionPayout.create({ data: { commissionId: c.id, at: new Date(), grossMinor: gross, tdsMinor: tds, netMinor: net, method: input.method, reference: input.reference, journalId: je?.id ?? null, by: req.auth!.userName, idempotencyKey: key } });
  });
  await audit(req, { action: 're.commission.paid', entity: 'booking', entityId: b.id, summary: `${b.number}: commission ${rupees(gross)} to ${c.name} by ${input.method}${out.tdsMinor ? `, TDS ${rupees(out.tdsMinor)}` : ''}` });
  res.status(201).json(payoutOut(out));
});

// ---------------------------------------------------------------- late-payment interest

const DAY_MS = 86_400_000;
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/**
 * Interest on overdue milestone demands at the organisation's annual rate, day by day on the unpaid
 * balance, from the due date (plus grace days) — or from where interest was last charged — up to `asOf`.
 */
async function lateInterest(b: { schedule: { id: string; kind: string; label: string; demandInvoiceId: string | null; demandNumber: string | null; dueDate: Date | null; interestChargedUpTo: Date | null }[] }, asOf: Date) {
  const cfg = (await loadPackSettings()).lateInterest;
  const rows = b.schedule.filter((s) => s.kind !== 'interest' && s.demandInvoiceId && s.dueDate);
  const ids = rows.map((r) => r.demandInvoiceId!);
  const [invoices, allocations] = await Promise.all([
    db().salesInvoice.findMany({ where: { id: { in: ids } }, select: { id: true, number: true, totalMinor: true, status: true, payments: { select: { amountMinor: true } } } }),
    db().customerReceiptAllocation.findMany({ where: { invoiceId: { in: ids } }, select: { invoiceId: true, amountMinor: true, receipt: { select: { date: true } } } }),
  ]);
  const end = startOfDay(asOf);
  const lines = [];
  for (const r of rows) {
    const inv = invoices.find((i) => i.id === r.demandInvoiceId);
    if (!inv || inv.status === 'void') continue;
    const due = new Date(startOfDay(r.dueDate!).getTime() + cfg.graceDays * DAY_MS);
    const from = r.interestChargedUpTo && r.interestChargedUpTo > due ? startOfDay(r.interestChargedUpTo) : due;
    if (from >= end) continue;
    // Unpaid balance through time: the demand less what was paid with it, less each receipt from its day on.
    const paidAtRaise = inv.payments.reduce((a, p) => a + p.amountMinor, 0);
    const events = allocations.filter((a) => a.invoiceId === inv.id).map((a) => ({ at: startOfDay(a.receipt.date), amount: a.amountMinor })).sort((x, y) => +x.at - +y.at);
    let balance = inv.totalMinor - paidAtRaise - events.filter((e) => e.at <= from).reduce((a, e) => a + e.amount, 0);
    let cursor = from;
    let interest = 0;
    let days = 0;
    for (const e of [...events.filter((x) => x.at > from && x.at < end), { at: end, amount: 0 }]) {
      const d = Math.round((+e.at - +cursor) / DAY_MS);
      if (d > 0 && balance > 0) { interest += (balance * d * cfg.annualRate) / 10_000 / 365; days += d; }
      balance -= e.amount;
      cursor = e.at;
    }
    const amount = Math.round(interest);
    if (amount > 0) lines.push({ scheduleId: r.id, label: r.label, demandNumber: r.demandNumber ?? inv.number, from, to: end, days, interestMinor: amount });
  }
  return { annualRate: cfg.annualRate, graceDays: cfg.graceDays, asOf: end, lines, totalMinor: lines.reduce((a, l) => a + l.interestMinor, 0) };
}

realEstateRouter.get('/re/bookings/:id/interest', requirePermission('real-estate.booking.view'), async (req, res) => {
  const b = await findBooking({ id: idParam(req, 'id', 'Booking'), ...branchScope(req) });
  if (!b) throw notFound('Booking');
  const asOf = typeof req.query.asOf === 'string' && DAY.test(req.query.asOf) ? new Date(`${req.query.asOf}T12:00:00`) : new Date();
  res.json(await lateInterest(b, asOf));
});

/** Raises late-payment interest as its own demand note (GST as on the unit), never folded into a milestone. */
realEstateRouter.post('/re/bookings/:id/interest', requirePermission('real-estate.booking.edit'), async (req, res) => {
  const input = parse(z.object({ asOf: z.string().regex(DAY, 'Use YYYY-MM-DD').optional(), dueDays: z.number().int().min(0).max(90).default(15), note: optStr(200) }), req.body);
  const key = req.get('idempotency-key')?.slice(0, 80);
  if (key) {
    const done = await db().salesInvoice.findFirst({ where: { idempotencyKey: key }, include: INVOICE_INCLUDE });
    if (done) { res.status(200).json(invoiceOut(done)); return; }
  }
  const b = await findBooking({ id: idParam(req, 'id', 'Booking'), ...branchScope(req) });
  if (!b) throw notFound('Booking');
  if (b.status === 'cancelled') throw new AppError('INVALID_STATE', 'This booking is cancelled');
  const asOf = input.asOf ? new Date(`${input.asOf}T12:00:00`) : new Date();
  if (+asOf > Date.now() + DAY_MS) throw new AppError('VALIDATION_FAILED', 'Interest cannot be worked out to a future day', { fields: { asOf: 'In the future' } });
  const calc = await lateInterest(b, asOf);
  if (calc.annualRate <= 0) throw new AppError('INVALID_STATE', 'Set the late-payment interest rate in real-estate settings first');
  if (calc.totalMinor <= 0) throw new AppError('INVALID_STATE', 'No interest is due: nothing is overdue beyond the grace period');
  const project = await db().reProject.findFirst({ where: { id: b.projectId } });
  const productId = await projectProduct(project!);
  const n = b.schedule.filter((s) => s.kind === 'interest').length + 1;
  const lineNo = Math.max(...b.schedule.map((s) => s.lineNo)) + 1;
  const label = `Late-payment interest to ${calc.asOf.toLocaleDateString('en-IN')} (${calc.annualRate / 100}% p.a.)`;
  const inv = await inTransaction(async () => {
    const ctx = await ctxFrom(req);
    const [live] = await rawQuery<{ status: string }>(Prisma.sql`SELECT status::text AS status FROM re_bookings WHERE "organizationId" = ${orgId()}::uuid AND id = ${b.id}::uuid FOR UPDATE`);
    if (!live || live.status === 'cancelled') throw new AppError('CONFLICT', 'The booking changed; reload');
    // interest_<n> is unique per booking: a concurrent raise of the same turn fails here.
    const row = await db().reScheduleRow.create({
      data: {
        bookingId: b.id, lineNo, kind: 'interest', key: `interest_${n}`, label, shareRate: 0, amountMinor: calc.totalMinor,
        interestFor: { create: calc.lines.map((l, seq) => ({ seq, demandNumber: l.demandNumber, from: l.from, to: l.to, days: l.days, interestMinor: l.interestMinor })) },
      },
    }).catch((e: unknown) => {
      if (isDuplicateKey(e)) throw new AppError('CONFLICT', 'Interest was raised on this booking just now; reload');
      throw e;
    });
    await db().reScheduleRow.updateMany({ where: { id: { in: calc.lines.map((l) => l.scheduleId) } }, data: { interestChargedUpTo: calc.asOf } });
    return raiseDemand(ctx, b, row, productId, { dueDays: input.dueDays, payments: [], key });
  });
  await audit(req, { action: 're.interest.raised', entity: 'booking', entityId: b.id, summary: `Interest demand ${inv.number} on ${b.number}: ${rupees(calc.totalMinor)} at ${calc.annualRate / 100}% p.a. on ${calc.lines.map((l) => `${l.demandNumber} (${l.days} d)`).join(', ')}` });
  res.status(201).json(inv);
});

// ---------------------------------------------------------------- reports

realEstateRouter.get('/re/reports/collections', requirePermission('real-estate.report.view'), async (req, res) => {
  const now = new Date();
  const from = typeof req.query.from === 'string' && DAY.test(req.query.from) ? new Date(`${req.query.from}T00:00:00`) : new Date(now.getFullYear(), now.getMonth(), 1);
  const to = typeof req.query.to === 'string' && DAY.test(req.query.to) ? new Date(`${req.query.to}T23:59:59.999`) : now;
  const bookings = await db().reBooking.findMany({
    where: { ...branchScope(req) },
    select: { id: true, number: true, projectId: true, projectName: true, unitLabel: true, customerName: true, customerPhone: true, status: true, agreementValueMinor: true, schedule: { select: { demandInvoiceId: true, label: true, dueDate: true }, where: { demandInvoiceId: { not: null } } } },
  });
  type B = (typeof bookings)[number];
  const demandOf = new Map<string, { booking: B; label: string; dueDate: Date | null }>();
  for (const b of bookings) for (const s of b.schedule) if (s.demandInvoiceId) demandOf.set(s.demandInvoiceId, { booking: b, label: s.label, dueDate: s.dueDate });
  const ids = [...demandOf.keys()];
  const [invoices, receipts, refunds] = await Promise.all([
    db().salesInvoice.findMany({ where: { id: { in: ids } }, select: { id: true, number: true, date: true, totalMinor: true, taxMinor: true, balanceMinor: true, paidMinor: true, status: true, payments: { select: { method: true, amountMinor: true, reference: true }, orderBy: { lineNo: 'asc' } } } }),
    db().customerReceipt.findMany({ where: { date: { gte: from, lte: to }, allocations: { some: { invoiceId: { in: ids } } } }, include: { allocations: true } }),
    db().salesInvoice.findMany({ where: { kind: 'credit_note', originalInvoiceId: { in: ids }, date: { gte: from, lte: to } }, select: { id: true, number: true, date: true, totalMinor: true, originalInvoiceId: true } }),
  ]);
  const rows: { date: Date; number: string; kind: string; method: string; reference?: string | null; amountMinor: number; bookingNumber: string; projectName?: string | null; unitLabel?: string | null; customerName?: string | null; milestone: string }[] = [];
  for (const i of invoices) {
    if (i.status === 'void' || i.date < from || i.date > to) continue;
    const d = demandOf.get(i.id)!;
    for (const p of i.payments) rows.push({ date: i.date, number: i.number, kind: 'with_demand', method: p.method, reference: p.reference, amountMinor: p.amountMinor, bookingNumber: d.booking.number, projectName: d.booking.projectName, unitLabel: d.booking.unitLabel, customerName: d.booking.customerName, milestone: d.label });
  }
  for (const r of receipts) for (const a of r.allocations) {
    const d = demandOf.get(a.invoiceId);
    if (d) rows.push({ date: r.date, number: r.number, kind: 'receipt', method: r.method ?? '', reference: r.reference, amountMinor: a.amountMinor, bookingNumber: d.booking.number, projectName: d.booking.projectName, unitLabel: d.booking.unitLabel, customerName: d.booking.customerName, milestone: d.label });
  }
  rows.sort((a, b) => +b.date - +a.date);
  const byProject = new Map<string, { name: string; collectedMinor: number; demandedMinor: number; outstandingMinor: number; overdueMinor: number }>();
  const ageing = { notDue: 0, d0_30: 0, d31_60: 0, d61_90: 0, d90p: 0 };
  const overdueList = [];
  for (const i of invoices) {
    if (i.status === 'void') continue;
    const d = demandOf.get(i.id)!;
    const p = byProject.get(d.booking.projectId) ?? { name: d.booking.projectName ?? '', collectedMinor: 0, demandedMinor: 0, outstandingMinor: 0, overdueMinor: 0 };
    p.demandedMinor += i.totalMinor;
    p.outstandingMinor += i.balanceMinor;
    if (i.balanceMinor > 0) {
      const days = d.dueDate ? Math.floor((+now - +d.dueDate) / 86_400_000) : -1;
      const k = days < 0 ? 'notDue' : days <= 30 ? 'd0_30' : days <= 60 ? 'd31_60' : days <= 90 ? 'd61_90' : 'd90p';
      ageing[k] += i.balanceMinor;
      if (days >= 0) {
        p.overdueMinor += i.balanceMinor;
        overdueList.push({ invoiceId: i.id, number: i.number, bookingId: d.booking.id, bookingNumber: d.booking.number, projectName: d.booking.projectName, unitLabel: d.booking.unitLabel, customerName: d.booking.customerName, customerPhone: d.booking.customerPhone, milestone: d.label, dueDate: d.dueDate, daysOverdue: days, balanceMinor: i.balanceMinor });
      }
    }
    byProject.set(d.booking.projectId, p);
  }
  for (const r of rows) {
    const b = bookings.find((x) => x.number === r.bookingNumber)!;
    const p = byProject.get(b.projectId);
    if (p) p.collectedMinor += r.amountMinor;
  }
  res.json({
    from, to, collectedMinor: rows.reduce((a, r) => a + r.amountMinor, 0), refundedMinor: refunds.reduce((a, r) => a + r.totalMinor, 0),
    items: rows, refunds, byProject: [...byProject.values()], ageing, overdue: overdueList.sort((a, b) => b.daysOverdue - a.daysOverdue),
  });
});
