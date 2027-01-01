/** The form of a real GSTR-2B file may be shared, its content never. */
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { describeFile } from '../src/scripts/gstr2b-structure';

const synthetic = (name: string) => JSON.parse(readFileSync(new URL(`../../../packages/shared/test/fixtures/gstr-2b/SYNTHETIC-${name}.json`, import.meta.url), 'utf8')).file;
/** Every text and amount that stands in a file, without the plain signs Y, N, R and the like. */
const contents = (v: unknown): string[] => (Array.isArray(v) ? v.flatMap(contents) : typeof v === 'object' && v !== null ? Object.values(v).flatMap(contents) : typeof v === 'string' ? (v.length > 3 ? [v] : []) : typeof v === 'number' && v > 99 ? [String(v)] : []);

it('prints no name, GSTIN, number, date or amount of a file it can read', () => {
  for (const name of ['new-form', 'old-form']) {
    const file = synthetic(name);
    const out = describeFile(JSON.stringify(file)).join('\n');
    expect(out).toContain('READ: yes');
    for (const x of contents(file)) expect(out, x).not.toContain(x);
  }
});
it('hides them as well in the reason why a file cannot be read, and in names that are no names', () => {
  const file = synthetic('new-form');
  file.data.docdata.b2b[0].inv[0].cgst = 'secret 5';
  file.data.docdata.b2b[0].inv[0].inum = 'SECRET/77 of somebody';
  file.data.docdata['33BBBBB1111B1Z3'] = [];
  const out = describeFile(JSON.stringify(file)).join('\n');
  expect(out).toContain('READ: no. Bill (hidden) has an amount that is no number.');
  expect(out).toContain('(hidden name)');
  for (const x of ['secret', 'SECRET', '33BBBBB', 'Synthetic Supplier']) expect(out).not.toContain(x);
});
it('says whether the sums agree with the totals of the file', () => {
  const file = synthetic('new-form');
  file.data.itcsumm.itcavl.nonrevsup = { b2b: { cgst: 1025, sgst: 1025, igst: 900, cess: 0 }, ecom: { cgst: 1, sgst: 1, igst: 0, cess: 0 } };
  const out = describeFile(JSON.stringify(file)).join('\n');
  expect(out).toMatch(/b2b: agree/);
  expect(out).toMatch(/ecom: DIFFER/);
  expect(describeFile('{"a":')).toEqual(['Not JSON, or broken.']);
});
