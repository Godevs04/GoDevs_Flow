import { describe, expect, it } from 'vitest';
import { api, auth, businessOrg, PASSWORD, roleId, useDatabase } from './helpers';

useDatabase();

const tb = async (token: string) => (await api().get('/api/v1/financials/trial-balance').set(auth(token))).body.totals.balanced;
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

async function userWith(ownerToken: string, roleKey: string) {
  const email = `${roleKey}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.test`;
  const res = await api().post('/api/v1/users').set(auth(ownerToken)).send({ name: `User ${roleKey}`, email, password: PASSWORD, roleIds: [await roleId(ownerToken, roleKey)], branchAccess: { all: true, branchIds: [] } });
  if (res.status !== 201) throw new Error(JSON.stringify(res.body));
  return (await api().post('/api/v1/auth/login').send({ email, password: PASSWORD })).body.accessToken as string;
}

async function setup() {
  const o = await businessOrg();
  const course = await api().post('/api/v1/education/courses').set(auth(o.token)).send({
    code: 'NEET-LT', name: 'NEET long-term', feeMinor: 3_000_000, gst: { mode: 'taxable', rate: 1800, sac: '999293' },
    plan: [{ label: 'Admission', dueAfterDays: 0, amountMinor: 1_000_000 }, { label: 'Term 2', dueAfterDays: 30, amountMinor: 1_000_000 }, { label: 'Term 3', dueAfterDays: 60, amountMinor: 1_000_000 }],
  });
  expect(course.status).toBe(201);
  const batch = await api().post('/api/v1/education/batches').set(auth(o.token)).send({ branchId: o.branchId, courseId: course.body._id, code: 'NEET-M1', name: 'NEET morning', capacity: 2, startTime: '07:00', endTime: '09:00', days: [1, 2, 3, 4, 5, 6] });
  expect(batch.status).toBe(201);
  return { o, course: course.body, batch: batch.body };
}

describe('education: admissions, fees, concessions, dues and attendance', () => {
  it('admits within capacity, bills fees as GST invoices, is idempotent, and keeps the books balanced', async () => {
    const { o, course, batch } = await setup();
    const admit = (name: string, guardianPhone: string) => api().post('/api/v1/education/students').set(auth(o.token)).send({
      branchId: o.branchId, name, gender: 'female', guardian: { name: `Parent of ${name}`, relation: 'Father', phone: guardianPhone }, enrol: { batchId: batch._id, plan: { kind: 'course' } },
    });
    const a = await admit('Kavya R', '9840011111');
    expect(a.status).toBe(201);
    expect(a.body.student.admissionNo).toMatch(/^ADM\//);
    expect(a.body.enrolment.instalments).toHaveLength(3);
    // a sibling with the same guardian shares the fee payer (one CRM customer)
    const b = await admit('Arjun R', '9840011111');
    expect(b.status).toBe(201);
    expect(b.body.student.customerId).toBe(a.body.student.customerId);
    // capacity is enforced on the server
    const full = await admit('Third Student', '9840022222');
    expect(full.status).toBe(409);
    expect((await api().get(`/api/v1/education/batches/${batch._id}`).set(auth(o.token))).body.batch.enrolledCount).toBe(2);

    const enrolmentId = a.body.enrolment._id as string;
    // preview quotes the exact GST-inclusive amount
    const q = await api().post('/api/v1/education/fees/collect').set(auth(o.token)).send({ enrolmentId, amountMinor: 1_000_000, preview: true });
    expect(q.status).toBe(200);
    expect(q.body.totalMinor).toBe(1_000_000);
    expect(q.body.taxableMinor + q.body.taxMinor + q.body.roundOffMinor).toBe(1_000_000);
    expect(q.body.taxMinor).toBeGreaterThan(0);

    // short payment refused: a fee receipt is collected in full
    const short = await api().post('/api/v1/education/fees/collect').set(auth(o.token)).send({ enrolmentId, amountMinor: 1_000_000, payments: [{ method: 'cash', amountMinor: 500_000 }] });
    expect(short.status).toBe(422);

    const key = `fee-${Date.now()}`;
    const pay = () => api().post('/api/v1/education/fees/collect').set(auth(o.token)).set('idempotency-key', key).send({ enrolmentId, amountMinor: 1_200_000, payments: [{ method: 'upi', amountMinor: 1_200_000, reference: 'UPI123' }] });
    const inv = await pay();
    expect(inv.status).toBe(201);
    expect(inv.body.number).toMatch(/^INV\//);
    expect(inv.body.status).toBe('paid');
    expect(inv.body.source.kind).toBe('education_fee');
    expect(inv.body.lines).toHaveLength(2); // Admission in full + part of Term 2
    expect(inv.body.cgstMinor + inv.body.sgstMinor).toBe(inv.body.taxMinor);
    const again = await pay();
    expect(again.status).toBe(200);
    expect(again.body.number).toBe(inv.body.number);
    const prof = await api().get(`/api/v1/education/students/${a.body.student._id}`).set(auth(o.token));
    expect(prof.body.enrolments[0].paidMinor).toBe(1_200_000);
    expect(prof.body.enrolments[0].instalments.map((i: { paidMinor: number }) => i.paidMinor)).toEqual([1_000_000, 200_000, 0]);
    expect(prof.body.invoices).toHaveLength(1);

    // over-collection is refused
    const over = await api().post('/api/v1/education/fees/collect').set(auth(o.token)).send({ enrolmentId, amountMinor: 1_900_000, payments: [{ method: 'cash', amountMinor: 1_900_000 }] });
    expect(over.status).toBe(422);

    const gst = await api().get('/api/v1/financials/gst').set(auth(o.token));
    expect(gst.body.outputTaxMinor).toBe(inv.body.taxMinor);
    expect(await tb(o.token)).toBe(true);

    const rep = await api().get('/api/v1/education/reports/collections').set(auth(o.token));
    expect(rep.body.totalMinor).toBe(1_200_000);
    expect(rep.body.byCourse[0].name).toBe(course.name);

    // voiding the fee invoice restores the dues it had paid
    expect((await api().post(`/api/v1/sales/${inv.body._id}/void`).set(auth(o.token)).send({ reason: 'Collected from the wrong student' })).status).toBe(200);
    const after = await api().get(`/api/v1/education/students/${a.body.student._id}`).set(auth(o.token));
    expect(after.body.enrolments[0].paidMinor).toBe(0);
    expect(after.body.enrolments[0].instalments.map((i: { paidMinor: number }) => i.paidMinor)).toEqual([0, 0, 0]);
    expect(await tb(o.token)).toBe(true);
  });

  it('applies concessions with approval only, ages dues, and records attendance', async () => {
    const { o, batch } = await setup();
    const exempt = await api().post('/api/v1/education/courses').set(auth(o.token)).send({ code: 'SCH-12', name: 'Class 12 tuition', feeMinor: 1_200_000, gst: { mode: 'exempt' } });
    expect(exempt.status).toBe(201);
    const s = await api().post('/api/v1/education/students').set(auth(o.token)).send({ branchId: o.branchId, name: 'Meena K', phone: '9790033333', enrol: { batchId: batch._id, plan: { kind: 'custom', instalments: [{ label: 'First', dueDate: '2026-01-05', amountMinor: 1_500_000 }, { label: 'Second', dueDate: '2099-01-05', amountMinor: 1_500_000 }] } } });
    expect(s.status).toBe(201);
    const badPlan = await api().post('/api/v1/education/students').set(auth(o.token)).send({ branchId: o.branchId, name: 'Bad Plan', phone: '9790044444', enrol: { batchId: batch._id, plan: { kind: 'custom', instalments: [{ label: 'Only', dueDate: '2026-01-05', amountMinor: 100 }] } } });
    expect(badPlan.status).toBe(422);
    const enrolmentId = s.body.enrolment._id as string;

    const cashier = await userWith(o.token, 'cashier');
    const denied = await api().post(`/api/v1/education/enrolments/${enrolmentId}/concession`).set(auth(cashier)).send({ kind: 'scholarship', amountMinor: 300_000, reason: 'Merit scholarship' });
    expect(denied.status).toBe(403);
    const ok = await api().post(`/api/v1/education/enrolments/${enrolmentId}/concession`).set(auth(o.token)).send({ kind: 'scholarship', amountMinor: 300_000, reason: 'Merit scholarship' });
    expect(ok.status).toBe(200);
    expect(ok.body.netFeeMinor).toBe(2_700_000);
    expect(ok.body.instalments.map((i: { amountMinor: number }) => i.amountMinor)).toEqual([1_500_000, 1_200_000]);

    // the cashier can collect at the counter
    const paid = await api().post('/api/v1/education/fees/collect').set(auth(cashier)).send({ enrolmentId, amountMinor: 500_000, payments: [{ method: 'cash', amountMinor: 500_000 }] });
    expect(paid.status).toBe(201);

    const dues = await api().get('/api/v1/education/dues').set(auth(o.token));
    const row = dues.body.rows.find((r: { enrolmentId: string }) => r.enrolmentId === enrolmentId);
    expect(row.overdueMinor).toBe(1_000_000);
    expect(row.buckets.notDue).toBe(1_200_000);
    expect(row.daysOverdue).toBeGreaterThan(90);
    expect(row.buckets.d90p).toBe(1_000_000);

    // attendance: bulk mark, no future dates, only enrolled students
    const studentId = s.body.student._id as string;
    const mark = await api().put(`/api/v1/education/batches/${batch._id}/attendance`).set(auth(o.token)).send({ date: today(), topic: 'Kinematics', marks: [{ studentId, status: 'present' }] });
    expect(mark.status).toBe(200);
    const remark = await api().put(`/api/v1/education/batches/${batch._id}/attendance`).set(auth(o.token)).send({ date: today(), marks: [{ studentId, status: 'late' }] });
    expect(remark.status).toBe(200);
    const future = await api().put(`/api/v1/education/batches/${batch._id}/attendance`).set(auth(o.token)).send({ date: '2099-01-01', marks: [{ studentId, status: 'present' }] });
    expect(future.status).toBe(422);
    const stranger = await api().put(`/api/v1/education/batches/${batch._id}/attendance`).set(auth(o.token)).send({ date: today(), marks: [{ studentId: o.branchId, status: 'present' }] });
    expect(stranger.status).toBe(422);
    const sheet = await api().get(`/api/v1/education/batches/${batch._id}/attendance?date=${today()}`).set(auth(o.token));
    expect(sheet.body.students[0].status).toBe('late');
    const reg = await api().get(`/api/v1/education/batches/${batch._id}/register`).set(auth(o.token));
    expect(reg.body.rows[0].rate).toBe(10_000);
    const strength = await api().get('/api/v1/education/reports/batches').set(auth(o.token));
    expect(strength.body.items[0]).toMatchObject({ enrolled: 1, capacity: 2, attendanceRate: 10_000 });

    // leaving the batch: the seat is freed and later collection is refused
    const drop = await api().post(`/api/v1/education/enrolments/${enrolmentId}/drop`).set(auth(o.token)).send({ reason: 'Moved to Chennai' });
    expect(drop.status).toBe(200);
    expect((await api().post(`/api/v1/education/enrolments/${enrolmentId}/drop`).set(auth(o.token)).send({ reason: 'Again' })).status).toBe(409);
    expect((await api().post('/api/v1/education/fees/collect').set(auth(o.token)).send({ enrolmentId, amountMinor: 100, payments: [{ method: 'cash', amountMinor: 100 }] })).status).toBe(409);
    expect((await api().get(`/api/v1/education/batches/${batch._id}`).set(auth(o.token))).body.batch.enrolledCount).toBe(0);
    expect(await tb(o.token)).toBe(true);
  });

  it('keeps student records inside their organisation and needs the module permission', async () => {
    const { o, batch } = await setup();
    const s = await api().post('/api/v1/education/students').set(auth(o.token)).send({ branchId: o.branchId, name: 'Isolated One', phone: '9000000001', enrol: { batchId: batch._id } });
    expect(s.status).toBe(201);
    const other = await businessOrg();
    expect((await api().get(`/api/v1/education/students/${s.body.student._id}`).set(auth(other.token))).status).toBe(404);
    expect((await api().get('/api/v1/education/students').set(auth(other.token))).body.total).toBe(0);
    expect((await api().post('/api/v1/education/fees/collect').set(auth(other.token)).send({ enrolmentId: s.body.enrolment._id, amountMinor: 100 })).status).toBe(404);
    const store = await userWith(o.token, 'purchase_manager');
    expect((await api().get('/api/v1/education/students').set(auth(store))).status).toBe(403);
  });
});
