/**
 * Organisation settings shared by the projects, construction, agriculture, real-estate and education
 * packs: TDS on contractor bills (194C) and commission (194H), late-payment interest on real-estate
 * demands, and the attendance re-marking window. Statutory figures are settings, never hard-coded law.
 */
import type { Request } from 'express';
import type { ClientSession } from 'mongoose';
import { z } from 'zod';
import { audit } from '../../lib/audit';
import { AppError } from '../../lib/errors';
import { parsePatch } from '../../lib/http';
import { minor, rate } from '../../lib/z';
import { PackSettings } from '../../models/projects';

/**
 * Starting values for a new organisation.
 * CHECK BEFORE RELYING ON THEM: these mirror the Income-tax Act as understood when this release was
 * written (194C: 1% individual/HUF, 2% others, ₹30,000 a single credit or ₹1,00,000 in a year;
 * 194H: 2% above ₹20,000 in a year). Rates and limits change with each Finance Act — the organisation
 * must confirm them with its tax adviser and change them in settings. Late-payment interest is a term
 * of the buyer's agreement, not law; 0 means no interest is charged.
 */
export const PACK_SETTING_DEFAULTS = {
  tds194c: { enabled: true, individualRate: 100, otherRate: 200, singleThresholdMinor: 3_000_000, annualThresholdMinor: 10_000_000 },
  tds194h: { enabled: true, rate: 200, annualThresholdMinor: 2_000_000 },
  lateInterest: { annualRate: 0, graceDays: 0 },
  attendanceEditDays: 3,
};
export type PackSettingValues = typeof PACK_SETTING_DEFAULTS;

export async function loadPackSettings(session?: ClientSession): Promise<PackSettingValues> {
  const s = await PackSettings.findOne({}, null, { session }).lean();
  const d = PACK_SETTING_DEFAULTS;
  return {
    tds194c: {
      enabled: s?.tds194c?.enabled ?? d.tds194c.enabled, individualRate: s?.tds194c?.individualRate ?? d.tds194c.individualRate, otherRate: s?.tds194c?.otherRate ?? d.tds194c.otherRate,
      singleThresholdMinor: s?.tds194c?.singleThresholdMinor ?? d.tds194c.singleThresholdMinor, annualThresholdMinor: s?.tds194c?.annualThresholdMinor ?? d.tds194c.annualThresholdMinor,
    },
    tds194h: { enabled: s?.tds194h?.enabled ?? d.tds194h.enabled, rate: s?.tds194h?.rate ?? d.tds194h.rate, annualThresholdMinor: s?.tds194h?.annualThresholdMinor ?? d.tds194h.annualThresholdMinor },
    lateInterest: { annualRate: s?.lateInterest?.annualRate ?? d.lateInterest.annualRate, graceDays: s?.lateInterest?.graceDays ?? d.lateInterest.graceDays },
    attendanceEditDays: s?.attendanceEditDays ?? d.attendanceEditDays,
  };
}

const pct = rate.max(3000, 'Above 30% — check the rate');
export const packSettingsSchema = z.object({
  tds194c: z.object({ enabled: z.boolean(), individualRate: pct, otherRate: pct, singleThresholdMinor: minor, annualThresholdMinor: minor }).partial(),
  tds194h: z.object({ enabled: z.boolean(), rate: pct, annualThresholdMinor: minor }).partial(),
  lateInterest: z.object({ annualRate: rate.max(3600, 'Above 36% a year — check the rate'), graceDays: z.number().int().min(0).max(365) }).partial(),
  attendanceEditDays: z.number().int().min(0, 'Zero locks every past day').max(60),
});

/** Saves the sections a pack owns (`keys`); other packs' sections are left alone. */
export async function savePackSettings(req: Request, keys: (keyof PackSettingValues)[]) {
  const input = parsePatch(packSettingsSchema.partial(), req.body) as Partial<z.infer<typeof packSettingsSchema>>;
  const stray = Object.keys(input).filter((k) => !keys.includes(k as keyof PackSettingValues));
  if (stray.length) throw new AppError('VALIDATION_FAILED', `These settings are not changed here: ${stray.join(', ')}`, { fields: Object.fromEntries(stray.map((k) => [k, 'Not editable here'])) });
  const set: Record<string, unknown> = {};
  for (const [section, value] of Object.entries(input)) {
    if (value !== null && typeof value === 'object') for (const [k, v] of Object.entries(value)) set[`${section}.${k}`] = v;
    else set[section] = value;
  }
  if (!Object.keys(set).length) throw new AppError('VALIDATION_FAILED', 'Nothing to change');
  await PackSettings.updateOne({}, { $set: { ...set, updatedBy: { kind: 'user', id: req.auth!.userId, name: req.auth!.userName } } }, { upsert: true });
  await audit(req, { action: 'pack_settings.updated', entity: 'packSettings', summary: `Settings changed: ${Object.keys(set).join(', ')}` });
  return loadPackSettings();
}

/**
 * Tax deducted at source on one credit. Deducted when the credit is above the single-credit limit, or
 * when the year's credits to the payee (including this one) go above the yearly limit; on crossing the
 * yearly limit, earlier credits of the year that were not deducted are caught up in this deduction.
 */
export function tdsOn(input: { amountMinor: number; rate: number; singleThresholdMinor?: number; annualThresholdMinor: number; priorTotalMinor: number; priorUntaxedMinor: number }) {
  const { amountMinor, rate: r } = input;
  if (!(r > 0) || amountMinor <= 0) return { baseMinor: 0, tdsMinor: 0 };
  const single = input.singleThresholdMinor != null && input.singleThresholdMinor > 0 && amountMinor > input.singleThresholdMinor;
  const yearly = input.priorTotalMinor + amountMinor > input.annualThresholdMinor;
  if (!single && !yearly) return { baseMinor: 0, tdsMinor: 0 };
  const baseMinor = amountMinor + (yearly ? input.priorUntaxedMinor : 0);
  return { baseMinor, tdsMinor: Math.round((baseMinor * r) / 10_000) };
}

/** First day of the financial year containing `d`. */
export function fyStart(d: Date, fyStartMonth: number) {
  const m = fyStartMonth - 1;
  return new Date(d.getMonth() >= m ? d.getFullYear() : d.getFullYear() - 1, m, 1);
}
