/**
 * The "issued by" block every printed document carries (job card, estimate, lorry receipt, guest
 * registration card): the organisation with the branch's own GSTIN, phone and address when set.
 * Same shape the invoice print returns, so the web documents share one header component.
 */
import type { Request } from 'express';
import { db } from '../../db/client';

export async function sellerOf(req: Request, branchId: string | null | undefined) {
  const [org, branch, settings] = await Promise.all([
    db().organization.findUnique({ where: { id: req.auth!.organizationId } }),
    branchId ? db().branch.findUnique({ where: { id: branchId } }) : null,
    db().businessSettings.findFirst({ select: { invoiceTerms: true, upiId: true } }),
  ]);
  return {
    seller: {
      name: org?.legalName ?? org?.name, tradeName: org?.name, gstin: branch?.gstin ?? org?.gstin, phone: branch?.phone ?? org?.phone, email: org?.email,
      address: branch?.address ?? org?.address, branchName: branch?.name, logoUrl: org?.logoUrl,
    },
    terms: settings?.invoiceTerms ?? undefined,
  };
}
