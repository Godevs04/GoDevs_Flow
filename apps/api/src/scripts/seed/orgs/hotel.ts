import { setClock } from '../clock';
import type { Api } from '../http';
import type { Doc, H, OrgSpec } from '../types';
import { rs, units } from '../types';

/**
 * A 24-room hill-station hotel in Ooty. History is driven through the real hotel API: bookings
 * (some with advances), check-ins with ID proof, nightly audits posting room nights, folio extras,
 * check-outs billed as GST invoices, housekeeping turns, cancellations and a no-show.
 */
export const nilaview: OrgSpec = {
  key: 'nilaview', seed: 909, name: 'Nila View Residency', legalName: 'Nila View Hospitality LLP', industry: 'hotel', plan: 'growth',
  modules: ['pos', 'purchasing', 'accounting', 'hrm', 'payroll', 'hotel'],
  ownerEmail: 'owner@nilaview.demo', ownerName: 'Ramya Krishnamoorthy', phone: '0423 244 5170', email: 'stay@nilaview.demo', pan: 'AAKFN4521M', gstin: '33AAKFN4521M1Z8',
  address: { line1: '7, Club Road', line2: 'Fern Hill', city: 'Ooty', state: 'Tamil Nadu', postalCode: '643004' },
  upiId: 'nilaview@okhdfcbank', invoiceTerms: 'Check-in 1 pm, check-out 11 am. Room tariff is charged per night; GST as shown. Thank you for staying with us.',
  mainBranchName: 'Fern Hill (admin office)',
  branches: [{ name: 'Nila View, Fern Hill', code: 'FRN', city: 'Ooty', line1: '7, Club Road, Fern Hill', postalCode: '643004', warehouses: [{ name: 'Minibar & linen store', code: 'FRN-ST', type: 'store' }] }],
  staff: [
    { name: 'Joseph Antony', email: 'frontdesk@nilaview.demo', role: 'front_office', branches: ['FRN'] },
    { name: 'Saraswathi Mani', email: 'housekeeping@nilaview.demo', role: 'housekeeping', branches: ['FRN'] },
    { name: 'Harish Gowda', email: 'manager@nilaview.demo', role: 'branch_manager', branches: ['MAIN', 'FRN'] },
    { name: 'Nandhini Raj', email: 'accounts@nilaview.demo', role: 'accountant', branches: 'all' },
  ],
  sellBranch: 'FRN', sellWarehouse: 'FRN-ST', buyWarehouse: 'FRN-ST', cashier: 'frontdesk@nilaview.demo',
  categories: ['Minibar', 'Laundry', 'In-room dining', 'Guest services'],
  products: [
    { name: 'Packaged drinking water 1 L', cat: 'Minibar', price: 40, gst: 18, cost: 14, hsn: '22011010', open: 240, w: 0, reorder: 48 },
    { name: 'Salted cashews 100 g', cat: 'Minibar', price: 220, gst: 5, cost: 120, hsn: '08013220', open: 60, w: 0, reorder: 12 },
    { name: 'Homemade chocolate 100 g', cat: 'Minibar', price: 180, gst: 18, cost: 85, hsn: '18069010', open: 70, w: 0, reorder: 15 },
    { name: 'Nilgiri tea gift pack', cat: 'Minibar', price: 350, gst: 5, cost: 190, hsn: '09024020', open: 40, w: 0, reorder: 8 },
    { name: 'Fruit juice 200 ml', cat: 'Minibar', price: 70, gst: 12, cost: 32, hsn: '20098990', open: 120, w: 0, reorder: 24 },
    { name: 'Laundry — shirt / top', cat: 'Laundry', kind: 'service', price: 80, gst: 18, cost: 0, hsn: '999712', unit: 'pcs', w: 0 },
    { name: 'Laundry — trousers', cat: 'Laundry', kind: 'service', price: 100, gst: 18, cost: 0, hsn: '999712', unit: 'pcs', w: 0 },
    { name: 'Dry clean — jacket / sweater', cat: 'Laundry', kind: 'service', price: 250, gst: 18, cost: 0, hsn: '999712', unit: 'pcs', w: 0 },
    { name: 'In-room breakfast', cat: 'In-room dining', kind: 'service', price: 350, gst: 5, cost: 0, hsn: '996332', w: 0 },
    { name: 'In-room dinner — veg thali', cat: 'In-room dining', kind: 'service', price: 420, gst: 5, cost: 0, hsn: '996332', w: 0 },
    { name: 'Masala tea (pot for two)', cat: 'In-room dining', kind: 'service', price: 160, gst: 5, cost: 0, hsn: '996332', w: 0 },
    { name: 'Bonfire evening', cat: 'Guest services', kind: 'service', price: 900, gst: 18, cost: 0, hsn: '999799', w: 0 },
    { name: 'Airport / station pickup', cat: 'Guest services', kind: 'service', price: 1_400, gst: 5, cost: 0, hsn: '996412', w: 0 },
  ],
  customers: [
    { name: 'Arvind Swaminathan', phone: '9840211340' }, { name: 'Shalini Menon', phone: '9845012876', city: 'Bengaluru', state: 'Karnataka' }, { name: 'Rahul Verma', phone: '9811045672', city: 'New Delhi', state: 'Delhi' },
    { name: 'Gayathri Ramesh', phone: '9444123908' }, { name: 'Mohammed Irfan', phone: '9600234517' }, { name: 'Neha Kulkarni', phone: '9822045190', city: 'Pune', state: 'Maharashtra' },
    { name: 'Suresh Babu', phone: '9443367021' }, { name: 'Anitha George', phone: '9447123654', city: 'Kochi', state: 'Kerala' }, { name: 'Vikram Reddy', phone: '9848012334', city: 'Hyderabad', state: 'Telangana' },
    { name: 'Deepika Natarajan', phone: '9789012456' }, { name: 'Karthik Subramanian', phone: '9884512309' }, { name: 'Priyanka Shah', phone: '9825034671', city: 'Ahmedabad', state: 'Gujarat' },
    { name: 'Sanjay Pillai', phone: '9895123470', city: 'Thiruvananthapuram', state: 'Kerala' }, { name: 'Lavanya Srinivasan', phone: '9940123786' }, { name: 'Abhishek Das', phone: '9830056124', city: 'Kolkata', state: 'West Bengal' },
    { name: 'Meera Iyer', phone: '9500312478' }, { name: 'Ganesh Hegde', phone: '9880145236', city: 'Mangaluru', state: 'Karnataka' }, { name: 'Fathima Begum', phone: '9786023145' },
    { name: 'Rohit Malhotra', phone: '9820167345', city: 'Mumbai', state: 'Maharashtra' }, { name: 'Kavya Raghunathan', phone: '9445098123' }, { name: 'Balaji Venkatesan', phone: '9677012489' },
    { name: 'Sneha Joshi', phone: '9890234156', city: 'Pune', state: 'Maharashtra' }, { name: 'Prakash Raju', phone: '9443890217' }, { name: 'Divya Bharathi', phone: '9952013478' },
    { name: 'Thomas Mathew', phone: '9846078123', city: 'Kottayam', state: 'Kerala' }, { name: 'Aishwarya Lakshmi', phone: '9003412567' }, { name: 'Manoj Kumar', phone: '9786501234' },
    { name: 'Revathi Sundar', phone: '9840678123' }, { name: 'Nikhil Agarwal', phone: '9831045678', city: 'Kolkata', state: 'West Bengal' }, { name: 'Pooja Hariharan', phone: '9176234890' },
    { name: 'Kongu Textiles Pvt Ltd', phone: '0421 2234 567', gstin: '33AACCK7788D1Z4', city: 'Tiruppur', state: 'Tamil Nadu', group: 'Corporate' },
    { name: 'Deccan Software Labs', phone: '080 4123 9876', gstin: '29AAECD4567L1Z9', city: 'Bengaluru', state: 'Karnataka', group: 'Corporate' },
  ],
  suppliers: [
    { name: 'Ooty Wholesale Mart', gstin: '33AAEFO2341K1Z5', city: 'Ooty', state: 'Tamil Nadu', phone: '0423 244 3120', terms: 15, supplies: ['Minibar'] },
  ],
  employees: [
    { name: 'Joseph Antony', designation: 'Front office executive', department: 'Front office', ctc: 24_000, joined: '2023-04-10', gender: 'male' },
    { name: 'Anusha Prabhu', designation: 'Front office assistant', department: 'Front office', ctc: 18_000, joined: '2024-09-02', gender: 'female' },
    { name: 'Saraswathi Mani', designation: 'Housekeeping supervisor', department: 'Housekeeping', ctc: 22_000, joined: '2021-11-15', gender: 'female' },
    { name: 'Rani Kannan', designation: 'Room attendant', department: 'Housekeeping', ctc: 14_000, joined: '2023-02-20', gender: 'female' },
    { name: 'Muthu Lingam', designation: 'Room attendant', department: 'Housekeeping', ctc: 14_000, joined: '2024-05-06', gender: 'male' },
    { name: 'Selvi Rajendran', designation: 'Room attendant', department: 'Housekeeping', ctc: 13_500, joined: '2025-03-17', gender: 'female' },
    { name: 'Bhaskar Naidu', designation: 'Maintenance technician', department: 'Engineering', ctc: 19_500, joined: '2022-07-01', gender: 'male' },
    { name: 'Harish Gowda', designation: 'Hotel manager', department: 'Management', ctc: 58_000, joined: '2020-06-01', gender: 'male' },
  ],
  capital: 1_200_000,
  expenses: [
    { day: -28, code: '6200', payee: 'TANGEDCO', amount: 38_640, method: 'bank', note: 'Electricity — hotel LT commercial' },
    { day: -21, code: '6700', payee: 'Nilgiri Boilers & Heaters', amount: 6_800, method: 'upi', note: 'Water heater servicing, 2nd floor', tax: 1_224 },
    { day: -14, code: '6500', payee: 'Indane gas agency', amount: 9_975, method: 'upi', note: 'LPG for kitchen and water heating', tax: 1_521 },
    { day: -9, code: '6800', payee: 'Udhagai Printers', amount: 2_400, method: 'cash', note: 'Registration cards and laundry slips' },
    { day: -3, code: '6700', payee: 'Blue Star service', amount: 4_200, method: 'bank', note: 'Room 308 — compressor diagnosis', tax: 756 },
  ],
  extra: hotelHistory,
};

interface Plan {
  id: number; room: string; type: 'DLX' | 'STE'; arr: number; dep: number; book: number; guest: string;
  allocate: boolean; adults: number; children: number; source: string; deposit: number; outcome: 'stay' | 'cancel' | 'no_show';
  stayId?: string; checkedIn?: boolean; checkedOut?: boolean;
}

const ROOMS: { no: string; floor: string; type: 'DLX' | 'STE' }[] = [
  ...[101, 102, 103, 104, 105, 106, 107, 108].map((n) => ({ no: String(n), floor: 'First', type: 'DLX' as const })),
  ...[201, 202, 203, 204, 205, 206, 207, 208].map((n) => ({ no: String(n), floor: 'Second', type: 'DLX' as const })),
  ...[301, 302].map((n) => ({ no: String(n), floor: 'Third', type: 'DLX' as const })),
  ...[303, 304, 305, 306, 307, 308].map((n) => ({ no: String(n), floor: 'Third', type: 'STE' as const })),
];
const OOO_ROOM = '308';
const ID_TYPES = ['aadhaar', 'passport', 'driving_licence', 'voter_id'] as const;

function ymd(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function hotelHistory(h: H) {
  const { owner, r } = h;
  const branchId = h.branch.get('FRN')!;
  const desk = h.user('frontdesk@nilaview.demo');
  const hk = h.user('housekeeping@nilaview.demo');
  const D = (offset: number) => ymd(h.day(offset, 12));

  // ---------------------------------------------------------------- set-up (as of 45 days ago)
  setClock(h.day(-45, 10));
  // GST on room nights by the tariff per night (the product's starting slabs; the hotel confirms them with its adviser)
  await owner.put('/hotel/settings', { gstSlabs: [{ upToMinor: rs(7_500), taxRate: 500 }, { upToMinor: null, taxRate: 1800 }] });
  const types = {
    DLX: await owner.post<Doc>('/hotel/room-types', { branchId, name: 'Deluxe Valley View', code: 'DLX', rateMinor: rs(3_800), extraBedRateMinor: rs(900), maxOccupancy: 2, maxExtraBeds: 1, taxRate: 500, description: 'Queen bed, valley-facing window, heater, tea maker' }),
    STE: await owner.post<Doc>('/hotel/room-types', { branchId, name: 'Heritage Suite', code: 'STE', rateMinor: rs(8_200), extraBedRateMinor: rs(1_400), maxOccupancy: 3, maxExtraBeds: 1, taxRate: 1800, description: 'Bedroom, sit-out with fireplace, bathtub, garden view' }),
  };
  const rate = { DLX: rs(3_800), STE: rs(8_200) };
  const roomIds = new Map<string, string>();
  for (const x of ROOMS) roomIds.set(x.no, (await owner.post<Doc>('/hotel/rooms', { branchId, number: x.no, floor: x.floor, roomTypeId: types[x.type]._id }))._id);
  const hkStaff = ['Rani Kannan', 'Muthu Lingam', 'Selvi Rajendran'].map((n) => h.employees.get(n)!._id);

  // ---------------------------------------------------------------- plan the month
  const taken = new Map<string, Set<number>>(ROOMS.map((x) => [x.no, new Set<number>()]));
  const free = (room: string, a: number, b: number) => {
    for (let n = a; n < b; n++) if (taken.get(room)!.has(n)) return false;
    if (room === OOO_ROOM && b > -3) return false;
    return true;
  };
  const individuals = h.spec.customers.filter((c) => !c.gstin).map((c) => c.name);
  const corporate = h.spec.customers.filter((c) => c.gstin).map((c) => c.name);
  const plans: Plan[] = [];
  for (let arr = -30; arr <= 9; arr++) {
    const weekend = [5, 6].includes(h.day(arr, 12).getDay());
    const n = arr <= 0 ? r.int(weekend ? 7 : 5, weekend ? 10 : 8) : Math.max(1, r.int(4, 7) - Math.floor(arr / 2));
    for (let k = 0; k < n; k++) {
      const los = r.weighted([1, 2, 3, 4, 5], (x) => [0.3, 0.35, 0.2, 0.1, 0.05][x - 1]!);
      const want = r.chance(0.24) ? 'STE' : 'DLX';
      const pool = ROOMS.filter((x) => x.type === want && free(x.no, arr, arr + los));
      const fallback = ROOMS.filter((x) => free(x.no, arr, arr + los));
      const pickFrom = pool.length ? pool : fallback;
      if (!pickFrom.length) continue;
      const room = r.pick(pickFrom);
      for (let x = arr; x < arr + los; x++) taken.get(room.no)!.add(x);
      const corp = r.chance(0.12);
      const drawn = corp ? 'corporate' : r.weighted(['phone', 'website', 'ota', 'walk_in', 'travel_agent'], (s) => ({ phone: 3, website: 2.5, ota: 3, walk_in: 1.2, travel_agent: 0.8 })[s]!);
      const source = drawn === 'walk_in' && arr > 0 ? 'phone' : drawn;
      const lead = source === 'walk_in' ? 0 : r.int(1, 18);
      const deposit = source === 'walk_in' || source === 'ota' || !r.chance(0.55) ? 0 : rate[room.type];
      plans.push({
        id: plans.length, room: room.no, type: room.type, arr, dep: arr + los, book: Math.min(0, Math.max(-36, arr - lead)), guest: corp ? r.pick(corporate) : r.pick(individuals),
        allocate: source === 'walk_in' || r.chance(0.7), adults: r.chance(0.75) ? 2 : 1, children: room.type === 'STE' && r.chance(0.4) ? 1 : 0, source, deposit, outcome: 'stay',
      });
    }
  }
  // a few cancellations (before arrival) and two no-shows; their nights stay out of the plan
  const deposited = plans.filter((p) => p.deposit && p.source !== 'walk_in');
  for (const p of r.sample(deposited.filter((x) => x.arr > -28 && x.arr - x.book >= 3), 5)) p.outcome = 'cancel';
  for (const p of r.sample(deposited.filter((x) => x.arr >= -20 && x.arr <= -2 && x.outcome === 'stay'), 2)) p.outcome = 'no_show';

  // check-ins, extras, check-outs, housekeeping — decided per stay with today's state in mind
  const stays = plans.filter((p) => p.outcome === 'stay');
  const departingToday = stays.filter((p) => p.dep === 0);
  const leftToday = new Set(departingToday.filter((_, i) => i < Math.ceil(departingToday.length * 0.6)).map((p) => p.room));
  const stillDue = new Set(departingToday.map((p) => p.room).filter((x) => !leftToday.has(x)));
  const arrivingToday = stays.filter((p) => p.arr === 0);
  const priorityDirty = arrivingToday.find((p) => leftToday.has(p.room))?.room;
  const keepDirty = [...leftToday].filter((x) => x !== priorityDirty && !arrivingToday.some((p) => p.room === x)).slice(0, 2);

  // a walk-in cannot take a room that is not ready yet: make it an earlier phone booking instead
  for (const p of arrivingToday) if (p.source === 'walk_in' && (stillDue.has(p.room) || p.room === priorityDirty)) Object.assign(p, { source: 'phone', book: -1, allocate: true });

  // ---------------------------------------------------------------- schedule
  const ref = (p: Plan) => `${p.source === 'ota' ? 'OTA' : p.source === 'corporate' ? 'CORP' : 'RES'}${1000 + p.id}`;
  const at = (day: number, hour: number, min: number) => (day === 0 ? h.today(Math.min(0.98, (hour - 6) / 18 + min / 1080)) : h.day(day, hour, min));
  for (const p of plans) {
    const bookAt = p.source === 'walk_in' ? at(p.arr, 13, r.int(0, 50)) : at(p.book, r.int(9, 19), r.int(0, 59));
    h.at(bookAt, 'hotel booking', async () => {
      const who: Api = p.source === 'corporate' ? owner : desk;
      const s = await who.post<Doc>('/hotel/reservations', {
        branchId, customerId: h.customers.get(p.guest)!._id, roomTypeId: types[p.type]._id, roomId: p.allocate ? roomIds.get(p.room) : undefined,
        checkIn: D(p.arr), checkOut: D(p.dep), adults: p.adults, children: p.children, source: p.source,
        rateMinor: p.source === 'corporate' ? Math.round((rate[p.type] * 0.9) / 100) * 100 : undefined,
        note: p.source === 'ota' ? `OTA booking ${ref(p)} — pay at hotel` : p.source === 'corporate' ? 'Corporate rate, company invoice with GSTIN' : undefined,
        deposit: p.deposit ? { amountMinor: p.deposit, method: r.chance(0.6) ? 'upi' : 'bank', reference: `UTR${r.int(100000000, 999999999)}` } : undefined,
      });
      p.stayId = s._id;
    });
    if (p.outcome === 'cancel') {
      h.at(h.day(Math.min(p.arr - 1, p.book + r.int(1, 3)), 16, r.int(0, 50)), 'hotel cancel', async () => {
        if (!p.stayId) return;
        await owner.post(`/hotel/reservations/${p.stayId}/cancel`, { outcome: 'cancelled', reason: r.pick(['Travel plans changed', 'Family emergency', 'Flight cancelled']), chargeMinor: r.chance(0.5) ? Math.round(p.deposit / 2) : 0, excessDeposit: 'upi' });
      });
      continue;
    }
    if (p.outcome === 'no_show') {
      h.at(h.day(p.arr, 23, 5), 'hotel no-show', async () => {
        if (!p.stayId) return;
        await owner.post(`/hotel/reservations/${p.stayId}/cancel`, { outcome: 'no_show', reason: 'Guest did not arrive; not reachable on phone', chargeMinor: Math.floor(p.deposit / 1.2 / 100) * 100, excessDeposit: 'keep' });
      });
      continue;
    }
  }

  for (const p of stays) {
    const willCheckIn = p.arr < 0 || (p.arr === 0 && !stillDue.has(p.room) && p.room !== priorityDirty && (p.source === 'walk_in' || r.chance(0.5)));
    if (!willCheckIn) continue;
    h.at(at(p.arr, p.source === 'walk_in' ? 13 : r.int(13, 17), p.source === 'walk_in' ? 55 : r.int(0, 55)), 'hotel check-in', async () => {
      if (!p.stayId) return;
      await desk.post(`/hotel/reservations/${p.stayId}/check-in`, {
        roomId: roomIds.get(p.room), idProof: { type: r.pick(ID_TYPES), number: String(r.int(100000000000, 999999999999)).slice(0, r.pick([10, 12])) }, adults: p.adults, children: p.children,
        extraBeds: p.type === 'DLX' && p.adults === 2 && r.chance(0.08) ? 1 : 0,
      });
      p.checkedIn = true;
    });
    // extras on the nights in house (up to yesterday, plus today's afternoon for in-house guests)
    for (let n = p.arr; n < Math.min(p.dep, 1); n++) {
      const evening = n === 0 ? null : h.day(n, 20, r.int(0, 50));
      if (!evening) continue;
      const lines: [string, string, number][] = [];
      if (r.chance(0.3)) lines.push(['minibar', r.pick(['Packaged drinking water 1 L', 'Salted cashews 100 g', 'Homemade chocolate 100 g', 'Fruit juice 200 ml']), r.int(1, 2)]);
      if (r.chance(0.3)) lines.push(['fnb', r.pick(['In-room breakfast', 'In-room dinner — veg thali', 'Masala tea (pot for two)']), r.int(1, 2)]);
      if (r.chance(0.12)) lines.push(['laundry', r.pick(['Laundry — shirt / top', 'Laundry — trousers', 'Dry clean — jacket / sweater']), r.int(2, 5)]);
      if (r.chance(0.05)) lines.push(['other', 'Bonfire evening', 1]);
      if (!lines.length) continue;
      h.at(evening, 'folio charge', async () => {
        if (!p.checkedIn || p.checkedOut) return;
        for (const [kind, name, q] of lines) await desk.post(`/hotel/reservations/${p.stayId}/charges`, { kind, productId: h.products.get(name)!._id, qtyMilli: units(q), note: kind === 'laundry' ? `Slip ${r.int(400, 999)}` : undefined });
      });
    }
    const checksOut = p.dep < 0 || (p.dep === 0 && leftToday.has(p.room));
    if (!checksOut) continue;
    const early = p.dep - p.arr >= 3 && p.dep < 0 && r.chance(0.08);
    const outDay = early ? p.dep - 1 : p.dep;
    h.at(at(outDay, 10, r.int(0, 55)), 'hotel check-out', async () => {
      if (!p.checkedIn) return;
      const q = await desk.post<{ dueMinor: number }>(`/hotel/reservations/${p.stayId}/check-out`, { preview: true });
      const method = p.source === 'corporate' ? 'bank' : r.weighted(['upi', 'card', 'cash'], (m) => ({ upi: 5, card: 3, cash: 2 })[m]!);
      const payments = q.dueMinor <= 0 ? [] : method === 'cash' ? [{ method, amountMinor: Math.ceil(q.dueMinor / 10_000) * 10_000 }]
        : r.chance(0.12) && q.dueMinor > 200_000 ? [{ method: 'cash', amountMinor: 200_000 }, { method, amountMinor: q.dueMinor - 200_000, reference: `TXN${r.int(100000, 999999)}` }]
        : [{ method, amountMinor: q.dueMinor, reference: method === 'cash' ? undefined : `TXN${r.int(100000, 999999)}` }];
      await desk.post(`/hotel/reservations/${p.stayId}/check-out`, { payments, excessDeposit: 'keep' });
      p.checkedOut = true;
    });
    // housekeeping turn
    if (outDay === 0 && (keepDirty.includes(p.room) || p.room === priorityDirty)) {
      if (p.room === keepDirty[0]) h.at(at(0, 11, 30), 'hk assign', () => hk.post(`/hotel/rooms/${roomIds.get(p.room)}/assign`, { employeeId: r.pick(hkStaff) }));
      continue;
    }
    h.at(at(outDay, 11, r.int(5, 40)), 'hk assign', () => hk.post(`/hotel/rooms/${roomIds.get(p.room)}/assign`, { employeeId: r.pick(hkStaff) }));
    h.at(at(outDay, 12, r.int(0, 50)), 'hk clean', () => hk.post(`/hotel/rooms/${roomIds.get(p.room)}/status`, { status: 'vacant_clean' }));
  }
  // the priority room is assigned but not yet cleaned (a guest is arriving into it)
  if (priorityDirty) h.at(at(0, 11, 45), 'hk assign', () => hk.post(`/hotel/rooms/${roomIds.get(priorityDirty)}/assign`, { employeeId: hkStaff[0], note: 'Arrival today — clean first' }));

  // night audit every night up to yesterday
  for (let d = -30; d <= -1; d++) h.at(h.day(d, 23, 40), 'night audit', () => desk.post('/hotel/night-audit', { branchId }));

  // room 308 out of order for an AC compressor replacement
  h.at(h.day(-2, 12, 30), 'out of order', () => hk.post(`/hotel/rooms/${roomIds.get(OOO_ROOM)}/status`, { status: 'out_of_order', note: 'AC compressor replacement — part awaited' }));
}
