import { realNow } from '../clock';
import type { Api } from '../http';
import type { Doc, H, OrgSpec } from '../types';
import { rs } from '../types';

/**
 * A two-doctor family clinic: a general physician and a paediatrician, a front desk and a small lab.
 * Patient names, phones and clinical notes are synthetic. The clinic module is practice management,
 * not a certified EMR, and the demo says so on its clinical screens.
 */
export const lotusclinic: OrgSpec = {
  key: 'lotusclinic', seed: 909, name: 'Lotus Family Clinic', legalName: 'Lotus Family Clinic LLP', industry: 'healthcare', plan: 'growth',
  modules: ['pos', 'purchasing', 'accounting', 'hrm', 'payroll', 'healthcare'],
  ownerEmail: 'owner@lotusclinic.demo', ownerName: 'Senthil Kumar', phone: '0422 2544 310', email: 'desk@lotusclinic.demo', pan: 'AAJFL4471K', gstin: '33AAJFL4471K1Z4',
  address: { line1: '27, Arokiasamy Road', line2: 'R.S. Puram', city: 'Coimbatore', state: 'Tamil Nadu', postalCode: '641002' },
  upiId: 'lotusclinic@okaxis', invoiceTerms: 'Consultation and lab charges are not refundable once the service is provided. Keep this bill for insurance or reimbursement claims.',
  mainBranchName: 'R.S. Puram',
  branches: [],
  staff: [
    { name: 'Kavitha Rajan', email: 'reception@lotusclinic.demo', role: 'clinic_reception', branches: ['MAIN'] },
    { name: 'Dr. Meena Krishnan', email: 'dr.meena@lotusclinic.demo', role: 'doctor', branches: ['MAIN'] },
    { name: 'Dr. Arun Prakash', email: 'dr.arun@lotusclinic.demo', role: 'doctor', branches: ['MAIN'] },
  ],
  sellBranch: 'MAIN', sellWarehouse: 'MAIN-ST', buyWarehouse: 'MAIN-ST', cashier: 'reception@lotusclinic.demo',
  categories: ['Clinic counter'],
  products: [
    { name: 'Surgical mask (pack of 10)', cat: 'Clinic counter', price: 60, mrp: 60, cost: 28, gst: 5, hsn: '63079090', open: 60, reorder: 10 },
    { name: 'Digital thermometer', cat: 'Clinic counter', price: 220, mrp: 220, cost: 130, gst: 18, hsn: '90251990', open: 12, reorder: 3 },
    { name: 'ORS sachet orange', cat: 'Clinic counter', price: 22, mrp: 22, cost: 13, gst: 5, hsn: '30049099', unit: 'sachet', open: 120, reorder: 30 },
    { name: 'Crepe bandage 10 cm', cat: 'Clinic counter', price: 95, mrp: 95, cost: 52, gst: 12, hsn: '30059090', open: 20, reorder: 5 },
  ],
  customers: [],
  suppliers: [
    { name: 'Kovai Surgicals & Diagnostics', gstin: '33AAEFK7120M1Z8', city: 'Coimbatore', state: 'Tamil Nadu', terms: 30, supplies: ['Clinic counter'] },
  ],
  employees: [
    { name: 'Dr Meena Krishnan', designation: 'Consultant physician', department: 'Medical', ctc: 150_000, joined: '2019-06-03', gender: 'female', esi: false },
    { name: 'Dr Arun Prakash', designation: 'Consultant paediatrician', department: 'Medical', ctc: 135_000, joined: '2021-02-15', gender: 'male', esi: false },
    { name: 'Kavitha Rajan', designation: 'Front office executive', department: 'Front office', ctc: 18_000, joined: '2022-07-11', gender: 'female' },
    { name: 'Revathi Selvam', designation: 'Staff nurse', department: 'Nursing', ctc: 22_000, joined: '2021-09-20', gender: 'female' },
    { name: 'Prabhu Murugan', designation: 'Lab technician', department: 'Laboratory', ctc: 20_000, joined: '2023-01-09', gender: 'male' },
    { name: 'Lakshmi Palani', designation: 'Housekeeping', department: 'Support', ctc: 12_500, joined: '2020-03-02', gender: 'female' },
  ],
  capital: 900_000,
  expenses: [
    { day: -29, code: '6100', payee: 'Arokiasamy Road Properties', amount: 48_000, method: 'bank', note: 'Clinic premises rent' },
    { day: -18, code: '6200', payee: 'TANGEDCO', amount: 6_420, method: 'bank', note: 'Electricity' },
    { day: -9, code: '6700', payee: 'Medi-Equip Services', amount: 3_200, method: 'upi', note: 'Annual calibration of BP monitors and glucometer' },
  ],
  extra: clinicHistory,
};

// ------------------------------------------------------------------ synthetic patients and visit templates

const ADULTS: [string, 'female' | 'male', number, string[]][] = [
  ['Selvi Ramesh', 'female', 1979, ['Penicillin']], ['Manoj Kumar', 'male', 1988, []], ['Gowri Shankar', 'female', 1965, []], ['Ibrahim Abdullah', 'male', 1958, ['Sulfa drugs']],
  ['Kavya Natarajan', 'female', 1995, []], ['Rajendran Ponnusamy', 'male', 1952, []], ['Shalini Venkat', 'female', 1990, ['Dust']], ['Joseph Antony', 'male', 1961, []],
  ['Kamala Sundaram', 'female', 1956, ['Aspirin']], ['Vignesh Babu', 'male', 1993, []], ['Deepa Murali', 'female', 1984, []], ['Sathish Kannan', 'male', 1976, []],
  ['Fathima Beevi', 'female', 1969, ['Ibuprofen']], ['Arjun Mohan', 'male', 1999, []], ['Revathi Ganesan', 'female', 1972, []], ['Palanisamy K', 'male', 1949, []],
  ['Nirmala Devi', 'female', 1963, []], ['Karthik Raja', 'male', 1987, ['Peanuts']], ['Anitha Joseph', 'female', 1981, []], ['Murugesan T', 'male', 1955, []],
  ['Priya Dharshini', 'female', 1997, []], ['Suresh Babu', 'male', 1970, []], ['Lalitha Ramachandran', 'female', 1959, []], ['Gopinath S', 'male', 1983, []],
  ['Meenakshi Sundar', 'female', 1975, ['Penicillin']], ['Dinesh Kumar', 'male', 1991, []], ['Sangeetha R', 'female', 1986, []], ['Balasubramanian V', 'male', 1947, []],
  ['Uma Shankar', 'female', 1968, []], ['Ramesh Chandran', 'male', 1978, []], ['Jayanthi Mani', 'female', 1962, []], ['Aravind Swamy', 'male', 1994, []],
];
const CHILDREN: [string, 'female' | 'male', number, string[], number][] = [
  ['Aadhya Manoj', 'female', 2021, [], 1], ['Kavin Vignesh', 'male', 2019, [], 9], ['Diya Karthik', 'female', 2022, ['Egg'], 17], ['Rithvik Gopinath', 'male', 2018, [], 23],
  ['Nila Dinesh', 'female', 2023, [], 25], ['Yazhini Sathish', 'female', 2017, [], 11], ['Harish Ramesh', 'male', 2020, [], 29], ['Mithran Arjun', 'male', 2024, [], 13],
  ['Thanvi Aravind', 'female', 2016, [], 31], ['Sai Krishna', 'male', 2015, ['Cow milk protein'], 1], ['Ishaan Joseph', 'male', 2022, [], 7], ['Anika Murali', 'female', 2020, [], 10],
  ['Vihaan Suresh', 'male', 2019, [], 21], ['Mahathi Gowri', 'female', 2018, [], 2], ['Advik Kannan', 'male', 2023, [], 11], ['Saanvi Uma', 'female', 2021, [], 28],
];
/** Walk-in adults first seen during the month (registered at the desk on the day). */
const NEW_ADULTS: [string, 'female' | 'male', number][] = [
  ['Hari Prasad', 'male', 1990], ['Divya Bharathi', 'female', 1996], ['Senthil Nathan', 'male', 1973], ['Rukmani Ammal', 'female', 1951], ['Naveen Raj', 'male', 2001],
  ['Pooja Lakshmi', 'female', 1998], ['Abdul Rahman', 'male', 1966], ['Sowmya Ravi', 'female', 1989], ['Elango M', 'male', 1960], ['Janani Prakash', 'female', 1992],
];

interface Tpl { purpose: string; complaints: string; history?: string; exam: string; diagnosis: string; advice: string; rx: [string, string, string, string][]; tests?: string[]; vit: 'fever' | 'bp' | 'normal' | 'child'; followUp?: number }
const GP: Tpl[] = [
  { purpose: 'Fever and body ache', complaints: 'Fever for 2 days with body ache and mild sore throat.', exam: 'Throat congested. Chest clear.', diagnosis: 'Acute viral fever', advice: 'Plenty of fluids, rest. Review if fever persists beyond 3 days.', rx: [['Paracetamol 650 mg', '1 tab', 'TDS', '3 days'], ['Cetirizine 10 mg', '1 tab', 'HS', '3 days']], tests: ['Complete blood count'], vit: 'fever' },
  { purpose: 'BP review', complaints: 'Routine review. No headache or giddiness.', history: 'Hypertension for 6 years on amlodipine.', exam: 'Heart sounds normal.', diagnosis: 'Essential hypertension, controlled', advice: 'Low salt diet, 30 min walk daily.', rx: [['Amlodipine 5 mg', '1 tab', 'OD', '30 days']], vit: 'bp', followUp: 30 },
  { purpose: 'Sugar review', complaints: 'Review of diabetes. Occasional tingling in feet.', history: 'Type 2 diabetes for 8 years.', exam: 'Foot pulses felt. Monofilament sensation reduced bilaterally.', diagnosis: 'Type 2 diabetes mellitus', advice: 'Diet as advised, foot care, walk daily.', rx: [['Metformin 500 mg', '1 tab', 'BD after food', '30 days'], ['Glimepiride 1 mg', '1 tab', 'OD before breakfast', '30 days']], tests: ['Fasting blood sugar', 'HbA1c'], vit: 'bp', followUp: 30 },
  { purpose: 'Acidity', complaints: 'Burning in upper abdomen after meals for a week.', exam: 'Epigastric tenderness, no guarding.', diagnosis: 'Gastritis', advice: 'Avoid spicy food, small frequent meals, no late dinners.', rx: [['Pantoprazole 40 mg', '1 tab', 'OD before breakfast', '14 days']], vit: 'normal' },
  { purpose: 'Cough and cold', complaints: 'Running nose and dry cough for 4 days.', exam: 'Chest clear. No wheeze.', diagnosis: 'Upper respiratory tract infection', advice: 'Steam inhalation twice a day.', rx: [['Levocetirizine + Montelukast', '1 tab', 'HS', '5 days'], ['Cough syrup (dextromethorphan)', '5 ml', 'TDS', '5 days']], vit: 'normal' },
  { purpose: 'Low back pain', complaints: 'Low back pain after lifting a weight 3 days ago.', exam: 'Paraspinal tenderness. SLR negative.', diagnosis: 'Mechanical low back pain', advice: 'Hot fomentation, avoid lifting, back exercises after pain settles.', rx: [['Aceclofenac + Paracetamol', '1 tab', 'BD after food', '5 days'], ['Diclofenac gel', 'local application', 'TDS', '7 days']], vit: 'normal' },
  { purpose: 'Lipid review', complaints: 'Review of cholesterol. No chest pain.', exam: 'NAD.', diagnosis: 'Dyslipidaemia', advice: 'Reduce fried food, regular exercise.', rx: [['Atorvastatin 10 mg', '1 tab', 'HS', '30 days']], tests: ['Lipid profile'], vit: 'bp', followUp: 60 },
  { purpose: 'Urinary burning', complaints: 'Burning while passing urine for 2 days.', exam: 'Suprapubic tenderness mild.', diagnosis: 'Suspected urinary tract infection', advice: 'Drink 3 litres of water a day.', rx: [['Nitrofurantoin 100 mg', '1 cap', 'BD', '5 days']], tests: ['Urine routine'], vit: 'fever' },
  { purpose: 'Chest discomfort', complaints: 'Vague chest discomfort on exertion for a week.', exam: 'HS normal, chest clear.', diagnosis: 'Atypical chest pain — evaluate', advice: 'ECG done. Review with reports; go to emergency if pain is severe.', rx: [], tests: ['ECG'], vit: 'bp' },
];
const PAEDS: Tpl[] = [
  { purpose: 'Fever', complaints: 'Fever since yesterday, eating less.', exam: 'Throat congested, ears normal.', diagnosis: 'Viral fever', advice: 'Tepid sponging, fluids. Return if drowsy or not feeding.', rx: [['Paracetamol syrup 120 mg/5 ml', 'by weight', 'Q6H if fever', '3 days']], vit: 'child' },
  { purpose: 'Cough', complaints: 'Cough and noisy breathing at night for 3 days.', exam: 'Occasional wheeze bilaterally.', diagnosis: 'Wheeze-associated lower respiratory infection', advice: 'Nebulisation given in clinic. Review in 2 days.', rx: [['Salbutamol syrup', '2.5 ml', 'TDS', '5 days']], tests: ['Nebulisation'], vit: 'child', followUp: 2 },
  { purpose: 'Loose stools', complaints: 'Loose stools 4–5 times since morning, no blood.', exam: 'Mild dehydration signs absent. Abdomen soft.', diagnosis: 'Acute gastroenteritis', advice: 'ORS after every loose stool, continue feeds.', rx: [['ORS', '1 sachet in 1 L water', 'after each stool', '3 days'], ['Zinc syrup 20 mg/5 ml', '5 ml', 'OD', '14 days']], vit: 'child' },
  { purpose: 'Well-baby check', complaints: 'Routine growth check.', exam: 'Growth on the 50th centile. Development appropriate.', diagnosis: 'Healthy child', advice: 'Continue diet as advised. Next vaccine as per schedule.', rx: [['Vitamin D3 drops', '400 IU', 'OD', '30 days']], vit: 'child' },
  { purpose: 'Skin rash', complaints: 'Itchy rash on arms for 3 days.', exam: 'Papular rash on forearms, no fever.', diagnosis: 'Papular urticaria', advice: 'Mosquito protection, keep nails short.', rx: [['Cetirizine syrup 5 mg/5 ml', '2.5 ml', 'HS', '5 days'], ['Calamine lotion', 'local', 'BD', '7 days']], vit: 'child' },
  { purpose: 'Ear pain', complaints: 'Right ear pain since last night.', exam: 'Right TM congested and bulging.', diagnosis: 'Acute otitis media (right)', advice: 'Complete the course. Review after 5 days.', rx: [['Amoxicillin syrup 250 mg/5 ml', 'by weight', 'TDS', '5 days'], ['Paracetamol syrup', 'by weight', 'SOS', '3 days']], vit: 'child', followUp: 5 },
];
const SERVICES: [string, number, 'lab' | 'procedure'][] = [
  ['Complete blood count', 350, 'lab'], ['Fasting blood sugar', 80, 'lab'], ['HbA1c', 550, 'lab'], ['Lipid profile', 650, 'lab'], ['Urine routine', 150, 'lab'],
  ['ECG', 300, 'procedure'], ['Nebulisation', 200, 'procedure'], ['Wound dressing', 150, 'procedure'], ['Injection charges', 50, 'procedure'],
];

interface DoctorPlan { key: 'meena' | 'arun'; email: string; employee: string; fee: number; followUpFee: number; followUpDays: number; slot: number; schedule: { weekday: number; start: string; end: string }[]; tpl: Tpl[] }
const DOCTORS: DoctorPlan[] = [
  { key: 'meena', email: 'dr.meena@lotusclinic.demo', employee: 'Dr Meena Krishnan', fee: 400, followUpFee: 200, followUpDays: 7, slot: 15, tpl: GP,
    schedule: [1, 2, 3, 4, 5, 6].flatMap((weekday) => [{ weekday, start: '09:30', end: '13:00' }, { weekday, start: '17:00', end: '20:00' }]) },
  { key: 'arun', email: 'dr.arun@lotusclinic.demo', employee: 'Dr Arun Prakash', fee: 500, followUpFee: 250, followUpDays: 5, slot: 20, tpl: PAEDS,
    schedule: [1, 2, 3, 4, 5, 6].flatMap((weekday) => [{ weekday, start: '10:00', end: '13:00' }, ...(weekday % 2 === 0 ? [{ weekday, start: '17:20', end: '20:00' }] : [])]) },
];

function slotsOn(h: H, d: DoctorPlan, offset: number) {
  const base = h.day(offset, 12);
  const out: Date[] = [];
  for (const s of d.schedule.filter((x) => x.weekday === base.getDay())) {
    const [sh, sm] = s.start.split(':').map(Number) as [number, number];
    const [eh, em] = s.end.split(':').map(Number) as [number, number];
    for (let t = sh * 60 + sm; t + d.slot <= eh * 60 + em; t += d.slot) out.push(h.day(offset, Math.floor(t / 60), t % 60));
  }
  return out;
}

const plus = (d: Date, min: number) => new Date(d.getTime() + min * 60_000);

async function clinicHistory(h: H) {
  const { r, owner } = h;
  const desk = h.user('reception@lotusclinic.demo');
  const branchId = h.branch.get('MAIN')!;
  const now = realNow().getTime() - 3 * 60_000; // the seed clock is in the past while history is planned

  // ---- setup: GST settings (configurable; this demo keeps consultations at nil), services, doctors
  await owner.put('/clinic/settings', { consultationTaxRate: 0, consultationSac: '9993', defaultSlotMinutes: 15 });
  const svc = new Map<string, string>();
  for (const [name, price, type] of SERVICES) svc.set(name, (await owner.post<Doc>('/clinic/services', { name, priceMinor: rs(price), type, taxRate: 0, sac: '9993' }))._id);
  const users = await owner.get<{ items: { _id: string; email: string }[] }>('/users?pageSize=100');
  const doctorId = new Map<string, string>();
  for (const d of DOCTORS) {
    const doc = await owner.post<Doc>('/clinic/doctors', {
      employeeId: h.employees.get(d.employee)!._id, branchId, userId: users.items.find((u) => u.email === d.email)?._id,
      specialty: d.key === 'meena' ? 'General medicine & diabetes' : 'Paediatrics', qualification: d.key === 'meena' ? 'MBBS, MD (General Medicine)' : 'MBBS, DCH',
      registrationNo: d.key === 'meena' ? 'TNMC 58213' : 'TNMC 71904', consultationFeeMinor: rs(d.fee), followUpFeeMinor: rs(d.followUpFee), followUpDays: d.followUpDays,
      slotMinutes: d.slot, schedule: d.schedule,
    });
    doctorId.set(d.key, doc._id);
  }

  // ---- patients: the regulars are registered before the month starts; walk-ins register on the day
  const patientId = new Map<string, string>();
  const register = async (api: Api, name: string, gender: string, year: number, allergies: string[], phone: string) => {
    if (patientId.has(name)) return patientId.get(name)!;
    const p = await api.post<Doc>('/clinic/patients', { name, gender, dob: `${year}-${String(r.int(1, 12)).padStart(2, '0')}-${String(r.int(1, 28)).padStart(2, '0')}`, phone, allergies, bloodGroup: r.pick(['A+', 'B+', 'O+', 'O+', 'AB+', 'B-'] as const), branchId, address: r.pick(['R.S. Puram', 'Saibaba Colony', 'Gandhipuram', 'Race Course', 'Vadavalli', 'Ramanathapuram']) + ', Coimbatore' });
    patientId.set(name, p._id);
    return p._id;
  };
  const phoneOf = (i: number) => `98430${String(41_000 + i * 37).padStart(5, '0')}`;
  ADULTS.forEach(([name, gender, year, allergies], i) => h.at(h.day(-40 + (i % 4), 10, 5 + i), 'patient registration', () => register(desk, name, gender, year, allergies, phoneOf(i))));
  // a child shares the parent's phone, so the family is one customer for billing
  CHILDREN.forEach(([name, gender, year, allergies, parent], i) => h.at(h.day(-40 + (i % 4), 11, 5 + i), 'patient registration', () => register(desk, name, gender, year, allergies, phoneOf(parent))));

  // ---- the month: appointments and walk-ins, consultations, bills
  const visits: { id?: string }[] = [];
  const bill = async (visitId: string, method: 'cash' | 'upi' | 'card', extra: string[]) => {
    const body = { extra: extra.map((n) => ({ productId: svc.get(n)!, qtyMilli: 1000 })) };
    const q = await desk.post<{ totalMinor: number }>(`/clinic/visits/${visitId}/bill`, { ...body, preview: true });
    await desk.post(`/clinic/visits/${visitId}/bill`, { ...body, payments: [{ method, amountMinor: q.totalMinor }] });
  };
  const vitals = (k: Tpl['vit'], child: boolean) => ({
    ...(child ? {} : { bpSystolic: k === 'bp' ? r.int(128, 152) : r.int(110, 128), bpDiastolic: k === 'bp' ? r.int(82, 94) : r.int(70, 82) }),
    pulse: child ? r.int(92, 124) : r.int(68, 96), spo2: r.int(96, 99), tempDeciC: k === 'fever' || (k === 'child' && r.chance(0.5)) ? r.int(377, 390) : r.int(364, 372),
    weightGrams: child ? r.int(9, 32) * 1000 + r.int(0, 9) * 100 : r.int(48, 92) * 1000, ...(child ? {} : { heightCm: r.int(150, 182) }),
  });
  const record = (t: Tpl, child: boolean, finalise: boolean, day: number) => ({
    vitals: vitals(t.vit, child), complaints: t.complaints, history: t.history, examination: t.exam, diagnosis: t.diagnosis, advice: t.advice,
    prescription: t.rx.map(([drug, dose, frequency, duration]) => ({ drug, dose, frequency, duration })),
    orders: (t.tests ?? []).map((n) => ({ productId: svc.get(n)!, qtyMilli: 1000 })),
    followUpOn: t.followUp ? h.day(day + t.followUp, 12).toISOString().slice(0, 10) : null,
    finalise,
  });

  let fresh = 0;
  for (let day = -30; day <= 3; day++) {
    if (h.day(day, 12).getDay() === 0) continue; // closed on Sundays
    const seenToday = new Set<string>();
    for (const d of DOCTORS) {
      const doctor = () => doctorId.get(d.key)!;
      const docApi = h.user(d.email);
      const slots = slotsOn(h, d, day);
      const pool = d.key === 'meena' ? ADULTS.map((a) => a[0]) : CHILDREN.map((c) => c[0]);
      const n = Math.min(slots.length, d.key === 'meena' ? r.int(7, 11) : r.int(4, 7));
      for (const start of r.sample(slots, n).sort((a, b) => +a - +b)) {
        const end = plus(start, d.slot);
        const t = r.pick(d.tpl);
        const walkIn = r.chance(0.3);
        // past or current slots only for walk-ins; future slots are booked ahead
        if (walkIn && +start > now) continue;
        let patient = r.pick(pool);
        if (seenToday.has(patient)) continue;
        seenToday.add(patient);
        const isNew = walkIn && d.key === 'meena' && day > -28 && fresh < NEW_ADULTS.length && r.chance(0.25);
        const newcomer = isNew ? NEW_ADULTS[fresh++]! : null;
        if (newcomer) patient = newcomer[0];
        const v: { id?: string } = {};
        visits.push(v);
        const child = d.key === 'arun';
        const roll = r.next();
        const outcome = walkIn ? 'seen' : roll < 0.07 ? 'no_show' : roll < 0.1 ? 'cancelled' : 'seen';
        const method = r.pick(['cash', 'upi', 'upi', 'card'] as const);

        if (walkIn) {
          const arrive = plus(start, -r.int(5, 25));
          if (+arrive > now) continue;
          h.at(arrive, 'walk-in', async () => {
            const pid = newcomer ? await register(desk, newcomer[0], newcomer[1], newcomer[2], [], `97899${String(52_000 + fresh * 41 + r.int(0, 30)).padStart(5, '0')}`) : patientId.get(patient)!;
            v.id = (await desk.post<Doc>('/clinic/walk-ins', { branchId, patientId: pid, doctorId: doctor(), purpose: t.purpose }))._id;
          });
        } else {
          const lead = r.int(0, 3);
          let bookAt = h.day(day - lead, r.int(9, 19), r.int(0, 59));
          if (+bookAt >= +start - 60 * 60_000) bookAt = plus(start, -r.int(90, 180));
          if (+bookAt > now) bookAt = h.today(0.05 + r.next() * 0.1);
          if (+bookAt >= +start) continue;
          h.at(bookAt, 'book appointment', async () => {
            v.id = (await desk.post<Doc>('/clinic/appointments', { branchId, patientId: patientId.get(patient)!, doctorId: doctor(), start: start.toISOString(), purpose: t.purpose }))._id;
          });
          if (outcome === 'cancelled') {
            const at = new Date(Math.min(+bookAt + r.int(2, 20) * 3_600_000, +start - 30 * 60_000, now));
            if (+at > +bookAt) h.at(at, 'cancel appointment', () => desk.post(`/clinic/visits/${v.id}/status`, { status: 'cancelled' }));
            continue;
          }
          if (outcome === 'no_show') {
            if (+end + 30 * 60_000 < now) h.at(plus(end, 30), 'no-show', () => desk.post(`/clinic/visits/${v.id}/status`, { status: 'no_show' }));
            continue;
          }
          const arrive = plus(start, -r.int(3, 15));
          if (+arrive > now) continue; // still to come
          h.at(arrive, 'arrived', () => desk.post(`/clinic/visits/${v.id}/status`, { status: 'arrived' }));
        }
        // consultation in the slot, record finalised, then billed at the desk
        const consultAt = plus(start, r.int(0, 4));
        if (+consultAt > now) continue; // waiting in the queue
        h.at(consultAt, 'consultation', () => docApi.post(`/clinic/visits/${v.id}/consult`));
        const doneAt = plus(start, d.slot - 2);
        if (+doneAt > now) {
          h.at(plus(consultAt, 1), 'draft record', () => docApi.put(`/clinic/visits/${v.id}/record`, record(t, child, false, day)));
          continue; // with the doctor now
        }
        h.at(doneAt, 'consultation completed', () => docApi.put(`/clinic/visits/${v.id}/record`, record(t, child, true, day)));
        const billAt = plus(doneAt, r.int(3, 8));
        if (+billAt > now) continue; // waiting to be billed
        const extra = !child && r.chance(0.12) ? ['Injection charges'] : [];
        h.at(billAt, 'clinic bill', () => bill(v.id!, method, extra));
      }
    }
  }
  // the doctor adds a note to a finished record the next morning
  h.at(h.day(-6, 9, 5), 'record addendum', async () => {
    const list = await desk.get<{ items: { _id: string; status: string; doctorId: string }[] }>(`/clinic/visits?day=${h.day(-7, 12).toISOString().slice(0, 10)}&status=completed`);
    const first = list.items.find((x) => x.doctorId === doctorId.get('meena'));
    if (first) await h.user('dr.meena@lotusclinic.demo').post(`/clinic/visits/${first._id}/record/addenda`, { text: 'Lab report reviewed on phone with the patient: values within normal limits. Continue the same advice.' });
  });
  h.stats.clinicVisits = visits.length;
}
