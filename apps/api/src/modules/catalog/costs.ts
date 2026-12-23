/** Who may see what goods cost the business. Everyone else gets the same answers without those figures. */
import type { NextFunction, Request, Response } from 'express';
import { evaluate, type PermissionSubject } from '@godevsflow/shared/permissions';

/** Besides the price permission itself: work that enters costs or is about them. */
const SEES_COST = [
  'catalog.price.view', 'catalog.price.edit', 'catalog.product.create', 'inventory.valuation.view', 'inventory.adjustment.create',
  'purchasing.order.view', 'purchasing.order.create', 'purchasing.receipt.view', 'purchasing.receipt.create',
  'restaurant.recipe.view', 'manufacturing.bom.view',
];
const COSTS = new Set(['purchasePriceMinor', 'avgCostMinor', 'avgCostMilli', 'costMinor', 'unitCostMinor', 'valueMinor']);

export const canSeeCost = (auth: PermissionSubject) => SEES_COST.some((p) => evaluate(auth, p).allowed);

/** Works on the finished answer, so a cost added to any of these routes later is withheld as well. */
export function hideCosts(req: Request, res: Response, next: NextFunction) {
  if (canSeeCost(req.auth!)) return next();
  const send = res.json.bind(res);
  res.json = (body: unknown) => send(body === undefined ? body : JSON.parse(JSON.stringify(body, (k, v: unknown) => (COSTS.has(k) ? undefined : v))));
  next();
}
