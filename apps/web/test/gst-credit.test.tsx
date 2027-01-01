// @vitest-environment jsdom
/** The page "GST on purchases": what is chosen, what must be confirmed, and what is sent. The rules are tested in the API. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { returnMonths } from '@godevsflow/shared/billing';
import { GstCreditPage } from '../src/app/modules/money/GstCreditPage';
import { useTenant } from '../src/lib/session';
import { answered } from '../src/lib/wake';

answered();
const tax = (n: number) => ({ cgst: n / 2, sgst: n / 2, igst: 0, cess: 0 });
const month = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).slice(0, 7);
const credit = (id: string, o: object = {}) => ({
  id, receiptId: `r${id}`, number: `GRN-${id}`, gstin: 'X', billDate: `${month}-01`, supplierName: `Supplier ${id}`, supplierGstin: 'Y', supplierInvoiceNo: `B-${id}`, bill: tax(18_000), waiting: tax(18_000), claimed: tax(0),
  waitingMinor: 18_000, claimedMinor: 0, givenBackMinor: 0, lostMinor: 0, claimableMinor: 18_000, match: { result: 'found', document: { month, available: 'yes', reason: null, reverseCharge: false, tax: tax(18_000) } },
  claimUntil: '2099-11-30', late: false, unpaidMinor: 0, unpaidTooLongFrom: '2099-01-01', toGiveBackMinor: 0, claimAgainMinor: 0, entries: [], ...o,
});
const missing = { match: { result: 'missing', document: null } };
let statements: object[], documents: object[];
let items: object[], sent: { url: string; type: string; body: string }[];
const session = (grants: string[], all = true) => useTenant.setState({ status: 'signed-in', branchId: 'b1', session: { user: { id: 'u', name: 'Asha', email: 'a@example.test' }, grants, activeModules: ['core', 'purchasing'], branchAccess: { all, branchIds: [] }, heldBack: [], organization: { gstScheme: 'regular' }, branches: [{ id: 'b1', name: 'Main', chargesGst: true, gstCredit: true }] } as never });
beforeEach(() => {
  [items, sent, statements, documents] = [[], [], [], []];
  session(['*']);
  vi.stubGlobal('fetch', vi.fn(async (input: string, init: RequestInit = {}) => {
    const url = String(input);
    if (init.method === 'POST') sent.push({ url, type: (init.headers as Record<string, string>)['content-type']!, body: String(init.body) });
    const one = /gst-credits\/([a-z])$/.exec(url)?.[1];
    const body = url.includes('/auth/refresh') ? { accessToken: 't', session: useTenant.getState().session } : one ? items.find((i) => (i as { id: string }).id === one) : url.includes('/gst-statements') ? (init.method === 'POST' ? { outcome: 'new', month, added: 3, missing: 0, leftOut: [] } : url.includes('/documents') ? { items: documents, total: documents.length, limit: 50 } : { items: statements })
      : { items, total: items.length, limit: 50, more: false, summary: { waitingMinor: 36_000, claimedMinor: 0, givenBackMinor: 0, late: { count: 0, amountMinor: 0 }, soon: { count: 0, amountMinor: 0, until: null } } };
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const show = (at = '/') => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={[at]}><GstCreditPage /></MemoryRouter></QueryClientProvider>);

it('claims the chosen purchases with the amounts shown, only after both confirmations', async () => {
  items = [credit('a'), credit('b', { claimableMinor: 17_000, match: { result: 'differs', document: { month, available: 'yes', reason: null, reverseCharge: false, tax: tax(17_000) } } }), credit('c', { claimableMinor: 0, match: { result: 'unavailable', document: { month, available: 'no', reason: 'P', reverseCharge: false, tax: tax(18_000) } } })];
  show();
  expect(await screen.findByText('Amount differs')).toBeTruthy();
  expect(screen.getByLabelText<HTMLInputElement>('Choose GRN-c').disabled).toBe(true);
  fireEvent.click(screen.getByLabelText('Choose all on this page'));
  expect(screen.getByText('₹350.00')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Claim…' }));
  const box = within(screen.getByRole('alertdialog'));
  const go = box.getByRole<HTMLButtonElement>('button', { name: /^Claim for/ });
  expect(box.queryByText(/on the GST portal/)).toBeNull();
  expect(go.disabled).toBe(true);
  fireEvent.click(box.getByLabelText(/have arrived/));
  expect(go.disabled).toBe(true);
  fireEvent.click(box.getByLabelText(/for the business/));
  fireEvent.click(go);
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]!.url).toContain('/gst-credits/claim');
  expect(JSON.parse(sent[0]!.body)).toEqual({ items: [{ creditId: 'a', amountMinor: 18_000 }, { creditId: 'b', amountMinor: 17_000 }], returnMonth: month, received: true, forBusiness: true, seenOnPortal: false });
});

it('asks for a look at the portal when a purchase is in no GSTR-2B', async () => {
  items = [credit('a'), credit('b', missing)];
  show();
  fireEvent.click(await screen.findByLabelText('Choose all on this page'));
  fireEvent.click(screen.getByRole('button', { name: 'Claim…' }));
  const box = within(screen.getByRole('alertdialog'));
  fireEvent.click(box.getByLabelText(/have arrived/));
  fireEvent.click(box.getByLabelText(/for the business/));
  const go = box.getByRole<HTMLButtonElement>('button', { name: /^Claim for/ });
  expect(go.disabled).toBe(true);
  fireEvent.click(box.getByLabelText(/I saw this bill in GSTR-2B/));
  fireEvent.click(go);
  await waitFor(() => expect(JSON.parse(sent[0]!.body)).toMatchObject({ seenOnPortal: true }));
});

it('sends the file as it is, and refuses an Excel sheet or a ZIP before sending', async () => {
  show();
  const input = await screen.findByLabelText('Choose the GSTR-2B file');
  const give = (name: string) => fireEvent.change(input, { target: { files: [Object.assign(new File(['{"data":{}}'], name), { text: async () => '{"data":{}}' })] } });
  give('2b.xlsx'); give('2b.zip');
  expect(sent).toEqual([]);
  give('2b.json');
  await waitFor(() => expect(sent).toEqual([{ url: expect.stringContaining('/gst-statements') as string, type: 'text/plain', body: '{"data":{}}' }]));
});

it('says what a file had that was not used, and what the portal wants back', async () => {
  statements = [{ id: 's1', gstin: '33AAAAA0000A1Z5', month, generatedOn: `${month}-14`, readCount: 2, missing: 0, leftOut: [{ section: 'isd', count: 2 }, { section: 'field:newtax', count: 1 }, { section: 'missing:reversed', count: 1 }] }];
  documents = [{ id: 'd1', kind: 'bill', supplierGstin: '33BBBBB1111B1Z3', supplierName: 'Kumar', number: 'A-1', date: `${month}-01`, totalMinor: 118_000, taxableMinor: 0, cgst: 0, sgst: 0, igst: 0, cess: 0, reverseCharge: false, available: 'reversed', reason: null }];
  show();
  fireEvent.click(await screen.findByText(/not all used/));
  expect(await screen.findByText(/2 entries: credit passed on by a head office/)).toBeTruthy();
  expect(screen.getByText(/unknown detail “newtax” in 1 place/)).toBeTruthy();
  expect(screen.getByText(/names credit to give back \(rule 37A\)/)).toBeTruthy();
  expect(await screen.findByText('Not stated')).toBeTruthy();
});

it('warns on a claimed bill whose credit the portal wants back', async () => {
  items = [credit('a', { waitingMinor: 0, claimedMinor: 18_000, claimableMinor: 0, match: { result: 'unavailable', document: { month, available: 'reversed', reason: null, reverseCharge: false, tax: tax(0) } } })];
  show('/?open=a');
  expect(await screen.findByText(/asks you to give this credit back: the supplier did not pay the tax/)).toBeTruthy();
});

it('somebody who may only look finds nothing to press', async () => {
  session(['accounting.gst.view'], false);
  items = [credit('a')];
  show('/?open=a');
  expect(await screen.findByText('Compared with GSTR-2B')).toBeTruthy();
  for (const name of [/Read GSTR-2B/, /^Claim ₹/, /Goods are gone/]) expect(screen.queryByRole('button', { name })).toBeNull();
  expect(screen.queryByLabelText('Choose GRN-a')).toBeNull();
  expect(vi.mocked(fetch).mock.calls.some(([u]) => String(u).includes('/gst-statements'))).toBe(false);
});

it('gives back the unpaid part, and takes a claim back with a reason', async () => {
  items = [credit('a', { waitingMinor: 0, claimedMinor: 18_000, claimableMinor: 0, unpaidMinor: 59_000, toGiveBackMinor: 9_000, entries: [{ id: 'e1', step: 'claim', returnMonth: month, totalMinor: 18_000, reason: null, takenBack: false, createdAt: new Date().toISOString(), createdByName: 'Asha' }] })];
  show('/?open=a');
  fireEvent.click(await screen.findByRole('button', { name: 'Give back ₹90.00' }));
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Give back' }));
  await waitFor(() => expect(sent[0]).toMatchObject({ url: expect.stringContaining('/gst-credits/a/give-back') as string, body: JSON.stringify({ returnMonth: month }) }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: 'Take this claim back' }));
  const box = within(screen.getByRole('alertdialog'));
  expect(box.getByRole<HTMLButtonElement>('button', { name: 'Take back' }).disabled).toBe(true);
  fireEvent.change(box.getByLabelText('Reason'), { target: { value: 'Wrong month' } });
  fireEvent.click(box.getByRole('button', { name: 'Take back' }));
  await waitFor(() => expect(sent[1]).toMatchObject({ url: expect.stringContaining('/gst-credits/a/unclaim') as string, body: JSON.stringify({ entryId: 'e1', reason: 'Wrong month' }) }));
});

it('offers the months from the newest bill or its GSTR-2B up to now', () => {
  const c = (billDate: string, m?: string) => ({ billDate, match: { result: 'found' as const, document: m ? { month: m, available: 'yes' as const, reason: null, reverseCharge: false, tax: tax(2) } : null } });
  expect(returnMonths([c('2026-11-03'), c('2026-12-30')], '2027-02')).toEqual(['2027-02', '2027-01', '2026-12']);
  expect(returnMonths([c('2026-11-03', '2027-01')], '2027-02')).toEqual(['2027-02', '2027-01']);
  expect(returnMonths([c('2020-01-01')], '2027-02')).toHaveLength(24);
});
