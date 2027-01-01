import { realNow } from '../clock';
import type { Doc, H, OrgSpec } from '../types';
import { rs } from '../types';

/** A unisex salon with four stylists: bookings per stylist, prepaid packages, memberships, retail and commissions. */
export const mirrormane: OrgSpec = {
  key: 'mirrormane', seed: 1010, name: 'Mirror & Mane Unisex Salon', legalName: 'Mirror and Mane Salons LLP', industry: 'salon', plan: 'growth',
  modules: ['pos', 'purchasing', 'accounting', 'hrm', 'payroll', 'salon'],
  ownerEmail: 'owner@mirrormane.demo', ownerName: 'Sharmila Devaraj', phone: '044 2621 4455', email: 'hello@mirrormane.demo', pan: 'AAMFM5530P', gstin: '33AAMFM5530P1Z2',
  address: { line1: 'AF-112, 4th Avenue', line2: 'Anna Nagar', city: 'Chennai', state: 'Tamil Nadu', postalCode: '600040' },
  upiId: 'mirrormane@okicici', invoiceTerms: 'Package sessions are valid until the date shown and are not transferable. Retail products can be exchanged within 7 days if unopened.',
  mainBranchName: 'Anna Nagar',
  branches: [],
  staff: [{ name: 'Nisha Fernandes', email: 'frontdesk@mirrormane.demo', role: 'salon_front_desk', branches: ['MAIN'] }],
  sellBranch: 'MAIN', sellWarehouse: 'MAIN-ST', buyWarehouse: 'MAIN-ST', cashier: 'frontdesk@mirrormane.demo',
  categories: ['Hair care', 'Skin care', 'Grooming'],
  products: [
    { name: 'Argan oil shampoo 250 ml', cat: 'Hair care', price: 650, mrp: 650, cost: 390, gst: 5, hsn: '33051090', open: 30, reorder: 6 },
    { name: 'Smoothing hair serum 100 ml', cat: 'Hair care', price: 480, mrp: 480, cost: 280, gst: 18, hsn: '33059090', open: 30, reorder: 6 },
    { name: 'Colour-protect conditioner 200 ml', cat: 'Hair care', price: 520, mrp: 520, cost: 305, gst: 18, hsn: '33059090', open: 24, reorder: 6 },
    { name: 'Vitamin C face wash 100 ml', cat: 'Skin care', price: 299, mrp: 299, cost: 165, gst: 18, hsn: '34013090', open: 30, reorder: 8 },
    { name: 'Sunscreen SPF 50 gel 50 g', cat: 'Skin care', price: 549, mrp: 549, cost: 320, gst: 18, hsn: '33049940', open: 24, reorder: 6 },
    { name: 'Beard oil 30 ml', cat: 'Grooming', price: 349, mrp: 349, cost: 190, gst: 18, hsn: '33079090', open: 24, reorder: 6 },
  ],
  customers: [
    'Ananya Raghavan', 'Rohit Menon', 'Swetha Krishnan', 'Farhan Ali', 'Divya Subramanian', 'Karthik Srinivasan', 'Meera Iyer', 'Vikram Reddy', 'Nandhini Ravi', 'Arjun Balaji',
    'Preethi Chandrasekar', 'Sanjay Natarajan', 'Harini Venkatesh', 'Aditya Sharma', 'Lavanya Mohan', 'Prakash Jayaraman', 'Shruthi Ramesh', 'Gautham Vasudevan', 'Keerthi Anand', 'Naveen Kumar',
    'Pavithra Sekar', 'Rahul Varma', 'Janani Sundar', 'Imran Sheikh', 'Aishwarya Pillai', 'Siddharth Rao', 'Bhavana Murthy', 'Ashwin Raj', 'Monica Thomas', 'Vishal Gupta',
    'Ramya Kannan', 'Deepak Shetty', 'Sandhya Lakshmanan', 'Kiran Joseph', 'Varsha Narayanan', 'Abhishek Nair',
  ].map((name, i) => ({ name, phone: `98400${String(61_000 + i * 53).padStart(5, '0')}`, group: i % 5 === 0 ? 'Regulars' : undefined })),
  suppliers: [
    { name: 'Chennai Salon Supplies', gstin: '33AAGFC8812Q1Z5', city: 'Chennai', state: 'Tamil Nadu', terms: 21, supplies: ['Hair care', 'Skin care', 'Grooming'] },
  ],
  employees: [
    { name: 'Faizal Rahman', designation: 'Senior stylist', department: 'Hair', ctc: 32_000, joined: '2020-08-17', gender: 'male' },
    { name: 'Priya Arumugam', designation: 'Hair & colour specialist', department: 'Hair', ctc: 28_000, joined: '2021-11-01', gender: 'female' },
    { name: 'Divya Thangaraj', designation: 'Beautician', department: 'Skin & spa', ctc: 24_000, joined: '2022-04-04', gender: 'female' },
    { name: 'Karthik Selvan', designation: 'Barber & stylist', department: 'Hair', ctc: 20_000, joined: '2023-06-12', gender: 'male' },
    { name: 'Nisha Fernandes', designation: 'Front desk executive', department: 'Front office', ctc: 17_000, joined: '2023-01-16', gender: 'female' },
    { name: 'Muthu Kumar', designation: 'Salon assistant', department: 'Support', ctc: 12_500, joined: '2024-02-05', gender: 'male' },
  ],
  capital: 1_200_000,
  expenses: [
    { day: -28, code: '6100', payee: '4th Avenue Commercial Complex', amount: 85_000, method: 'bank', note: 'Salon rent' },
    { day: -17, code: '6200', payee: 'TANGEDCO', amount: 14_350, method: 'bank', note: 'Electricity incl. air conditioning' },
    { day: -8, code: '6700', payee: 'Cool Breeze AC Services', amount: 2_400, method: 'upi', note: 'AC servicing' },
  ],
  extra: salonHistory,
};

// name, minutes, price (incl. GST), commission % override (null = stylist's own rate)
const SERVICES: [string, number, number, number | null][] = [
  ["Men's haircut", 30, 350, null], ["Women's haircut", 45, 650, null], ['Beard trim & styling', 20, 200, null], ['Hair spa', 60, 1_200, 12],
  ['Global hair colour', 120, 3_500, 15], ['Root touch-up', 60, 1_400, null], ['Keratin treatment', 150, 5_500, 15], ['Classic facial', 60, 1_100, null],
  ['Gold facial', 75, 1_800, null], ['Clean-up', 40, 650, null], ['Manicure', 40, 500, null], ['Pedicure', 50, 700, null], ['Full arms waxing', 30, 450, null], ['Eyebrow threading', 10, 60, null],
];
const STYLISTS: { name: string; rate: number; skills: string[]; weights: number[] }[] = [
  { name: 'Faizal Rahman', rate: 1000, skills: ["Men's haircut", 'Beard trim & styling', 'Hair spa', 'Global hair colour', 'Keratin treatment'], weights: [5, 3, 2, 1, 0.5] },
  { name: 'Priya Arumugam', rate: 1000, skills: ["Women's haircut", 'Global hair colour', 'Root touch-up', 'Hair spa', 'Keratin treatment'], weights: [4, 1.2, 2, 2, 0.6] },
  { name: 'Divya Thangaraj', rate: 1200, skills: ['Classic facial', 'Gold facial', 'Clean-up', 'Manicure', 'Pedicure', 'Full arms waxing', 'Eyebrow threading'], weights: [3, 1.2, 2, 1.5, 1.5, 1.5, 3] },
  { name: 'Karthik Selvan', rate: 800, skills: ["Men's haircut", 'Beard trim & styling', 'Hair spa'], weights: [5, 4, 1] },
];
const PACKAGES: { name: string; price: number; days: number; items: [string, number][] }[] = [
  { name: 'Glow facial pack — 5 classic facials', price: 4_500, days: 180, items: [['Classic facial', 5]] },
  { name: 'Hair spa × 4', price: 4_000, days: 120, items: [['Hair spa', 4]] },
  { name: "Gentleman's pack — 3 haircuts + 3 beard trims", price: 1_450, days: 90, items: [["Men's haircut", 3], ['Beard trim & styling', 3]] },
];
const MEMBERSHIPS: { name: string; fee: number; rate: number; appliesTo: 'services' | 'all' }[] = [
  { name: 'Silver', fee: 999, rate: 1000, appliesTo: 'services' },
  { name: 'Gold', fee: 2_499, rate: 1500, appliesTo: 'all' },
];

const plus = (d: Date, min: number) => new Date(d.getTime() + min * 60_000);

async function salonHistory(h: H) {
  const { r, owner, spec } = h;
  const desk = h.user('frontdesk@mirrormane.demo');
  const branchId = h.branch.get('MAIN')!;
  const now = realNow().getTime() - 3 * 60_000; // the seed clock is in the past while history is planned

  // ---- setup: stylists earn commission, the service menu, package and membership plans
  for (const s of STYLISTS) {
    const e = spec.employees.find((x) => x.name === s.name)!;
    const id = h.employees.get(s.name)!.id;
    // PATCH resends the pay fields the engine created the employee with, so nothing else changes
    await owner.patch(`/employees/${id}`, {
      isCommissionEarner: true, commissionRate: s.rate, monthlyCtcMinor: rs(e.ctc), esiApplicable: e.esi ?? e.ctc <= 21_000, pfApplicable: true, ptApplicable: true,
      bank: { accountName: e.name, accountNo: `5010${String(spec.seed).padStart(4, '0')}${String(spec.employees.indexOf(e) + 1).padStart(4, '0')}`, ifsc: 'IDIB0000123' },
    });
  }
  const svc = new Map<string, { id: string; minutes: number; price: number }>();
  for (const [name, minutes, price, commission] of SERVICES) {
    const p = await owner.post<Doc>('/salon/services', { name, minutes, priceMinor: rs(price), taxRate: 500, sac: '999721', ...(commission ? { commissionRate: commission * 100 } : {}) });
    svc.set(name, { id: p.id, minutes, price });
  }
  const plans: { id: string; items: [string, number][]; days: number }[] = [];
  for (const p of PACKAGES) {
    const plan = await owner.post<Doc>('/salon/package-plans', { name: p.name, priceMinor: rs(p.price), taxRate: 500, validityDays: p.days, items: p.items.map(([n, sessions]) => ({ serviceId: svc.get(n)!.id, sessions })) });
    plans.push({ id: plan.id, items: p.items, days: p.days });
  }
  const memPlans: string[] = [];
  for (const m of MEMBERSHIPS) memPlans.push((await owner.post<Doc>('/salon/membership-plans', { name: m.name, feeMinor: rs(m.fee), taxRate: 500, discountRate: m.rate, appliesTo: m.appliesTo, validityDays: 365 })).id);

  // ---- clients: packages and memberships, tracked here so visits redeem only what is left
  const clients = [...h.customers.entries()].map(([name, c]) => ({ name, id: c.id }));
  const packs: { client: string; planIdx: number; id?: string; left: Map<string, number>; from: number }[] = [];
  const members = new Set<string>();
  const pay = async (path: string, body: Record<string, unknown>, method: 'cash' | 'upi' | 'card') => {
    const q = await desk.post<{ totalMinor: number }>(path, { ...body, preview: true });
    return desk.post<Doc>(path, { ...body, payments: [{ method, amountMinor: q.totalMinor }] });
  };
  const sellPack = (client: (typeof clients)[number], planIdx: number, at: Date) => {
    const p: (typeof packs)[number] = { client: client.id, planIdx, left: new Map(plans[planIdx]!.items.map(([n, k]) => [n, k])), from: +at };
    packs.push(p);
    h.at(at, 'package sold', async () => { p.id = (await pay('/salon/packages', { branchId, planId: plans[planIdx]!.id, customerId: client.id }, r.pick(['upi', 'card'] as const))).id; });
  };
  const packages = [[0, 0], [1, 0], [2, 1], [3, 2], [4, 0], [5, 2], [6, 1], [7, 2], [9, 0], [12, 2]] as const;
  packages.forEach(([ci, planIdx], k) => sellPack(clients[ci]!, planIdx, h.day(-29 + k * 3, 11, 20 + k)));
  [[1, 0], [6, 1], [8, 0], [10, 1], [14, 0], [17, 0], [20, 1]].forEach(([ci, mi], k) => {
    const c = clients[ci!]!;
    h.at(h.day(-27 + k * 3, 12, 5), 'membership sold', async () => {
      await pay('/salon/memberships', { branchId, planId: memPlans[mi!]!, customerId: c.id }, r.pick(['upi', 'card', 'cash'] as const));
      members.add(c.id);
    });
  });
  for (const [ci, pref] of [[0, { hairType: 'Fine, straight', skinType: 'Combination', preferences: 'Prefers Divya for facials; likes a quiet room.', sensitivities: 'Fragrance in face packs' }], [2, { hairType: 'Thick, wavy', preferences: 'Layered cut, no thinning shears.' }], [3, { preferences: 'Fade on the sides, scissors on top. Beard line kept natural.' }], [6, { hairType: 'Colour-treated', preferences: 'Ammonia-free colour only, shade 5.3.', sensitivities: 'Ammonia hair colour' }], [9, { skinType: 'Oily', preferences: 'Clean-up every 3 weeks.' }]] as const) {
    h.at(h.day(-20 + ci, 18, 30), 'client preferences', () => desk.put(`/salon/clients/${clients[ci]!.id}/profile`, { ...pref, preferredStaffId: h.employees.get(STYLISTS[ci % 4]!.name)!.id }));
  }

  // ---- the month of bookings, visits and checkouts
  const retail = [...h.products.values()].filter((p) => p.kind === 'standard');
  let visits = 0;
  for (let day = -30; day <= 2; day++) {
    const busy = h.day(day, 12).getDay() === 0 || h.day(day, 12).getDay() === 6 ? 1.4 : 1;
    const inChair = new Set<string>();
    for (const st of STYLISTS) {
      const staffId = h.employees.get(st.name)!.id;
      let cursor = h.day(day, 10, r.pick([0, 15, 30]));
      const close = h.day(day, 20, 30);
      const target = Math.round(r.int(4, 7) * busy);
      for (let k = 0; k < target; k++) {
        cursor = plus(cursor, r.pick([0, 0, 15, 30, 45, 60]));
        const pickSvc = () => r.weighted(st.skills.map((s, i) => [s, st.weights[i]!] as const), (x) => x[1])[0];
        const names = [pickSvc()];
        if (r.chance(0.25)) { const more = pickSvc(); if (!names.includes(more)) names.push(more); }
        const minutes = names.reduce((a, n) => a + svc.get(n)!.minutes, 0);
        const start = cursor;
        const end = plus(start, minutes);
        if (+end > +close) break;
        cursor = end;
        // a client who has a package for this service is likelier to book it
        const pk = packs.find((p) => +start > p.from + 3_600_000 && names.some((n) => (p.left.get(n) ?? 0) > 0) && !inChair.has(p.client) && r.chance(0.12));
        const client = pk ? clients.find((c) => c.id === pk.client)! : r.pick(clients);
        if (inChair.has(client.id)) continue;
        inChair.add(client.id);
        visits++;
        const appt: { id?: string } = {};
        const lead = r.pick([0, 0, 1, 2]);
        let bookAt = lead === 0 ? plus(start, -r.int(20, 120)) : h.day(day - lead, r.int(10, 19), r.int(0, 59));
        if (+bookAt > now) bookAt = h.today(0.05 + r.next() * 0.1);
        if (+bookAt >= +start) bookAt = plus(start, -5);
        if (+bookAt > now) continue;
        h.at(bookAt, 'salon booking', async () => {
          appt.id = (await desk.post<Doc>('/salon/appointments', { branchId, customerId: client.id, serviceIds: names.map((n) => svc.get(n)!.id), staffId, start: start.toISOString() })).id;
        });
        const roll = r.next();
        if (roll < 0.05) {
          if (+start + 30 * 60_000 < now) h.at(plus(start, 30), 'no-show', () => desk.post(`/appointments/${appt.id}/status`, { status: 'no_show' }));
          continue;
        }
        if (roll < 0.08) {
          const at = new Date(Math.min(+start - 60 * 60_000, now));
          if (+at > +bookAt) h.at(at, 'cancelled', () => desk.post(`/appointments/${appt.id}/status`, { status: 'cancelled' }));
          continue;
        }
        if (+start > now) continue;
        h.at(plus(start, -r.int(0, 8)), 'in chair', () => desk.post(`/appointments/${appt.id}/status`, { status: 'arrived' }));
        const outAt = plus(end, r.int(2, 10));
        if (+outAt > now) continue;
        // package sessions drawn here, at planning time, so a package is never over-redeemed
        const services = names.map((n) => {
          const own = packs.find((p) => p.client === client.id && +start > p.from + 3_600_000 && (p.left.get(n) ?? 0) > 0);
          if (own) own.left.set(n, own.left.get(n)! - 1);
          return { name: n, pack: own };
        });
        const products = r.chance(0.22) ? [{ productId: r.pick(retail).id, qtyMilli: 1000, staffId }] : [];
        const method = r.pick(['upi', 'upi', 'card', 'cash'] as const);
        h.at(outAt, 'salon checkout', () => pay('/salon/checkout', {
          branchId, appointmentId: appt.id,
          services: services.map((s) => ({ productId: svc.get(s.name)!.id, staffId, packageId: s.pack?.id })),
          products,
        }, method));
      }
    }
  }
  // a walk-in retail purchase with no service
  h.at(h.day(-4, 17, 40), 'retail only', () => pay('/salon/checkout', { branchId, customerId: clients[11]!.id, products: [{ productId: retail[0]!.id, qtyMilli: 2000 }] }, 'upi'));
  h.stats.salonVisits = visits;
  void members;
}
