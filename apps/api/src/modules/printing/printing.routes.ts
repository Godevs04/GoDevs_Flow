import { Router, type Request } from 'express';
import { z } from 'zod';
import { ordersInPlan } from '@godevsflow/shared/billing';
import { readTradeConfig, tradeConfigSchema } from '@godevsflow/shared/industry';
import { defaultSettings, paperSchema, templateSettingsSchema, type PaperPreset } from '@godevsflow/shared/printing';
import { db, inTransaction, type Prisma } from '../../db/client';
import { audit } from '../../lib/audit';
import { AppError, notFound } from '../../lib/errors';
import { billSeller } from '../../lib/gst';
import { idParam, isDuplicateKey, parse } from '../../lib/http';
import { branchScope, uid } from '../../lib/list';
import { uuid } from '../../lib/z';
import { requirePermission } from '../../middleware/auth';
import { DocType } from '../../generated/prisma/enums';
import { formatCustomValue } from '@godevsflow/shared/customization';
import { customFieldDefs } from '../customization/custom-fields';
import { receiptBytes } from './escpos';
import { addressOf } from './seller';
import { DEFAULT_PAD, NUMBER_SERIES, patternProblem } from '../sales/numbering';
import { INVOICE_INCLUDE, invoiceOut } from '../sales/views';

/** Custom field values available to invoice templates (invoice fields and the customer's fields). */
async function printableCustomFields(inv: { custom?: unknown; customerId?: string | null }) {
  const out: { ref: string; label: string; value: string; printOnInvoice: boolean }[] = [];
  const add = (entity: 'sales_invoice' | 'customer', defs: Awaited<ReturnType<typeof customFieldDefs>>, values: unknown) => {
    const v = (values ?? {}) as Record<string, unknown>;
    for (const d of defs) if (v[d.key] !== undefined && v[d.key] !== null && v[d.key] !== '') out.push({ ref: `${entity}.${d.key}`, label: d.label, value: formatCustomValue(d, v[d.key]), printOnInvoice: d.printOnInvoice });
  };
  add('sales_invoice', await customFieldDefs('sales_invoice'), inv.custom);
  if (inv.customerId) add('customer', await customFieldDefs('customer'), (await db().customer.findUnique({ where: { id: inv.customerId }, select: { custom: true } }))?.custom);
  return out;
}

export const printingRouter = Router();

/** Creates the starter templates (A4 invoice, 80 mm and 58 mm receipts, KOT) the first time they are needed. */
export async function ensureDefaultTemplates() {
  if (await db().documentTemplate.findFirst({ select: { id: true } })) return;
  const starters: { name: string; docType: DocType; preset: PaperPreset; isDefault: boolean }[] = [
    { name: 'A4 tax invoice', docType: 'sales_invoice', preset: 'A4', isDefault: false },
    { name: '80 mm receipt', docType: 'sales_invoice', preset: '80mm', isDefault: true },
    { name: '58 mm receipt', docType: 'sales_invoice', preset: '58mm', isDefault: false },
    { name: 'A5 tax invoice', docType: 'sales_invoice', preset: 'A5', isDefault: false },
    { name: 'A4 credit note', docType: 'credit_note', preset: 'A4', isDefault: true },
    { name: 'A4 purchase order', docType: 'purchase_order', preset: 'A4', isDefault: true },
    { name: 'Kitchen ticket', docType: 'kot', preset: '80mm', isDefault: true },
    { name: 'A4 job card', docType: 'job_card', preset: 'A4', isDefault: true },
    { name: 'A4 quotation', docType: 'quotation', preset: 'A4', isDefault: true },
    { name: 'A4 delivery challan', docType: 'delivery_challan', preset: 'A4', isDefault: true },
    { name: '80 mm payment receipt', docType: 'receipt', preset: '80mm', isDefault: true },
  ];
  for (const s of starters) {
    const paper = { preset: s.preset, orientation: 'portrait', marginMm: s.preset.endsWith('mm') ? 3 : 10 };
    const settings = defaultSettings(s.preset, s.docType);
    try {
      await inTransaction(async (tx) => {
        await tx.documentTemplate.create({
          data: { name: s.name, docType: s.docType, paper, settings: settings as Prisma.InputJsonValue, version: 1, isDefault: s.isDefault, versions: { create: { version: 1, docType: s.docType, paper, settings: settings as Prisma.InputJsonValue } } },
        });
      });
    } catch (e) {
      if (!isDuplicateKey(e)) throw e;
    }
  }
  if (!(await db().printerProfile.findFirst({ select: { id: true } }))) {
    await db().printerProfile.createMany({
      data: [
        { name: 'Counter thermal (80 mm)', kind: 'thermal_80', widthMm: 80, charsPerLine: 48, isDefault: true },
        { name: 'Small thermal (58 mm)', kind: 'thermal_58', widthMm: 58, charsPerLine: 32 },
        { name: 'Office laser (A4)', kind: 'laser_a4', widthMm: 210 },
        { name: 'Half-page (A5)', kind: 'laser_a5', widthMm: 148 },
      ],
      skipDuplicates: true,
    });
  }
}

// ---- business settings (billing behaviour)

const settingsSchema = z.object({
  negativeStock: z.enum(['block', 'allow']).optional(),
  roundToRupee: z.boolean().optional(),
  cashierDiscountLimitRate: z.number().int().min(0).max(10_000).optional(),
  loyaltyPointsPer100: z.number().int().min(0).max(100).optional(),
  loyaltyPointValueMinor: z.number().int().min(0).max(10_000).optional(),
  fyStartMonth: z.number().int().min(1).max(12).optional(),
  ewayBillThresholdMinor: z.number().int().min(0).max(1_000_000_000).optional(),
  upiId: z.string().trim().regex(/^[\w.-]{2,256}@[a-zA-Z][a-zA-Z0-9.]{1,64}$/, 'Enter a UPI ID like shop@bank').optional().or(z.literal('')),
  invoiceTerms: z.string().max(1200).optional(),
  requirePurchaseOrder: z.boolean().optional(),
  /** Size system, returns, expiry warnings. Sent as a whole. */
  tradeConfig: tradeConfigSchema.optional(),
  /** Invoice / credit-note number rules; see modules/sales/numbering.ts. Existing numbers never change. */
  numberRules: z.array(z.object({
    series: z.enum(NUMBER_SERIES), branchId: uuid.nullable().optional(), pad: z.number().int().min(1).max(8).default(DEFAULT_PAD),
    pattern: z.string().trim().superRefine((v, c) => { const p = patternProblem(v); if (p) c.addIssue({ code: 'custom', message: p }); }),
  })).max(60).optional(),
});

printingRouter.get('/settings/business', requirePermission('core.organization.view'), async (_req, res) => {
  const s = (await db().businessSettings.findFirst()) ?? (await db().businessSettings.upsert({ where: { organizationId: _req.auth!.organizationId }, update: {}, create: {} }));
  res.json({ ...s, tradeConfig: readTradeConfig(s.tradeConfig) });
});

/** The trade rules every screen needs (size system, returns, expiry warning). Nothing private is in them, so any signed-in member may read them. */
printingRouter.get('/settings/trade', async (_req, res) => {
  const s = await db().businessSettings.findFirst({ select: { tradeConfig: true } });
  res.json(readTradeConfig(s?.tradeConfig));
});

printingRouter.patch('/settings/business', requirePermission('core.organization.configure'), async (req, res) => {
  const input = parse(settingsSchema, req.body);
  if (input.numberRules) {
    const seen = new Set<string>();
    for (const [i, r] of input.numberRules.entries()) {
      const k = `${r.series}:${r.branchId ?? ''}`;
      if (seen.has(k)) throw new AppError('VALIDATION_FAILED', 'Each series has one rule per branch', { fields: { [`numberRules.${i}.branchId`]: 'Duplicate rule' } });
      seen.add(k);
      if (r.branchId && !(await db().branch.findUnique({ where: { id: r.branchId }, select: { id: true } }))) throw new AppError('VALIDATION_FAILED', 'Choose a branch of this organisation', { fields: { [`numberRules.${i}.branchId`]: 'Unknown branch' } });
    }
  }
  const before = await db().businessSettings.findFirst();
  if (input.requirePurchaseOrder && !before?.requirePurchaseOrder && !ordersInPlan(req.auth!.heldBack)) throw new AppError('VALIDATION_FAILED', 'Your plan has no purchase orders, so goods could not be received at all.', { fields: { requirePurchaseOrder: 'Not in your plan' } });
  const data = { ...input, ...(input.numberRules ? { numberRules: input.numberRules as Prisma.InputJsonValue } : {}) };
  const s = await db().businessSettings.upsert({ where: { organizationId: req.auth!.organizationId }, update: data, create: data });
  const changes = Object.fromEntries(Object.entries(input).filter(([k, v]) => (typeof v === 'object' ? JSON.stringify(k === 'tradeConfig' ? readTradeConfig(before?.tradeConfig) : (before as Record<string, unknown> | null)?.[k]) !== JSON.stringify(v) : (before as Record<string, unknown> | null)?.[k] !== v)).map(([k, v]) => [k, { from: (before as Record<string, unknown> | null)?.[k] ?? null, to: v }]));
  if (Object.keys(changes).length) await audit(req, { action: 'settings.updated', entity: 'businessSettings', changes, summary: `Billing settings changed: ${Object.keys(changes).join(', ')}` });
  // The same form as when it is read: the website puts this answer in place of the one it had.
  res.json({ ...s, tradeConfig: readTradeConfig(s.tradeConfig) });
});

/** Invoice logo, stored as a small data URL on the organisation (raster only: SVG can carry script). */
printingRouter.put('/settings/logo', requirePermission('core.organization.configure'), async (req, res) => {
  const input = parse(z.object({ logoUrl: z.string().max(280_000, 'Logo must be under 200 KB').regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/, 'Upload a PNG, JPEG or WebP image').nullable() }), req.body);
  await db().organization.update({ where: { id: req.auth!.organizationId }, data: { logoUrl: input.logoUrl } });
  await audit(req, { action: 'organization.logo', entity: 'organization', summary: input.logoUrl ? 'Invoice logo updated' : 'Invoice logo removed' });
  res.json({ logoUrl: input.logoUrl });
});

// ---- templates

printingRouter.get('/print/templates', requirePermission('pos.template.view'), async (req, res) => {
  await ensureDefaultTemplates();
  const docType = typeof req.query.docType === 'string' && (Object.values(DocType) as string[]).includes(req.query.docType) ? (req.query.docType as DocType) : undefined;
  if (typeof req.query.docType === 'string' && !docType) {
    res.json({ items: [], profiles: await db().printerProfile.findMany({ orderBy: { name: 'asc' } }) });
    return;
  }
  res.json({
    items: await db().documentTemplate.findMany({ where: { status: 'active', ...(docType ? { docType } : {}) }, orderBy: [{ docType: 'asc' }, { name: 'asc' }] }),
    profiles: await db().printerProfile.findMany({ orderBy: { name: 'asc' } }),
  });
});

printingRouter.get('/print/templates/:id', requirePermission('pos.template.view'), async (req, res) => {
  const t = await db().documentTemplate.findUnique({ where: { id: idParam(req, 'id', 'Template') } });
  if (!t) throw notFound('Template');
  const versions = await db().documentTemplateVersion.findMany({ where: { templateId: t.id }, select: { id: true, version: true, createdAt: true, savedBy: true }, orderBy: { version: 'desc' }, take: 30 });
  res.json({ template: t, versions });
});

const templateSchema = z.object({ name: z.string().trim().min(2).max(60), docType: z.enum(DocType), paper: paperSchema, settings: templateSettingsSchema, isDefault: z.boolean().optional(), branchIds: z.array(uuid).max(100).optional() });

printingRouter.post('/print/templates', requirePermission('pos.template.configure'), async (req, res) => {
  const input = parse(templateSchema, req.body);
  try {
    const t = await inTransaction(async (tx) => {
      const paper = input.paper as Prisma.InputJsonValue;
      const settings = input.settings as Prisma.InputJsonValue;
      const created = await tx.documentTemplate.create({
        data: { ...input, paper, settings, version: 1, updatedBy: req.auth!.userId, versions: { create: { version: 1, docType: input.docType, paper, settings, savedBy: req.auth!.userId } } },
      });
      if (input.isDefault) await tx.documentTemplate.updateMany({ where: { docType: input.docType, id: { not: created.id } }, data: { isDefault: false } });
      await audit(req, { action: 'template.created', entity: 'documentTemplate', entityId: created.id, summary: `Template ${input.name} created` });
      return created;
    });
    res.status(201).json(t);
  } catch (e) {
    if (isDuplicateKey(e)) throw new AppError('VALIDATION_FAILED', 'A template with this name exists for this document', { fields: { name: 'Already exists' } });
    throw e;
  }
});

/** Saving creates a new version; invoices already issued keep pointing at the version they used. */
printingRouter.put('/print/templates/:id', requirePermission('pos.template.configure'), async (req, res) => {
  const id = idParam(req, 'id', 'Template');
  const input = parse(templateSchema.omit({ docType: true }), req.body);
  const cur = await db().documentTemplate.findUnique({ where: { id } });
  if (!cur) throw notFound('Template');
  const version = cur.version + 1;
  const paper = input.paper as Prisma.InputJsonValue;
  const settings = input.settings as Prisma.InputJsonValue;
  const t = await inTransaction(async (tx) => {
    // Optimistic lock on the version: a concurrent save makes this update match nothing.
    const r = await tx.documentTemplate.updateMany({ where: { id, version: cur.version }, data: { ...input, paper, settings, version, updatedBy: req.auth!.userId } });
    if (r.count !== 1) throw new AppError('CONFLICT', 'Someone else saved this template. Reload to see their changes.');
    await tx.documentTemplateVersion.create({ data: { templateId: id, version, docType: cur.docType, paper, settings, savedBy: req.auth!.userId } });
    if (input.isDefault) await tx.documentTemplate.updateMany({ where: { docType: cur.docType, id: { not: id } }, data: { isDefault: false } });
    const saved = (await tx.documentTemplate.findUnique({ where: { id } }))!;
    await audit(req, { action: 'template.updated', entity: 'documentTemplate', entityId: id, summary: `Template ${saved.name} saved as version ${version}` });
    return saved;
  });
  res.json(t);
});

printingRouter.delete('/print/templates/:id', requirePermission('pos.template.configure'), async (req, res) => {
  const id = idParam(req, 'id', 'Template');
  const t = await db().documentTemplate.findUnique({ where: { id } });
  if (!t) throw notFound('Template');
  if (t.isDefault) throw new AppError('INVALID_STATE', 'Make another template the default first');
  await db().documentTemplate.update({ where: { id }, data: { status: 'archived', name: `${t.name} (archived ${Date.now()})` } });
  res.status(204).end();
});

printingRouter.post('/print/profiles', requirePermission('pos.template.configure'), async (req, res) => {
  const input = parse(z.object({ name: z.string().trim().min(2).max(60), kind: z.enum(['thermal_58', 'thermal_80', 'laser_a4', 'laser_a5', 'custom']), widthMm: z.number().min(40).max(420).optional(), connection: z.enum(['browser', 'escpos_connector']).default('browser'), connectorUrl: z.string().url().regex(/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//, 'The connector must run on this computer').optional(), branchId: uuid.optional(), isDefault: z.boolean().optional() }), req.body);
  const p = await db().printerProfile.create({ data: { ...input, charsPerLine: input.kind === 'thermal_58' ? 32 : input.kind === 'thermal_80' ? 48 : undefined } }).catch((e: unknown) => {
    if (isDuplicateKey(e)) throw new AppError('VALIDATION_FAILED', 'A printer profile with this name exists', { fields: { name: 'Already exists' } });
    throw e;
  });
  await audit(req, { action: 'printer.created', entity: 'printerProfile', entityId: p.id, summary: `Printer profile ${input.name} added` });
  res.status(201).json(p);
});

printingRouter.delete('/print/profiles/:id', requirePermission('pos.template.configure'), async (req, res) => {
  await db().printerProfile.deleteMany({ where: { id: idParam(req, 'id', 'Printer profile') } });
  res.status(204).end();
});

async function sellerContext(orgId: string, branchId: string) {
  const [org, branch, settings] = await Promise.all([
    db().organization.findUnique({ where: { id: orgId } }),
    db().branch.findUnique({ where: { id: branchId } }),
    db().businessSettings.findFirst(),
  ]);
  return { org, branch, settings };
}

async function loadInvoice(req: Request) {
  const inv = await db().salesInvoice.findFirst({ where: { id: idParam(req, 'id', 'Invoice'), ...branchScope(req) }, include: INVOICE_INCLUDE });
  if (!inv) throw notFound('Invoice');
  // A credit note names the bill it corrects with its date (rule 53(1A) of the CGST Rules).
  const original = inv.originalInvoiceId ? await db().salesInvoice.findUnique({ where: { id: inv.originalInvoiceId }, select: { date: true } }) : null;
  return { ...invoiceOut(inv), originalDate: original?.date };
}

/** Everything needed to render an invoice exactly as issued: data, the template version it was issued with, and the seller. */
printingRouter.get('/print/sales/:id', requirePermission('pos.sale.view'), async (req, res) => {
  const inv = await loadInvoice(req);
  await ensureDefaultTemplates();
  let tv = null;
  const override = typeof req.query.templateId === 'string' ? uid(req.query.templateId) : undefined;
  if (override) {
    const t = await db().documentTemplate.findUnique({ where: { id: override } });
    if (t) tv = { templateId: t.id, name: t.name, version: t.version, paper: t.paper, settings: t.settings };
  } else if (inv.template?.id) {
    const v = await db().documentTemplateVersion.findFirst({ where: { templateId: inv.template.id, version: inv.template.version } });
    const t = await db().documentTemplate.findUnique({ where: { id: inv.template.id }, select: { name: true } });
    if (v) tv = { templateId: v.templateId, name: t?.name, version: v.version, paper: v.paper, settings: v.settings };
  }
  if (!tv) {
    const t =
      (await db().documentTemplate.findFirst({ where: { docType: inv.kind === 'credit_note' ? 'credit_note' : 'sales_invoice', isDefault: true, status: 'active' } })) ??
      (await db().documentTemplate.findFirst({ where: { docType: 'sales_invoice', status: 'active' }, orderBy: { createdAt: 'asc' } }));
    if (t) tv = { templateId: t.id, name: t.name, version: t.version, paper: t.paper, settings: t.settings };
  }
  const { org, branch, settings } = await sellerContext(req.auth!.organizationId, inv.branchId);
  const customFields = await printableCustomFields(inv);
  // Non-returnable items are named in the terms automatically, so the customer is told on the bill.
  const noReturn = [...new Set(inv.lines.filter((l) => l.nonReturnable).map((l) => l.name))];
  const terms = [settings?.invoiceTerms, noReturn.length ? `Non-returnable: ${noReturn.join(', ')}.` : ''].filter(Boolean).join('\n') || undefined;
  res.json({
    invoice: inv, template: tv, customFields,
    seller: { name: org?.legalName || org?.name, tradeName: org?.name, ...billSeller(inv, branch, org), phone: branch?.phone ?? org?.phone, email: org?.email, address: addressOf(branch, org), branchName: branch?.name, logoUrl: org?.logoUrl },
    upiId: settings?.upiId, terms,
  });
});

/** Raw ESC/POS bytes (base64) for the local print connector. */
printingRouter.get('/print/sales/:id/escpos', requirePermission('pos.sale.print'), async (req, res) => {
  const inv = await loadInvoice(req);
  const cols = req.query.width === '58' ? 32 : 48;
  const { org, branch, settings } = await sellerContext(req.auth!.organizationId, inv.branchId);
  const a = addressOf(branch, org) as { line1?: string; city?: string } | null | undefined;
  const bytes = receiptBytes({
    org: { name: org?.name ?? '', ...billSeller(inv, branch, org), phone: branch?.phone ?? org?.phone ?? undefined, address: [a?.line1, a?.city].filter(Boolean).join(', ') },
    invoice: { number: inv.number, date: inv.date, kind: inv.kind, customer: inv.customer ?? undefined, originalNumber: inv.originalNumber ?? undefined, originalDate: inv.originalDate, lines: inv.lines.map((l) => ({ name: l.name, qtyMilli: l.qtyMilli, unitPriceMinor: l.unitPriceMinor, totalMinor: l.totalMinor, note: l.note ?? undefined, hsn: l.hsn ?? undefined })), subtotalMinor: inv.subtotalMinor, discountMinor: inv.discountMinor, cgstMinor: inv.cgstMinor, sgstMinor: inv.sgstMinor, igstMinor: inv.igstMinor, cessMinor: inv.cessMinor, roundOffMinor: inv.roundOffMinor, totalMinor: inv.totalMinor, payments: inv.payments.map((p) => ({ method: p.method, amountMinor: p.amountMinor })), changeMinor: inv.changeMinor ?? 0 },
    upi: settings?.upiId ?? undefined,
  }, cols, { openDrawer: req.query.drawer === 'true' });
  res.json({ encoding: 'base64', bytes: bytes.toString('base64'), length: bytes.length });
});
