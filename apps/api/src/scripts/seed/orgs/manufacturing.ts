import { setClock as clock } from '../clock';
import { postRaw } from '../http';
import type { Doc, H, OrgSpec, ProductSpec } from '../types';
import { pdf } from './kanchi';

const rm = (name: string, unit: string, cost: number, open: number, hsn: string, cat = 'Raw materials'): ProductSpec => ({ name, unit, cost, price: 0, gst: 18, hsn, kind: 'raw_material', cat, open, w: 0, reorder: Math.round(open / 4), incl: false });
const fg = (name: string, price: number, cost: number, open: number, hsn: string): ProductSpec => ({ name, price, cost, gst: 18, hsn, kind: 'finished_good', cat: 'Finished goods', open, w: 1, q: [1, 4], incl: false, wholesale: Math.round(price * 0.96), reorder: 20 });

export const kongu: OrgSpec = {
  key: 'kongu', seed: 505, name: 'Kongu Precision Components', legalName: 'Kongu Precision Components Private Limited', industry: 'manufacturing', plan: 'enterprise',
  modules: ['pos', 'purchasing', 'accounting', 'hrm', 'payroll', 'manufacturing', 'documents'],
  ownerEmail: 'owner@kongu.demo', ownerName: 'Balasubramaniam K', phone: '0421 2470 330', email: 'sales@kongu.demo', pan: 'AAJCK2468Q', gstin: '33AAJCK2468Q1Z1',
  address: { line1: 'SF 214, SIDCO Industrial Estate', line2: 'Mudalipalayam', city: 'Tiruppur', state: 'Tamil Nadu', postalCode: '641606' },
  upiId: 'konguprecision@okaxis', invoiceTerms: 'Payment within the agreed credit period by RTGS/NEFT. Material dispatched at buyer’s risk. Warranty against manufacturing defects for 12 months.',
  mainBranchName: 'Registered office',
  branches: [{ name: 'Plant 1', code: 'PL1', city: 'Tiruppur', line1: 'SF 214, SIDCO Industrial Estate', postalCode: '641606', warehouses: [{ name: 'Raw material store', code: 'PL1-RM', type: 'warehouse' }, { name: 'Shop floor', code: 'PL1-SF', type: 'production' }] }],
  staff: [
    { name: 'Nithya Krishnan', email: 'stores@kongu.demo', role: 'inventory_manager', branches: ['PL1'] },
    { name: 'Hari Prasad', email: 'hr@kongu.demo', role: 'hr_manager', branches: 'all' },
    { name: 'Senthil Velan', email: 'production@kongu.demo', role: 'branch_manager', branches: ['PL1'] },
  ],
  sellBranch: 'PL1', sellWarehouse: 'PL1-RM', buyWarehouse: 'PL1-RM', cashier: 'production@kongu.demo',
  categories: ['Raw materials', 'Consumables', 'Packing', 'Finished goods'],
  products: [
    rm('MS sheet 3 mm', 'kg', 72, 2_400, '72085290'), rm('MS round bar EN8 40 mm', 'kg', 86, 1_500, '72142090'), rm('CI casting — pump housing blank', 'pcs', 640, 220, '73251000'),
    rm('Hex bolt M10 × 40', 'pcs', 6, 8_000, '73181500'), rm('Hex nut M10', 'pcs', 2, 8_000, '73181600'), rm('Spring washer M10', 'pcs', 1, 8_000, '73182100'),
    rm('Bearing 6205 ZZ', 'pcs', 145, 300, '84821011'), rm('Red oxide primer', 'ltr', 240, 120, '32089090', 'Consumables'), rm('Welding electrode 3.15 mm', 'kg', 210, 80, '83111000', 'Consumables'),
    rm('Corrugated box 5-ply', 'pcs', 38, 600, '48191010', 'Packing'),
    fg('Pump mounting bracket PB-40', 420, 280, 260, '84139190'),
    fg('Motor base plate MB-75', 1_150, 760, 80, '84139190'),
    fg('Flange coupling FC-100', 860, 560, 140, '84836090'),
    fg('Pump housing PH-2 (machined)', 2_350, 1_580, 50, '84139190'),
    fg('Shaft sleeve SS-32', 310, 190, 300, '84839000'),
  ],
  customers: [
    { name: 'Shakti Pumps & Motors', gstin: '33AABCS3001K1Z6', city: 'Coimbatore', tier: 'wholesale', credit: 1_500_000, creditDays: 45, group: 'OEM', phone: '0422 2600 100' },
    { name: 'Deccan Agro Pumps', gstin: '29AACCD3002L1Z4', city: 'Bengaluru', state: 'Karnataka', tier: 'wholesale', credit: 1_000_000, creditDays: 45, group: 'OEM', phone: '080 2839 4400' },
    { name: 'Malabar Engineering Works', gstin: '32AAEFM3003M1Z2', city: 'Kochi', state: 'Kerala', tier: 'wholesale', credit: 600_000, creditDays: 30, group: 'OEM', phone: '0484 2556 677' },
    { name: 'Sri Ranga Textile Machinery', gstin: '33AAGFS3004N1Z0', city: 'Tiruppur', tier: 'wholesale', credit: 400_000, creditDays: 30, group: 'Spares', phone: '0421 2211 345' },
  ],
  suppliers: [
    { name: 'Salem Steel Traders', gstin: '33AABFS4001P1Z8', city: 'Salem', state: 'Tamil Nadu', terms: 30, supplies: ['MS sheet 3 mm', 'MS round bar EN8 40 mm', 'Welding electrode 3.15 mm'] },
    { name: 'Coimbatore Foundry Works', gstin: '33AACFC4002Q1Z6', city: 'Coimbatore', state: 'Tamil Nadu', terms: 45, supplies: ['CI casting — pump housing blank'] },
    { name: 'Kovai Fasteners & Bearings', gstin: '33AADFK4003R1Z4', city: 'Coimbatore', state: 'Tamil Nadu', terms: 30, supplies: ['Hex bolt M10 × 40', 'Hex nut M10', 'Spring washer M10', 'Bearing 6205 ZZ', 'Red oxide primer', 'Corrugated box 5-ply'] },
  ],
  employees: [
    { name: 'Senthil Velan', designation: 'Production manager', department: 'Production', ctc: 62_000, joined: '2019-07-01', gender: 'male' },
    { name: 'Nithya Krishnan', designation: 'Stores officer', department: 'Stores', ctc: 34_000, joined: '2021-03-15', gender: 'female' },
    { name: 'Hari Prasad', designation: 'HR & admin executive', department: 'Admin', ctc: 36_000, joined: '2020-10-05', gender: 'male', branch: 'MAIN' },
    { name: 'Palanisamy R', designation: 'CNC operator', department: 'Machining', ctc: 22_000, joined: '2022-02-14', gender: 'male' },
    { name: 'Gowtham S', designation: 'CNC operator', department: 'Machining', ctc: 20_500, joined: '2023-08-21', gender: 'male' },
    { name: 'Mariappan K', designation: 'Welder', department: 'Fabrication', ctc: 21_000, joined: '2021-12-06', gender: 'male' },
    { name: 'Vasanthi P', designation: 'QC inspector', department: 'Quality', ctc: 26_000, joined: '2022-06-27', gender: 'female' },
    { name: 'Dinesh Kumar', designation: 'Fitter', department: 'Assembly', ctc: 18_500, joined: '2024-01-22', gender: 'male' },
    { name: 'Ayyappan M', designation: 'Helper', department: 'Fabrication', ctc: 14_000, joined: '2025-04-07', gender: 'male' },
    { name: 'Kalpana Devi', designation: 'Painter', department: 'Finishing', ctc: 16_000, joined: '2024-09-16', gender: 'female' },
    { name: 'Arul Jothi', designation: 'Accounts executive', department: 'Accounts', ctc: 30_000, joined: '2022-11-01', gender: 'male', branch: 'MAIN' },
    { name: 'Suresh Babu', designation: 'Maintenance technician', department: 'Maintenance', ctc: 24_000, joined: '2020-05-18', gender: 'male' },
  ],
  capital: 6_000_000,
  b2b: { perWeek: 4, lines: [1, 2], qtyScale: 10 },
  expenses: [
    { day: -27, code: '6200', payee: 'TANGEDCO', amount: 1_86_400, method: 'bank', note: 'HT power — plant', tax: 0 },
    { day: -20, code: '6700', payee: 'Precision CNC Services', amount: 28_500, method: 'bank', note: 'Spindle bearing replacement — VMC 2', tax: 4_347 },
    { day: -14, code: '6300', payee: 'KPN Parcel Service', amount: 16_200, method: 'bank', note: 'Freight to Bengaluru and Kochi', tax: 2_471 },
    { day: -9, code: '6500', payee: 'Tiruppur Industrial Gases', amount: 9_440, method: 'upi', note: 'Oxygen and argon cylinders', tax: 1_440 },
    { day: -3, code: '6500', payee: 'TUV assessor', amount: 23_600, method: 'bank', note: 'ISO 9001 surveillance audit', tax: 3_600 },
  ],
  extra: async (h) => {
    await manufacturingHistory(h);
    await konguPeople(h);
  },
};

async function manufacturingHistory(h: H) {
  const { owner } = h;
  const prod = h.user('production@kongu.demo');
  const branchId = h.branch.get('PL1')!;
  const warehouseId = h.wh.get('PL1-RM')!;
  const id = (n: string) => h.products.get(n)!._id;
  const boms: Record<string, Doc> = {};
  const def: [string, [string, number, number?][], [string, string, number, number][], number][] = [
    ['Pump mounting bracket PB-40', [['MS sheet 3 mm', 1.6, 300], ['Hex bolt M10 × 40', 4], ['Hex nut M10', 4], ['Spring washer M10', 4], ['Red oxide primer', 0.05]], [['Laser cutting', 'Laser', 4, 1_800], ['Bending', 'Press brake', 3, 1_200], ['Welding', 'Weld bay', 6, 2_600], ['Painting', 'Paint booth', 4, 900]], 1_500],
    ['Motor base plate MB-75', [['MS sheet 3 mm', 6.5, 250], ['Hex bolt M10 × 40', 6], ['Hex nut M10', 6], ['Red oxide primer', 0.15], ['Welding electrode 3.15 mm', 0.2]], [['Cutting', 'Laser', 8, 3_400], ['Welding', 'Weld bay', 14, 6_200], ['Drilling', 'Radial drill', 6, 2_100], ['Painting', 'Paint booth', 6, 1_400]], 4_000],
    ['Flange coupling FC-100', [['MS round bar EN8 40 mm', 3.2, 400]], [['Turning', 'CNC lathe', 12, 5_200], ['Keyway milling', 'VMC', 8, 3_600], ['Inspection', 'QC', 3, 600]], 2_500],
    ['Pump housing PH-2 (machined)', [['CI casting — pump housing blank', 1], ['Bearing 6205 ZZ', 2], ['Corrugated box 5-ply', 1]], [['Facing & boring', 'VMC', 22, 11_000], ['Leak test', 'QC', 6, 1_500], ['Assembly', 'Assembly', 10, 3_000]], 6_000],
    ['Shaft sleeve SS-32', [['MS round bar EN8 40 mm', 0.9, 300]], [['Turning', 'CNC lathe', 5, 2_100], ['Grinding', 'Cylindrical grinder', 4, 1_900]], 800],
  ];
  for (const [product, comps, ops, overhead] of def) {
    boms[product] = await owner.post<Doc>('/boms', {
      productId: id(product), outputQtyMilli: 1000, name: `${product} — rev B`, overheadMinor: overhead,
      components: comps.map(([n, q, scrap]) => ({ productId: id(n), qtyMilli: Math.round(q * 1000), scrapRate: scrap ?? 0 })),
      operations: ops.map(([name, workCentre, minutes, costMinor]) => ({ name, workCentre, minutes, costMinor })),
    });
  }
  const wo = (day: number, product: string, qty: number, flow: 'complete' | 'progress' | 'released' | 'planned' | 'cancel', rejected = 0) => {
    let woId = '';
    const start = day >= 0 ? h.today(0.2) : h.day(day, 9, 30);
    h.at(start, 'work order', async () => {
      const w = await prod.post<Doc & { operations: unknown[] }>('/work-orders', { branchId, warehouseId, bomId: boms[product]!._id, plannedQtyMilli: qty * 1000, startDate: h.day(day, 12).toISOString().slice(0, 10), dueDate: h.day(day + 4, 12).toISOString().slice(0, 10), workCentre: 'Plant 1', note: flow === 'planned' ? 'Waiting for customer schedule confirmation' : undefined });
      woId = w._id;
      if (flow === 'planned') return;
      if (flow === 'cancel') {
        await owner.post(`/work-orders/${woId}/cancel`, { reason: 'Customer deferred the order to next quarter' }).catch(() => owner.post(`/work-orders/${woId}/cancel`));
        return;
      }
      setClock(h, start, 0.5);
      await owner.post(`/work-orders/${woId}/release`);
      if (flow === 'released') return;
      setClock(h, start, 1.5);
      await prod.post(`/work-orders/${woId}/issue`, {});
      const ops = (w.operations ?? []).length;
      for (let i = 0; i < (flow === 'complete' ? ops : Math.ceil(ops / 2)); i++) {
        setClock(h, start, 3 + i * 4);
        await prod.post(`/work-orders/${woId}/operations/${i}`, { done: true });
      }
      if (flow === 'progress') {
        setClock(h, start, 20);
        await prod.post(`/work-orders/${woId}/produce`, { goodQtyMilli: Math.round(qty * 0.4) * 1000, rejectedQtyMilli: 0, note: 'First lot moved to finished stock' });
        return;
      }
      setClock(h, start, 30);
      await prod.post(`/work-orders/${woId}/produce`, { goodQtyMilli: (qty - rejected) * 1000, rejectedQtyMilli: rejected * 1000, complete: true, note: rejected ? `${rejected} rejected at QC — porosity / dimensional` : 'All passed QC' });
    });
  };
  wo(-33, 'Pump mounting bracket PB-40', 200, 'complete', 4);
  wo(-29, 'Shaft sleeve SS-32', 300, 'complete', 6);
  wo(-24, 'Flange coupling FC-100', 120, 'complete', 2);
  wo(-19, 'Pump housing PH-2 (machined)', 60, 'complete', 3);
  wo(-14, 'Motor base plate MB-75', 50, 'complete', 1);
  wo(-10, 'Pump mounting bracket PB-40', 220, 'complete', 5);
  wo(-6, 'Shaft sleeve SS-32', 250, 'complete', 3);
  wo(-3, 'Pump housing PH-2 (machined)', 50, 'progress');
  wo(-2, 'Flange coupling FC-100', 100, 'released');
  wo(-1, 'Motor base plate MB-75', 40, 'planned');
  wo(-12, 'Flange coupling FC-100', 80, 'cancel');
  wo(0, 'Pump mounting bracket PB-40', 150, 'planned');
}

function setClock(h: H, start: Date, hours: number) {
  // nested steps within one event: move the seed clock forward from the event start
  void h;
  clock(new Date(start.getTime() + hours * 3_600_000));
}


// ------------------------------------------------------------------ people: claims, reviews, an exit

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * HR beyond attendance and salary: an expense claim paid with last month's salary (and one waiting
 * for approval), a half-year review cycle at different stages, and a maintenance technician who
 * resigned, served notice and was settled in full and final.
 */
async function konguPeople(h: H) {
  const { owner } = h;
  const hr = h.user('hr@kongu.demo');
  const prod = h.user('production@kongu.demo');
  const emp = (n: string) => h.employees.get(n)!._id;
  const users = await owner.get<{ items: { _id: string; email: string }[] }>('/users?pageSize=100');
  const userId = (email: string) => users.items.find((u) => u.email === email)!._id;
  const ownerId = userId(h.spec.ownerEmail);
  // Staff who log in are linked to their employee records: they file their own claims and self reviews.
  for (const [name, email] of [['Senthil Velan', 'production@kongu.demo'], ['Hari Prasad', 'hr@kongu.demo'], ['Nithya Krishnan', 'stores@kongu.demo']] as const) {
    await owner.patch(`/employees/${emp(name)}`, { userId: userId(email) });
  }

  const today = h.day(0, 12);
  const prevStart = new Date(today.getFullYear(), today.getMonth() - 1, 1, 12);
  const at = (base: Date, days: number, hour: number, minute = 0) => new Date(base.getFullYear(), base.getMonth(), base.getDate() + days, hour, minute);
  const bill = (title: string, lines: string[]) => pdf(title, lines);

  // 1. Supplier-visit travel, approved before month end and paid with the salary run on the 1st/2nd.
  const tripDay = at(prevStart, 17, 9);
  h.at(at(prevStart, 17, 19), 'expense claim', async () => {
    const c = await prod.post<Doc>('/reimbursements', { category: 'travel', expenseDate: ymd(tripDay), description: 'Taxi to Coimbatore Foundry Works — casting quality review', amountMinor: 184_000, vendorName: 'Kovai Call Taxi' });
    await postRaw(prod, `/documents?entityType=reimbursement&entityId=${c._id}&title=${encodeURIComponent('Taxi bill')}`, bill('Kovai Call Taxi — trip receipt', [`Date: ${ymd(tripDay)}`, 'Tiruppur SIDCO to Coimbatore Foundry Works and back', 'Distance: 112 km', 'Fare: Rs 1,840.00 (incl. tolls)']), 'application/pdf', 'taxi-receipt.pdf');
    clock(at(prevStart, 19, 11, 20));
    await owner.post(`/reimbursements/${c._id}/approve`, { payout: 'payroll' });
  });
  // 2. A fuel claim HR entered for a CNC operator, waiting for the owner's approval.
  h.at(h.day(-2, 17, 40), 'expense claim', async () => {
    const c = await hr.post<Doc>('/reimbursements', { employeeId: emp('Gowtham S'), category: 'fuel', expenseDate: ymd(h.day(-3, 12)), description: 'Two-wheeler fuel — urgent bearing pickup from Kovai Fasteners', amountMinor: 45_000, gstMinor: 0, vendorName: 'Indian Oil — Avinashi Road' });
    await postRaw(hr, `/documents?entityType=reimbursement&entityId=${c._id}&title=${encodeURIComponent('Fuel bill')}`, bill('Indian Oil — fuel receipt', ['Petrol 4.21 L @ Rs 106.89', 'Amount: Rs 450.00']), 'application/pdf', 'fuel-bill.pdf');
  });

  // 3. Half-year review: HR launches it; the production manager reviews his team.
  const from = new Date(today.getFullYear(), today.getMonth() - 5, 1, 12);
  const to = new Date(today.getFullYear(), today.getMonth() + 1, 0, 12);
  const mon = (d: Date) => d.toLocaleString('en-IN', { month: 'short', year: 'numeric' });
  const rate = (rs: number[], note: string[]) => ['g1', 'g2', 'c1', 'c2', 'c3'].map((key, i) => ({ key, rating: rs[i], comment: note[i] || undefined }));
  const reviewOf = async (api: typeof owner, name: string) => (await api.get<{ items: Doc[] }>('/reviews?scope=all')).items.find((r) => r.employeeName === name)!._id;
  h.at(h.day(-14, 10), 'review cycle', async () => {
    const cycle = await hr.post<Doc>('/reviews/cycles', {
      name: `Half-year review ${mon(from)} – ${mon(to)}`, periodFrom: ymd(from), periodTo: ymd(to), selfDue: ymd(h.day(-5, 12)), managerDue: ymd(h.day(7, 12)),
      items: [
        { kind: 'goal', title: 'Deliver the monthly production plan on time', description: 'Dispatch dates met for OEM schedules', weight: 30 },
        { kind: 'goal', title: 'Keep the rejection rate under 1.5%', description: 'Internal and customer rejections together', weight: 30 },
        { kind: 'competency', title: 'Safety and 5S on the shop floor' },
        { kind: 'competency', title: 'Teamwork and shift handover' },
        { kind: 'competency', title: 'Ownership of problems' },
      ],
    });
    await hr.post(`/reviews/cycles/${cycle._id}/assign`, { assignments: [
      { employeeId: emp('Senthil Velan'), reviewerUserId: ownerId },
      { employeeId: emp('Nithya Krishnan'), reviewerUserId: userId('production@kongu.demo') },
      { employeeId: emp('Palanisamy R'), reviewerUserId: userId('production@kongu.demo') },
      { employeeId: emp('Gowtham S'), reviewerUserId: userId('production@kongu.demo') },
      { employeeId: emp('Vasanthi P'), reviewerUserId: userId('production@kongu.demo') },
    ] });
  });
  h.at(h.day(-10, 17), 'self review', async () => {
    const id = await reviewOf(hr, 'Senthil Velan');
    await prod.put(`/reviews/${id}/self`, { submit: true, summary: 'Plan met in five of six months; October slipped by four days because of the casting delay.', ratings: rate([4, 3, 4, 4, 4], ['October missed by 4 days', 'Averaged 1.8%; down to 1.2% since the new fixture']) });
  });
  h.at(h.day(-6, 12), 'manager review', async () => {
    const id = await reviewOf(owner, 'Senthil Velan');
    await owner.put(`/reviews/${id}/manager`, { submit: true, overallRating: 4, summary: 'Dependable; took ownership of the rejection problem and fixed it. Needs to plan for supplier delays earlier.', ratings: rate([4, 4, 5, 4, 5], ['Agreed — the foundry delay was outside his control', 'Good recovery after the fixture change']) });
  });
  h.at(h.day(-3, 15), 'final rating', async () => {
    await hr.post(`/reviews/${await reviewOf(hr, 'Senthil Velan')}/finalize`, { finalRating: 4, finalComment: 'Exceeds expectations. Eligible for the April increment band B.' });
  });
  h.at(h.day(-5, 16), 'manager review', async () => {
    const id = await reviewOf(hr, 'Palanisamy R');
    await prod.put(`/reviews/${id}/manager`, { submit: true, overallRating: 3, summary: 'Steady operator; first-off inspection discipline needs work.', ratings: rate([3, 3, 4, 3, 3], ['', 'Two batches of FC-100 reworked in September']) });
  });
  h.at(h.day(-2, 18), 'manager review draft', async () => {
    const id = await reviewOf(hr, 'Gowtham S');
    await prod.put(`/reviews/${id}/manager`, { submit: false, summary: 'Quick learner on the VMC.', ratings: rate([4, 3, 0, 0, 0], ['Covered night shift in August']).map((x) => (x.rating ? x : { key: x.key })) });
  });

  // 4. Exit: the maintenance technician resigns, serves 30 days' notice and is settled in full.
  const leaver = emp('Suresh Babu');
  const lwd = h.day(-6, 12);
  const noticeDay = at(lwd, -29, 12);
  h.leftOn.set(leaver, ymd(lwd));
  h.at(at(noticeDay, 0, 16), 'resignation', async () => {
    await hr.post('/exits', { employeeId: leaver, type: 'resignation', noticeDate: ymd(noticeDay), lastWorkingDay: ymd(lwd), reason: 'Moving to Coimbatore to join the family workshop' });
  });
  h.at(at(lwd, 1, 10, 30), 'full and final', async () => {
    const exit = (await hr.get<{ items: Doc[] }>('/exits')).items.find((x) => String(x.employeeId) === leaver)!;
    await hr.post(`/exits/${exit._id}/compute`, { adjustments: [{ name: 'Tool kit not returned', kind: 'deduction', amountMinor: 120_000 }] });
    clock(at(lwd, 1, 16));
    await owner.post(`/exits/${exit._id}/approve`);
    clock(at(lwd, 2, 11));
    await owner.post(`/exits/${exit._id}/pay`, { method: 'bank', reference: 'NEFT KPC-FNF-01' });
  });
}
