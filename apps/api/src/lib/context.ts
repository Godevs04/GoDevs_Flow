import type { Request } from 'express';
import { db } from '../db/client';

export interface Settings {
  negativeStock: 'block' | 'allow';
  roundToRupee: boolean;
  cashierDiscountLimitRate: number;
  loyaltyPointsPer100: number;
  loyaltyPointValueMinor: number;
  fyStartMonth: number;
  ewayBillThresholdMinor: number;
  upiId?: string;
  invoiceTerms?: string;
}

/**
 * Everything a domain service needs: who is acting and the tenant's settings. The transaction is not
 * passed around: services call db(), which is the open transaction inside inTransaction.
 */
export interface Ctx {
  userId?: string;
  userName?: string;
  settings: Settings;
  can: (permission: string) => boolean;
}

export async function loadSettings(): Promise<Settings> {
  const s = await db().businessSettings.findFirst();
  return {
    negativeStock: s?.negativeStock ?? 'block',
    roundToRupee: s?.roundToRupee ?? true,
    cashierDiscountLimitRate: s?.cashierDiscountLimitRate ?? 1000,
    loyaltyPointsPer100: s?.loyaltyPointsPer100 ?? 1,
    loyaltyPointValueMinor: s?.loyaltyPointValueMinor ?? 100,
    fyStartMonth: s?.fyStartMonth ?? 4,
    ewayBillThresholdMinor: s?.ewayBillThresholdMinor ?? 5_000_000,
    upiId: s?.upiId ?? undefined,
    invoiceTerms: s?.invoiceTerms ?? undefined,
  };
}

export async function ctxFrom(req: Request): Promise<Ctx> {
  const { evaluate } = await import('@godevsflow/shared/permissions');
  return {
    userId: req.auth?.userId,
    userName: req.auth?.userName,
    settings: await loadSettings(),
    can: (p) => (req.auth ? evaluate(req.auth, p).allowed : false),
  };
}

/** Context for trusted internal jobs (seed, tests): every permission granted. */
export async function systemCtx(userId?: string, userName = 'System'): Promise<Ctx> {
  return { userId, userName, settings: await loadSettings(), can: () => true };
}
