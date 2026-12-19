import { realNow, setClock } from '../clock';
import type { Doc, H, OrgSpec } from '../types';

const OPS = 'ops@shevaroyroadways.demo';
const ACCOUNTS = 'accounts@shevaroyroadways.demo';

/** Salem transport company: six trucks, LR booking, dispatch, POD, trip expenses and freight billing. */
export const shevaroy: OrgSpec = {
  key: 'shevaroy', seed: 929, name: 'Shevaroy Roadways', legalName: 'Shevaroy Roadways', industry: 'logistics', plan: 'enterprise',
  modules: ['pos', 'purchasing', 'accounting', 'hrm', 'payroll', 'logistics'],
  ownerEmail: 'owner@shevaroyroadways.demo', ownerName: 'Thangavel R', phone: '0427 2412 905', email: 'booking@shevaroyroadways.demo', pan: 'AAQFS6634H', gstin: '33AAQFS6634H1Z1',
  address: { line1: '42/7, Omalur Main Road', line2: 'Near Five Roads', city: 'Salem', state: 'Tamil Nadu', postalCode: '636009' },
  upiId: 'shevaroyroadways@okhdfc',
  invoiceTerms: 'Freight is payable within the agreed credit period. Goods are carried at owner\u2019s risk unless insured; claims must be raised in writing within 7 days of delivery.',
  mainBranchName: 'Salem booking office & godown',
  branches: [],
  staff: [
    { name: 'Manikandan S', email: OPS, role: 'branch_manager', branches: ['MAIN'] },
    { name: 'Revathi Govindan', email: ACCOUNTS, role: 'accountant', branches: 'all' },
  ],
  sellBranch: 'MAIN', sellWarehouse: 'MAIN-ST', buyWarehouse: 'MAIN-ST', cashier: OPS,
  categories: ['Consumables'],
  products: [
    { name: 'Tarpaulin cover 24 × 18 ft', cat: 'Consumables', price: 4_200, cost: 3_100, gst: 18, hsn: '63061990', open: 14, w: 0 },
    { name: 'Nylon lashing rope (50 m)', cat: 'Consumables', price: 950, cost: 640, gst: 18, hsn: '56074900', open: 30, w: 0 },
  ],
  customers: [
    { name: 'Shevapet Sago Traders', phone: '0427 2213 440', gstin: '33AAKFS3301B1Z9', city: 'Salem', credit: 600_000, creditDays: 30, group: 'Contract' },
    { name: 'Kondalampatti Handloom Weavers', phone: '0427 2290 118', gstin: '33AAJFK2207C1Z4', city: 'Salem', credit: 400_000, creditDays: 30, group: 'Contract' },
    { name: 'Omalur Steel Fabricators', phone: '04290 220 561', gstin: '33AADFO5518D1Z2', city: 'Omalur', credit: 500_000, creditDays: 21, group: 'Contract' },
    { name: 'Attur Agro Mills', phone: '04282 240 377', gstin: '33AAEFA1180E1Z7', city: 'Attur' },
    { name: 'Yercaud Coffee Curers', phone: '04281 222 090', gstin: '33AAFFY4402F1Z5', city: 'Yercaud' },
  ],
  suppliers: [{ name: 'Salem Tarpaulin & Rope House', gstin: '33AAHFS2290G1Z3', city: 'Salem', state: 'Tamil Nadu', terms: 15, supplies: ['Consumables'] }],
  employees: [
    { name: 'Manikandan S', designation: 'Operations manager', department: 'Operations', ctc: 38_000, joined: '2018-04-02', gender: 'male' },
    { name: 'Revathi Govindan', designation: 'Accountant', department: 'Accounts', ctc: 28_000, joined: '2020-08-17', gender: 'female' },
    { name: 'Prabhakaran V', designation: 'Booking clerk', department: 'Operations', ctc: 18_000, joined: '2023-01-09', gender: 'male' },
    { name: 'Selvam K', designation: 'Heavy vehicle driver', department: 'Fleet', ctc: 24_000, joined: '2017-06-12', gender: 'male' },
    { name: 'Muthusamy A', designation: 'Heavy vehicle driver', department: 'Fleet', ctc: 24_000, joined: '2019-02-25', gender: 'male' },
    { name: 'Ravichandran P', designation: 'Heavy vehicle driver', department: 'Fleet', ctc: 23_000, joined: '2020-10-05', gender: 'male' },
    { name: 'Jayakumar M', designation: 'Heavy vehicle driver', department: 'Fleet', ctc: 23_000, joined: '2021-03-15', gender: 'male' },
    { name: 'Anbalagan R', designation: 'Driver', department: 'Fleet', ctc: 21_000, joined: '2022-07-11', gender: 'male' },
    { name: 'Sivakumar T', designation: 'Driver', department: 'Fleet', ctc: 20_000, joined: '2023-09-04', gender: 'male' },
    { name: 'Kannan Loadman', designation: 'Loading supervisor', department: 'Godown', ctc: 16_000, joined: '2022-02-14', gender: 'male' },
  ],
  capital: 2_500_000,
  expenses: [
    { day: -28, code: '6100', payee: 'Omalur Road Warehousing', amount: 65_000, method: 'bank', note: 'Godown and booking office rent' },
    { day: -17, code: '6200', payee: 'TANGEDCO', amount: 7_800, method: 'bank', note: 'Electricity — godown and office' },
    { day: -9, code: '6800', payee: 'Salem Printers', amount: 4_200, method: 'cash', note: 'LR books and POD forms', tax: 640 },
  ],
  extra: logisticsHistory,
};

const KM: Record<string, number> = { Chennai: 340, Bengaluru: 205, Coimbatore: 165, Madurai: 230, Tiruppur: 120, Erode: 65, Hosur: 170, Tiruchirappalli: 140 };
const CONSIGNEES: Record<string, [string, string][]> = {
  Chennai: [['Koyambedu Wholesale Stores', '9840100201'], ['Parrys Corner Textiles', '9840100202'], ['Ambattur Industrial Supplies', '9840100203']],
  Bengaluru: [['KR Market Traders', '9845100204'], ['Peenya Engineering Works', '9845100205']],
  Coimbatore: [['Gandhipuram Distributors', '9843100206'], ['Ukkadam Grain Merchants', '9843100207']],
  Madurai: [['Madurai Provision Mart', '9842100208'], ['Keezhavasal Cloth Stores', '9842100209']],
  Tiruppur: [['Tiruppur Garment Park', '9842100210']],
  Erode: [['Erode Turmeric Exchange', '9842100211']],
  Hosur: [['Hosur Auto Components', '9842100212']],
  Tiruchirappalli: [['Trichy Foods Depot', '9842100213']],
};
const LOADS: Record<string, [string, string, number, number][]> = {
  'Shevapet Sago Traders': [['Sago (javvarisi) in 50 kg bags', 'bags', 1_500, 6_000], ['Sago flour in 25 kg bags', 'bags', 800, 3_500]],
  'Kondalampatti Handloom Weavers': [['Handloom silk sarees', 'bales', 150, 900], ['Cotton dhotis', 'bales', 200, 1_200]],
  'Omalur Steel Fabricators': [['Fabricated steel brackets', 'loose', 1_500, 6_000], ['Steel window grills', 'bundles', 800, 3_000]],
  'Attur Agro Mills': [['Groundnut oil in 15 L tins', 'boxes', 400, 1_800], ['Turmeric fingers', 'bags', 500, 2_000]],
  'Yercaud Coffee Curers': [['Coffee beans (parchment)', 'bags', 300, 1_500]],
};
const TRUCKS = [
  { registrationNo: 'TN30BA4512', type: 'truck', make: 'Ashok Leyland', model: '2518 (10-wheeler)', capacityKg: 16_000, odometerKm: 286_400, driver: 'Selvam K' },
  { registrationNo: 'TN30BA4513', type: 'truck', make: 'Ashok Leyland', model: '2518 (10-wheeler)', capacityKg: 16_000, odometerKm: 241_900, driver: 'Muthusamy A' },
  { registrationNo: 'TN30AZ8841', type: 'truck', make: 'Tata', model: 'LPT 1613', capacityKg: 10_000, odometerKm: 318_200, driver: 'Ravichandran P' },
  { registrationNo: 'TN30BC2207', type: 'truck', make: 'BharatBenz', model: '1617R', capacityKg: 10_000, odometerKm: 156_700, driver: 'Jayakumar M' },
  { registrationNo: 'TN30BE6630', type: 'truck', make: 'Eicher', model: 'Pro 3015', capacityKg: 9_000, odometerKm: 98_300, driver: 'Anbalagan R' },
  { registrationNo: 'TN30BF1194', type: 'lcv', make: 'Tata', model: 'Ultra 1918', capacityKg: 5_000, odometerKm: 61_500, driver: 'Sivakumar T' },
];

interface TripLite { _id: string; number: string; vehicleId: string; startedAt: string; startOdometerKm: number; destination: string; driverId: string }
interface Ship { _id: string; status: string; date: string; freightTerms: string; destination: string; chargedWeightGrams: number; invoiceId?: string; consignee: { name: string } }

async function logisticsHistory(h: H) {
  const { r, owner } = h;
  const branchId = h.branch.get('MAIN')!;
  const ops = h.user(OPS);
  const acc = h.user(ACCOUNTS);
  const now = realNow().getTime();
  const past = (d: Date) => d.getTime() < now - 20 * 60_000;
  const iso = (d: Date) => d.toISOString().slice(0, 10);

  await owner.put('/logistics/settings', { freightTaxRate: 500, reverseCharge: false, sac: '996511' });
  const trucks = new Map<string, { id: string; cap: number; driverId: string; lcv: boolean }>();
  for (const t of TRUCKS) {
    const v = await owner.post<Doc>('/logistics/vehicles', {
      registrationNo: t.registrationNo, type: t.type, make: t.make, model: t.model, capacityKg: t.capacityKg, ownership: 'own', odometerKm: t.odometerKm, branchId,
      fitnessExpiry: iso(h.day(r.int(15, 300), 12)), insuranceExpiry: iso(h.day(r.int(25, 330), 12)), permitExpiry: iso(h.day(r.int(40, 360), 12)),
    });
    const d = await owner.post<Doc>('/logistics/drivers', { employeeId: h.employees.get(t.driver)!._id, licenseNo: `TN30 ${2005 + TRUCKS.indexOf(t)}${String(1_100_000 + TRUCKS.indexOf(t) * 3301)}`, licenseExpiry: iso(h.day(r.int(60, 900), 12)), branchId, bataPerDayMinor: t.type === 'lcv' ? 50_000 : 60_000 });
    trucks.set(String(v._id), { id: String(v._id), cap: t.capacityKg, driverId: String(d._id), lcv: t.type === 'lcv' });
  }
  const cust = (n: string) => h.customers.get(n)!._id;
  const consignors = Object.keys(LOADS);

  // --- daily bookings
  for (let day = -30; day <= 0; day++) {
    if (h.day(day, 12).getDay() === 0) continue;
    const n = r.int(6, 10);
    for (let k = 0; k < n; k++) {
      const at = day === 0 ? h.today(0.08 + k * 0.08) : h.day(day, 9, 10 + k * 37);
      if (!past(at)) continue;
      const from = r.weighted(consignors, (c) => (c.includes('Sago') ? 3 : c.includes('Steel') ? 2 : c.includes('Coffee') ? 0.6 : 1.4));
      const dest = r.weighted(Object.keys(KM), (d) => (['Chennai', 'Bengaluru', 'Coimbatore'].includes(d) ? 3 : 1));
      const [what, packing, minKg, maxKg] = r.pick(LOADS[from]!);
      const kg = Math.round(r.int(minKg, maxKg) / 10) * 10;
      const contract = h.spec.customers.find((c) => c.name === from)?.credit;
      const terms = contract ? (r.chance(0.8) ? 'billed' : 'to_pay') : r.chance(0.55) ? 'paid' : 'to_pay';
      const [cname, cphone] = r.pick(CONSIGNEES[dest]!);
      const perKg = 2.2 + KM[dest]! * 0.012; // part-load rate per kg
      const freight = Math.round((kg * perKg) / 10) * 1000;
      const packages = packing === 'loose' ? r.int(4, 20) : Math.max(1, Math.round(kg / (packing === 'bags' ? 50 : packing === 'bales' ? 40 : 25)));
      h.at(at, 'book shipment', async () => {
        const s = await ops.post<Doc & { number: string }>('/logistics/shipments', {
          branchId, consignor: { customerId: cust(from) }, consignee: { name: cname, phone: cphone, city: dest }, origin: 'Salem', destination: dest,
          packages, packaging: packing, description: what, weightGrams: kg * 1000, chargedWeightGrams: Math.ceil(kg / 50) * 50 * 1000, declaredValueMinor: Math.round(kg * r.int(60, 400)) * 100,
          invoiceRef: `${from.split(' ')[0]!.slice(0, 3).toUpperCase()}/${2600 + r.int(1, 900)}`, ewayBillNo: kg * r.int(60, 400) > 50_000 ? String(r.int(100_000_000, 999_999_999)) + String(r.int(100, 999)) : undefined,
          freightTerms: terms, freightMinor: freight, otherChargesMinor: packages > 40 ? 30_000 : 0, expectedBy: iso(h.day(day + (KM[dest]! > 200 ? 2 : 1), 12)),
        });
        if (terms === 'paid') {
          const q = await acc.post<{ totalMinor: number }>(`/logistics/shipments/${s._id}/invoice`, { payments: [], preview: true });
          await acc.post(`/logistics/shipments/${s._id}/invoice`, { payments: [{ method: r.chance(0.6) ? 'upi' : 'cash', amountMinor: q.totalMinor }] });
        }
      });
    }
    // a booking cancelled the same day
    if (day === -17 || day === -4) {
      h.at(h.day(day, 13, 40), 'cancel shipment', async () => {
        const list = await ops.get<{ items: Ship[] }>('/logistics/shipments?status=booked&unassigned=1&unbilled=1&terms=billed&limit=5');
        const s = list.items[0];
        if (s) await owner.post(`/logistics/shipments/${s._id}/status`, { status: 'cancelled', note: 'Consignor postponed the despatch' });
      });
    }

    // --- evening: plan trips by destination and dispatch them
    const planAt = h.day(day, 19, 40);
    if (past(planAt) && day < 0) {
      h.at(planAt, 'plan & dispatch trips', async () => {
        const waiting = (await ops.get<{ items: Ship[] }>('/logistics/shipments?status=booked&unassigned=1&limit=500')).items;
        const vehicles = (await ops.get<{ items: { _id: string; status: string; odometerKm: number; capacityKg: number }[] }>('/logistics/vehicles')).items.filter((v) => v.status === 'available');
        const drivers = new Set((await ops.get<{ items: { _id: string; status: string }[] }>('/logistics/drivers')).items.filter((d) => d.status === 'available').map((d) => d._id));
        const groups = new Map<string, Ship[]>();
        for (const s of waiting) groups.set(s.destination, [...(groups.get(s.destination) ?? []), s]);
        const order = [...groups.entries()].sort((a, b) => b[1].reduce((x, s) => x + s.chargedWeightGrams, 0) - a[1].reduce((x, s) => x + s.chargedWeightGrams, 0));
        for (const [dest, list] of order) {
          const weight = list.reduce((a, s) => a + s.chargedWeightGrams, 0) / 1000;
          const ready = vehicles.filter((v) => drivers.has(trucks.get(v._id)!.driverId)).sort((a, b) => a.capacityKg - b.capacityKg);
          const fit = ready.find((v) => v.capacityKg >= weight) ?? ready.at(-1);
          if (!fit) continue;
          // wait to fill the truck unless the oldest consignment has already waited two days
          const oldest = Math.min(...list.map((s) => +new Date(s.date)));
          if (weight < fit.capacityKg * 0.55 && Date.now() - oldest < 2 * 86_400_000) continue;
          let load = 0;
          const chosen = list.filter((s) => (load + s.chargedWeightGrams / 1000 <= fit.capacityKg ? ((load += s.chargedWeightGrams / 1000), true) : false));
          if (!chosen.length) continue;
          const t = await ops.post<Doc>('/logistics/trips', { branchId, vehicleId: fit._id, driverId: trucks.get(fit._id)!.driverId, origin: 'Salem', destination: dest, plannedStart: h.day(day, 20).toISOString(), shipmentIds: chosen.map((s) => s._id) });
          setClock(h.day(day, 20, 5));
          await ops.post(`/logistics/trips/${t._id}/dispatch`, { startOdometerKm: fit.odometerKm + r.int(0, 12) });
          const km = KM[dest]! * 2;
          const litres = Math.round(km / (fit.capacityKg > 12_000 ? 3.6 : fit.capacityKg > 6_000 ? 4.4 : 6.2));
          await ops.post(`/logistics/trips/${t._id}/expenses`, { type: 'fuel', amountMinor: litres * 9_350, method: r.chance(0.7) ? 'card' : 'cash', payee: 'Shevaroy Fuels, Five Roads', reference: `BPCL${r.int(10_000, 99_999)}`, note: `${litres} L diesel` });
          await ops.post(`/logistics/trips/${t._id}/expenses`, { type: 'loading', amountMinor: Math.round(load / 1000) * 12_000 + 30_000, method: 'cash', payee: 'Godown loading crew', note: `${Math.round(load).toLocaleString('en-IN')} kg loaded` });
          vehicles.splice(vehicles.indexOf(fit), 1);
          drivers.delete(trucks.get(fit._id)!.driverId);
        }
      });
    }
  }

  // --- deliveries, failed attempts, trip completion and expenses (deliveries twice a day; trucks
  // that are back are closed in the morning and the evening, so only trucks really on the road show as out)
  const TODAY_AT: Record<number, number> = { 8: 0.15, 11: 0.35, 16: 0.7, 19: 0.95 };
  for (let day = -29; day <= 0; day++) {
    for (const [hour, phase] of [[8, 'close'], [11, 'deliver'], [16, 'deliver'], [19, 'close']] as const) {
      const at = day === 0 ? h.today(TODAY_AT[hour]!) : h.day(day, hour, 15);
      if (!past(at)) continue;
      h.at(at, phase === 'deliver' ? 'deliveries' : 'close trips', async () => {
        const trips = (await ops.get<{ items: TripLite[] }>('/logistics/trips?status=dispatched&limit=100')).items;
        const t0 = Date.now();
        for (const t of trips) {
          const km = KM[t.destination] ?? 200;
          const hoursOut = (t0 - +new Date(t.startedAt)) / 3_600_000;
          const view = await ops.get<{ shipments: Ship[] }>(`/logistics/trips/${t._id}`);
          if (phase === 'deliver') {
            if (hoursOut < km / 22) continue;
            for (const s of view.shipments.filter((x) => x.status === 'in_transit')) {
              if (r.chance(0.05)) {
                await ops.post(`/logistics/shipments/${s._id}/status`, { status: 'failed', note: r.pick(['Consignee godown closed — weekly holiday', 'Consignee asked to deliver next week', 'Address not traceable; consignee phone switched off']) });
                continue;
              }
              await ops.post(`/logistics/shipments/${s._id}/status`, { status: 'delivered', pod: { receiverName: r.chance(0.7) ? r.pick(['Senthil', 'Karthik', 'Prakash', 'Mahesh', 'Imran']) + ' (stores)' : r.pick(['Murugesan', 'Ramesh', 'Suresh', 'Lakshmanan', 'Ganesh']), at: new Date(t0 - r.int(20, 90) * 60_000).toISOString(), remarks: r.chance(0.15) ? 'One bag torn — contents intact, noted on POD' : 'Received in good condition, seal intact' } });
              if (s.freightTerms === 'to_pay' && !s.invoiceId) {
                const q = await acc.post<{ totalMinor: number }>(`/logistics/shipments/${s._id}/invoice`, { payments: [], preview: true });
                await acc.post(`/logistics/shipments/${s._id}/invoice`, { payments: [{ method: r.chance(0.5) ? 'cash' : 'upi', amountMinor: q.totalMinor }] });
              }
            }
            continue;
          }
          // close: everything handed over and the truck is back (about 32 km/h door to door, with stops)
          if (view.shipments.some((x) => ['in_transit', 'picked_up'].includes(x.status)) || hoursOut < (km * 2) / 32) continue;
          const tolls = Math.round(km / 60) * 2 * 18_500;
          await ops.post(`/logistics/trips/${t._id}/expenses`, { type: 'toll', amountMinor: tolls, method: 'bank', payee: 'FASTag recharge', note: `Salem ⇄ ${t.destination}` });
          // driver bata (per-day rate on the driver) is posted by the system when the trip is closed
          if (r.chance(0.12)) await ops.post(`/logistics/trips/${t._id}/expenses`, { type: 'repair', amountMinor: r.int(8, 40) * 10_000, method: 'cash', payee: 'Roadside puncture shop', note: 'Tyre puncture on return' });
          await ops.post(`/logistics/trips/${t._id}/complete`, { endOdometerKm: t.startOdometerKm + km * 2 + r.int(0, 35), bataMethod: 'cash' });
        }
      });
    }
    // failed consignments go out again with the next truck (one goes back to the consignor)
    const retryAt = h.day(day, 9, 5);
    if (past(retryAt)) {
      h.at(retryAt, 're-attempt failed', async () => {
        const failed = (await ops.get<{ items: Ship[] }>('/logistics/shipments?status=failed&limit=50')).items;
        for (const [i, s] of failed.entries()) await ops.post(`/logistics/shipments/${s._id}/status`, i === 0 && day === -12 ? { status: 'returned', note: 'Consignee refused — returned to consignor' } : { status: 'booked', note: 'Re-attempt with the next trip' });
      });
    }
  }

  // --- weekly consolidated invoices for contract parties, and their payments
  const contract = h.spec.customers.filter((c) => c.credit).map((c) => c.name);
  for (const day of [-23, -16, -9, -2]) {
    h.at(h.day(day, 11, 30), 'consolidated billing', async () => {
      for (const name of contract) {
        const list = (await acc.get<{ items: Ship[] }>(`/logistics/shipments?billTo=${cust(name)}&unbilled=1&status=delivered,returned&limit=200`)).items;
        if (!list.length) continue;
        await acc.post('/logistics/billing/consolidated', { customerId: cust(name), shipmentIds: list.map((s) => s._id), payments: [] });
      }
    });
  }
  for (const day of [-18, -11, -4]) {
    h.at(h.day(day, 15, 10), 'contract receipts', async () => {
      for (const name of contract) {
        const c = await acc.get<{ customer: { balanceMinor?: number } }>(`/customers/${cust(name)}`);
        const bal = c.customer?.balanceMinor ?? 0;
        if (bal > 100_000 && r.chance(0.8)) await acc.post(`/customers/${cust(name)}/receipts`, { amountMinor: Math.round((bal * r.int(50, 90)) / 100 / 100) * 100, method: 'bank', reference: `NEFT${r.int(100_000, 999_999)}`, note: 'Freight bills — part settlement', branchId });
      }
    });
  }

  // one truck goes for scheduled maintenance for a few days
  h.at(h.day(-13, 8), 'maintenance', async () => {
    const v = (await owner.get<{ items: { _id: string; status: string; registrationNo: string }[] }>('/logistics/vehicles')).items.find((x) => x.registrationNo === 'TN30AZ8841');
    if (v?.status === 'available') await owner.patch(`/logistics/vehicles/${v._id}`, { status: 'maintenance' });
  });
  h.at(h.day(-10, 8), 'maintenance done', async () => {
    const v = (await owner.get<{ items: { _id: string; status: string; registrationNo: string }[] }>('/logistics/vehicles')).items.find((x) => x.registrationNo === 'TN30AZ8841');
    if (v?.status === 'maintenance') await owner.patch(`/logistics/vehicles/${v._id}`, { status: 'available' });
  });
}
