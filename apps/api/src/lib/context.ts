import { readTradeConfig, type TradeConfig } from '@godevsflow/shared/industry';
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
  /** Goods come in against a purchase order only. */
  requirePurchaseOrder: boolean;
  upiId?: string;
  invoiceTerms?: string;
  /** Settings of the trade; always complete. */
  trade: TradeConfig;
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
  seesBranch: (branchId: string) => boolean;
  /** Permission prefixes the plan leaves out, whoever is asking. */
  heldBack: readonly string[];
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
    requirePurchaseOrder: s?.requirePurchaseOrder ?? false,
    upiId: s?.upiId ?? undefined,
    invoiceTerms: s?.invoiceTerms ?? undefined,
    trade: readTradeConfig(s?.tradeConfig),
  };
}

export async function ctxFrom(req: Request): Promise<Ctx> {
  const { evaluate } = await import('@godevsflow/shared/permissions');
  return {
    userId: req.auth?.userId,
    userName: req.auth?.userName,
    settings: await loadSettings(),
    can: (p) => (req.auth ? evaluate(req.auth, p).allowed : false),
    seesBranch: (id) => !!req.auth && (req.auth.branchAccess.all || req.auth.branchAccess.branchIds.includes(id)),
    heldBack: req.auth?.heldBack ?? [],
  };
}

/** Context for trusted internal jobs (seed, tests): every permission granted. */
export async function systemCtx(userId?: string, userName = 'System'): Promise<Ctx> {
  return { userId, userName, settings: await loadSettings(), can: () => true, seesBranch: () => true, heldBack: [] };
}
