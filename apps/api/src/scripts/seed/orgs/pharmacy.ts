import type { H, OrgSpec, ProductSpec } from '../types';

const med = (name: string, generic: string, schedule: 'OTC' | 'H' | 'H1' | 'G', mrp: number, cost: number, open: number, w = 1, cat = 'Tablets & capsules', unit = 'strip', hsn = '30049099', gst = 5): ProductSpec => ({
  name, cat, unit, hsn, gst, price: mrp, mrp, cost, open, w, q: [1, 3], tracking: 'batch', shelf: 720, kind: 'medicine', reorder: Math.round(open / 5),
  drug: { genericName: generic, schedule, manufacturer: 'Generic (synthetic demo)' },
});
const care = (name: string, cat: string, mrp: number, cost: number, open: number, gst = 18, hsn = '33049990', w = 0.6): ProductSpec => ({ name, cat, price: mrp, mrp, cost, open, gst, hsn, w, q: [1, 2], reorder: Math.round(open / 5) });

export const sanjeevani: OrgSpec = {
  key: 'sanjeevani', seed: 606, name: 'Sanjeevani Pharmacy', legalName: 'Sanjeevani Medicals', industry: 'pharmacy', plan: 'growth',
  modules: ['pos', 'purchasing', 'accounting', 'hrm', 'payroll', 'pharmacy'],
  ownerEmail: 'owner@sanjeevani.demo', ownerName: 'Dr. Gayathri Ramanathan', phone: '0422 2215 909', email: 'orders@sanjeevani.demo', pan: 'AAKFS2233J', gstin: '33AAKFS2233J1Z7',
  address: { line1: '88, Cross Cut Road', line2: 'Gandhipuram', city: 'Coimbatore', state: 'Tamil Nadu', postalCode: '641012' },
  upiId: 'sanjeevanipharmacy@okhdfcbank', invoiceTerms: 'Medicines are sold against a valid prescription where required. Cut strips and refrigerated items cannot be returned. Check expiry dates before leaving the counter.',
  mainBranchName: 'Gandhipuram',
  branches: [],
  staff: [
    { name: 'Suganya Murali', email: 'pharmacist@sanjeevani.demo', role: 'store_manager', branches: ['MAIN'] },
    { name: 'Ajith Kumar', email: 'cashier@sanjeevani.demo', role: 'cashier', branches: ['MAIN'] },
  ],
  sellBranch: 'MAIN', sellWarehouse: 'MAIN-ST', buyWarehouse: 'MAIN-ST', cashier: 'cashier@sanjeevani.demo',
  categories: ['Tablets & capsules', 'Syrups', 'Diabetes care', 'Antibiotics', 'Topicals', 'Surgicals', 'Wellness'],
  products: [
    med('Paracetamol 650 mg (15 tabs)', 'Paracetamol', 'OTC', 32, 21, 400, 3),
    med('Cetirizine 10 mg (10 tabs)', 'Cetirizine', 'OTC', 22, 12, 250, 1.4),
    med('Pantoprazole 40 mg (15 tabs)', 'Pantoprazole', 'H', 145, 88, 180, 1.4),
    med('Metformin 500 mg (20 tabs)', 'Metformin', 'H', 48, 27, 300, 1.8, 'Diabetes care'),
    med('Glimepiride 2 mg (10 tabs)', 'Glimepiride', 'H', 96, 58, 150, 0.9, 'Diabetes care'),
    med('Amlodipine 5 mg (15 tabs)', 'Amlodipine', 'H', 62, 34, 220, 1.2),
    med('Telmisartan 40 mg (15 tabs)', 'Telmisartan', 'H', 118, 70, 180, 1.1),
    med('Atorvastatin 10 mg (15 tabs)', 'Atorvastatin', 'H', 135, 79, 160, 0.9),
    med('Amoxicillin 500 mg (10 caps)', 'Amoxicillin', 'H', 105, 62, 140, 0.9, 'Antibiotics'),
    med('Azithromycin 500 mg (3 tabs)', 'Azithromycin', 'H', 128, 74, 120, 0.8, 'Antibiotics'),
    med('Cefixime 200 mg (10 tabs)', 'Cefixime', 'H', 165, 98, 90, 0.5, 'Antibiotics'),
    med('Montelukast 10 mg (10 tabs)', 'Montelukast + Levocetirizine', 'H', 185, 108, 100, 0.6),
    med('Vitamin D3 60K (4 caps)', 'Cholecalciferol', 'OTC', 128, 72, 150, 0.9),
    med('ORS sachet orange', 'Oral rehydration salts', 'OTC', 22, 13, 300, 1.1, 'Wellness', 'sachet'),
    med('Cough syrup 100 ml', 'Dextromethorphan + Chlorpheniramine', 'H', 118, 68, 120, 1, 'Syrups', 'btl'),
    med('Paediatric paracetamol syrup 60 ml', 'Paracetamol', 'OTC', 45, 26, 140, 0.9, 'Syrups', 'btl'),
    med('Antacid suspension 170 ml', 'Magnesium hydroxide + Aluminium hydroxide', 'OTC', 135, 82, 90, 0.6, 'Syrups', 'btl'),
    med('Diclofenac gel 30 g', 'Diclofenac', 'OTC', 115, 66, 110, 0.7, 'Topicals', 'tube'),
    med('Clotrimazole cream 15 g', 'Clotrimazole', 'OTC', 78, 44, 90, 0.5, 'Topicals', 'tube'),
    med('Insulin glargine pen 3 ml', 'Insulin glargine', 'H', 690, 520, 30, 0.3, 'Diabetes care', 'pen'),
    care('Glucometer test strips (50)', 'Diabetes care', 950, 690, 40, 12, '38220090', 0.4),
    care('Digital thermometer', 'Surgicals', 220, 130, 40, 18, '90251990', 0.3),
    care('Surgical mask (pack of 10)', 'Surgicals', 60, 28, 200, 5, '63079090', 0.7),
    care('Crepe bandage 10 cm', 'Surgicals', 95, 52, 80, 12, '30059090', 0.4),
    care('Hand sanitiser 500 ml', 'Wellness', 175, 98, 70, 18, '38089400', 0.4),
    care('Moisturising lotion 200 ml', 'Wellness', 295, 182, 45, 18, '33049910', 0.3),
    care('Adult diapers (10)', 'Wellness', 560, 380, 40, 12, '96190090', 0.3),
  ],
  customers: [
    { name: 'Rajendran P', phone: '9443300101', group: 'Chronic care' }, { name: 'Kamala Sundaram', phone: '9443300102', group: 'Chronic care' },
    { name: 'Joseph Antony', phone: '9443300103', group: 'Chronic care' }, { name: 'Selvi R', phone: '9443300104' }, { name: 'Manoj K', phone: '9443300105' },
    { name: 'Shalini V', phone: '9443300106' }, { name: 'Ibrahim A', phone: '9443300107', group: 'Chronic care' },
    { name: 'KG Nursing Home', gstin: '33AABFK5511E1Z2', phone: '0422 2212 121', credit: 75_000, creditDays: 30, group: 'Institution' },
  ],
  suppliers: [
    { name: 'Kovai Pharma Distributors', gstin: '33AACFK6001F1Z3', city: 'Coimbatore', state: 'Tamil Nadu', terms: 30, supplies: ['Tablets & capsules', 'Antibiotics', 'Syrups'] },
    { name: 'Lifeline Medical Agencies', gstin: '33AADFL6002G1Z1', city: 'Coimbatore', state: 'Tamil Nadu', terms: 21, supplies: ['Diabetes care', 'Topicals', 'Wellness'] },
    { name: 'Southern Surgicals', gstin: '33AAEFS6003H1Z9', city: 'Tiruppur', state: 'Tamil Nadu', terms: 30, supplies: ['Surgicals'] },
  ],
  employees: [
    { name: 'Suganya Murali', designation: 'Pharmacist in charge', department: 'Pharmacy', ctc: 38_000, joined: '2021-08-02', gender: 'female' },
    { name: 'Ajith Kumar', designation: 'Billing executive', department: 'Pharmacy', ctc: 17_500, joined: '2023-10-16', gender: 'male' },
    { name: 'Mohan Raj', designation: 'Pharmacist', department: 'Pharmacy', ctc: 28_000, joined: '2022-05-09', gender: 'male' },
    { name: 'Keerthana S', designation: 'Pharmacy assistant', department: 'Pharmacy', ctc: 15_000, joined: '2024-06-03', gender: 'female' },
    { name: 'Bala Murugan', designation: 'Delivery associate', department: 'Delivery', ctc: 14_000, joined: '2025-01-20', gender: 'male' },
    { name: 'Nandhini R', designation: 'Inventory assistant', department: 'Pharmacy', ctc: 15_500, joined: '2024-11-04', gender: 'female' },
    { name: 'Saravana Perumal', designation: 'Night pharmacist', department: 'Pharmacy', ctc: 27_000, joined: '2023-02-13', gender: 'male' },
    { name: 'Uma Maheswari', designation: 'Accounts assistant', department: 'Accounts', ctc: 18_000, joined: '2022-09-26', gender: 'female' },
  ],
  capital: 1_800_000,
  sales: { perDay: [16, 22], lines: [1, 4], customerShare: 0.3, payMix: [0.45, 0.45, 0.1], open: [8, 22] },
  expenses: [
    { day: -28, code: '6100', payee: 'Cross Cut Road Complex', amount: 65_000, method: 'bank', note: 'Shop rent' },
    { day: -19, code: '6200', payee: 'TANGEDCO', amount: 9_860, method: 'bank', note: 'Electricity incl. medicine fridge' },
    { day: -12, code: '6500', payee: 'Drug licence renewal consultant', amount: 4_500, method: 'upi', note: 'Form 20/21 renewal paperwork' },
    { day: -5, code: '6700', payee: 'Kovai Cooling Systems', amount: 2_800, method: 'cash', note: 'Pharma fridge thermostat' },
  ],
  extra: pharmacyHistory,
};

async function pharmacyHistory(h: H) {
  // Short-dated stock from a distributor's clearance lot, received a week ago. Billing sells the earliest
  // non-expired batch first (FEFO), so part of each lot sells; what is left of the two lots that have since
  // expired stays on the shelf for return to the distributor, and the other two show as expiring soon.
  const wh = h.wh.get('MAIN-ST')!;
  const id = (n: string) => h.products.get(n)!._id;
  h.at(h.day(-8, 10, 30), 'short-dated batches', () => h.owner.post('/stock/adjustments', {
    warehouseId: wh, reason: 'opening', note: 'Clearance lot from distributor — short expiry',
    lines: [
      { productId: id('Cough syrup 100 ml'), qtyMilli: 30000, unitCostMinor: 6800, batchNo: 'CSY2311', expiryDate: h.day(-3, 0).toISOString().slice(0, 10) },
      { productId: id('Amoxicillin 500 mg (10 caps)'), qtyMilli: 24000, unitCostMinor: 6200, batchNo: 'AMX2302', expiryDate: h.day(-1, 0).toISOString().slice(0, 10) },
      { productId: id('Vitamin D3 60K (4 caps)'), qtyMilli: 40000, unitCostMinor: 7200, batchNo: 'VD32405', expiryDate: h.day(21, 0).toISOString().slice(0, 10) },
      { productId: id('Cetirizine 10 mg (10 tabs)'), qtyMilli: 60000, unitCostMinor: 1200, batchNo: 'CTZ2409', expiryDate: h.day(55, 0).toISOString().slice(0, 10) },
    ],
  }));
}
