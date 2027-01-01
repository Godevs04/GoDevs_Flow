// @vitest-environment jsdom
/** A bill of supply on paper, and what changing the scheme asks. Which bills are bills of supply is decided and tested in the API. */
import { COMPOSITION_WORDS, type GstScheme, indiaDay } from '@godevsflow/shared/billing';
import { templateSettingsSchema, type Paper } from '@godevsflow/shared/printing';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, it } from 'vitest';
import { InvoiceDocument, samplePayload, type Seller } from '../src/app/modules/sell/print/InvoiceDocument';
import { GstinChangeFields, useGstinChange } from '../src/app/pages/gstin-change';

afterEach(cleanup);
const seller: Seller = { name: 'Kaveri Stores', gstin: '33AAKCA1234F1Z5' };
const paper = (s: Seller, kind: 'invoice' | 'credit_note' = 'invoice') => {
  const data = samplePayload(s);
  return render(<InvoiceDocument data={{ ...data, invoice: { ...data.invoice, kind } }} />).container.textContent ?? '';
};

it('under composition a bill is a bill of supply with the words of the law, and names no GST amount', () => {
  const t = paper({ ...seller, composition: true });
  expect(t).toMatch(/bill of supply/i);
  expect(t).toContain(COMPOSITION_WORDS);
  expect(t).toContain('GSTIN: 33AAKCA1234F1Z5');
  expect(t).not.toMatch(/tax invoice/i);
  expect(t).not.toMatch(/CGST|SGST|IGST|Taxable/);
});

it('a credit note keeps its name, and a regular seller has none of it', () => {
  expect(paper({ ...seller, composition: true }, 'credit_note')).not.toContain(COMPOSITION_WORDS);
  const t = paper(seller);
  expect(t).toMatch(/tax invoice/i);
  expect(t).not.toMatch(/bill of supply|composition/i);
});

it('no template hides what rule 49 asks for', () => {
  const data = samplePayload({ ...seller, composition: true, address: { line1: '12 Main Road', city: 'Erode' } });
  const invoice = { ...data.invoice, kind: 'invoice' as const, customer: { name: 'Erode Lights', gstin: '33ABCDE1234F1Z5', address: '7 Bazaar Street, Erode' } };
  const bare = { header: { showAddress: false, showGstin: false }, customer: { show: false, showGstin: false }, columns: { hsn: false, amount: false }, footer: { showSignature: false } };
  for (const preset of ['A4', '80mm']) {
    const settings = templateSettingsSchema.parse(bare);
    const print = (composition: boolean) => render(<InvoiceDocument data={{ ...data, seller: { ...data.seller, composition }, invoice }} template={{ paper: { preset, orientation: 'portrait', marginMm: 4 } as Paper, settings }} />).container.textContent ?? '';
    const t = print(true);
    for (const part of ['12 Main Road', 'GSTIN: 33AAKCA1234F1Z5', 'Erode Lights', '7 Bazaar Street, Erode', 'GSTIN: 33ABCDE1234F1Z5', invoice.lines[0]!.hsn!, 'Authorised signatory']) expect(t).toContain(part);
    expect(print(false)).not.toContain('Authorised signatory');
  }
});

it('a credit note names the bill it corrects, with its date', () => {
  const data = samplePayload(seller, undefined, 'credit_note');
  const t = render(<InvoiceDocument data={data} />).container.textContent ?? '';
  expect(t).toMatch(/Against: INV\/26-27\/00118 of \d\d \w+ \d{4}/);
});

function Changer({ saved, onSent }: { saved: { gstin: string | null; gstScheme?: GstScheme }; onSent: (v: object) => void }) {
  const [gstScheme, setScheme] = useState<GstScheme>('regular');
  const change = useGstinChange(saved, { gstin: saved.gstin ?? '', gstScheme });
  onSent(change.sent);
  return <><button onClick={() => setScheme('composition')}>other</button><GstinChangeFields change={change} /></>;
}

it('another scheme asks from which day, and names the credit on stock', () => {
  let out: object = {};
  render(<Changer saved={{ gstin: '33AAKCA1234F1Z5', gstScheme: 'regular' }} onSent={(v) => { out = v; }} />);
  expect(out).toEqual({});
  fireEvent.click(screen.getByRole('button', { name: 'other' }));
  expect(out).toEqual({ gstinFrom: indiaDay(), compositionConfirmed: false });
  expect(screen.getByText(/every registration under your PAN/)).toBeTruthy();
  fireEvent.click(screen.getByLabelText(/All of this is so/));
  expect(out).toEqual({ gstinFrom: indiaDay(), compositionConfirmed: true });
  expect(screen.getByLabelText('This change counts from')).toBeTruthy();
  expect(screen.getByText(/ITC-01 and ITC-03/)).toBeTruthy();
});
