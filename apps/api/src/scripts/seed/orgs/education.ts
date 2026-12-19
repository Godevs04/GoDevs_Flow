import type { Doc, H, OrgSpec } from '../types';
import { rs } from '../types';

/**
 * A coaching institute in Trichy: NEET, JEE and TNPSC courses, six batches, ~120 admissions over
 * seven weeks with instalment plans, fee collections at the counter (GST invoices), scholarships,
 * two students leaving, and daily attendance for every batch.
 */
export const vetri: OrgSpec = {
  key: 'vetri', seed: 909, name: 'Vetri Academy', legalName: 'Vetri Educational Services LLP', industry: 'education', plan: 'growth',
  modules: ['pos', 'purchasing', 'accounting', 'hrm', 'payroll', 'education'],
  ownerEmail: 'owner@vetriacademy.demo', ownerName: 'Dr. S. Ilango', phone: '0431 276 4410', email: 'admissions@vetriacademy.demo', pan: 'AAKFV4321E', gstin: '33AAKFV4321E1Z9',
  address: { line1: '14, 5th Cross, Thillai Nagar', city: 'Tiruchirappalli', state: 'Tamil Nadu', postalCode: '620018' },
  upiId: 'vetriacademy@okaxis', invoiceTerms: 'Fees once paid are not refundable or transferable. Keep this receipt for future reference. Subject to Tiruchirappalli jurisdiction.',
  mainBranchName: 'Thillai Nagar campus',
  branches: [],
  staff: [
    { name: 'Nandhini R', email: 'office@vetriacademy.demo', role: 'cashier', branches: 'all' },
    { name: 'Prabhu Shankar', email: 'faculty@vetriacademy.demo', role: 'faculty', branches: 'all' },
    { name: 'Kalpana Devi', email: 'accounts@vetriacademy.demo', role: 'accountant', branches: 'all' },
  ],
  sellBranch: 'MAIN', sellWarehouse: 'MAIN-ST', buyWarehouse: 'MAIN-ST', cashier: 'office@vetriacademy.demo',
  categories: ['Study material'],
  products: [
    { name: 'NEET study material set (printed)', cat: 'Study material', price: 2_400, gst: 0, cost: 1_150, hsn: '4901', open: 60, w: 0 },
    { name: 'JEE study material set (printed)', cat: 'Study material', price: 2_800, gst: 0, cost: 1_380, hsn: '4901', open: 40, w: 0 },
    { name: 'TNPSC Group 4 guide (printed)', cat: 'Study material', price: 650, gst: 0, cost: 290, hsn: '4901', open: 50, w: 0 },
  ],
  customers: [],
  suppliers: [{ name: 'Rockfort Offset Printers', gstin: '33AABFR7788K1Z3', city: 'Tiruchirappalli', state: 'Tamil Nadu', phone: '0431 241 7781', terms: 30, supplies: ['Study material'] }],
  employees: [
    { name: 'Prabhu Shankar', designation: 'Physics faculty', department: 'Academics', ctc: 72_000, joined: '2021-06-01', gender: 'male' },
    { name: 'Meenakshi Sundaram', designation: 'Chemistry faculty', department: 'Academics', ctc: 68_000, joined: '2022-05-16', gender: 'female' },
    { name: 'Arul Selvan', designation: 'Biology faculty', department: 'Academics', ctc: 70_000, joined: '2021-06-01', gender: 'male' },
    { name: 'Gayathri Venkat', designation: 'Mathematics faculty', department: 'Academics', ctc: 66_000, joined: '2023-04-10', gender: 'female' },
    { name: 'Thirumalai K', designation: 'General studies faculty', department: 'Academics', ctc: 45_000, joined: '2022-11-01', gender: 'male' },
    { name: 'Saranya Mohan', designation: 'Tamil & aptitude faculty', department: 'Academics', ctc: 38_000, joined: '2024-01-08', gender: 'female' },
    { name: 'Nandhini R', designation: 'Front office & fees', department: 'Office', ctc: 21_000, joined: '2023-07-03', gender: 'female' },
    { name: 'Joseph Antony', designation: 'Admissions counsellor', department: 'Office', ctc: 26_000, joined: '2024-02-12', gender: 'male' },
  ],
  capital: 1_500_000,
  expenses: [
    { day: -45, code: '6100', payee: 'K. Rajendran (landlord)', amount: 95_000, method: 'bank', note: 'Campus rent — Thillai Nagar' },
    { day: -33, code: '6800', payee: 'Dinamalar (Trichy edition)', amount: 28_000, method: 'bank', note: 'Admissions advertisement — NEET & JEE batches', tax: 1_333 },
    { day: -20, code: '6200', payee: 'TANGEDCO', amount: 14_380, method: 'bank', note: 'Electricity — campus' },
    { day: -15, code: '6100', payee: 'K. Rajendran (landlord)', amount: 95_000, method: 'bank', note: 'Campus rent — Thillai Nagar' },
    { day: -9, code: '6800', payee: 'Meta Platforms (ads)', amount: 9_000, method: 'card', note: 'Instagram promotion — TNPSC weekend batch', tax: 1_373 },
    { day: -3, code: '6300', payee: 'Trichy Water Suppliers', amount: 3_200, method: 'upi', note: 'Drinking water cans — November' },
  ],
  extra: educationHistory,
};

const FIRST_F = ['Kavya', 'Divya', 'Harini', 'Sneha', 'Swetha', 'Nivetha', 'Pavithra', 'Aishwarya', 'Keerthana', 'Monisha', 'Dharshini', 'Janani', 'Yazhini', 'Abinaya', 'Sowmya', 'Priyanka', 'Fathima', 'Ramya', 'Bhavani', 'Lakshmi', 'Shalini', 'Varsha', 'Madhumitha', 'Sangeetha'];
const FIRST_M = ['Arjun', 'Karthik', 'Vignesh', 'Surya', 'Hari', 'Pranav', 'Gokul', 'Dinesh', 'Naveen', 'Ajay', 'Mohammed Irfan', 'Sanjay', 'Barath', 'Kishore', 'Ragul', 'Santhosh', 'Vishnu', 'Akash', 'Jeeva', 'Mukesh', 'Siddharth', 'Tamilselvan', 'Yuvan', 'Prakash'];
const FATHERS = ['Ramasamy', 'Subramanian', 'Murugan', 'Krishnan', 'Rajendran', 'Palanisamy', 'Shanmugam', 'Ganesan', 'Selvaraj', 'Anbalagan', 'Velmurugan', 'Arumugam', 'Kannan', 'Mohan', 'Saravanan', 'Abdul Kareem', 'Joseph', 'Natarajan', 'Sekar', 'Balasubramanian'];
const SCHOOLS = ['Campion Anglo-Indian HSS', 'St. Joseph\'s College HSS', 'Seethalakshmi Ramaswamy Girls HSS', 'Kendriya Vidyalaya No. 1', 'National HSS', 'Holy Cross Girls HSS', 'Govt. HSS, Srirangam', 'Montfort School'];

interface Plan { label: string; due: number; amount: number }
const COURSES: { code: string; name: string; months: number; fee: number; plan: Plan[] }[] = [
  { code: 'NEET-LT', name: 'NEET long-term (one year)', months: 11, fee: 85_000, plan: [{ label: 'Admission', due: 0, amount: 35_000 }, { label: 'Second instalment', due: 30, amount: 25_000 }, { label: 'Third instalment', due: 60, amount: 25_000 }] },
  { code: 'JEE-MA', name: 'JEE Main + Advanced', months: 11, fee: 95_000, plan: [{ label: 'Admission', due: 0, amount: 40_000 }, { label: 'Second instalment', due: 30, amount: 30_000 }, { label: 'Third instalment', due: 60, amount: 25_000 }] },
  { code: 'TNPSC-G4', name: 'TNPSC Group 4 & VAO', months: 5, fee: 18_000, plan: [{ label: 'Admission', due: 0, amount: 10_000 }, { label: 'Second instalment', due: 30, amount: 8_000 }] },
];
const BATCHES: { code: string; name: string; course: string; days: number[]; start: string; end: string; room: string; cap: number; faculty: string[]; students: number }[] = [
  { code: 'NEET-M', name: 'NEET Morning', course: 'NEET-LT', days: [1, 2, 3, 4, 5, 6], start: '07:00', end: '09:30', room: 'Hall A', cap: 30, faculty: ['Prabhu Shankar', 'Meenakshi Sundaram', 'Arul Selvan'], students: 24 },
  { code: 'NEET-E', name: 'NEET Evening', course: 'NEET-LT', days: [1, 2, 3, 4, 5], start: '17:30', end: '20:00', room: 'Hall A', cap: 25, faculty: ['Arul Selvan', 'Meenakshi Sundaram'], students: 21 },
  { code: 'JEE-E', name: 'JEE Evening', course: 'JEE-MA', days: [1, 2, 3, 4, 5], start: '17:30', end: '20:00', room: 'Hall B', cap: 20, faculty: ['Gayathri Venkat', 'Prabhu Shankar'], students: 16 },
  { code: 'JEE-WE', name: 'JEE Weekend', course: 'JEE-MA', days: [0, 6], start: '09:00', end: '13:00', room: 'Hall B', cap: 20, faculty: ['Gayathri Venkat', 'Meenakshi Sundaram'], students: 14 },
  { code: 'TNPSC-M', name: 'TNPSC Morning', course: 'TNPSC-G4', days: [1, 2, 3, 4, 5], start: '10:00', end: '13:00', room: 'Hall C', cap: 30, faculty: ['Thirumalai K', 'Saranya Mohan'], students: 26 },
  { code: 'TNPSC-WE', name: 'TNPSC Weekend', course: 'TNPSC-G4', days: [0], start: '09:30', end: '16:30', room: 'Hall C', cap: 25, faculty: ['Thirumalai K', 'Saranya Mohan'], students: 19 },
];

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

async function educationHistory(h: H) {
  const { owner, r } = h;
  const office = h.user('office@vetriacademy.demo');
  const faculty = h.user('faculty@vetriacademy.demo');
  const accounts = h.user('accounts@vetriacademy.demo');
  const branchId = h.branch.get('MAIN')!;
  // Fee receipts should not earn retail loyalty points.
  await owner.patch('/settings/business', { loyaltyPointsPer100: 0 });

  const courses = new Map<string, Doc>();
  for (const c of COURSES) {
    courses.set(c.code, await owner.post<Doc>('/education/courses', {
      code: c.code, name: c.name, durationMonths: c.months, feeMinor: rs(c.fee), gst: { mode: 'taxable', rate: 1800, sac: '999293' },
      plan: c.plan.map((p) => ({ label: p.label, dueAfterDays: p.due, amountMinor: rs(p.amount) })),
    }));
  }
  const batches = new Map<string, Doc>();
  for (const b of BATCHES) {
    batches.set(b.code, await owner.post<Doc>('/education/batches', {
      branchId, courseId: courses.get(b.course)!._id, code: b.code, name: b.name, days: b.days, startTime: b.start, endTime: b.end, room: b.room, capacity: b.cap,
      facultyIds: b.faculty.map((n) => h.employees.get(n)!._id), startDate: iso(h.day(-52, 12)), status: 'running',
    }));
  }

  // ~120 admissions between day -50 and day -1, front-loaded like a real admission season.
  let phoneSeq = 0;
  const usedNames = new Set<string>();
  type Adm = { day: number; batch: (typeof BATCHES)[number]; name: string; enrolmentId?: string; studentId?: string; plan: Plan[]; payFirst: 'full' | 'part' | 'none' };
  const admissions: Adm[] = [];
  for (const b of BATCHES) {
    for (let i = 0; i < b.students; i++) {
      const female = r.chance(0.5);
      let name = '';
      for (let k = 0; k < 20 && (!name || usedNames.has(name)); k++) name = `${r.pick(female ? FIRST_F : FIRST_M)} ${r.pick(FATHERS).charAt(0)}`;
      usedNames.add(name);
      const day = -Math.max(1, Math.round(50 * Math.pow(r.next(), 0.7)));
      const roll = r.next();
      admissions.push({ day, batch: b, name, plan: COURSES.find((c) => c.code === b.course)!.plan, payFirst: roll < 0.78 ? 'full' : roll < 0.92 ? 'part' : 'none' });
    }
  }
  admissions.sort((a, b) => a.day - b.day);
  const methods = ['cash', 'upi', 'upi', 'bank'] as const;
  const siblingPhones: string[] = [];
  for (const [k, a] of admissions.entries()) {
    const father = r.pick(FATHERS);
    const sibling = k > 10 && k % 23 === 0 && siblingPhones.length > 0;
    const phone = sibling ? siblingPhones.shift()! : `9${String(843_000_000 + h.spec.seed * 101 + phoneSeq++ * 7919).slice(0, 9)}`;
    if (!sibling && k % 19 === 5) siblingPhones.push(phone);
    const when = a.day === -1 ? h.day(-1, 10 + (k % 7), (k * 7) % 60) : h.day(a.day, 9 + (k % 9), (k * 11) % 60);
    h.at(when, 'admission', async () => {
      // The front office (cashier role) admits students and collects the first fee.
      const out = await office.post<{ student: Doc; enrolment: Doc & { instalments: { _id: string; amountMinor: number }[] } }>('/education/students', {
        branchId, name: a.name, gender: FIRST_F.includes(a.name.split(' ')[0]!) ? 'female' : 'male', school: a.batch.course === 'TNPSC-G4' ? undefined : r.pick(SCHOOLS),
        phone: a.batch.course === 'TNPSC-G4' ? phone : undefined, guardian: a.batch.course === 'TNPSC-G4' ? {} : { name: `${father} ${a.name.split(' ').at(-1)}`.replace(/ [A-Z]$/, ''), relation: 'Father', phone },
        enrol: { batchId: batches.get(a.batch.code)!._id, plan: { kind: 'course' } },
      });
      a.enrolmentId = out.enrolment._id;
      a.studentId = out.student._id;
    });
    if (a.payFirst !== 'none') {
      h.at(new Date(when.getTime() + 25 * 60_000), 'fee at admission', async () => {
        const amt = rs(a.plan[0]!.amount) / (a.payFirst === 'part' ? 2 : 1);
        const method = r.pick(methods);
        await office.post('/education/fees/collect', { enrolmentId: a.enrolmentId, amountMinor: amt, payments: [{ method, amountMinor: amt, reference: method === 'cash' ? undefined : `${method.toUpperCase()}${r.int(100000, 999999)}` }] });
      });
    }
    // Later instalments: most pay within a few days of the due date, some are late, some still owe.
    for (const [i, p] of a.plan.entries()) {
      if (i === 0 && a.payFirst === 'full') continue;
      const dueDay = a.day + p.due + (i === 0 ? 6 : r.int(-2, 9));
      if (dueDay > 0 || (i > 0 && r.chance(0.3))) continue;
      h.at(dueDay === 0 ? h.today(0.4 + (k % 10) / 30) : h.day(dueDay, 10 + (k % 8), (k * 13) % 60), 'fee instalment', async () => {
        const method = r.pick(methods);
        const body = { enrolmentId: a.enrolmentId, amountMinor: i === 0 ? rs(p.amount) / 2 : rs(p.amount), payments: [] as { method: string; amountMinor: number; reference?: string }[] };
        body.payments = [{ method, amountMinor: body.amountMinor, reference: method === 'cash' ? undefined : `${method.toUpperCase()}${r.int(100000, 999999)}` }];
        await office.post('/education/fees/collect', body);
      });
    }
  }

  // Scholarships and sibling concessions approved by the director.
  const merit = admissions.filter((_, i) => i % 17 === 3).slice(0, 6);
  for (const [i, a] of merit.entries()) {
    h.at(h.day(Math.min(a.day + 2, -1), 16, 30 + i), 'concession', () => owner.post(`/education/enrolments/${a.enrolmentId}/concession`, i % 3 === 2
      ? { kind: 'concession', amountMinor: rs(5_000), reason: 'Sibling concession — elder brother in the same institute' }
      : { kind: 'scholarship', amountMinor: rs(a.batch.course === 'TNPSC-G4' ? 3_000 : 10_000), reason: 'Merit scholarship — scored above 90% in the entrance test' }));
  }
  // Two students leave.
  const leavers = [admissions.find((a) => a.day < -35 && a.batch.code === 'TNPSC-M'), admissions.find((a) => a.day < -30 && a.batch.code === 'NEET-E')].filter(Boolean) as Adm[];
  for (const [i, a] of leavers.entries()) {
    h.at(h.day(-12 + i * 5, 11, 15), 'student leaves', () => owner.post(`/education/enrolments/${a.enrolmentId}/drop`, { reason: i === 0 ? 'Got a government job offer — discontinuing' : 'Family relocating to Coimbatore' }));
  }
  // The relocating NEET student gets part of the fee back (as per the refund policy), refunded by the accountant.
  const refunded = leavers[1];
  if (refunded) {
    h.at(h.day(-7 + 1, 15, 40), 'fee refund', async () => {
      const e = await accounts.get<{ enrolments: { _id: string; paidMinor: number }[] }>(`/education/students/${refunded.studentId}`);
      const paid = e.enrolments.find((x) => x._id === refunded.enrolmentId)?.paidMinor ?? 0;
      const amount = Math.floor((paid * 0.5) / 100) * 100;
      if (amount > 0) await accounts.post(`/education/enrolments/${refunded.enrolmentId}/refund`, { amountMinor: amount, method: 'bank', reason: 'Relocation within 45 days — 50% refund of fees paid as per policy' });
    });
  }
  // A JEE student moves from the evening batch to the weekend batch (same course: the fees paid carry over).
  const mover = admissions.find((a) => a.day < -20 && a.batch.code === 'JEE-E' && !merit.includes(a));
  if (mover) {
    h.at(h.day(-8, 12, 5), 'batch transfer', async () => {
      const out = await owner.post<{ enrolment: Doc }>(`/education/enrolments/${mover.enrolmentId}/transfer`, { toBatchId: batches.get('JEE-WE')!._id, reason: 'Joined school tuition in the evenings — prefers weekends' });
      mover.enrolmentId = out.enrolment._id;
    });
  }

  // Attendance: every class day from the batch start, marked by the faculty after class.
  for (const b of BATCHES) {
    const batchId = () => batches.get(b.code)!._id;
    for (let d = -50; d <= 0; d++) {
      const date = h.day(d, 12);
      if (!b.days.includes(date.getDay())) continue;
      if (iso(date) === '2026-11-08') continue; // Deepavali
      const [eh, em] = b.end.split(':').map(Number) as [number, number];
      if (d === 0 && eh >= 12) continue; // today's evening classes have not happened yet
      const at = d === 0 ? h.today(0.9) : h.day(d, eh, em + 10);
      h.at(at, 'attendance', async () => {
        const sheet = await faculty.get<{ students: { studentId: string }[] }>(`/education/batches/${batchId()}/attendance?date=${iso(date)}`);
        if (!sheet.students.length) return;
        const marks = sheet.students.map((s) => {
          const x = r.next();
          return { studentId: s.studentId, status: x < 0.86 ? 'present' : x < 0.92 ? 'late' : x < 0.98 ? 'absent' : 'excused' };
        });
        await faculty.put(`/education/batches/${batchId()}/attendance`, { date: iso(date), topic: TOPICS[b.course]![Math.abs(d) % TOPICS[b.course]!.length], marks });
      });
    }
  }
}

const TOPICS: Record<string, string[]> = {
  'NEET-LT': ['Units & measurement', 'Kinematics', 'Laws of motion', 'Some basic concepts of chemistry', 'Structure of atom', 'Cell: the unit of life', 'Biomolecules', 'Plant kingdom', 'Animal kingdom', 'Work, energy & power', 'Chemical bonding', 'Thermodynamics', 'Morphology of flowering plants', 'Weekly test & discussion'],
  'JEE-MA': ['Sets, relations & functions', 'Complex numbers', 'Quadratic equations', 'Kinematics in 2D', 'Mole concept', 'Sequences & series', 'Straight lines', 'Rotational motion', 'Atomic structure', 'Permutations & combinations', 'Weekly test & discussion'],
  'TNPSC-G4': ['Indian polity — Preamble', 'Tamil grammar — ilakkanam', 'Indian history — Indus valley', 'Aptitude — percentages', 'Geography of Tamil Nadu', 'Current affairs — November', 'Thirukkural', 'Indian economy basics', 'Model test & discussion'],
};
