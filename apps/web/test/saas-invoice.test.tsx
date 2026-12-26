// @vitest-environment jsdom
/** TeamGoDevs' own invoice: a tax invoice only from a registered seller. */
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { SaasInvoiceDocument, type SaasInvoice } from '../src/platform/saas-invoice';
import { offerText } from '../src/ui/plan';

afterEach(cleanup);
const line = (tax: number) => ({ kind: 'plan' as const, description: 'Starter plan', sac: '998315', amountMinor: 99_900, discountMinor: 0, taxableMinor: 99_900, taxRate: tax ? 1800 : 0, cgstMinor: tax / 2, sgstMinor: tax / 2, igstMinor: 0, totalMinor: 99_900 + tax });
const invoice = (seller: SaasInvoice['seller'], tax: number): SaasInvoice => ({
  id: '1', organizationId: '2', number: 'TGD/26-27/00001', reason: 'conversion', affectsStanding: false, status: 'due', issueDate: '2026-12-25', dueDate: '2027-01-01', seller, billTo: { name: 'Demo Stores' }, placeOfSupply: '33',
  lines: [line(tax)], creditAppliedMinor: 0, subtotalMinor: 99_900, taxableMinor: 99_900, cgstMinor: tax / 2, sgstMinor: tax / 2, igstMinor: 0, taxMinor: tax, roundOffMinor: 0, totalMinor: 99_900 + tax, amountPaidMinor: 0, payments: [],
});
const text = (i: SaasInvoice) => render(<SaasInvoiceDocument inv={i} />).container.textContent;

it('shows no GST, no GSTIN and no tax code when the seller is not registered', () => {
  const t = text(invoice({ legalName: 'TeamGoDevs' }, 0));
  expect(t).toContain('INVOICE');
  expect(t).not.toMatch(/TAX INVOICE|GSTIN|CGST|SGST|IGST|SAC|998315|Taxable|Place of supply/);
  expect(t).toContain('not registered under GST, and no GST is charged');
  expect(t).toContain('₹999.00');
});

it('is a tax invoice from a registered one, and an old invoice keeps the GST it charged', () => {
  const t = text(invoice({ legalName: 'TeamGoDevs', gstin: '33AAAAA0000A1Z5' }, 17_982));
  for (const x of ['TAX INVOICE', '33AAAAA0000A1Z5', 'CGST', '998315', 'Place of supply']) expect(t).toContain(x);
  expect(text(invoice({ legalName: 'TeamGoDevs' }, 17_982))).toContain('CGST');
});

it('names GST behind a price only when it is charged', () => {
  expect(offerText({ kind: 'plan', name: 'Growth', priceMonthlyMinor: 199_900, gstRate: 0 })).toBe('Growth plan, ₹1,999.00 a month');
  expect(offerText({ kind: 'plan', name: 'Growth', priceMonthlyMinor: 199_900, gstRate: 1800 })).toBe('Growth plan, ₹1,999.00 a month + GST');
});
