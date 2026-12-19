import type { Request } from 'express';
import type { ClientSession, Types } from 'mongoose';
import { BusinessSettings } from '../models/business';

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

/** Everything a domain service needs: the transaction, who is acting, and tenant settings. */
export interface Ctx {
  session?: ClientSession;
  userId?: Types.ObjectId;
  userName?: string;
  settings: Settings;
  can: (permission: string) => boolean;
}

export async function loadSettings(session?: ClientSession): Promise<Settings> {
  const s = await BusinessSettings.findOne({}, null, { session }).lean();
  return {
    negativeStock: (s?.negativeStock as Settings['negativeStock']) ?? 'block',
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

export async function ctxFrom(req: Request, session?: ClientSession): Promise<Ctx> {
  const { evaluate } = await import('@godevsflow/shared/permissions');
  return {
    session,
    userId: req.auth?.userId,
    userName: req.auth?.userName,
    settings: await loadSettings(session),
    can: (p) => (req.auth ? evaluate(req.auth, p).allowed : false),
  };
}

/** Context for trusted internal jobs (seed, tests): every permission granted. */
export async function systemCtx(session?: ClientSession, userId?: Types.ObjectId, userName = 'System'): Promise<Ctx> {
  return { session, userId, userName, settings: await loadSettings(session), can: () => true };
}
