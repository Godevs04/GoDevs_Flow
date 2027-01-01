/**
 * The "issued by" block every printed document carries (job card, estimate, lorry receipt, guest
 * registration card): the organisation with the branch's own GSTIN, phone and address when set.
 * Same shape the invoice print returns, so the web documents share one header component.
 */
import type { Request } from 'express';
import { db } from '../../db/client';
import { registration, sellerGstin, underComposition } from '../../lib/gst';

type Place = { line1?: string; city?: string } | null | undefined;
/**
 * The address on paper. The first branch is made at signup with only a city and state; the street is typed later under
 * Settings. Such a branch must not hide the full address, unless it is in another city.
 */
export function addressOf<B, O>(branch: { address?: B } | null | undefined, org: { address?: O } | null | undefined) {
  const b = branch?.address as Place, o = org?.address as Place;
  const same = !b?.city || !o?.city || b.city.trim().toLowerCase() === o.city.trim().toLowerCase();
  return !b?.line1 && o?.line1 && same ? org!.address : (branch?.address ?? org?.address);
}

export async function sellerOf(req: Request, branchId: string | null | undefined) {
  const [org, branch, settings] = await Promise.all([
    db().organization.findUnique({ where: { id: req.auth!.organizationId } }),
    branchId ? db().branch.findUnique({ where: { id: branchId } }) : null,
    db().businessSettings.findFirst({ select: { invoiceTerms: true, upiId: true } }),
  ]);
  return {
    seller: {
      name: org?.legalName || org?.name, tradeName: org?.name, gstin: sellerGstin(branch, org), composition: underComposition(registration(branch, org)), phone: branch?.phone ?? org?.phone, email: org?.email,
      address: addressOf(branch, org), branchName: branch?.name, logoUrl: org?.logoUrl,
    },
    terms: settings?.invoiceTerms ?? undefined,
  };
}
