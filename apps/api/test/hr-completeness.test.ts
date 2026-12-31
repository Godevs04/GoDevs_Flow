import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db } from '../src/db/client';
import { runWithTenant } from '../src/lib/tenant-context';
import { LocalDiskStorage, useStorage } from '../src/modules/documents/storage';
import { api, auth, businessOrg, login, PASSWORD, roleId, useDatabase } from './helpers';

useDatabase();

let dir = '';
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'gdf-hr-'));
  useStorage(new LocalDiskStorage(dir));
});
afterAll(() => {
  useStorage(null);
  rmSync(dir, { recursive: true, force: true });
});

const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
const dayOffset = (n: number) => new Date(Date.now() + 5.5 * 3600_000 + n * 86_400_000).toISOString().slice(0, 10);
const lastMonth = () => {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
};
const tb = async (token: string) => (await api().get('/api/v1/financials/trial-balance').set(auth(token))).body;
const accountBalance = async (token: string, code: string) => {
  const r = (await tb(token)).rows.find((x: { code: string }) => x.code === code);
  return r ? r.debitMinor - r.creditMinor : 0;
};

/** A login with one role and an employee record linked to it. */
async function staff(o: { token: string; branchId: string }, roleKey: string, name: string, extra: Record<string, unknown> = {}) {
  const email = `${roleKey}-${randomUUID().slice(0, 6)}@example.test`;
  const u = await api().post('/api/v1/users').set(auth(o.token)).send({ name, email, password: PASSWORD, roleIds: [await roleId(o.token, roleKey)], branchAccess: { all: true, branchIds: [] } });
  expect(u.status).toBe(201);
  const userId = (u.body.user?.id ?? u.body.id) as string;
  const e = await api().post('/api/v1/employees').set(auth(o.token)).send({ name, joinDate: '2019-07-01', designation: 'Staff', department: 'Store', branchId: o.branchId, monthlyCtcMinor: 2_400_000, userId, ...extra });
  expect(e.status).toBe(201);
  return { token: await login(email), userId, employeeId: e.body.id as string };
}

const upload = (token: string, id: string) =>
  api().post(`/api/v1/documents?entityType=reimbursement&entityId=${id}`).set(auth(token)).set('content-type', 'application/pdf').set('x-file-name', 'bill.pdf').send(PDF);

describe('expense reimbursements', () => {
  it('sets GST aside only for a business with a GSTIN; for any other the whole bill is the expense', async () => {
    for (const [gstin, cost, aside] of [['', 118_000, 0], ['33AAACT1234F1Z5', 100_000, 18_000]] as const) {
      const o = await businessOrg({ gstin });
      const asha = await staff(o, 'employee_self_service', 'Asha K');
      const claim = await api().post('/api/v1/reimbursements').set(auth(asha.token)).send({ category: 'travel', expenseDate: dayOffset(-1), description: 'Hotel in Erode', amountMinor: 118_000, gstMinor: 18_000, vendorName: 'Hotel', vendorGstin: '33ABCDE1234F1Z5', claimInputCredit: true });
      expect(claim.status).toBe(201);
      expect((await upload(asha.token, claim.body.id)).status).toBe(201);
      expect((await api().post(`/api/v1/reimbursements/${claim.body.id}/approve`).set(auth(o.token)).send({ payout: 'direct' })).status).toBe(200);
      expect((await api().post(`/api/v1/reimbursements/${claim.body.id}/pay`).set(auth(o.token)).send({ method: 'cash' })).status).toBe(200);
      expect([await accountBalance(o.token, '6030'), await accountBalance(o.token, '1300')]).toEqual([cost, aside]);
    }
  });

  it('claim with bill → approval → paid with the next payroll run as a non-taxable line', async () => {
    const o = await businessOrg();
    const asha = await staff(o, 'employee_self_service', 'Asha K');
    const ravi = await staff(o, 'employee_self_service', 'Ravi M');

    // The owner's login is not linked to an employee: a claim for "me" is refused.
    expect((await api().post('/api/v1/reimbursements').set(auth(o.token)).send({ category: 'travel', expenseDate: dayOffset(-3), description: 'Auto fare', amountMinor: 25_000 })).status).toBe(422);

    const claim = await api().post('/api/v1/reimbursements').set(auth(asha.token)).send({ category: 'travel', expenseDate: dayOffset(-3), description: 'Bus to supplier visit, Tiruppur', amountMinor: 45_000 });
    expect(claim.status).toBe(201);
    expect(claim.body.status).toBe('submitted');
    const id = claim.body.id as string;

    // Validation: future date, GST above bill.
    expect((await api().post('/api/v1/reimbursements').set(auth(asha.token)).send({ category: 'travel', expenseDate: dayOffset(5), description: 'Future', amountMinor: 100 })).status).toBe(422);
    expect((await api().post('/api/v1/reimbursements').set(auth(asha.token)).send({ category: 'food', expenseDate: dayOffset(-1), description: 'Lunch', amountMinor: 100, gstMinor: 200 })).status).toBe(422);
    // Only HR can claim for someone else.
    expect((await api().post('/api/v1/reimbursements').set(auth(asha.token)).send({ employeeId: ravi.employeeId, category: 'food', expenseDate: dayOffset(-1), description: 'Lunch', amountMinor: 100 })).status).toBe(403);

    // Others cannot see it; the claimant cannot approve.
    expect((await api().get(`/api/v1/reimbursements/${id}`).set(auth(ravi.token))).status).toBe(404);
    expect((await api().get('/api/v1/reimbursements').set(auth(ravi.token))).body.items).toHaveLength(0);
    expect((await api().post(`/api/v1/reimbursements/${id}/approve`).set(auth(asha.token)).send({ payout: 'payroll' })).status).toBe(403);

    // A bill is required before approval; only the claimant (or claim viewers) can attach / read it.
    expect((await api().post(`/api/v1/reimbursements/${id}/approve`).set(auth(o.token)).send({ payout: 'payroll' })).status).toBe(422);
    expect((await upload(ravi.token, id)).status).toBe(404);
    expect((await upload(asha.token, id)).status).toBe(201);
    expect((await api().get(`/api/v1/documents?entityType=reimbursement&entityId=${id}`).set(auth(ravi.token))).status).toBe(404);
    expect((await api().get(`/api/v1/documents?entityType=reimbursement&entityId=${id}`).set(auth(o.token))).body.items).toHaveLength(1);
    expect((await api().get('/api/v1/documents?entityType=reimbursement').set(auth(asha.token))).status).toBe(403);

    // Part approval needs a note.
    expect((await api().post(`/api/v1/reimbursements/${id}/approve`).set(auth(o.token)).send({ payout: 'payroll', approvedMinor: 40_000 })).status).toBe(422);
    const ok = await api().post(`/api/v1/reimbursements/${id}/approve`).set(auth(o.token)).send({ payout: 'payroll', approvedMinor: 40_000, note: 'Return fare only' });
    expect(ok.status).toBe(200);
    expect(ok.body.approvedMinor).toBe(40_000);
    expect((await api().post(`/api/v1/reimbursements/${id}/approve`).set(auth(o.token)).send({ payout: 'payroll' })).status).toBe(409);
    // A claimant cannot cancel once approved.
    expect((await api().post(`/api/v1/reimbursements/${id}/cancel`).set(auth(asha.token)).send({})).status).toBe(409);

    // Payroll: the approved claim is a reimbursement line, outside gross and statutory deductions.
    const period = lastMonth();
    const run = await api().post('/api/v1/payroll/runs').set(auth(o.token)).send({ period });
    expect(run.status).toBe(201);
    const detail = await api().get(`/api/v1/payroll/runs/${run.body.id}`).set(auth(o.token));
    const slip = detail.body.payslips.find((p: { employeeId: string }) => p.employeeId === asha.employeeId);
    const other = detail.body.payslips.find((p: { employeeId: string }) => p.employeeId === ravi.employeeId);
    expect(slip.reimbursementMinor).toBe(40_000);
    expect(slip.reimbursements[0].name).toContain(claim.body.number);
    expect(slip.grossMinor).toBe(other.grossMinor);
    expect(slip.netMinor).toBe(other.netMinor + 40_000);
    expect((await api().get(`/api/v1/reimbursements/${id}`).set(auth(asha.token))).body.claim.payrollPeriod).toBe(period);
    // In a run: no direct payment, no cancellation.
    expect((await api().post(`/api/v1/reimbursements/${id}/pay`).set(auth(o.token)).send({ method: 'cash' })).status).toBe(409);
    expect((await api().post(`/api/v1/reimbursements/${id}/cancel`).set(auth(o.token)).send({})).status).toBe(409);

    // Discarding the run frees the claim; the next run picks it up again.
    expect((await api().delete(`/api/v1/payroll/runs/${run.body.id}`).set(auth(o.token))).status).toBe(204);
    expect((await api().get(`/api/v1/reimbursements/${id}`).set(auth(o.token))).body.claim.payrollRunId).toBeNull();
    const run2 = await api().post('/api/v1/payroll/runs').set(auth(o.token)).send({ period });
    expect(run2.status).toBe(201);
    expect(run2.body.reimbursementMinor ?? (await api().get(`/api/v1/payroll/runs/${run2.body.id}`).set(auth(o.token))).body.run.reimbursementMinor).toBe(40_000);
    expect((await api().post(`/api/v1/payroll/runs/${run2.body.id}/approve`).set(auth(o.token))).status).toBe(200);
    expect(await accountBalance(o.token, '6030')).toBe(40_000);
    expect((await api().post(`/api/v1/payroll/runs/${run2.body.id}/pay`).set(auth(o.token)).send({ method: 'bank' })).status).toBe(200);
    const paid = (await api().get(`/api/v1/reimbursements/${id}`).set(auth(asha.token))).body.claim;
    expect(paid.status).toBe('paid');
    expect((await tb(o.token)).totals.balanced).toBe(true);
  });

  it('direct payment books expense and claimable GST, idempotently; no self-approval; tenant isolation', async () => {
    const o = await businessOrg();
    const hr = await staff(o, 'hr_manager', 'Meena HR');
    const asha = await staff(o, 'employee_self_service', 'Asha K');

    // HR submits for Asha (on behalf) with input credit.
    const c = await api().post('/api/v1/reimbursements').set(auth(hr.token)).send({ employeeId: asha.employeeId, category: 'office_supplies', expenseDate: dayOffset(-2), description: 'Printer cartridge', amountMinor: 118_000, gstMinor: 18_000, vendorName: 'Kovai Computers', vendorGstin: '33AAACK1234M1Z2', claimInputCredit: true });
    expect(c.status).toBe(201);
    expect(c.body.employeeName).toBe('Asha K');
    expect((await upload(hr.token, c.body.id)).status).toBe(201);
    expect((await api().post(`/api/v1/reimbursements/${c.body.id}/approve`).set(auth(hr.token)).send({ payout: 'direct' })).status).toBe(200);
    const key = randomUUID();
    const p1 = await api().post(`/api/v1/reimbursements/${c.body.id}/pay`).set(auth(hr.token)).set('idempotency-key', key).send({ method: 'upi', reference: 'UPI-881' });
    expect(p1.status).toBe(200);
    const p2 = await api().post(`/api/v1/reimbursements/${c.body.id}/pay`).set(auth(hr.token)).set('idempotency-key', key).send({ method: 'upi', reference: 'UPI-881' });
    expect(p2.status).toBe(200);
    expect(await accountBalance(o.token, '6030')).toBe(100_000);
    expect(await accountBalance(o.token, '1300')).toBe(18_000);
    expect((await api().post(`/api/v1/reimbursements/${c.body.id}/pay`).set(auth(hr.token)).send({ method: 'upi' })).status).toBe(409);

    // HR's own claim: HR cannot approve or reject it.
    const own = await api().post('/api/v1/reimbursements').set(auth(hr.token)).send({ category: 'food', expenseDate: dayOffset(-1), description: 'Team lunch', amountMinor: 50_000 });
    expect(own.status).toBe(201);
    await upload(hr.token, own.body.id);
    expect((await api().post(`/api/v1/reimbursements/${own.body.id}/approve`).set(auth(hr.token)).send({ payout: 'direct' })).status).toBe(403);
    expect((await api().post(`/api/v1/reimbursements/${own.body.id}/reject`).set(auth(hr.token)).send({ note: 'Nope' })).status).toBe(403);
    const rej = await api().post(`/api/v1/reimbursements/${own.body.id}/reject`).set(auth(o.token)).send({ note: 'Team lunch is not covered' });
    expect(rej.status).toBe(200);
    expect(rej.body.status).toBe('rejected');

    // Withdrawal by the claimant.
    const w = await api().post('/api/v1/reimbursements').set(auth(asha.token)).send({ category: 'phone_internet', expenseDate: dayOffset(-1), description: 'Recharge', amountMinor: 29_900 });
    expect((await api().post(`/api/v1/reimbursements/${w.body.id}/cancel`).set(auth(asha.token)).send({})).body.status).toBe('cancelled');

    // Another organisation sees nothing.
    const other = await businessOrg();
    expect((await api().get(`/api/v1/reimbursements/${c.body.id}`).set(auth(other.token))).status).toBe(404);
    expect((await api().get('/api/v1/reimbursements').set(auth(other.token))).body.items).toHaveLength(0);
    expect((await tb(o.token)).totals.balanced).toBe(true);
  });

  it('without the Documents module the approver confirms the paper bill in a note', async () => {
    const o = await businessOrg();
    const asha = await staff(o, 'employee_self_service', 'Asha K');
    await runWithTenant({ organizationId: o.orgId }, () => db().moduleEntitlement.updateMany({ where: { moduleId: 'documents' }, data: { status: 'deactivated' } }));
    const c = await api().post('/api/v1/reimbursements').set(auth(asha.token)).send({ category: 'local_conveyance', expenseDate: dayOffset(-1), description: 'Auto to the bank', amountMinor: 18_000 });
    expect(c.status).toBe(201);
    const noNote = await api().post(`/api/v1/reimbursements/${c.body.id}/approve`).set(auth(o.token)).send({ payout: 'direct' });
    expect(noNote.status).toBe(422);
    expect(noNote.body.error.details.fields.note).toBeTruthy();
    const ok = await api().post(`/api/v1/reimbursements/${c.body.id}/approve`).set(auth(o.token)).send({ payout: 'direct', note: 'Original bill seen and filed' });
    expect(ok.status).toBe(200);
    expect(ok.body.status).toBe('approved');
  });
});

describe('performance reviews', () => {
  it('self review → reviewer → HR final, visible only to the people involved', async () => {
    const o = await businessOrg();
    const emp = await staff(o, 'employee_self_service', 'Asha K');
    const mgr = await staff(o, 'branch_manager', 'Kumar Manager');
    const peer = await staff(o, 'employee_self_service', 'Ravi M');

    expect((await api().post('/api/v1/reviews/cycles').set(auth(emp.token)).send({})).status).toBe(403);
    const cyc = await api().post('/api/v1/reviews/cycles').set(auth(o.token)).send({
      name: 'FY 2026-27 H1', periodFrom: '2026-04-01', periodTo: '2026-09-30',
      items: [{ title: 'Billing accuracy', kind: 'goal', weight: 60 }, { title: 'Customer service', kind: 'competency' }],
    });
    expect(cyc.status).toBe(201);
    expect(cyc.body.items.map((i: { key: string }) => i.key)).toEqual(['g1', 'c1']);
    // Nobody reviews themselves.
    expect((await api().post(`/api/v1/reviews/cycles/${cyc.body.id}/assign`).set(auth(o.token)).send({ assignments: [{ employeeId: emp.employeeId, reviewerUserId: emp.userId }] })).status).toBe(422);
    const as = await api().post(`/api/v1/reviews/cycles/${cyc.body.id}/assign`).set(auth(o.token)).send({ assignments: [{ employeeId: emp.employeeId, reviewerUserId: mgr.userId }] });
    expect(as.body.created).toBe(1);

    const mine = await api().get('/api/v1/reviews').set(auth(emp.token));
    expect(mine.body.items).toHaveLength(1);
    const rid = mine.body.items[0].id as string;
    expect((await api().get(`/api/v1/reviews/${rid}`).set(auth(peer.token))).status).toBe(404);
    expect((await api().get('/api/v1/reviews?scope=all').set(auth(peer.token))).body.items).toHaveLength(0);

    // Reviewer cannot write before the self review is in, nor see the draft.
    expect((await api().put(`/api/v1/reviews/${rid}/manager`).set(auth(mgr.token)).send({ ratings: [] })).status).toBe(409);
    expect((await api().put(`/api/v1/reviews/${rid}/self`).set(auth(emp.token)).send({ ratings: [{ key: 'g1', rating: 4, comment: 'Zero voids in Q2' }], summary: 'Draft' })).status).toBe(200);
    expect((await api().get(`/api/v1/reviews/${rid}`).set(auth(mgr.token))).body.review.self).toBeUndefined();
    // Submitting needs every item rated; ratings are 1–5.
    expect((await api().put(`/api/v1/reviews/${rid}/self`).set(auth(emp.token)).send({ ratings: [{ key: 'g1', rating: 4 }], submit: true })).status).toBe(422);
    expect((await api().put(`/api/v1/reviews/${rid}/self`).set(auth(emp.token)).send({ ratings: [{ key: 'g1', rating: 6 }, { key: 'c1', rating: 3 }], submit: true })).status).toBe(422);
    expect((await api().put(`/api/v1/reviews/${rid}/self`).set(auth(mgr.token)).send({ ratings: [] })).status).toBe(403);
    const self = await api().put(`/api/v1/reviews/${rid}/self`).set(auth(emp.token)).send({ ratings: [{ key: 'g1', rating: 4 }, { key: 'c1', rating: 5 }], summary: 'Good half', submit: true });
    expect(self.body.status).toBe('manager_review');
    expect((await api().put(`/api/v1/reviews/${rid}/self`).set(auth(emp.token)).send({ ratings: [] })).status).toBe(409);

    const team = await api().get('/api/v1/reviews?scope=team').set(auth(mgr.token));
    expect(team.body.items[0].self.summary).toBe('Good half');
    expect((await api().put(`/api/v1/reviews/${rid}/manager`).set(auth(mgr.token)).send({ ratings: [{ key: 'g1', rating: 4 }, { key: 'c1', rating: 4 }], submit: true })).status).toBe(422);
    const m = await api().put(`/api/v1/reviews/${rid}/manager`).set(auth(mgr.token)).send({ ratings: [{ key: 'g1', rating: 4 }, { key: 'c1', rating: 4 }], overallRating: 4, summary: 'Reliable', submit: true });
    expect(m.body.status).toBe('hr_review');
    // Until it is final the employee does not see the reviewer's part.
    expect((await api().get(`/api/v1/reviews/${rid}`).set(auth(emp.token))).body.review.manager).toBeUndefined();

    expect((await api().post(`/api/v1/reviews/${rid}/finalize`).set(auth(mgr.token)).send({ finalRating: 4 })).status).toBe(403);
    const fin = await api().post(`/api/v1/reviews/${rid}/finalize`).set(auth(o.token)).send({ finalRating: 4, finalComment: 'Meets expectations' });
    expect(fin.status).toBe(200);
    const seen = (await api().get(`/api/v1/reviews/${rid}`).set(auth(emp.token))).body.review;
    expect(seen.finalRating).toBe(4);
    expect(seen.manager.summary).toBe('Reliable');

    expect((await api().post(`/api/v1/reviews/cycles/${cyc.body.id}/close`).set(auth(o.token))).status).toBe(200);
    const other = await businessOrg();
    expect((await api().get(`/api/v1/reviews/${rid}`).set(auth(other.token))).status).toBe(404);
  });
});

describe('exit and full-and-final settlement', () => {
  it('computes salary, encashment, notice recovery, gratuity and advance; approves, pays and excludes from payroll', async () => {
    const o = await businessOrg();
    const asha = await staff(o, 'employee_self_service', 'Asha K');
    await runWithTenant({ organizationId: o.orgId }, async () => {
      await db().employeeLeaveBalance.updateMany({ where: { employeeId: asha.employeeId, leaveType: 'earned' }, data: { balanceMilli: 10_000 } });
    });
    expect((await api().post('/api/v1/payroll/advances').set(auth(o.token)).send({ employeeId: asha.employeeId, amountMinor: 500_000, monthlyRecoveryMinor: 100_000, method: 'cash' })).status).toBe(201);

    const lwd = dayOffset(-2);
    const noticeDate = dayOffset(-12);
    expect((await api().post('/api/v1/exits').set(auth(asha.token)).send({ employeeId: asha.employeeId, type: 'resignation', noticeDate, lastWorkingDay: lwd, reason: 'Moving city' })).status).toBe(403);
    expect((await api().post('/api/v1/exits').set(auth(o.token)).send({ employeeId: asha.employeeId, type: 'resignation', noticeDate: lwd, lastWorkingDay: noticeDate, reason: 'Moving city' })).status).toBe(422);
    const x = await api().post('/api/v1/exits').set(auth(o.token)).send({ employeeId: asha.employeeId, type: 'resignation', noticeDate, lastWorkingDay: lwd, reason: 'Moving city' });
    expect(x.status).toBe(201);
    expect(x.body.noticePeriodDays).toBe(30);
    expect(x.body.shortfallDays).toBe(20);
    expect((await api().post('/api/v1/exits').set(auth(o.token)).send({ employeeId: asha.employeeId, type: 'resignation', noticeDate, lastWorkingDay: lwd, reason: 'Again' })).status).toBe(409);
    expect((await api().get(`/api/v1/employees/${asha.employeeId}`).set(auth(o.token))).body.employee.status).toBe('on_notice');

    // Approval before computing is refused.
    expect((await api().post(`/api/v1/exits/${x.body.id}/approve`).set(auth(o.token))).status).toBe(409);
    const c = await api().post(`/api/v1/exits/${x.body.id}/compute`).set(auth(o.token)).send({});
    expect(c.status).toBe(200);
    const codes = (lines: { code: string; amountMinor: number }[]) => Object.fromEntries(lines.map((l) => [l.code, l.amountMinor]));
    const e = codes(c.body.earnings), d = codes(c.body.deductions);
    expect(e.SALARY).toBeGreaterThan(0);
    expect(c.body.gratuity.eligible).toBe(true);
    expect(c.body.gratuity.countedYears).toBeGreaterThanOrEqual(7);
    expect(e.GRATUITY).toBe(c.body.gratuity.amountMinor);
    expect(c.body.leaveEncashment.daysMilli).toBe(10_000);
    expect(e.LEAVE_ENC).toBeGreaterThan(0);
    expect(d.NOTICE_REC).toBeGreaterThan(0);
    expect(d.ADV).toBe(500_000);
    expect(c.body.netMinor).toBe(c.body.grossMinor - c.body.totalDeductionsMinor);

    // Waiving the notice recovery removes the line.
    const w = await api().post(`/api/v1/exits/${x.body.id}/compute`).set(auth(o.token)).send({ waiveNoticeRecovery: true });
    expect(codes(w.body.deductions).NOTICE_REC).toBeUndefined();
    expect(w.body.netMinor).toBe(c.body.netMinor + d.NOTICE_REC);

    // A payroll run for the final month leaves her out.
    const run = await api().post('/api/v1/payroll/runs').set(auth(o.token)).send({ period: lwd.slice(0, 7) });
    if (run.status === 201) {
      const detail = await api().get(`/api/v1/payroll/runs/${run.body.id}`).set(auth(o.token));
      expect(detail.body.payslips.some((p: { employeeId: string }) => p.employeeId === asha.employeeId)).toBe(false);
    }

    expect((await api().post(`/api/v1/exits/${x.body.id}/approve`).set(auth(asha.token))).status).toBe(403);
    const ap = await api().post(`/api/v1/exits/${x.body.id}/approve`).set(auth(o.token));
    expect(ap.status).toBe(200);
    expect((await api().post(`/api/v1/exits/${x.body.id}/cancel`).set(auth(o.token)).send({ reason: 'Changed mind' })).status).toBe(409);
    expect(await accountBalance(o.token, '6050')).toBe(e.GRATUITY);
    expect(await accountBalance(o.token, '1150')).toBe(0);
    const key = randomUUID();
    const pay = await api().post(`/api/v1/exits/${x.body.id}/pay`).set(auth(o.token)).set('idempotency-key', key).send({ method: 'bank', reference: 'NEFT-1' });
    expect(pay.status).toBe(200);
    expect((await api().post(`/api/v1/exits/${x.body.id}/pay`).set(auth(o.token)).set('idempotency-key', key).send({ method: 'bank' })).status).toBe(200);
    expect((await api().post(`/api/v1/exits/${x.body.id}/pay`).set(auth(o.token)).send({ method: 'bank' })).status).toBe(409);
    expect(await accountBalance(o.token, '2300')).toBe(0);
    const emp = await api().get(`/api/v1/employees/${asha.employeeId}`).set(auth(o.token));
    expect(emp.body.employee.status).toBe('exited');
    expect((await api().get('/api/v1/payroll/advances').set(auth(o.token))).body.items[0].status).toBe('closed');
    // No attendance after the last working day.
    expect((await api().post('/api/v1/attendance').set(auth(o.token)).send({ date: dayOffset(0), entries: [{ employeeId: asha.employeeId, status: 'present' }] })).status).toBe(422);
    const stmt = await api().get(`/api/v1/exits/${x.body.id}`).set(auth(o.token));
    expect(stmt.body.exit.status).toBe('paid');
    expect(stmt.body.company.name).toBeTruthy();
    expect((await tb(o.token)).totals.balanced).toBe(true);
    const other = await businessOrg();
    expect((await api().get(`/api/v1/exits/${x.body.id}`).set(auth(other.token))).status).toBe(404);
  });

  it('settlement rules are configurable; termination pays notice in lieu; short service gets no gratuity; withdrawal restores the employee', async () => {
    const o = await businessOrg();
    const p = await api().get('/api/v1/exits/policy').set(auth(o.token));
    expect(p.body.policy.gratuity.eligibilityYears).toBe(5);
    const policy = { ...p.body.policy, noticePay: { ...p.body.policy.noticePay, defaultNoticeDays: 60 }, gratuity: { ...p.body.policy.gratuity, enabled: false } };
    expect((await api().put('/api/v1/exits/policy').set(auth(o.token)).send({ ...policy, gratuity: { ...policy.gratuity, daysPerYear: 0 } })).status).toBe(422);
    expect((await api().put('/api/v1/exits/policy').set(auth(o.token)).send(policy)).body.version).toBe(1);

    const emp = await api().post('/api/v1/employees').set(auth(o.token)).send({ name: 'Short Stay', joinDate: dayOffset(-200), designation: 'Helper', department: 'Store', branchId: o.branchId, monthlyCtcMinor: 1_500_000 });
    const t = await api().post('/api/v1/exits').set(auth(o.token)).send({ employeeId: emp.body.id, type: 'termination', noticeDate: dayOffset(-1), lastWorkingDay: dayOffset(-1), reason: 'Misconduct' });
    expect(t.body.noticePeriodDays).toBe(60);
    const c = await api().post(`/api/v1/exits/${t.body.id}/compute`).set(auth(o.token)).send({ adjustments: [{ name: 'Uniform recovery', kind: 'deduction', amountMinor: 50_000 }] });
    expect(c.status).toBe(200);
    const e = Object.fromEntries(c.body.earnings.map((l: { code: string; amountMinor: number }) => [l.code, l.amountMinor]));
    expect(e.NOTICE_PAY).toBeGreaterThan(0);
    expect(e.GRATUITY).toBeUndefined();
    expect(c.body.deductions.some((l: { name: string }) => l.name === 'Uniform recovery')).toBe(true);

    const cancel = await api().post(`/api/v1/exits/${t.body.id}/cancel`).set(auth(o.token)).send({ reason: 'Resolved after inquiry' });
    expect(cancel.body.status).toBe('cancelled');
    const back = await api().get(`/api/v1/employees/${emp.body.id}`).set(auth(o.token));
    expect(back.body.employee.status).toBe('active');
    expect(back.body.employee.exitDate).toBeNull();
  });
});
