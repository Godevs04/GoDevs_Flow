import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { api, auth, businessOrg, login, PASSWORD, roleId, useDatabase } from './helpers';

useDatabase();

const tb = async (token: string) => (await api().get('/api/v1/financials/trial-balance').set(auth(token))).body.totals.balanced;
const local = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

async function user(owner: string, role: string) {
  const email = `${role}-${randomUUID().slice(0, 6)}@example.test`;
  const u = await api().post('/api/v1/users').set(auth(owner)).send({ name: `User ${role}`, email, password: PASSWORD, roleIds: [await roleId(owner, role)], branchAccess: { all: true, branchIds: [] } });
  if (u.status !== 201) throw new Error(JSON.stringify(u.body));
  return { id: u.body._id as string, token: await login(email) };
}

/** A clinic with one doctor working every day 09:00–13:00 in 15-minute slots. */
async function clinic() {
  const o = await businessOrg();
  const emp = await api().post('/api/v1/employees').set(auth(o.token)).send({ name: 'Dr. R. Lakshmi', joinDate: '2024-01-10', designation: 'Physician', department: 'Clinic', monthlyCtcMinor: 9_000_000 });
  expect(emp.status).toBe(201);
  const doctor = await api().post('/api/v1/clinic/doctors').set(auth(o.token)).send({
    employeeId: emp.body._id, branchId: o.branchId, specialty: 'General medicine', registrationNo: 'TNMC 61234', consultationFeeMinor: 40_000, followUpFeeMinor: 20_000, followUpDays: 7, slotMinutes: 15,
    schedule: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start: '09:00', end: '13:00' })),
  });
  expect(doctor.status).toBe(201);
  const pt = await api().post('/api/v1/clinic/patients').set(auth(o.token)).send({ name: 'Selvi Ramesh', phone: '9840011223', gender: 'female', dob: '1986-04-12', bloodGroup: 'B+', allergies: ['Penicillin'] });
  expect(pt.status).toBe(201);
  return { o, emp: emp.body, doctor: doctor.body, patient: pt.body };
}

describe('clinic', () => {
  it('registers a patient with an MRN linked to a CRM customer, and refuses double booking', async () => {
    const { o, doctor, patient } = await clinic();
    expect(patient.mrn).toBe('MRN-000001');
    const cust = await api().get(`/api/v1/customers/${patient.customerId}`).set(auth(o.token));
    expect(cust.status).toBe(200);
    const second = await api().post('/api/v1/clinic/patients').set(auth(o.token)).send({ name: 'Manoj K', phone: '9840099887' });
    expect(second.body.mrn).toBe('MRN-000002');
    // a PATCH only touches what it sends (no schema defaults wiping the schedule or allergies)
    const fee = await api().patch(`/api/v1/clinic/doctors/${doctor._id}`).set(auth(o.token)).send({ consultationFeeMinor: 45_000 });
    expect(fee.body.schedule).toHaveLength(7);
    expect(fee.body.followUpDays).toBe(7);
    const ph = await api().patch(`/api/v1/clinic/patients/${patient._id}`).set(auth(o.token)).send({ phone: '9840011224' });
    expect(ph.body.allergies).toEqual(['Penicillin']);
    await api().patch(`/api/v1/clinic/doctors/${doctor._id}`).set(auth(o.token)).send({ consultationFeeMinor: 40_000 });

    const tomorrow = new Date(Date.now() + 86_400_000);
    const day = local(tomorrow);
    const slots = await api().get(`/api/v1/clinic/day?day=${day}`).set(auth(o.token));
    expect(slots.status).toBe(200);
    expect(slots.body.lanes[0].slots).toHaveLength(16);
    const nine = new Date(`${day}T09:00:00`).toISOString();
    const book = await api().post('/api/v1/clinic/appointments').set(auth(o.token)).send({ branchId: o.branchId, patientId: patient._id, doctorId: doctor._id, start: nine, purpose: 'Fever for 3 days' });
    expect(book.status).toBe(201);
    expect(book.body.status).toBe('booked');
    // same slot, another patient: refused by the unique slot key
    const clash = await api().post('/api/v1/clinic/appointments').set(auth(o.token)).send({ branchId: o.branchId, patientId: second.body._id, doctorId: doctor._id, start: nine });
    expect(clash.status).toBe(409);
    // concurrent attempts on one slot: exactly one wins
    const ten = new Date(`${day}T10:00:00`).toISOString();
    const race = await Promise.all([patient._id, second.body._id].map((p) => api().post('/api/v1/clinic/appointments').set(auth(o.token)).send({ branchId: o.branchId, patientId: p, doctorId: doctor._id, start: ten })));
    expect(race.map((r) => r.status).sort()).toEqual([201, 409]);
    // not a slot in the schedule
    const off = await api().post('/api/v1/clinic/appointments').set(auth(o.token)).send({ branchId: o.branchId, patientId: patient._id, doctorId: doctor._id, start: new Date(`${day}T09:07:00`).toISOString() });
    expect(off.status).toBe(422);
    const evening = await api().post('/api/v1/clinic/appointments').set(auth(o.token)).send({ branchId: o.branchId, patientId: patient._id, doctorId: doctor._id, start: new Date(`${day}T18:00:00`).toISOString() });
    expect(evening.status).toBe(422);
    // a no-show frees the slot for someone else
    expect((await api().post(`/api/v1/clinic/visits/${book.body._id}/status`).set(auth(o.token)).send({ status: 'no_show' })).status).toBe(200);
    const rebook = await api().post('/api/v1/clinic/appointments').set(auth(o.token)).send({ branchId: o.branchId, patientId: second.body._id, doctorId: doctor._id, start: nine });
    expect(rebook.status).toBe(201);
    // a no-show cannot be marked arrived
    expect((await api().post(`/api/v1/clinic/visits/${book.body._id}/status`).set(auth(o.token)).send({ status: 'arrived' })).status).toBe(409);
  });

  it('runs a walk-in through the queue, consultation and one GST invoice, keeping clinical notes from reception', async () => {
    const { o, doctor, patient } = await clinic();
    const settings = await api().put('/api/v1/clinic/settings').set(auth(o.token)).send({ consultationTaxRate: 0, consultationSac: '999312', defaultSlotMinutes: 15 });
    expect(settings.status).toBe(200);
    const lab = await api().post('/api/v1/clinic/services').set(auth(o.token)).send({ name: 'Complete blood count', priceMinor: 35_000, taxRate: 0, type: 'lab' });
    const dressing = await api().post('/api/v1/clinic/services').set(auth(o.token)).send({ name: 'Wound dressing', priceMinor: 11_800, taxRate: 1800, type: 'procedure' });
    expect(lab.status).toBe(201);

    const reception = await user(o.token, 'clinic_reception');
    const doc = await user(o.token, 'doctor');

    const w1 = await api().post('/api/v1/clinic/walk-ins').set(auth(reception.token)).send({ branchId: o.branchId, patientId: patient._id, doctorId: doctor._id, purpose: 'Cough' });
    expect(w1.status).toBe(201);
    expect(w1.body.token).toBe(1);
    expect(w1.body.status).toBe('arrived');
    const again = await api().post('/api/v1/clinic/walk-ins').set(auth(reception.token)).send({ branchId: o.branchId, patientId: patient._id, doctorId: doctor._id });
    expect(again.status).toBe(409);

    // reception cannot open or write the clinical record
    expect((await api().get(`/api/v1/clinic/visits/${w1.body._id}/record`).set(auth(reception.token))).status).toBe(403);
    expect((await api().post(`/api/v1/clinic/visits/${w1.body._id}/consult`).set(auth(reception.token))).status).toBe(403);
    expect((await api().get(`/api/v1/clinic/patients/${patient._id}/records`).set(auth(reception.token))).status).toBe(403);
    // the doctor cannot bill
    expect((await api().post(`/api/v1/clinic/visits/${w1.body._id}/bill`).set(auth(doc.token)).send({ preview: true })).status).toBe(403);

    // saving before the consultation starts is refused
    expect((await api().put(`/api/v1/clinic/visits/${w1.body._id}/record`).set(auth(doc.token)).send({ complaints: 'x' })).status).toBe(409);
    const start = await api().post(`/api/v1/clinic/visits/${w1.body._id}/consult`).set(auth(doc.token));
    expect(start.status).toBe(200);
    expect(start.body.visit.status).toBe('in_consultation');
    const saved = await api().put(`/api/v1/clinic/visits/${w1.body._id}/record`).set(auth(doc.token)).send({
      vitals: { bpSystolic: 128, bpDiastolic: 84, pulse: 88, tempDeciC: 381, spo2: 97, weightGrams: 62_500 },
      complaints: 'Dry cough and fever for three days', diagnosis: 'Acute upper respiratory infection', notes: 'Chest clear on auscultation',
      prescription: [{ drug: 'Paracetamol 650 mg', dose: '1 tab', frequency: '1-0-1', duration: '3 days', instructions: 'After food' }],
      orders: [{ productId: lab.body._id }, { productId: dressing.body._id }], finalise: true,
    });
    expect(saved.status).toBe(200);
    expect(saved.body.visit.status).toBe('completed');
    expect(saved.body.record.status).toBe('final');
    // finalised records are not edited; addenda only
    expect((await api().put(`/api/v1/clinic/visits/${w1.body._id}/record`).set(auth(doc.token)).send({ diagnosis: 'changed' })).status).toBe(409);
    expect((await api().post(`/api/v1/clinic/visits/${w1.body._id}/record/addenda`).set(auth(doc.token)).send({ text: 'CBC normal on review' })).status).toBe(201);

    // reception sees the visit and what to bill, never the notes
    const desk = await api().get(`/api/v1/clinic/visits/${w1.body._id}`).set(auth(reception.token));
    expect(desk.status).toBe(200);
    expect(desk.body.orders.map((x: { name: string }) => x.name).sort()).toEqual(['Complete blood count', 'Wound dressing']);
    expect(JSON.stringify(desk.body)).not.toContain('respiratory');
    const profile = await api().get(`/api/v1/clinic/patients/${patient._id}`).set(auth(reception.token));
    expect(JSON.stringify(profile.body)).not.toContain('respiratory');

    // the doctor's views are audited
    const view = await api().get(`/api/v1/clinic/visits/${w1.body._id}/record`).set(auth(doc.token));
    expect(view.body.record.diagnosis).toBe('Acute upper respiratory infection');
    await api().get(`/api/v1/clinic/patients/${patient._id}/records`).set(auth(doc.token));
    const log = await api().get('/api/v1/audit-logs?limit=100').set(auth(o.token));
    const viewed = log.body.items.filter((e: { action: string }) => e.action === 'clinical_record.viewed');
    expect(viewed.length).toBeGreaterThanOrEqual(3);

    // one invoice: consultation ₹400 (0%), CBC ₹350 (0%), dressing ₹118 incl. 18%
    const q = await api().post(`/api/v1/clinic/visits/${w1.body._id}/bill`).set(auth(reception.token)).send({ preview: true });
    expect(q.status).toBe(200);
    expect(q.body.totalMinor).toBe(86_800);
    expect(q.body.taxMinor).toBe(1_800);
    const key = randomUUID();
    const bill = await api().post(`/api/v1/clinic/visits/${w1.body._id}/bill`).set(auth(reception.token)).set('idempotency-key', key).send({ payments: [{ method: 'upi', amountMinor: 86_800, reference: 'UTR1' }] });
    expect(bill.status).toBe(201);
    expect(bill.body.lines).toHaveLength(3);
    expect(bill.body.lines[0].name).toContain('Consultation — Dr. R. Lakshmi');
    expect(bill.body.lines[0].hsn).toBe('999312');
    expect(bill.body.customerId).toBe(patient.customerId);
    expect(bill.body.status).toBe('paid');
    const retry = await api().post(`/api/v1/clinic/visits/${w1.body._id}/bill`).set(auth(reception.token)).set('idempotency-key', key).send({ payments: [{ method: 'upi', amountMinor: 86_800 }] });
    expect(retry.body._id).toBe(bill.body._id);
    expect((await api().post(`/api/v1/clinic/visits/${w1.body._id}/bill`).set(auth(reception.token)).send({ payments: [] })).status).toBe(409);
    expect(await tb(o.token)).toBe(true);

    // a second visit within the follow-up window is charged the follow-up fee
    const w2 = await api().post('/api/v1/clinic/walk-ins').set(auth(reception.token)).send({ branchId: o.branchId, patientId: patient._id, doctorId: doctor._id });
    expect(w2.body.token).toBe(2);
    const q2 = await api().post(`/api/v1/clinic/visits/${w2.body._id}/bill`).set(auth(reception.token)).send({ preview: true });
    expect(q2.body.followUp).toBe(true);
    expect(q2.body.totalMinor).toBe(20_000);

    const report = await api().get('/api/v1/clinic/reports').set(auth(o.token));
    expect(report.status).toBe(200);
    const row = report.body.doctors.find((d: { name: string }) => d.name === 'Dr. R. Lakshmi');
    expect(row.walkIns).toBe(2);
    expect(row.completed).toBe(1);
    expect(row.revenueMinor).toBe(86_800);
    expect(report.body.services.find((s: { name: string }) => s.name === 'Consultation fees').revenueMinor).toBe(40_000);
  });

  it('keeps clinic data inside its organisation and needs the module', async () => {
    const { o, patient, doctor } = await clinic();
    const other = await businessOrg();
    expect((await api().get(`/api/v1/clinic/patients/${patient._id}`).set(auth(other.token))).status).toBe(404);
    expect((await api().get('/api/v1/clinic/patients').set(auth(other.token))).body.items).toHaveLength(0);
    expect((await api().get('/api/v1/clinic/doctors').set(auth(other.token))).body.items).toHaveLength(0);
    const cross = await api().post('/api/v1/clinic/walk-ins').set(auth(other.token)).send({ branchId: other.branchId, patientId: patient._id, doctorId: doctor._id });
    expect(cross.status).toBe(404);
    void o;
  });
});
