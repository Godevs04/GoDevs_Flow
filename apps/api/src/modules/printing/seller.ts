/**
 * The "issued by" block every printed document carries (job card, estimate, lorry receipt, guest
 * registration card): the organisation with the branch's own GSTIN, phone and address when set.
 * Same shape the invoice print returns, so the web documents share one header component.
 */
import type { Request } from 'express';
import { Branch, Organization } from '../../models';
import { BusinessSettings } from '../../models/business';

export async function sellerOf(req: Request, branchId: unknown) {
  const [org, branch, settings] = await Promise.all([
    Organization.findById(req.auth!.organizationId).lean(),
    branchId ? Branch.findById(branchId).lean() : null,
    BusinessSettings.findOne({}, { invoiceTerms: 1, upiId: 1 }).lean(),
  ]);
  return {
    seller: {
      name: org?.legalName ?? org?.name, tradeName: org?.name, gstin: branch?.gstin ?? org?.gstin, phone: branch?.phone ?? org?.phone, email: org?.email,
      address: branch?.address ?? org?.address, branchName: branch?.name, logoUrl: org?.logoUrl,
    },
    terms: settings?.invoiceTerms ?? undefined,
  };
}
