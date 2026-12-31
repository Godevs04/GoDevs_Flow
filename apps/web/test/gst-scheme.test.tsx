// @vitest-environment jsdom
/** A bill of supply on paper, and what changing the scheme asks. Which bills are bills of supply is decided and tested in the API. */
import { COMPOSITION_WORDS, type GstScheme, indiaDay } from '@godevsflow/shared/billing';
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
  expect(out).toEqual({ gstinFrom: indiaDay() });
  expect(screen.getByLabelText('This change counts from')).toBeTruthy();
  expect(screen.getByText(/ITC-01 and ITC-03/)).toBeTruthy();
});
