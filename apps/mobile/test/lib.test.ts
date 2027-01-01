import { GROUPS } from '@/features/modules';
import { cell, REPORTS } from '@/features/reports';
import { invoiceHtml } from '@/features/sales/share';
import { ago, date, humanize, money, qty, toMilli, toMinor } from '@/lib/format';
import { mobileHref } from '@/lib/links';
import { rangeQuery } from '@/ui/DateRange';
import { allPermissionKeys, evaluate } from '@godevsflow/shared/permissions';

jest.mock('expo-print', () => ({}));
jest.mock('expo-sharing', () => ({}));
const ID = '01a2a0ac-64c3-702a-be2e-3e86c0a1b2c3';

test('money, quantities and dates', () => {
  expect(money(12345678)).toBe('₹1,23,456.78');
  expect(money(-500)).toBe('−₹5.00');
  expect(qty(1250, 'kg')).toBe('1.25 kg');
  expect(date('2026-12-23')).toBe('23 Dec 2026');
  expect(date(null)).toBe('—');
  expect(humanize('pending_approval')).toBe('Pending approval');
  expect(ago('2026-12-23T10:00:00Z', +new Date('2026-12-23T12:30:00Z'))).toBe('2 h ago');
});

test('typed amounts are exact, and invalid ones are refused rather than guessed', () => {
  expect(toMinor('1,234.5')).toBe(123450);
  expect(toMinor('0.29')).toBe(29);
  for (const bad of ['', 'abc', '1.234', '-5', '1e5', '.']) expect(toMinor(bad)).toBeNull();
  expect(toMilli('0.255')).toBe(255);
  expect(toMilli('0')).toBeNull();
});

test('date ranges cross month and year ends', () => {
  const jan = new Date(2027, 0, 3);
  expect(rangeQuery('last', jan)).toEqual({ from: '2026-12-01', to: '2026-12-31' });
  expect(rangeQuery('7d', jan)).toEqual({ from: '2026-12-28', to: '2027-01-03' });
  expect(rangeQuery('all', jan)).toEqual({});
});

test('NOT-003/NAV-004 web links open app screens; unknown or hostile ones go nowhere', () => {
  expect(mobileHref(`/app/sales/${ID}`)).toEqual({ pathname: '/sales/[id]', params: { id: ID } });
  expect(mobileHref('/app/approvals?box=tasks')).toEqual({ pathname: '/approvals', params: { box: 'tasks' } });
  expect(mobileHref('/app/leave')).toBe('/leave');
  // An answer from support, and news about a call.
  expect(mobileHref(`/app/help/${ID}`)).toEqual({ pathname: '/help/[id]', params: { id: ID } });
  expect(mobileHref('/app/help')).toBe('/help');
  for (const bad of [null, '', 'https://evil.test/app/sales', '//evil.test', 'javascript:alert(1)', '/app/sales/../../x', '/app/forms/feedback', '/app/help/new', '/application']) expect(mobileHref(bad)).toBeNull();
});

test('every permission the app asks for exists in the catalogue', () => {
  const asked = [...GROUPS.flatMap((g) => g.entries.flatMap((e) => e.needs)), ...REPORTS.map((r) => r.needs)];
  expect(asked.filter((k) => !allPermissionKeys().includes(k))).toEqual([]);
});

test('RBAC-002 a cashier sees only what the role grants', () => {
  const cashier = { grants: ['pos.sale.create', 'pos.sale.view', 'catalog.product.view'], activeModules: ['core', 'pos', 'catalog'], branchAccess: { all: false, branchIds: ['b1'] } };
  const shown = GROUPS.flatMap((g) => g.entries).filter((e) => [e.needs].flat().some((n) => evaluate(cashier, n).allowed)).map((e) => e.label);
  expect(shown).toEqual(['New sale', 'Sales', 'Products']);
});

test('report cells use the column type', () => {
  expect(cell({ key: 'total', label: 'Total', money: true }, 150)).toBe('₹1.50');
  expect(cell({ key: 'qty', label: 'Qty', qty: true }, 2000)).toBe('2');
  expect(cell({ key: 'x', label: 'X' }, null)).toBe('—');
});

test('the PDF escapes names, so a customer cannot inject markup', () => {
  const html = invoiceHtml({ seller: { name: '<b>Shop</b>' }, terms: '<img src=x>', invoice: { number: 'INV/1', kind: 'invoice', date: '2026-12-23', status: 'paid', customer: { name: '<script>x</script>', address: '<i>7 Bazaar Street' }, lines: [{ name: 'Tea "A"', serialNos: [], qtyMilli: 1000, unit: 'pcs', unitPriceMinor: 100, taxRate: 500, totalMinor: 100 }], totalMinor: 100, paidMinor: 100, balanceMinor: 0, taxableMinor: 95, cgstMinor: 0, sgstMinor: 0, igstMinor: 0, cessMinor: 0, roundOffMinor: 0 } } as never);
  expect(html).not.toMatch(/<script>|<img|<b>Shop/);
  expect(html).toContain('&lt;script&gt;');
  expect(html).toContain('&lt;i&gt;7 Bazaar Street');
});

describe('app config', () => {
  it('keeps the Face ID text: `false` in any plugin deletes it and app lock stops working on iPhone', () => {
    const { default: config } = require('../app.config') as { default: { plugins: (string | [string, { faceIDPermission?: string | false }])[] } };
    const texts = config.plugins.flatMap((p) => (Array.isArray(p) && 'faceIDPermission' in p[1] ? [p[1].faceIDPermission] : []));
    expect(texts).toHaveLength(2);
    texts.forEach((t) => expect(t).toMatch(/Face ID/));
  });
});

test('a shared bill is headed by what the seller is', () => {
  const html = (seller: object, kind = 'invoice') => invoiceHtml({ seller: { name: 'Kaveri Stores', ...seller }, terms: '', invoice: { number: 'INV/1', kind, date: '2026-12-23', status: 'paid', customer: null, lines: [], subtotalMinor: 0, taxMinor: 0, totalMinor: 0, paidMinor: 0, balanceMinor: 0 } } as unknown as Parameters<typeof invoiceHtml>[0]);
  const gstin = '33AAKCA1234F1Z5', words = 'composition taxable person, not eligible to collect tax on supplies';
  expect(html({})).toMatch(/<h1[^>]*>Invoice</);
  expect(html({ gstin })).toMatch(/<h1[^>]*>Tax invoice</);
  expect(html({ gstin })).not.toContain(words);
  expect(html({ gstin, composition: true })).toMatch(/<h1[^>]*>Bill of supply</);
  expect(html({ gstin, composition: true })).toMatch(new RegExp(`<body>\\s*<p[^>]*>${words}</p>`));
  expect(html({ gstin, composition: true }, 'credit_note')).not.toContain(words);
  // A bill of supply is signed (rule 49(h) of the CGST Rules). Other bills stay as they were.
  expect(html({ gstin, composition: true })).toContain('Authorised signatory');
  expect(html({ gstin })).not.toContain('Authorised signatory');
});
