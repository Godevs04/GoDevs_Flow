import { describe, expect, it } from 'vitest';
import { monthlyCharge } from '../src/modules/accounting/books.routes';
import { api, auth, businessOrg, login, PASSWORD, roleId, useDatabase } from './helpers';

useDatabase();

const get = (token: string, path: string) => api().get(`/api/v1${path}`).set(auth(token));
const post = (token: string, path: string, body: unknown = {}) => api().post(`/api/v1${path}`).set(auth(token)).send(body as object);
const tb = async (token: string) => (await get(token, '/financials/trial-balance')).body.totals.balanced as boolean;
const acct = async (token: string, code: string) => ((await get(token, '/accounts')).body.items as { _id: string; code: string }[]).find((a) => a.code === code)!._id;
const balanceOf = async (token: string, code: string) => {
  const rows = (await get(token, '/financials/trial-balance')).body.rows as { code: string; debitMinor: number; creditMinor: number }[];
  const r = rows.find((x) => x.code === code);
  return r ? r.debitMinor - r.creditMinor : 0;
};
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

async function staff(ownerToken: string, roleKey: string) {
  const email = `${roleKey}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.test`;
  const r = await post(ownerToken, '/users', { name: `U ${roleKey}`, email, password: PASSWORD, roleIds: [await roleId(ownerToken, roleKey)], branchAccess: { all: true, branchIds: [] } });
  expect(r.status).toBe(201);
  return login(email);
}

describe('depreciation maths', () => {
  it('spreads SLM evenly with the remainder in the last month, and WDV on opening book value', () => {
    const slm = { costMinor: 1_000, salvageMinor: 0, method: 'slm', usefulLifeMonths: 3, inUseFrom: new Date(2026, 0, 15) };
    expect(monthlyCharge(slm, '2025-12')).toBe(0);
    expect(monthlyCharge(slm, '2026-01', 0)).toBe(333);
    expect(monthlyCharge(slm, '2026-02', 333)).toBe(333);
    expect(monthlyCharge(slm, '2026-03', 666)).toBe(334);
    expect(monthlyCharge(slm, '2026-04', 1_000)).toBe(0);
    const wdv = { costMinor: 1_000_000, salvageMinor: 0, method: 'wdv', wdvRateBps: 1_500, inUseFrom: new Date(2026, 0, 1) };
    expect(monthlyCharge(wdv, '2026-01', 0)).toBe(12_500);
    expect(monthlyCharge(wdv, '2026-02', 12_500)).toBe(12_344);
    expect(monthlyCharge({ ...wdv, salvageMinor: 995_000 }, '2026-01', 0)).toBe(5_000);
  });
});

describe('year-end close and period lock', () => {
  it('moves the year profit to retained earnings, locks the year, and reopens by reversal', async () => {
    const o = await businessOrg();
    const cash = await acct(o.token, '1000');
    const other = await acct(o.token, '4900');
    const rent = await acct(o.token, '6100');
    const startYear = new Date().getMonth() + 1 >= 4 ? new Date().getFullYear() - 1 : new Date().getFullYear() - 2;
    const inYear = `${startYear}-06-15`;
    const j = await post(o.token, '/journals', { date: inYear, memo: 'Consulting fee received', lines: [{ accountId: cash, debitMinor: 50_000 }, { accountId: other, creditMinor: 50_000 }] });
    expect(j.status).toBe(201);
    const e = await post(o.token, '/expenses', { date: `${startYear}-07-01`, accountId: rent, amountMinor: 20_000, method: 'cash' });
    expect(e.status).toBe(201);

    const periods = await get(o.token, '/books/periods');
    expect(periods.status).toBe(200);
    expect(periods.body.closable.map((c: { startYear: number }) => c.startYear)).toContain(startYear);
    const preview = await get(o.token, `/books/year-close/preview?startYear=${startYear}`);
    expect(preview.body.netProfitMinor).toBe(30_000);

    const close = await post(o.token, '/books/year-close', { startYear });
    expect(close.status).toBe(201);
    expect(close.body.netProfitMinor).toBe(30_000);
    expect((await post(o.token, '/books/year-close', { startYear })).status).toBe(409);
    expect(await tb(o.token)).toBe(true);
    expect(await balanceOf(o.token, '3100')).toBe(-30_000);
    expect(await balanceOf(o.token, '4900')).toBe(0);

    // The year's P&L still reports the profit; the closing entry is not an operating result.
    const pl = await get(o.token, `/financials/profit-loss?from=${startYear}-04-01&to=${startYear + 1}-03-31`);
    expect(pl.body.netProfitMinor).toBe(30_000);
    const bs = await get(o.token, '/financials/balance-sheet');
    expect(bs.body.balanced).toBe(true);

    // Locked: no posting into the closed year, and the lock cannot be pulled back behind it.
    const late = await post(o.token, '/journals', { date: `${startYear}-12-01`, memo: 'Late entry', lines: [{ accountId: cash, debitMinor: 100 }, { accountId: other, creditMinor: 100 }] });
    expect(late.status).toBe(409);
    expect(late.body.error.message).toMatch(/locked/);
    expect((await api().put('/api/v1/books/lock').set(auth(o.token)).send({ lockedThrough: `${startYear}-01-01` })).status).toBe(409);
    expect((await post(o.token, '/expenses', { date: `${startYear}-11-11`, accountId: rent, amountMinor: 1_000, method: 'cash' })).status).toBe(409);

    const reopen = await post(o.token, `/books/year-close/${close.body._id}/reopen`, { reason: 'Auditor adjustment pending' });
    expect(reopen.status).toBe(200);
    expect(await balanceOf(o.token, '3100')).toBe(0);
    expect(await balanceOf(o.token, '4900')).toBe(-50_000);
    expect((await post(o.token, '/journals', { date: `${startYear}-12-01`, memo: 'Audit adjustment', lines: [{ accountId: cash, debitMinor: 100 }, { accountId: other, creditMinor: 100 }] })).status).toBe(201);
    expect(await tb(o.token)).toBe(true);

    // Close again after the adjustment.
    const again = await post(o.token, '/books/year-close', { startYear });
    expect(again.status).toBe(201);
    expect(again.body.netProfitMinor).toBe(30_100);
  });

  it('lets an accountant lock a period by date, and refuses a cashier', async () => {
    const o = await businessOrg();
    const cashier = await staff(o.token, 'cashier');
    expect((await api().put('/api/v1/books/lock').set(auth(cashier)).send({ lockedThrough: today() })).status).toBe(403);
    const accountant = await staff(o.token, 'accountant');
    const d = new Date(Date.now() - 10 * 86_400_000);
    const lockDate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    expect((await api().put('/api/v1/books/lock').set(auth(accountant)).send({ lockedThrough: lockDate })).status).toBe(200);
    const rent = await acct(o.token, '6100');
    expect((await post(o.token, '/expenses', { date: lockDate, accountId: rent, amountMinor: 1_000, method: 'cash' })).status).toBe(409);
    expect((await post(o.token, '/expenses', { date: today(), accountId: rent, amountMinor: 1_000, method: 'cash' })).status).toBe(201);
    expect((await api().put('/api/v1/books/lock').set(auth(accountant)).send({ lockedThrough: '2999-01-01' })).status).toBe(422);
  });
});

describe('bank reconciliation', () => {
  it('imports a statement without duplicates, auto-matches, books bank charges, and reconciles to the statement', async () => {
    const o = await businessOrg();
    const bank = await acct(o.token, '1010');
    const capital = await acct(o.token, '3000');
    const rent = await acct(o.token, '6100');
    const charges = await acct(o.token, '6900');
    const t = today();
    expect((await post(o.token, '/journals', { date: t, memo: 'Capital introduced', lines: [{ accountId: bank, debitMinor: 100_000 }, { accountId: capital, creditMinor: 100_000 }] })).status).toBe(201);
    expect((await post(o.token, '/expenses', { date: t, accountId: rent, amountMinor: 11_800, method: 'bank', reference: 'NEFT-77' })).status).toBe(201);
    // A deposit recorded in the books that has not reached the bank yet.
    expect((await post(o.token, '/journals', { date: t, memo: 'Cheque deposited', lines: [{ accountId: bank, debitMinor: 5_000 }, { accountId: capital, creditMinor: 5_000 }] })).status).toBe(201);

    const lines = [
      { date: t, description: 'NEFT CR OWNER CAPITAL', amountMinor: 100_000 },
      { date: t, description: 'NEFT DR RENT', reference: 'NEFT-77', amountMinor: -11_800 },
      { date: t, description: 'SMS CHARGES', amountMinor: -590 },
    ];
    const imp = await post(o.token, `/bank/${bank}/import`, { lines });
    expect(imp.status).toBe(201);
    expect(imp.body).toEqual({ imported: 3, duplicates: 0 });
    expect((await post(o.token, `/bank/${bank}/import`, { lines })).body).toEqual({ imported: 0, duplicates: 3 });

    expect((await post(o.token, `/bank/${bank}/auto-match`)).body.matched).toBe(2);
    let ws = await get(o.token, `/bank/${bank}/workspace`);
    expect(ws.status).toBe(200);
    expect(ws.body.summary.bookBalanceMinor).toBe(93_200);
    expect(ws.body.summary.unclearedDepositsMinor).toBe(5_000);
    expect(ws.body.summary.bankOnlyMinor).toBe(-590);
    expect(ws.body.summary.expectedBankBalanceMinor).toBe(100_000 - 11_800 - 590);

    const sms = ws.body.statement.find((l: { description: string }) => l.description === 'SMS CHARGES');
    const matchedJournal = ws.body.statement.find((l: { status: string }) => l.status === 'matched').journalId;
    expect((await post(o.token, `/bank/lines/${sms._id}/match`, { journalId: matchedJournal })).status).toBe(422);
    const booked = await post(o.token, `/bank/lines/${sms._id}/post`, { accountId: charges });
    expect(booked.status).toBe(201);
    ws = await get(o.token, `/bank/${bank}/workspace`);
    expect(ws.body.summary.bankOnlyMinor).toBe(0);
    expect(ws.body.summary.expectedBankBalanceMinor).toBe(87_610);
    expect(await tb(o.token)).toBe(true);

    // Unmatch and re-match manually.
    const rentLine = ws.body.statement.find((l: { description: string }) => l.description === 'NEFT DR RENT');
    expect((await post(o.token, `/bank/lines/${rentLine._id}/unmatch`)).status).toBe(200);
    expect((await post(o.token, `/bank/lines/${rentLine._id}/match`, { journalId: rentLine.journalId })).status).toBe(200);

    // Another tenant cannot see this account's statement.
    const other = await businessOrg();
    expect((await get(other.token, `/bank/${bank}/workspace`)).status).toBe(422);
    expect((await post(other.token, `/bank/lines/${rentLine._id}/unmatch`)).status).toBe(404);
    const cashier = await staff(o.token, 'cashier');
    expect((await get(cashier, '/bank/accounts')).status).toBe(403);
  });
});

describe('fixed assets', () => {
  it('capitalises an asset, depreciates monthly with catch-up, and disposes with a gain', async () => {
    const o = await businessOrg();
    const now = new Date();
    const ymOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const m0 = new Date(now.getFullYear(), now.getMonth() - 3, 10);
    const purchase = `${ymOf(m0)}-10`;
    const a = await post(o.token, '/assets', { name: 'Billing counter PC', category: 'Computers', purchaseDate: purchase, costMinor: 1_200_000, method: 'slm', usefulLifeMonths: 12, funding: { mode: 'paid', method: 'bank' } });
    expect(a.status).toBe(201);
    expect(a.body.code).toMatch(/^FA-/);
    expect(await balanceOf(o.token, '1500')).toBe(1_200_000);

    const first = await post(o.token, '/assets/depreciation', { month: ymOf(m0) });
    expect(first.status).toBe(201);
    expect(first.body.totalMinor).toBe(100_000);
    const m2 = ymOf(new Date(now.getFullYear(), now.getMonth() - 1, 1));
    const preview = await get(o.token, `/assets/depreciation/preview?month=${m2}`);
    expect(preview.body.totalMinor).toBe(200_000);
    expect(preview.body.lines[0].catchUp).toBe(true);
    expect((await post(o.token, '/assets/depreciation', { month: m2 })).status).toBe(201);
    expect((await post(o.token, '/assets/depreciation', { month: m2 })).status).toBe(409);
    expect((await post(o.token, '/assets/depreciation', { month: ymOf(new Date(now.getFullYear(), now.getMonth() - 2, 1)) })).status).toBe(409);
    expect((await post(o.token, '/assets/depreciation', { month: ymOf(new Date(now.getFullYear(), now.getMonth() + 1, 1)) })).status).toBe(422);

    const detail = await get(o.token, `/assets/${a.body._id}`);
    expect(detail.body.asset.accumulatedMinor).toBe(300_000);
    expect(detail.body.asset.bookValueMinor).toBe(900_000);
    expect(detail.body.schedule.map((s: { amountMinor: number }) => s.amountMinor)).toEqual([100_000, 200_000]);
    expect(await balanceOf(o.token, '1590')).toBe(-300_000);

    const sold = await post(o.token, `/assets/${a.body._id}/dispose`, { date: today(), proceedsMinor: 1_000_000, method: 'bank' });
    expect(sold.status).toBe(200);
    expect(sold.body.gainLossMinor).toBe(100_000);
    expect(await balanceOf(o.token, '1500')).toBe(0);
    expect(await balanceOf(o.token, '1590')).toBe(0);
    expect(await balanceOf(o.token, '4910')).toBe(-100_000);
    expect((await post(o.token, `/assets/${a.body._id}/dispose`, { date: today(), proceedsMinor: 0 })).status).toBe(409);
    expect(await tb(o.token)).toBe(true);

    const bad = await post(o.token, '/assets', { name: 'Chair', purchaseDate: purchase, costMinor: 5_000, salvageMinor: 6_000, method: 'slm', funding: { mode: 'existing' } });
    expect(bad.status).toBe(422);
    const other = await businessOrg();
    expect((await get(other.token, `/assets/${a.body._id}`)).status).toBe(404);
  });
});
