/**
 * Organisation settings shared by the projects, construction, agriculture, real-estate and education
 * packs: TDS on contractor bills (194C) and commission (194H), late-payment interest on real-estate
 * demands, and the attendance re-marking window. Statutory figures are settings, never hard-coded law.
 */
import type { Request } from 'express';
import { z } from 'zod';
import { db } from '../../db/client';
import { audit } from '../../lib/audit';
import { AppError } from '../../lib/errors';
import { parsePatch } from '../../lib/http';
import { minor, rate } from '../../lib/z';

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

/** The organisation's pack settings, with defaults for anything not set. Reads in the open transaction, if any. */
export async function loadPackSettings(): Promise<PackSettingValues> {
  const s = await db().packSettings.findFirst();
  const d = PACK_SETTING_DEFAULTS;
  return {
    tds194c: {
      enabled: s?.tds194cEnabled ?? d.tds194c.enabled, individualRate: s?.tds194cIndividualRate ?? d.tds194c.individualRate, otherRate: s?.tds194cOtherRate ?? d.tds194c.otherRate,
      singleThresholdMinor: s?.tds194cSingleThresholdMinor ?? d.tds194c.singleThresholdMinor, annualThresholdMinor: s?.tds194cAnnualThresholdMinor ?? d.tds194c.annualThresholdMinor,
    },
    tds194h: { enabled: s?.tds194hEnabled ?? d.tds194h.enabled, rate: s?.tds194hRate ?? d.tds194h.rate, annualThresholdMinor: s?.tds194hAnnualThresholdMinor ?? d.tds194h.annualThresholdMinor },
    lateInterest: { annualRate: s?.lateInterestAnnualRate ?? d.lateInterest.annualRate, graceDays: s?.lateInterestGraceDays ?? d.lateInterest.graceDays },
    attendanceEditDays: s?.attendanceEditDays ?? d.attendanceEditDays,
  };
}

/** Section.key of the settings → its column. */
const COLUMN: Record<string, string> = {
  'tds194c.enabled': 'tds194cEnabled', 'tds194c.individualRate': 'tds194cIndividualRate', 'tds194c.otherRate': 'tds194cOtherRate',
  'tds194c.singleThresholdMinor': 'tds194cSingleThresholdMinor', 'tds194c.annualThresholdMinor': 'tds194cAnnualThresholdMinor',
  'tds194h.enabled': 'tds194hEnabled', 'tds194h.rate': 'tds194hRate', 'tds194h.annualThresholdMinor': 'tds194hAnnualThresholdMinor',
  'lateInterest.annualRate': 'lateInterestAnnualRate', 'lateInterest.graceDays': 'lateInterestGraceDays', attendanceEditDays: 'attendanceEditDays',
};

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
  const data = { ...Object.fromEntries(Object.entries(set).map(([k, v]) => [COLUMN[k]!, v])), updatedById: req.auth!.userId, updatedByName: req.auth!.userName };
  await db().packSettings.upsert({ where: { organizationId: req.auth!.organizationId }, update: data, create: data });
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
