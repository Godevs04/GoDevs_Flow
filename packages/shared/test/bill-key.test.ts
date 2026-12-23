import { describe, expect, it } from 'vitest';
import { billKey, billYear, ordersInPlan } from '../src/billing';

describe('a supplier bill number', () => {
  it('is the same bill however it is typed', () => {
    for (const no of ['INV-0042', 'inv 42', ' Inv/042 ', 'INV42', 'ＩＮＶ－４２']) expect(billKey(no), no).toBe('INV42');
    expect(billKey('2026-27/0091')).toBe(billKey('2026/27/91'));
  });
  it('stays apart when the digits belong to different groups', () => {
    expect(new Set(['12/627', '126/27', '12627', '1/2627'].map(billKey)).size).toBe(4);
  });
  it('is nothing to go by when it is empty or says there is none', () => {
    for (const no of [null, undefined, '', '  ', '-', 'N/A', 'nil', 'No bill', '0', '000']) expect(billKey(no), String(no)).toBeNull();
  });
  it('belongs to the year from April in India', () => {
    expect(billYear(new Date('2026-03-31T18:29:59Z'))).toBe(2025);
    expect(billYear(new Date('2026-03-31T18:30:00Z'))).toBe(2026);
    expect(billYear(new Date('2027-01-05T00:00:00Z'))).toBe(2026);
  });
});

it('a plan that holds purchase orders back does not have them', () => {
  expect(ordersInPlan(['purchasing.order.'])).toBe(false);
  expect(ordersInPlan([])).toBe(true);
  expect(ordersInPlan(undefined)).toBe(true);
});
