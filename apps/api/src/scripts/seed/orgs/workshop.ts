import { realNow } from '../clock';
import type { Doc, H, OrgSpec, ProductSpec } from '../types';

const part = (name: string, price: number, cost: number, open: number, hsn: string, reorder = Math.round(open / 4)): ProductSpec => ({ name, cat: 'Spare parts', price, cost, gst: 18, hsn, open, w: 0, incl: false, reorder });
const lube = (name: string, price: number, cost: number, open: number, hsn: string): ProductSpec => ({ name, cat: 'Oils & fluids', price, cost, gst: 18, hsn, open, w: 0, incl: false, reorder: Math.round(open / 4) });

const ADVISOR = 'advisor@velancarcare.demo';
const ACCOUNTS = 'accounts@velancarcare.demo';

/** Multi-brand car service centre: vehicle register, estimates approved by the customer, parts issued to jobs, reminders. */
export const velan: OrgSpec = {
  key: 'velan', seed: 919, name: 'Velan Car Care', legalName: 'Velan Car Care', industry: 'automobile', plan: 'enterprise',
  modules: ['pos', 'purchasing', 'accounting', 'hrm', 'payroll', 'services', 'automobile'],
  ownerEmail: 'owner@velancarcare.demo', ownerName: 'Velmurugan K', phone: '0421 2470 318', email: 'service@velancarcare.demo', pan: 'AAPFV5521Q', gstin: '33AAPFV5521Q1Z8',
  address: { line1: '118, Avinashi Road', line2: 'Pushpa Theatre junction', city: 'Tiruppur', state: 'Tamil Nadu', postalCode: '641602' },
  upiId: 'velancarcare@okaxis',
  invoiceTerms: 'Parts and labour warranty as printed on this invoice, from the date of delivery. Replaced parts are returned to the customer on request. Vehicles left more than 3 days after the ready call attract parking charges.',
  mainBranchName: 'Avinashi Road workshop',
  branches: [],
  staff: [
    { name: 'Senthil Kumar R', email: ADVISOR, role: 'branch_manager', branches: ['MAIN'] },
    { name: 'Kavitha Selvaraj', email: ACCOUNTS, role: 'cashier', branches: ['MAIN'] },
  ],
  sellBranch: 'MAIN', sellWarehouse: 'MAIN-ST', buyWarehouse: 'MAIN-ST', cashier: ACCOUNTS,
  categories: ['Spare parts', 'Oils & fluids'],
  products: [
    lube('Engine oil 5W-30 synthetic (3.5 L)', 2_450, 1_720, 40, '27101980'),
    lube('Engine oil 15W-40 diesel (6 L)', 2_980, 2_100, 24, '27101980'),
    lube('Coolant concentrate (1 L)', 420, 260, 30, '38200000'),
    lube('Brake fluid DOT 4 (500 ml)', 380, 210, 30, '38190010'),
    lube('AC refrigerant R134a (can)', 1_150, 690, 30, '29033990'),
    part('Oil filter', 320, 170, 60, '84212300'),
    part('Air filter', 480, 260, 40, '84213100'),
    part('Cabin AC filter', 540, 290, 40, '84213990'),
    part('Diesel fuel filter', 820, 470, 20, '84212300'),
    part('Spark plug (iridium)', 690, 410, 48, '85111000'),
    part('Front brake pad set', 2_350, 1_480, 20, '87083000'),
    part('Rear brake shoe set', 1_650, 1_020, 12, '87083000'),
    part('Clutch plate & pressure plate kit', 6_900, 4_850, 6, '87089300', 2),
    part('Battery 12 V 35 Ah', 5_400, 4_100, 8, '85071000', 2),
    part('Headlamp bulb H4', 360, 190, 30, '85392120'),
    part('Wiper blade set', 690, 380, 20, '40169990'),
    part('Front bumper (painted, hatchback)', 7_800, 5_600, 3, '87081010', 1),
    part('Wheel balancing weights (set)', 120, 45, 80, '73269099'),
    { name: 'Car wash & interior vacuum', cat: 'Spare parts', kind: 'service', price: 450, gst: 18, cost: 0, hsn: '998714', w: 0, incl: false },
  ],
  customers: [
    { name: 'Tiruppur Knit Exports Pvt Ltd', phone: '0421 2234 560', gstin: '33AACCT4471K1Z3', city: 'Tiruppur', credit: 250_000, creditDays: 30, group: 'Fleet account' },
    { name: 'Sri Annamalaiyar Travels', phone: '9443 225 610', gstin: '33ABLFS2210D1Z6', city: 'Tiruppur', credit: 300_000, creditDays: 30, group: 'Fleet account' },
  ],
  suppliers: [
    { name: 'Kongu Auto Spares Distributors', gstin: '33AAFFK7310L1Z2', city: 'Coimbatore', state: 'Tamil Nadu', terms: 30, supplies: ['Spare parts'] },
    { name: 'Noyyal Lubricants', gstin: '33AAGFN9032M1Z5', city: 'Tiruppur', state: 'Tamil Nadu', terms: 15, supplies: ['Oils & fluids'] },
  ],
  employees: [
    { name: 'Senthil Kumar R', designation: 'Service advisor', department: 'Front office', ctc: 32_000, joined: '2021-02-15', gender: 'male' },
    { name: 'Kavitha Selvaraj', designation: 'Accounts & billing', department: 'Front office', ctc: 21_000, joined: '2022-07-04', gender: 'female' },
    { name: 'Murugan P', designation: 'Senior technician', department: 'Workshop', ctc: 30_000, joined: '2019-06-10', gender: 'male' },
    { name: 'Rajesh Kannan', designation: 'Technician', department: 'Workshop', ctc: 22_000, joined: '2022-01-17', gender: 'male' },
    { name: 'Dinesh Babu', designation: 'Auto electrician', department: 'Workshop', ctc: 23_000, joined: '2021-11-08', gender: 'male' },
    { name: 'Saravanan M', designation: 'Denter & painter', department: 'Body shop', ctc: 24_000, joined: '2020-09-21', gender: 'male' },
    { name: 'Ajith Kumar', designation: 'Washer & helper', department: 'Workshop', ctc: 14_000, joined: '2024-04-01', gender: 'male' },
  ],
  capital: 1_800_000,
  expenses: [
    { day: -28, code: '6100', payee: 'Avinashi Road Properties', amount: 85_000, method: 'bank', note: 'Workshop rent' },
    { day: -19, code: '6200', payee: 'TANGEDCO', amount: 18_600, method: 'bank', note: 'Electricity — compressor, lifts, paint booth' },
    { day: -11, code: '6300', payee: 'Green Earth Waste Oil Recyclers', amount: 2_400, method: 'cash', note: 'Waste oil and filter disposal' },
    { day: -4, code: '6800', payee: 'Dinamalar Tiruppur edition', amount: 6_500, method: 'bank', note: 'Monsoon AC check-up camp advertisement', tax: 992 },
  ],
  extra: workshopHistory,
};

type V = { reg: string; make: string; model: string; variant: string; fuel: 'petrol' | 'diesel' | 'cng'; year: number; owner: string; phone?: string; odo: number; kmDay: number };
const VEHICLES: V[] = [
  { reg: 'TN39AK4521', make: 'Maruti Suzuki', model: 'Swift', variant: 'VXi', fuel: 'petrol', year: 2021, owner: 'Prakash Rajendran', phone: '9842011201', odo: 38_400, kmDay: 35 },
  { reg: 'TN39BC7710', make: 'Hyundai', model: 'Creta', variant: 'SX 1.5 CRDi', fuel: 'diesel', year: 2022, owner: 'Dr. Lakshmi Narayanan', phone: '9842011202', odo: 41_250, kmDay: 55 },
  { reg: 'TN42AF1180', make: 'Tata', model: 'Nexon', variant: 'XZ+', fuel: 'petrol', year: 2023, owner: 'Gowri Shankar', phone: '9842011203', odo: 18_900, kmDay: 30 },
  { reg: 'TN39BX2044', make: 'Toyota', model: 'Innova Crysta', variant: '2.4 GX', fuel: 'diesel', year: 2020, owner: 'Sri Annamalaiyar Travels', odo: 162_300, kmDay: 210 },
  { reg: 'TN39BX2045', make: 'Toyota', model: 'Innova Crysta', variant: '2.4 GX', fuel: 'diesel', year: 2020, owner: 'Sri Annamalaiyar Travels', odo: 171_800, kmDay: 220 },
  { reg: 'TN39CA9081', make: 'Maruti Suzuki', model: 'Ertiga', variant: 'ZXi CNG', fuel: 'cng', year: 2022, owner: 'Sri Annamalaiyar Travels', odo: 98_600, kmDay: 180 },
  { reg: 'TN39BM6312', make: 'Mahindra', model: 'XUV700', variant: 'AX5 diesel', fuel: 'diesel', year: 2023, owner: 'Tiruppur Knit Exports Pvt Ltd', odo: 47_200, kmDay: 90 },
  { reg: 'TN39BM6313', make: 'Honda', model: 'City', variant: 'V CVT', fuel: 'petrol', year: 2022, owner: 'Tiruppur Knit Exports Pvt Ltd', odo: 39_700, kmDay: 60 },
  { reg: 'TN39BM6318', make: 'Maruti Suzuki', model: 'Dzire', variant: 'VXi', fuel: 'petrol', year: 2021, owner: 'Tiruppur Knit Exports Pvt Ltd', odo: 72_100, kmDay: 110 },
  { reg: 'TN42AH3307', make: 'Kia', model: 'Seltos', variant: 'HTX', fuel: 'petrol', year: 2022, owner: 'Ramya Venkatesh', phone: '9842011210', odo: 29_800, kmDay: 32 },
  { reg: 'TN39AZ5560', make: 'Maruti Suzuki', model: 'Baleno', variant: 'Delta', fuel: 'petrol', year: 2019, owner: 'Karthik Subramaniam', phone: '9842011211', odo: 64_300, kmDay: 40 },
  { reg: 'TN39BD8823', make: 'Hyundai', model: 'i20', variant: 'Asta', fuel: 'petrol', year: 2021, owner: 'Nithya Balan', phone: '9842011212', odo: 33_100, kmDay: 28 },
  { reg: 'TN42AB9014', make: 'Mahindra', model: 'Scorpio-N', variant: 'Z8', fuel: 'diesel', year: 2023, owner: 'Palanisamy Gounder', phone: '9842011213', odo: 36_500, kmDay: 70 },
  { reg: 'TN39BH4471', make: 'Tata', model: 'Tiago', variant: 'XZ', fuel: 'petrol', year: 2020, owner: 'Selvi Murugesan', phone: '9842011214', odo: 51_900, kmDay: 26 },
  { reg: 'TN39AR1209', make: 'Maruti Suzuki', model: 'Wagon R', variant: 'VXi', fuel: 'petrol', year: 2018, owner: 'Mohammed Ismail', phone: '9842011215', odo: 88_700, kmDay: 45 },
  { reg: 'TN42AG6650', make: 'Hyundai', model: 'Venue', variant: 'SX', fuel: 'petrol', year: 2022, owner: 'Arun Prasad', phone: '9842011216', odo: 27_400, kmDay: 30 },
  { reg: 'TN39BK3345', make: 'Toyota', model: 'Glanza', variant: 'V', fuel: 'petrol', year: 2023, owner: 'Deepa Ramasamy', phone: '9842011217', odo: 14_800, kmDay: 25 },
  { reg: 'TN39BS7782', make: 'Mahindra', model: 'Bolero', variant: 'B6', fuel: 'diesel', year: 2019, owner: 'Kumaravel Textiles', phone: '9842011218', odo: 121_600, kmDay: 95 },
  { reg: 'TN42AD2251', make: 'Renault', model: 'Kwid', variant: 'RXT', fuel: 'petrol', year: 2019, owner: 'Jayanthi Krishnan', phone: '9842011219', odo: 47_300, kmDay: 22 },
  { reg: 'TN39BN5106', make: 'Honda', model: 'Amaze', variant: 'VX', fuel: 'petrol', year: 2021, owner: 'Saravana Perumal', phone: '9842011220', odo: 44_900, kmDay: 38 },
  { reg: 'TN39BV0918', make: 'Kia', model: 'Carens', variant: 'Prestige diesel', fuel: 'diesel', year: 2023, owner: 'Balamurugan S', phone: '9842011221', odo: 31_200, kmDay: 65 },
  { reg: 'TN42AJ7433', make: 'Maruti Suzuki', model: 'Brezza', variant: 'ZXi', fuel: 'petrol', year: 2023, owner: 'Kalaiselvi Mohan', phone: '9842011222', odo: 19_600, kmDay: 34 },
  { reg: 'TN39BT1576', make: 'Tata', model: 'Punch', variant: 'Adventure', fuel: 'petrol', year: 2023, owner: 'Vignesh Waran', phone: '9842011223', odo: 21_700, kmDay: 30 },
  { reg: 'TN39AX6623', make: 'Hyundai', model: 'Grand i10 Nios', variant: 'Sportz', fuel: 'petrol', year: 2020, owner: 'Sumathi Raj', phone: '9842011224', odo: 52_800, kmDay: 30 },
  { reg: 'TN39BF4490', make: 'Maruti Suzuki', model: 'Ciaz', variant: 'Alpha', fuel: 'petrol', year: 2019, owner: 'Rajkumar Natarajan', phone: '9842011225', odo: 78_200, kmDay: 42 },
  { reg: 'TN42AK0187', make: 'Skoda', model: 'Kushaq', variant: 'Style 1.0 TSI', fuel: 'petrol', year: 2022, owner: 'Hari Krishnan', phone: '9842011226', odo: 33_900, kmDay: 40 },
  { reg: 'TN39BL2208', make: 'Volkswagen', model: 'Polo', variant: 'Highline', fuel: 'petrol', year: 2018, owner: 'Anand Kumar', phone: '9842011227', odo: 91_400, kmDay: 33 },
  { reg: 'TN39AT3301', make: 'Mahindra', model: 'Thar', variant: 'LX diesel', fuel: 'diesel', year: 2021, owner: 'Gokulnath Palani', phone: '9842011228', odo: 42_600, kmDay: 38 },
  { reg: 'TN42AE5524', make: 'Maruti Suzuki', model: 'Alto K10', variant: 'VXi', fuel: 'petrol', year: 2020, owner: 'Parvathi Ammal', phone: '9842011229', odo: 39_100, kmDay: 18 },
  { reg: 'TN39BR8867', make: 'Toyota', model: 'Etios Liva', variant: 'GD', fuel: 'diesel', year: 2017, owner: 'Shanmugam Transports', phone: '9842011230', odo: 184_300, kmDay: 140 },
  { reg: 'TN39BW1150', make: 'Hyundai', model: 'Verna', variant: 'SX(O) turbo', fuel: 'petrol', year: 2023, owner: 'Meenakshi Sundaram', phone: '9842011231', odo: 16_200, kmDay: 36 },
  { reg: 'TN42AL4019', make: 'Tata', model: 'Altroz', variant: 'XZ', fuel: 'petrol', year: 2022, owner: 'Pradeep Ganesan', phone: '9842011232', odo: 26_700, kmDay: 31 },
  { reg: 'TN39BG6025', make: 'Maruti Suzuki', model: 'Eeco', variant: '5-seater', fuel: 'cng', year: 2021, owner: 'Velu Provision Stores', phone: '9842011233', odo: 69_800, kmDay: 75 },
  { reg: 'TN39BU3392', make: 'Honda', model: 'Jazz', variant: 'VX', fuel: 'petrol', year: 2019, owner: 'Revathi Chandran', phone: '9842011234', odo: 58_100, kmDay: 29 },
];

interface Tpl { key: string; w: number; complaints: string[]; parts: [string, number, { months?: number; km?: number }?][]; labour: [string, number][]; tech: string; days: number; diagnosis: string; waitParts?: boolean; insurance?: boolean }
const TEMPLATES: Tpl[] = [
  { key: 'service', w: 6, complaints: ['Periodic service due', 'Check brakes and suspension noise'], parts: [['Oil filter', 1], ['Air filter', 1], ['Cabin AC filter', 1], ['Wheel balancing weights (set)', 1]], labour: [['Periodic maintenance service', 2], ['Wheel alignment & balancing', 1]], tech: 'Rajesh Kannan', days: 0, diagnosis: 'Due for periodic service; air filter clogged, cabin filter dusty' },
  { key: 'brakes', w: 2, complaints: ['Squealing noise while braking', 'Brake pedal feels soft'], parts: [['Front brake pad set', 1, { months: 6, km: 10_000 }], ['Brake fluid DOT 4 (500 ml)', 1]], labour: [['Brake pad replacement & caliper service', 1.5]], tech: 'Murugan P', days: 0, diagnosis: 'Front pads worn to 2 mm; brake fluid dark' },
  { key: 'ac', w: 2, complaints: ['AC not cooling enough in the afternoon'], parts: [['AC refrigerant R134a (can)', 2], ['Cabin AC filter', 1]], labour: [['AC gas top-up & leak test', 1.5]], tech: 'Dinesh Babu', days: 0, diagnosis: 'Low refrigerant, no leak found at service ports' },
  { key: 'clutch', w: 1, complaints: ['Clutch slipping on flyover climbs', 'Burning smell after heavy traffic'], parts: [['Clutch plate & pressure plate kit', 1, { months: 12, km: 20_000 }]], labour: [['Clutch overhaul', 5]], tech: 'Murugan P', days: 2, diagnosis: 'Clutch plate worn out; pressure plate fingers uneven', waitParts: true },
  { key: 'battery', w: 1, complaints: ['Car does not start in the morning'], parts: [['Battery 12 V 35 Ah', 1, { months: 24 }]], labour: [['Battery replacement & charging system check', 0.5]], tech: 'Dinesh Babu', days: 0, diagnosis: 'Battery health 41%; alternator output normal' },
  { key: 'electrical', w: 1, complaints: ['Left headlamp not working', 'Wipers leave streaks'], parts: [['Headlamp bulb H4', 2], ['Wiper blade set', 1]], labour: [['Electrical diagnosis & repair', 1]], tech: 'Dinesh Babu', days: 0, diagnosis: 'Both H4 bulbs blackened; wiper rubber hardened' },
  { key: 'accident', w: 0.6, complaints: ['Front bumper damaged in a minor collision', 'Fog lamp housing cracked'], parts: [['Front bumper (painted, hatchback)', 1]], labour: [['Denting & painting — front bumper', 6]], tech: 'Saravanan M', days: 3, diagnosis: 'Bumper cracked beyond repair; brackets intact', insurance: true },
];
const INSPECTION = ['Engine oil level', 'Coolant level', 'Brake pads', 'Tyre condition', 'Battery health', 'Lights & horn', 'Wipers', 'AC cooling', 'Suspension noise', 'Body dents & scratches'];

async function workshopHistory(h: H) {
  const { r, owner } = h;
  const branchId = h.branch.get('MAIN')!;
  const adv = h.user(ADVISOR);
  const acc = h.user(ACCOUNTS);
  const pid = (n: string) => h.products.get(n)!._id;
  const emp = (n: string) => h.employees.get(n)!._id;
  const now = realNow().getTime();
  const past = (d: Date) => d.getTime() < now - 15 * 60_000;

  await owner.put('/workshop/settings', { serviceIntervalMonths: 6, serviceIntervalKm: 10_000, labourWarrantyMonths: 1, labourWarrantyKm: 1_000, labourRateMinor: 65_000, inspectionItems: INSPECTION });

  // the register: every vehicle seen before the history window, with next service already due for some
  const vehicleIds = new Map<string, string>();
  const visiting = new Set<number>();
  // decide visits first so non-visiting vehicles get a realistic due date
  type Visit = { v: number; day: number; tpl: Tpl; seq: number; claim?: boolean };
  const visits: Visit[] = [];
  const busyUntil = new Map<number, number>();
  let seq = 0;
  for (let d = -30; d <= 0; d++) {
    const sunday = h.day(d, 12).getDay() === 0;
    const n = sunday ? r.int(0, 1) : d >= -2 ? r.int(2, 4) : r.int(1, 3);
    for (let k = 0; k < n; k++) {
      const free = VEHICLES.map((_, i) => i).filter((i) => i < 24 && (busyUntil.get(i) ?? -99) < d - 6); // the rest are regulars not due in the window
      if (!free.length) break;
      const v = r.pick(free);
      const tpl = r.weighted(TEMPLATES, (t) => (t.key === 'accident' && d > -6 ? 0 : t.w));
      visits.push({ v, day: d, tpl, seq: seq++ });
      busyUntil.set(v, d + tpl.days + 1);
      visiting.add(v);
    }
  }
  // a comeback under warranty: brake pads replaced earlier squeal again
  const firstBrake = visits.find((x) => x.tpl.key === 'brakes' && x.day <= -14);
  const comeback = firstBrake ? Math.min(firstBrake.day + 10, -3) : 0;
  if (firstBrake && !visits.some((x) => x !== firstBrake && x.v === firstBrake.v && x.day >= comeback - 4 && x.day <= comeback + 1)) visits.push({ v: firstBrake.v, day: comeback, tpl: { ...TEMPLATES[1]!, complaints: ['Brake squeal is back after the last service'], diagnosis: 'Pad set from last visit glazed — replaced under warranty', parts: [['Front brake pad set', 1]] }, seq, claim: true });

  for (const [i, v] of VEHICLES.entries()) {
    const due = visiting.has(i) ? undefined : h.day(r.int(-12, 50), 12).toISOString().slice(0, 10);
    const body = {
      branchId, registrationNo: v.reg, make: v.make, model: v.model, variant: v.variant, fuel: v.fuel, year: v.year, odometerKm: v.odo,
      vin: `MA${v.make.slice(0, 1)}${v.reg.slice(-4)}${v.year}${String(100_000 + i * 7919).slice(-6)}`, engineNo: `${v.fuel === 'diesel' ? 'D' : 'K'}${v.year % 100}${String(400_000 + i * 6007)}`,
      insurer: r.pick(['Kaveri General Insurance', 'Bhavani Motor Insurance', 'Southern Shield Insurance']), insuranceExpiry: h.day(r.int(20, 320), 12).toISOString().slice(0, 10),
      ...(h.customers.has(v.owner) ? { customerId: h.customers.get(v.owner)!._id } : { customer: { name: v.owner, phone: v.phone } }),
      ...(due ? { nextServiceDate: due, nextServiceKm: Math.round((v.odo + v.kmDay * 120) / 1000) * 1000 } : {}),
    };
    vehicleIds.set(v.reg, (await adv.post<Doc>('/workshop/vehicles', body))._id);
  }

  // reminder calls for vehicles coming due
  const notVisiting = VEHICLES.map((_, i) => i).filter((i) => !visiting.has(i)).slice(0, 6);
  notVisiting.forEach((i, k) => {
    h.at(h.day(-3 + (k % 3), 11, 15 + k * 7), 'service reminder', () => adv.post(`/workshop/vehicles/${vehicleIds.get(VEHICLES[i]!.reg)}/reminders`, {
      channel: k % 2 ? 'whatsapp' : 'call', outcome: (['booked', 'call_back', 'not_reachable', 'booked', 'declined', 'call_back'] as const)[k],
      note: ['Will come Saturday morning', 'Asked to call after Pongal', undefined, 'Booked for next Tuesday', 'Moved to another city', 'Travelling — call next week'][k], followUpOn: k % 2 ? h.day(5, 12).toISOString().slice(0, 10) : undefined,
    }));
  });

  const odo = new Map(VEHICLES.map((v, i) => [i, v.odo]));
  for (const visit of visits.sort((a, b) => a.day - b.day || a.seq - b.seq)) {
    const v = VEHICLES[visit.v]!;
    const vid = vehicleIds.get(v.reg)!;
    const tpl = visit.tpl;
    const reading = Math.round((odo.get(visit.v)! + v.kmDay * (visit.day + 40) * 0.25 + r.int(50, 400)) / 10) * 10;
    odo.set(visit.v, reading);
    const startH = 9 + (visit.seq % 3);
    const t0 = visit.day === 0 ? h.today(0.1 + (visit.seq % 3) * 0.12) : h.day(visit.day, startH, 10);
    const later = (minutes: number) => new Date(t0.getTime() + minutes * 60_000);
    const doneDay = visit.day + tpl.days;
    const steps: [Date, string, (job: { id: string }) => Promise<unknown>][] = [];
    const job = { id: '' };
    const declined = !visit.claim && tpl.key !== 'service' && r.chance(0.08);
    const credit = h.customers.has(v.owner);
    const tech = emp(tpl.tech);
    const helper = tpl.key === 'service' ? [emp('Ajith Kumar')] : [];
    // Bigger jobs for walk-in customers start with an advance, taken as a customer receipt and adjusted on the bill.
    const advance = credit ? undefined : tpl.key === 'clutch' ? { advanceMinor: 300_000, advanceMethod: 'upi', advanceReference: `UPI${r.int(100_000, 999_999)}` } : tpl.insurance ? { advanceMinor: 200_000, advanceMethod: 'cash' } : undefined;

    steps.push([t0, 'job intake', async () => {
      const j = await adv.post<Doc>('/workshop/jobs', {
        branchId, vehicleId: vid, odometerKm: reading, fuelLevel: r.pick(['quarter', 'half', 'three_quarter']), complaints: tpl.complaints,
        inspection: INSPECTION.map((item) => ({ item, result: tpl.key === 'brakes' && item === 'Brake pads' ? 'replace' : tpl.key === 'battery' && item === 'Battery health' ? 'replace' : tpl.key === 'ac' && item === 'AC cooling' ? 'attention' : r.chance(0.08) ? 'attention' : 'ok' })),
        technicianIds: [tech, ...helper], priority: tpl.insurance ? 'high' : 'normal', promisedAt: h.day(doneDay, 18).toISOString(),
        insurance: tpl.insurance ? { insurer: 'Kaveri General Insurance', policyNo: `KGI/MC/${v.year}/${String(48_000 + visit.seq * 13)}`, claimNo: `CLM-${String(260_000 + visit.seq * 71)}`, surveyor: 'R. Mahalingam (surveyor)', status: 'intimated' } : undefined,
        ...advance,
      });
      job.id = j._id;
    }]);
    steps.push([later(45), 'job estimate', async () => {
      const parts = [...tpl.parts];
      if (tpl.key === 'service') parts.unshift([v.fuel === 'diesel' ? 'Engine oil 15W-40 diesel (6 L)' : 'Engine oil 5W-30 synthetic (3.5 L)', 1]);
      if (tpl.key === 'service' && v.fuel === 'diesel') parts.push(['Diesel fuel filter', 1]);
      if (tpl.key === 'service' && v.fuel === 'petrol' && reading > 40_000) parts.push(['Spark plug (iridium)', v.make === 'Maruti Suzuki' || v.make === 'Tata' ? 3 : 4]);
      for (const [name, qty, w] of parts) await adv.post(`/workshop/jobs/${job.id}/parts`, { productId: pid(name), qtyMilli: qty * 1000, warrantyCovered: Boolean(visit.claim), warrantyMonths: w?.months, warrantyKm: w?.km });
      await adv.patch(`/workshop/jobs/${job.id}`, {
        diagnosis: tpl.diagnosis,
        labour: [...tpl.labour.map(([name, hours]) => ({ name, hoursMilli: Math.round(hours * 1000), unitPriceMinor: 65_000, technicianId: tech, warrantyCovered: Boolean(visit.claim), warrantyMonths: 1, warrantyKm: 1_000 })),
          ...(tpl.key === 'service' ? [{ name: 'Car wash & interior vacuum', hoursMilli: 1000, unitPriceMinor: 45_000, technicianId: emp('Ajith Kumar') }] : [])],
        ...(tpl.insurance ? { insurance: { insurer: 'Kaveri General Insurance', policyNo: `KGI/MC/${v.year}/${String(48_000 + visit.seq * 13)}`, claimNo: `CLM-${String(260_000 + visit.seq * 71)}`, surveyor: 'R. Mahalingam (surveyor)', status: 'surveyed' } } : {}),
      });
      await adv.post(`/workshop/jobs/${job.id}/estimate`, { action: 'send', note: 'Shared on WhatsApp' });
    }]);
    if (declined) {
      steps.push([later(120), 'estimate declined', async () => {
        await adv.post(`/workshop/jobs/${job.id}/estimate`, { action: 'reject', decidedBy: v.owner, via: 'phone', note: 'Customer will get it done after the festival — only wants a check-up now' });
        await adv.post(`/jobs/${job.id}/status`, { status: 'cancelled', note: 'Estimate declined; vehicle returned without work' });
      }]);
    } else {
      steps.push([later(110), 'estimate approved', () => adv.post(`/workshop/jobs/${job.id}/estimate`, { action: 'approve', decidedBy: credit ? (v.owner.includes('Travels') ? 'Mr. Annamalai (owner)' : 'Admin — Ms. Revathi') : v.owner, via: r.pick(['phone', 'whatsapp', 'in_person']), note: tpl.insurance ? 'Insurer approval received' : undefined })]);
      steps.push([later(130), 'work started', async () => {
        await adv.post(`/jobs/${job.id}/status`, { status: 'in_progress' });
        if (tpl.waitParts) return adv.post(`/jobs/${job.id}/status`, { status: 'awaiting_parts', note: 'Clutch kit to be collected from Kongu Auto Spares' });
        const view = await adv.get<{ job: { parts: unknown[] } }>(`/workshop/jobs/${job.id}`);
        for (let i = 0; i < view.job.parts.length; i++) await adv.post(`/workshop/jobs/${job.id}/parts/${i}/issue`);
      }]);
      if (tpl.waitParts) {
        steps.push([h.day(visit.day + 1, 11, 30), 'parts arrived', async () => {
          await adv.post(`/jobs/${job.id}/status`, { status: 'in_progress', note: 'Clutch kit received' });
          const view = await adv.get<{ job: { parts: unknown[] } }>(`/workshop/jobs/${job.id}`);
          for (let i = 0; i < view.job.parts.length; i++) await adv.post(`/workshop/jobs/${job.id}/parts/${i}/issue`);
        }]);
      }
      if (tpl.insurance) {
        steps.push([h.day(visit.day + 1, 15), 'insurer approval', () => adv.patch(`/workshop/jobs/${job.id}`, { insurance: { insurer: 'Kaveri General Insurance', policyNo: `KGI/MC/${v.year}/${String(48_000 + visit.seq * 13)}`, claimNo: `CLM-${String(260_000 + visit.seq * 71)}`, surveyor: 'R. Mahalingam (surveyor)', approvedMinor: 1_150_000, status: 'approved' } })]);
      }
      steps.push([tpl.days ? h.day(doneDay, 16, 20) : later(330 + (visit.seq % 4) * 25), 'ready', () => adv.post(`/jobs/${job.id}/status`, { status: 'ready', note: 'Road-tested; customer called' })]);
      steps.push([tpl.days ? h.day(doneDay, 18, 10) : later(450 + (visit.seq % 4) * 25), 'delivered', async () => {
        // the preview adjusts any advance; the customer pays what is left
        const q = await acc.post<{ totalMinor: number; dueMinor?: number }>(`/jobs/${job.id}/deliver`, { preview: true });
        const due = q.dueMinor ?? q.totalMinor;
        const method = r.weighted(['upi', 'cash', 'card'] as const, (m) => (m === 'upi' ? 6 : m === 'cash' ? 2.5 : 1.5));
        await acc.post(`/jobs/${job.id}/deliver`, { payments: credit || due === 0 ? [] : [{ method, amountMinor: due }], excessAdvance: 'keep' });
      }]);
    }
    // the last couple of days are still on the floor at different stages
    const stopAt = visit.day >= -2 && !declined ? r.pick(['job estimate', 'estimate approved', 'work started', 'ready', 'delivered']) : 'delivered';
    for (const [at, label, run] of steps) {
      if (!past(at)) break;
      h.at(at, label, () => run(job));
      if (label === stopAt) break;
    }
  }

  // fleet accounts settle their month's bills by bank transfer
  for (const name of ['Tiruppur Knit Exports Pvt Ltd', 'Sri Annamalaiyar Travels']) {
    h.at(h.day(-6, 15), 'fleet receipt', async () => {
      const c = await owner.get<{ customer: { balanceMinor?: number } }>(`/customers/${h.customers.get(name)!._id}`);
      const due = c.customer?.balanceMinor ?? 0;
      if (due > 0) await owner.post(`/customers/${h.customers.get(name)!._id}/receipts`, { amountMinor: Math.round(due * 0.7), method: 'bank', reference: `NEFT${r.int(100_000, 999_999)}`, note: 'Part payment against workshop bills', branchId });
    });
  }
}
