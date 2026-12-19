import type { Doc, H, OrgSpec, ProductSpec } from '../types';
import { rs, units } from '../types';

const input = (name: string, unit: string, cost: number, gst: number, hsn: string, open: number): ProductSpec => ({ name, cat: 'Farm inputs', unit, cost, price: 0, gst, hsn, kind: 'raw_material', open, w: 0, incl: false, reorder: Math.round(open / 4) });
const produce = (name: string, price: number, gst: number, hsn: string): ProductSpec => ({ name, cat: 'Produce', unit: 'kg', cost: 0, price, gst, hsn, kind: 'finished_good', open: 0, w: 0, incl: false });

/** A turmeric farm at Kodumudi (Erode) with banana gardens at Chinnamanur (Theni), also aggregating bananas from neighbouring farmers. */
export const thangam: OrgSpec = {
  key: 'thangam', seed: 1010, name: 'Thangam Agro Farms', legalName: 'Thangam Agro Farms', industry: 'agriculture', plan: 'enterprise',
  modules: ['pos', 'purchasing', 'accounting', 'hrm', 'payroll', 'agriculture'],
  ownerEmail: 'owner@thangam.demo', ownerName: 'Thangavel Subramaniam', phone: '04204 222 315', email: 'office@thangam.demo', pan: 'AAQFT6614M', gstin: '33AAQFT6614M1Z8',
  address: { line1: '3/112, Karur Main Road', line2: 'Kodumudi', city: 'Erode', state: 'Tamil Nadu', postalCode: '638151' },
  upiId: 'thangamagro@okaxis', invoiceTerms: 'Weight as per farm weighbridge slip. Payment within 7 days.',
  mainBranchName: 'Kodumudi farm (Erode)',
  branches: [{ name: 'Chinnamanur farm (Theni)', code: 'THN', city: 'Theni', line1: 'S.F. 288, Markayankottai Road, Chinnamanur', postalCode: '625515', warehouses: [{ name: 'Chinnamanur farm store', code: 'THN-ST', type: 'store' }] }],
  staff: [
    { name: 'Selvaraj K', email: 'farm@thangam.demo', role: 'farm_manager', branches: 'all' },
    { name: 'Murugan P', email: 'theni@thangam.demo', role: 'farm_manager', branches: ['THN'] },
    { name: 'Kalaiselvi R', email: 'accounts@thangam.demo', role: 'accountant', branches: 'all' },
  ],
  sellBranch: 'MAIN', sellWarehouse: 'MAIN-ST', buyWarehouse: 'THN-ST', cashier: 'owner@thangam.demo',
  categories: ['Farm inputs', 'Produce'],
  products: [
    input('DAP 50 kg', 'bag', 1_350, 5, '31053000', 40),
    input('Urea 45 kg', 'bag', 267, 5, '31021000', 60),
    input('Muriate of potash 50 kg', 'bag', 1_700, 5, '31042000', 40),
    input('Neem cake 50 kg', 'bag', 1_100, 5, '23069090', 50),
    input('Water-soluble NPK 19:19:19', 'kg', 140, 5, '31052000', 300),
    input('Micronutrient mix', 'kg', 95, 5, '31059090', 100),
    input('Mancozeb 75% WP', 'kg', 520, 18, '38089290', 30),
    input('Chlorpyrifos 20% EC', 'ltr', 480, 18, '38089199', 20),
    input('Banana bunch cover sleeve', 'nos', 6, 18, '39232990', 4000),
    input('Coriander seed', 'kg', 160, 0, '12099190', 40),
    produce('Turmeric finger (dried)', 120, 5, '09103030'),
    produce('Banana G9', 20, 0, '08039010'),
    produce('Banana Nendran', 38, 0, '08039010'),
    produce('Coriander leaves', 28, 0, '07099990'),
  ],
  customers: [
    { name: 'Raja Commission Agency, Cumbum', phone: '04554 271 455', city: 'Cumbum', credit: 600_000, creditDays: 7, group: 'Banana' },
    { name: 'Theni Fruits Exports', gstin: '33AAHFT9921P1Z4', phone: '04546 252 880', city: 'Theni', credit: 800_000, creditDays: 10, group: 'Banana' },
    { name: 'Madurai Banana Traders', phone: '0452 2532 117', city: 'Madurai', credit: 400_000, creditDays: 7, group: 'Banana' },
    { name: 'Murugan Vegetable Stores, Erode market', phone: '9443377120', city: 'Erode', credit: 100_000, creditDays: 7, group: 'Vegetables' },
    { name: 'Sri Velan Turmeric Traders', gstin: '33AAKFS4412L1Z6', phone: '0424 2223 345', city: 'Erode', credit: 500_000, creditDays: 15, group: 'Turmeric' },
  ],
  suppliers: [
    { name: 'Erode Agro Service Centre', gstin: '33AAEFE1121A1Z2', city: 'Erode', state: 'Tamil Nadu', terms: 30, supplies: ['DAP 50 kg', 'Urea 45 kg', 'Muriate of potash 50 kg', 'Neem cake 50 kg', 'Micronutrient mix'] },
    { name: 'Kavin Agro Chemicals', gstin: '33AAGFK2231B1Z0', city: 'Erode', state: 'Tamil Nadu', terms: 30, supplies: ['Mancozeb 75% WP', 'Chlorpyrifos 20% EC', 'Water-soluble NPK 19:19:19', 'Banana bunch cover sleeve'] },
    { name: 'Theni Seeds & Fertilisers', gstin: '33AAJFT3341C1Z8', city: 'Theni', state: 'Tamil Nadu', terms: 21, supplies: ['Coriander seed', 'Urea 45 kg', 'Water-soluble NPK 19:19:19'] },
  ],
  employees: [
    { name: 'Selvaraj K', designation: 'Farm manager', department: 'Farm', ctc: 38_000, joined: '2017-05-02', gender: 'male' },
    { name: 'Kalaiselvi R', designation: 'Accounts assistant', department: 'Accounts', ctc: 22_000, joined: '2022-04-11', gender: 'female' },
    { name: 'Murugan P', designation: 'Garden supervisor', department: 'Farm', ctc: 24_000, joined: '2019-08-19', gender: 'male', branch: 'THN' },
    { name: 'Ponnusamy V', designation: 'Tractor driver', department: 'Farm', ctc: 18_000, joined: '2020-01-06', gender: 'male' },
    { name: 'Lakshmi A', designation: 'Field worker', department: 'Farm', ctc: 12_500, joined: '2021-06-14', gender: 'female' },
    { name: 'Chinnaraj M', designation: 'Field worker', department: 'Farm', ctc: 12_500, joined: '2023-02-20', gender: 'male', branch: 'THN' },
    { name: 'Devi S', designation: 'Irrigation helper', department: 'Farm', ctc: 13_000, joined: '2022-09-05', gender: 'female' },
    { name: 'Sekar R', designation: 'Field worker', department: 'Farm', ctc: 12_500, joined: '2024-07-01', gender: 'male', branch: 'THN' },
  ],
  capital: 3_000_000,
  expenses: [
    { day: -28, code: '6300', payee: 'Kodumudi Transport', amount: 4_500, method: 'cash', note: 'Fertiliser bags from Erode to farm', tax: 0 },
    { day: -18, code: '6500', payee: 'Erode Weighbridge', amount: 1_200, method: 'cash', note: 'Weighbridge charges — monthly', tax: 0 },
    { day: -7, code: '6700', payee: 'Sri Murugan Pumps', amount: 7_080, method: 'upi', note: 'Pumpset rewinding — Kodumudi east borewell', tax: 1_080 },
  ],
  extra: farmHistory,
};

async function farmHistory(h: H) {
  const { owner } = h;
  const fm = h.user('farm@thangam.demo');
  const theni = h.user('theni@thangam.demo');
  const accounts = h.user('accounts@thangam.demo');
  const erode = h.branch.get('MAIN')!;
  const thn = h.branch.get('THN')!;
  const erodeWh = h.wh.get('MAIN-ST')!;
  const thnWh = h.wh.get('THN-ST')!;
  const pid = (n: string) => h.products.get(n)!._id;
  const iso = (d: number) => h.day(d, 12).toISOString().slice(0, 10);
  const plots: Record<string, string> = {};
  const cyc: Record<string, string> = {};
  const eq: Record<string, string> = {};

  // ---------------------------------------------------------------- season stock bought before the books were opened in the system
  h.at(h.day(-58, 10), 'season stock (Erode)', () => owner.post('/purchases', {
    supplierId: h.suppliers.get('Erode Agro Service Centre')!._id, branchId: erode, warehouseId: erodeWh, supplierInvoiceNo: 'EASC/3187', supplierInvoiceDate: iso(-58),
    lines: [['DAP 50 kg', 12, 1_350], ['Urea 45 kg', 20, 267], ['Muriate of potash 50 kg', 15, 1_700], ['Coriander seed', 30, 160]].map(([n, q, p]) => ({ productId: pid(n as string), qtyMilli: units(q as number), unitPriceMinor: rs(p as number) })),
  }));
  h.at(h.day(-57, 11), 'season stock (Theni)', () => owner.post('/purchases', {
    supplierId: h.suppliers.get('Theni Seeds & Fertilisers')!._id, branchId: thn, warehouseId: thnWh, supplierInvoiceNo: 'TSF/0921', supplierInvoiceDate: iso(-57),
    lines: [['Water-soluble NPK 19:19:19', 200, 140], ['Muriate of potash 50 kg', 20, 1_700], ['Urea 45 kg', 15, 267], ['Banana bunch cover sleeve', 3000, 6], ['Chlorpyrifos 20% EC', 10, 480]].map(([n, q, p]) => ({ productId: pid(n as string), qtyMilli: units(q as number), unitPriceMinor: rs(p as number) })),
  }));

  // ---------------------------------------------------------------- plots, equipment and crop cycles
  h.at(h.day(-59, 10), 'plots and cycles', async () => {
    const plot = async (code: string, name: string, branchId: string, village: string, surveyNo: string, acres: number, irrigation: string, tenure: string, soil: string) => {
      plots[code] = (await fm.post<Doc>('/agriculture/plots', { code, name, branchId, village, surveyNo, areaMilliAcres: units(acres), irrigation, tenure, soil }))._id;
    };
    await plot('KE', 'Kodumudi east', erode, 'Kodumudi', '214/2A', 4.5, 'drip', 'owned', 'Red loam');
    await plot('KW', 'Kodumudi west', erode, 'Kodumudi', '214/3', 3, 'borewell', 'owned', 'Red loam');
    await plot('SC', 'Sivagiri canal field', erode, 'Sivagiri', '77/1B', 2, 'canal', 'leased', 'Alluvial');
    await plot('CG', 'Chinnamanur garden', thn, 'Chinnamanur', '288/4', 5, 'drip', 'owned', 'Black cotton');
    await plot('BR', 'Bodi road plot', thn, 'Markayankottai', '301/2', 3, 'borewell', 'leased', 'Red sandy loam');
    // Equipment belongs to a farm (branch) and is only costed to that farm's crops: all of it is kept at Erode.
    for (const [code, name, kind, ownership, cost, farm] of [['TR-1', 'Mahindra 575 DI tractor', 'tractor', 'owned', 685_000, erode], ['PS-1', 'HTP power sprayer', 'sprayer', 'owned', 18_500, erode], ['BO-1', 'Turmeric boiler (drum type)', 'boiler', 'owned', 145_000, erode], ['PU-1', '7.5 HP submersible pumpset', 'pump', 'owned', 62_000, erode]] as const) {
      eq[code] = (await fm.post<Doc>('/agriculture/equipment', { branchId: farm, code, name, kind, ownership, costMinor: rs(cost), purchaseDate: code === 'TR-1' ? '2021-03-18' : undefined }))._id;
    }
    await fm.patch(`/agriculture/equipment/${eq['BO-1']}`, { status: 'idle', note: 'Used at turmeric harvest (Feb–Mar)' });
    const cycle = async (key: string, body: Record<string, unknown>) => { cyc[key] = (await fm.post<Doc>('/agriculture/cycles', body))._id; };
    await cycle('turmericE', { plotId: plots.KE, crop: 'Turmeric', variety: 'Erode local', season: 'annual', areaMilliAcres: units(4.5), sowingDate: '2026-06-08', expectedHarvestDate: '2027-02-22', expectedYieldMilli: units(9_900), produceProductId: pid('Turmeric finger (dried)'), warehouseId: erodeWh });
    await cycle('turmericW', { plotId: plots.KW, crop: 'Turmeric', variety: 'Salem (BSR-2)', season: 'annual', areaMilliAcres: units(3), sowingDate: '2026-06-20', expectedHarvestDate: '2027-03-05', expectedYieldMilli: units(6_300), produceProductId: pid('Turmeric finger (dried)'), warehouseId: erodeWh });
    await cycle('g9', { plotId: plots.CG, crop: 'Banana', variety: 'Grand Naine (G9)', season: 'perennial', areaMilliAcres: units(5), sowingDate: '2025-12-18', expectedHarvestDate: iso(-30), expectedYieldMilli: units(110_000), produceProductId: pid('Banana G9'), warehouseId: thnWh });
    await cycle('nendran', { plotId: plots.BR, crop: 'Banana', variety: 'Nendran', season: 'perennial', areaMilliAcres: units(3), sowingDate: '2026-03-04', expectedHarvestDate: iso(24), expectedYieldMilli: units(45_000), produceProductId: pid('Banana Nendran'), warehouseId: thnWh });
  });
  h.at(h.day(-57, 9), 'coriander sowing', async () => {
    cyc.coriander = (await fm.post<Doc>('/agriculture/cycles', { plotId: plots.SC, crop: 'Coriander (leaf)', variety: 'CO-4', season: 'rabi', areaMilliAcres: units(2), sowingDate: iso(-57), expectedHarvestDate: iso(-16), expectedYieldMilli: units(6_000), produceProductId: pid('Coriander leaves'), warehouseId: erodeWh }))._id;
  });

  // ---------------------------------------------------------------- input applications (stock issues costed to the crop)
  const apply = (who: typeof fm, key: string, d: number, method: string, lines: [string, number][], note?: string) =>
    h.at(h.day(d, 8, 30), 'input application', () => who.post('/agriculture/inputs', { cycleId: cyc[key], date: iso(d), method, note, lines: lines.map(([n, q]) => ({ productId: pid(n), qtyMilli: units(q) })) }));
  apply(fm, 'coriander', -56, 'sowing', [['Coriander seed', 24]], 'Seed rate 12 kg/acre, split seeds');
  apply(fm, 'coriander', -56, 'basal', [['DAP 50 kg', 2]]);
  apply(fm, 'coriander', -44, 'top_dressing', [['Urea 45 kg', 2]], '25 days after sowing');
  apply(fm, 'coriander', -35, 'spray', [['Mancozeb 75% WP', 1]], 'Leaf spot seen on lower leaves');
  apply(fm, 'turmericE', -50, 'top_dressing', [['Urea 45 kg', 4], ['Muriate of potash 50 kg', 3]], 'Second top dressing before earthing up');
  apply(fm, 'turmericE', -38, 'basal', [['Neem cake 50 kg', 10]], 'Applied with earthing up');
  apply(fm, 'turmericE', -30, 'spray', [['Mancozeb 75% WP', 3]], 'Leaf blotch prevention');
  apply(fm, 'turmericE', -22, 'drip', [['Water-soluble NPK 19:19:19', 40]]);
  apply(fm, 'turmericE', -12, 'drip', [['Micronutrient mix', 15]]);
  apply(fm, 'turmericE', -5, 'top_dressing', [['Urea 45 kg', 3], ['Muriate of potash 50 kg', 3]], 'Last dose for rhizome bulking');
  apply(fm, 'turmericW', -48, 'top_dressing', [['Urea 45 kg', 3], ['Muriate of potash 50 kg', 2]]);
  apply(fm, 'turmericW', -36, 'basal', [['Neem cake 50 kg', 6]]);
  apply(fm, 'turmericW', -28, 'spray', [['Mancozeb 75% WP', 2]]);
  apply(fm, 'turmericW', -20, 'drip', [['Water-soluble NPK 19:19:19', 25]]);
  apply(fm, 'turmericW', -10, 'drip', [['Micronutrient mix', 10]]);
  apply(theni, 'g9', -54, 'drip', [['Water-soluble NPK 19:19:19', 60]], 'Bunch filling stage fertigation');
  apply(theni, 'g9', -48, 'other', [['Banana bunch cover sleeve', 1200]], 'Bunch covers after last hand opened');
  apply(theni, 'g9', -32, 'basal', [['Muriate of potash 50 kg', 5]]);
  apply(theni, 'g9', -25, 'drip', [['Water-soluble NPK 19:19:19', 40]]);
  apply(theni, 'g9', -15, 'basal', [['Muriate of potash 50 kg', 4]]);
  apply(theni, 'g9', -8, 'spray', [['Chlorpyrifos 20% EC', 3]], 'Stem weevil control');
  apply(theni, 'nendran', -42, 'basal', [['Muriate of potash 50 kg', 3]]);
  apply(theni, 'nendran', -30, 'drip', [['Water-soluble NPK 19:19:19', 30]]);
  apply(theni, 'nendran', -18, 'top_dressing', [['Urea 45 kg', 4]]);
  apply(theni, 'nendran', -9, 'other', [['Banana bunch cover sleeve', 600]], 'Bunch covers — first shooting plants');

  // ---------------------------------------------------------------- farm expenses booked to crops (labour, irrigation, lease rent, machinery, transport)
  const spend = (who: typeof fm, key: string, d: number, head: string, payee: string, amount: number, method: string, note?: string, equipment?: string) =>
    h.at(h.day(d, 17, 15), 'farm expense', () => who.post('/agriculture/expenses', { cycleId: cyc[key], date: iso(d), head, payee, amountMinor: rs(amount), taxMinor: 0, method, note, equipmentId: equipment ? eq[equipment] : undefined }));
  for (const d of [-55, -48, -41, -34, -27, -20, -13, -6]) {
    spend(fm, 'turmericE', d, 'labour', 'Weeding & earthing-up gang', 9_000 + h.r.int(0, 6) * 500, 'cash', `${h.r.int(12, 18)} workers × 1 day`);
    spend(fm, 'turmericW', d + 1, 'labour', 'Weeding gang', 6_000 + h.r.int(0, 6) * 500, 'cash', `${h.r.int(8, 12)} workers × 1 day`);
    spend(theni, 'g9', d + 2, 'labour', 'Harvest & propping gang', 7_500 + h.r.int(0, 8) * 500, 'cash', 'Propping, desuckering and harvest handling');
    spend(theni, 'nendran', d + 3, 'labour', 'Garden workers', 4_500 + h.r.int(0, 4) * 500, 'cash', 'Desuckering and basin weeding');
  }
  for (const d of [-55, -44, -36, -26]) spend(fm, 'coriander', d, 'labour', 'Weeding & irrigation workers', 3_500 + h.r.int(0, 4) * 250, 'cash');
  spend(fm, 'coriander', -17, 'labour', 'Harvest & bunching gang', 8_400, 'cash', '14 women × 2 days — pulling and bunching');
  spend(fm, 'coriander', -56, 'rent', 'P. Natarajan (land owner)', 18_000, 'bank', 'Lease rent — rabi season, 2 acres');
  spend(theni, 'nendran', -50, 'rent', 'S. Kandasamy (land owner)', 45_000, 'bank', 'Lease rent — half-yearly, 3 acres');
  spend(fm, 'coriander', -56, 'machinery', 'Own tractor — diesel', 2_600, 'cash', 'Rotavator and bed forming', 'TR-1');
  spend(fm, 'turmericE', -50, 'machinery', 'Own tractor — diesel', 4_200, 'cash', 'Earthing up between rows', 'TR-1');
  spend(fm, 'turmericW', -47, 'machinery', 'Own tractor — diesel', 3_100, 'cash', 'Earthing up between rows', 'TR-1');
  spend(fm, 'turmericE', -24, 'irrigation', 'Jain drip dealer, Erode', 12_400, 'upi', 'Lateral replacement and filter cleaning');
  spend(fm, 'turmericE', -9, 'repairs', 'Sri Murugan Pumps', 5_900, 'cash', 'Sprayer pump seal kit', 'PS-1');
  spend(theni, 'g9', -40, 'irrigation', 'Diesel for standby pumpset', 6_200, 'cash', 'Power cuts during bunch filling');
  for (const d of [-35, -27, -19, -11, -3]) spend(theni, 'g9', d, 'transport', 'Cumbum mini-lorry service', 3_800 + h.r.int(0, 4) * 200, 'cash', 'Bunches to Cumbum and Theni market');
  spend(fm, 'coriander', -13, 'transport', 'Kodumudi tempo', 2_400, 'cash', 'Leaves to Erode vegetable market');

  // ---------------------------------------------------------------- harvests into stock and produce sales
  const harvest = (who: typeof fm, key: string, d: number, product: string, grades: [string, number][], note?: string) =>
    h.at(h.day(d, 7, 30), 'harvest', () => who.post('/agriculture/harvests', { cycleId: cyc[key], date: iso(d), note, lines: grades.map(([grade, q]) => ({ productId: pid(product), grade, qtyMilli: units(q) })) }));
  const sale = (who: typeof fm, branchId: string, warehouseId: string, key: string | null, d: number, buyer: string, product: string, qty: number, price: number, paid: number) =>
    h.at(h.day(d, 14), 'produce sale', () => who.post('/agriculture/sales', {
      branchId, warehouseId, customerId: h.customers.get(buyer)!._id, cycleId: key ? cyc[key] : undefined,
      lines: [{ productId: pid(product), qtyMilli: units(qty), unitPriceMinor: rs(price) }], payments: paid ? [{ method: 'bank', amountMinor: rs(paid) }] : [],
    }));
  // coriander: three pickings, sold at Erode market, then the cycle is closed
  harvest(fm, 'coriander', -17, 'Coriander leaves', [['A', 1_650], ['B', 350]], 'First pulling');
  sale(fm, erode, erodeWh, 'coriander', -17, 'Murugan Vegetable Stores, Erode market', 'Coriander leaves', 1_950, 27, 30_000);
  harvest(fm, 'coriander', -15, 'Coriander leaves', [['A', 1_900], ['B', 300]]);
  sale(fm, erode, erodeWh, 'coriander', -15, 'Murugan Vegetable Stores, Erode market', 'Coriander leaves', 2_150, 25, 53_750);
  harvest(fm, 'coriander', -13, 'Coriander leaves', [['A', 1_100], ['B', 400]], 'Last pulling');
  sale(fm, erode, erodeWh, 'coriander', -13, 'Murugan Vegetable Stores, Erode market', 'Coriander leaves', 1_450, 22, 31_900);
  h.at(h.day(-8, 18), 'close coriander', () => fm.post(`/agriculture/cycles/${cyc.coriander}/status`, { status: 'closed', note: 'Field handed back for paddy (samba) nursery' }));

  // G9 banana: harvest every four days, sold to commission agents and an exporter
  const buyers = ['Raja Commission Agency, Cumbum', 'Theni Fruits Exports', 'Madurai Banana Traders'];
  let k = 0;
  for (let d = -36; d <= -1; d += 4) {
    const a = 2_800 + h.r.int(0, 12) * 100;
    const b = 700 + h.r.int(0, 5) * 100;
    harvest(theni, 'g9', d, 'Banana G9', [['A', a], ['B', b]], `${Math.round((a + b) / 24)} bunches`);
    const buyer = buyers[k % 3]!;
    const price = buyer === 'Theni Fruits Exports' ? 22 : 19 + h.r.int(0, 2);
    const qty = Math.floor(((a + b) * 0.95) / 10) * 10;
    sale(theni, thn, thnWh, 'g9', d, buyer, 'Banana G9', qty, price, k % 3 === 0 ? qty * price : k % 3 === 1 ? Math.round(qty * price * 0.5) : 0);
    k++;
  }

  // procurement from neighbouring banana farmers (aggregated and sold with our own produce)
  const farmers: [number, string, string, string, number, number][] = [
    [-30, 'Periyasamy R', '9486012311', 'Odaipatti', 1_800, 16],
    [-22, 'Vellaichamy K', '9443120988', 'Chinnamanur', 2_400, 16.5],
    [-14, 'Periyasamy R', '9486012311', 'Odaipatti', 1_500, 17],
    [-6, 'Rasathi M', '9790211456', 'Kuchanur', 2_100, 17],
  ];
  const known: Record<string, string> = {};
  for (const [d, name, phone, village, qty, price] of farmers) {
    h.at(h.day(d, 10, 30), 'procurement', async () => {
      const rc = await theni.post<{ supplierId: string }>('/agriculture/procurements', {
        branchId: thn, warehouseId: thnWh, supplierId: known[name], farmer: known[name] ? undefined : { name, phone, village },
        lines: [{ productId: pid('Banana G9'), qtyMilli: units(qty), unitPriceMinor: rs(price), grade: 'A' }], paid: { method: 'cash', amountMinor: rs(Math.round(qty * price * 0.6)) },
      });
      known[name] = rc.supplierId;
    });
    sale(theni, thn, thnWh, null, d + 1, 'Theni Fruits Exports', 'Banana G9', Math.floor((qty * 0.98) / 10) * 10, 21.5, 0);
  }

  // buyers settle their accounts
  for (const [d, buyer] of [[-20, 'Madurai Banana Traders'], [-10, 'Theni Fruits Exports'], [-9, 'Murugan Vegetable Stores, Erode market'], [-4, 'Raja Commission Agency, Cumbum']] as const) {
    h.at(h.day(d, 16, 30), 'buyer receipt', async () => {
      const id = h.customers.get(buyer)!._id;
      const c = await owner.get<{ customer: { balanceMinor: number } }>(`/customers/${id}`);
      const due = c.customer.balanceMinor ?? 0;
      if (due > 0) await accounts.post(`/customers/${id}/receipts`, { amountMinor: Math.round(due * 0.7), method: 'bank', reference: `NEFT${h.r.int(100000, 999999)}`, note: 'Part settlement of bills' });
    });
  }
}
