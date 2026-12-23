import type { H, OrgSpec, ProductSpec } from '../types';

const g = (name: string, cat: string, price: number, cost: number, gst: number, hsn: string, open: number, w = 1, extra: Partial<ProductSpec> = {}): ProductSpec => ({ name, cat, price, cost, gst, hsn, open, w, q: [1, 2], reorder: Math.round(open / 5), mrp: price, ...extra });
const veg = (name: string, plu: string, price: number, cost: number, open: number, w = 1): ProductSpec => ({ name, cat: 'Fruits & vegetables', price, cost, gst: 0, hsn: '0702', unit: 'kg', plu, open, w, q: [0.25, 1.5], reorder: Math.round(open / 6) });

export const nilgiri: OrgSpec = {
  key: 'nilgiri', seed: 303, name: 'Nilgiri Fresh Mart', legalName: 'Nilgiri Fresh Retail Private Limited', industry: 'supermarket', plan: 'enterprise',
  modules: ['pos', 'purchasing', 'accounting', 'hrm', 'payroll', 'supermarket'],
  ownerEmail: 'owner@nilgirifresh.demo', ownerName: 'Ramesh Iyer', phone: '080 4123 7788', email: 'care@nilgirifresh.demo', pan: 'AAGCN4321M', gstin: '29AAGCN4321M1Z8',
  address: { line1: '1180, 12th Main, HAL 2nd Stage', line2: 'Indiranagar', city: 'Bengaluru', state: 'Karnataka', postalCode: '560008' },
  upiId: 'nilgirifresh@okhdfcbank', invoiceTerms: 'Fresh produce is sold by weight. Exchange of packaged goods within 3 days with bill. Loyalty points: 1 point per ₹100.',
  mainBranchName: 'Head office',
  branches: [
    { name: 'Indiranagar', code: 'IND', city: 'Bengaluru', line1: '1180, 12th Main, Indiranagar', postalCode: '560008', warehouses: [{ name: 'Indiranagar store', code: 'IND-ST', type: 'store' }] },
    { name: 'Central DC', code: 'DC1', city: 'Bengaluru', line1: 'Plot 44, KIADB Industrial Area, Hoskote', postalCode: '562114', warehouses: [{ name: 'Hoskote DC', code: 'DC1-WH', type: 'warehouse' }] },
  ],
  staff: [
    { name: 'Sowmya Rao', email: 'inventory@nilgirifresh.demo', role: 'inventory_manager', branches: ['DC1', 'IND'] },
    { name: 'Imran Khan', email: 'cashier@nilgirifresh.demo', role: 'cashier', branches: ['IND'] },
    { name: 'Gopal Hegde', email: 'purchase@nilgirifresh.demo', role: 'purchase_manager', branches: 'all' },
  ],
  sellBranch: 'IND', sellWarehouse: 'IND-ST', buyWarehouse: 'DC1-WH', cashier: 'cashier@nilgirifresh.demo',
  categories: ['Staples', 'Oils & ghee', 'Dairy & bakery', 'Snacks & beverages', 'Personal care', 'Home care', 'Fruits & vegetables'],
  products: [
    g('Sona masoori rice 5 kg', 'Staples', 385, 318, 5, '10063020', 120, 1.6),
    g('Whole wheat atta 5 kg', 'Staples', 265, 214, 5, '11010000', 90, 1.2, { tracking: 'batch', shelf: 150 }),
    g('Toor dal 1 kg', 'Staples', 168, 139, 5, '07136000', 140, 1.4),
    g('Moong dal 1 kg', 'Staples', 152, 124, 5, '07133100', 80, 0.7),
    g('Sugar 1 kg', 'Staples', 48, 41, 5, '17019990', 200, 1.6),
    g('Iodised salt 1 kg', 'Staples', 28, 21, 0, '25010020', 150, 1),
    g('Sambar powder 200 g', 'Staples', 78, 58, 5, '09109990', 80, 0.8, { tracking: 'batch', shelf: 300 }),
    g('Refined sunflower oil 1 L', 'Oils & ghee', 158, 134, 5, '15121910', 160, 1.5),
    g('Cold-pressed groundnut oil 1 L', 'Oils & ghee', 285, 236, 5, '15089091', 60, 0.6),
    g('Cow ghee 500 ml', 'Oils & ghee', 345, 288, 5, '04059020', 70, 0.7, { tracking: 'batch', shelf: 270 }),
    g('Toned milk 500 ml', 'Dairy & bakery', 27, 24, 0, '04012000', 480, 3, { q: [1, 4] }),
    g('Curd 400 g cup', 'Dairy & bakery', 40, 33, 5, '04039010', 160, 1.4),
    g('Brown bread 400 g', 'Dairy & bakery', 55, 44, 5, '19059010', 110, 1.2),
    g('Farm eggs (6)', 'Dairy & bakery', 48, 39, 0, '04072100', 180, 1.3),
    g('Paneer 200 g', 'Dairy & bakery', 98, 80, 5, '04061000', 70, 0.8),
    g('Marie biscuits 250 g', 'Snacks & beverages', 40, 32, 5, '19053100', 160, 1.1, { tracking: 'batch', shelf: 240 }),
    g('Salted potato chips 90 g', 'Snacks & beverages', 50, 38, 5, '20052000', 140, 1),
    g('Filter coffee powder 500 g', 'Snacks & beverages', 290, 236, 5, '09012190', 60, 0.6, { tracking: 'batch', shelf: 360 }),
    g('CTC tea 500 g', 'Snacks & beverages', 265, 212, 5, '09024020', 70, 0.7, { tracking: 'batch', shelf: 540 }),
    g('Mango drink 1.2 L', 'Snacks & beverages', 75, 58, 18, '22029920', 90, 0.6),
    g('Dark chocolate 80 g', 'Snacks & beverages', 99, 74, 5, '18063200', 80, 0.5, { offer: 89 }),
    g('Neem bath soap (pack of 4)', 'Personal care', 160, 126, 5, '34011190', 90, 0.8),
    g('Herbal toothpaste 150 g', 'Personal care', 110, 86, 5, '33061020', 90, 0.8),
    g('Coconut hair oil 500 ml', 'Personal care', 205, 164, 5, '33059011', 60, 0.6),
    g('Detergent powder 1 kg', 'Home care', 135, 105, 18, '34022010', 110, 0.9, { offer: 119 }),
    g('Dishwash bar 500 g', 'Home care', 55, 42, 18, '34011920', 120, 0.9),
    g('Floor cleaner 1 L', 'Home care', 189, 145, 18, '38089400', 60, 0.5),
    g('Garbage bags (30)', 'Home care', 120, 88, 18, '39232100', 70, 0.4),
    veg('Tomato', '000101', 36, 24, 160, 1.6),
    veg('Onion', '000102', 44, 32, 200, 1.8),
    veg('Potato', '000103', 38, 27, 180, 1.4),
    veg('Carrot (Ooty)', '000104', 64, 46, 70, 0.8),
    veg('Beans', '000105', 80, 58, 50, 0.6),
    veg('Banana (Robusta)', '000201', 52, 36, 120, 1.2),
    veg('Apple (Shimla)', '000202', 180, 138, 80, 0.7),
    veg('Pomegranate', '000203', 160, 118, 50, 0.4),
  ],
  customers: [
    { name: 'Kiran Shetty', phone: '9845011223', group: 'Loyalty' }, { name: 'Ananya Rao', phone: '9880022334', group: 'Loyalty' },
    { name: 'Mohammed Irfan', phone: '9900033445', group: 'Loyalty' }, { name: 'Lakshmi Prasad', phone: '9741044556', group: 'Loyalty' },
    { name: 'Deepak Kulkarni', phone: '9620055667', group: 'Loyalty' }, { name: 'Sneha Nair', phone: '9886066778', group: 'Loyalty' },
    { name: 'Rajesh Gowda', phone: '9535077889', group: 'Loyalty' }, { name: 'Priyanka Joshi', phone: '9008088990', group: 'Loyalty' },
    { name: 'Hotel Udupi Grand (kitchen)', gstin: '29AAEFH5566G1Z4', phone: '080 2525 1100', credit: 60_000, creditDays: 15, group: 'Business' },
  ],
  suppliers: [
    { name: 'Karnataka Staples Distributors', gstin: '29AAKFK7788D1Z9', city: 'Bengaluru', state: 'Karnataka', terms: 21, supplies: ['Staples', 'Oils & ghee'] },
    { name: 'Hosur Dairy Co-operative', gstin: '33AABAH9900H1Z1', city: 'Hosur', state: 'Tamil Nadu', terms: 7, supplies: ['Dairy & bakery'] },
    { name: 'Southern FMCG Agencies', gstin: '29AAJFS1212F1Z3', city: 'Bengaluru', state: 'Karnataka', terms: 30, supplies: ['Snacks & beverages', 'Personal care', 'Home care'] },
    { name: 'Kolar Farm Fresh', city: 'Kolar', state: 'Karnataka', phone: '9448812345', terms: 3, supplies: ['Fruits & vegetables'] },
  ],
  employees: [
    { name: 'Sowmya Rao', designation: 'Inventory manager', department: 'Supply chain', ctc: 48_000, joined: '2021-04-12', gender: 'female', branch: 'DC1' },
    { name: 'Imran Khan', designation: 'Senior cashier', department: 'Store', ctc: 21_000, joined: '2022-10-03', gender: 'male' },
    { name: 'Gopal Hegde', designation: 'Purchase manager', department: 'Purchase', ctc: 52_000, joined: '2020-08-17', gender: 'male', branch: 'MAIN' },
    { name: 'Shilpa M', designation: 'Cashier', department: 'Store', ctc: 17_500, joined: '2024-02-05', gender: 'female' },
    { name: 'Ravi Kumar B', designation: 'Floor supervisor', department: 'Store', ctc: 26_000, joined: '2022-06-20', gender: 'male' },
    { name: 'Manjunath S', designation: 'Picker', department: 'Supply chain', ctc: 15_500, joined: '2024-11-11', gender: 'male', branch: 'DC1' },
    { name: 'Asha Devi', designation: 'Fresh produce associate', department: 'Store', ctc: 15_000, joined: '2025-01-06', gender: 'female' },
    { name: 'Naveen Reddy', designation: 'Driver', department: 'Supply chain', ctc: 18_000, joined: '2023-09-25', gender: 'male', branch: 'DC1' },
    { name: 'Prema L', designation: 'Housekeeping', department: 'Store', ctc: 13_500, joined: '2025-07-14', gender: 'female' },
    { name: 'Vinay Bhat', designation: 'Store manager', department: 'Store', ctc: 45_000, joined: '2021-12-01', gender: 'male' },
    { name: 'Farzana Begum', designation: 'Accounts assistant', department: 'Accounts', ctc: 24_000, joined: '2023-03-13', gender: 'female', branch: 'MAIN' },
  ],
  capital: 2_500_000,
  sales: { perDay: [14, 20], lines: [2, 6], customerShare: 0.3, payMix: [0.3, 0.55, 0.15], open: [8, 22] },
  expenses: [
    { day: -28, code: '6100', payee: 'Indiranagar Estates', amount: 1_80_000, method: 'bank', note: 'Store rent' },
    { day: -27, code: '6100', payee: 'KIADB lessor — Hoskote', amount: 95_000, method: 'bank', note: 'DC rent' },
    { day: -19, code: '6200', payee: 'BESCOM', amount: 41_320, method: 'bank', note: 'Electricity — store and cold room' },
    { day: -12, code: '6300', payee: 'Shree Logistics', amount: 14_600, method: 'bank', note: 'DC to store trips', tax: 2_227 },
    { day: -9, code: '6700', payee: 'Arctic Cold Solutions', amount: 7_800, method: 'upi', note: 'Chiller servicing', tax: 1_190 },
    { day: -5, code: '6800', payee: 'Indiranagar Residents Newsletter', amount: 5_000, method: 'upi', note: 'Weekend offer insert' },
  ],
  extra: supermarketHistory,
};

async function supermarketHistory(h: H) {
  const wh = h.wh.get('IND-ST')!;
  const inv = h.user('inventory@nilgirifresh.demo');
  const pid = (n: string) => h.products.get(n)!.id;
  // Bought by the case or crate, sold singly; two of them are also sold by the case.
  const packs = new Map<string, string>();
  for (const [item, name, count, price] of [['Toned milk 500 ml', 'crate', 24, null], ['Marie biscuits 250 g', 'case', 24, null], ['Salted potato chips 90 g', 'case', 20, 960], ['Mango drink 1.2 L', 'case', 12, 860]] as const) {
    packs.set(item, (await h.owner.post<{ id: string }>(`/products/${pid(item)}/packs`, { name, sizeMilli: count * 1000, forPurchase: true, forSale: price !== null, ...(price ? { salePriceMinor: price * 100 } : {}) })).id);
  }
  h.at(h.day(-2, 12, 20), 'case purchase', () => h.owner.post('/purchases', { supplierId: h.suppliers.get('Southern FMCG Agencies')!.id, branchId: h.branch.get('DC1'), warehouseId: h.wh.get('DC1-WH'), supplierInvoiceNo: 'SFA/8841', lines: [{ productId: pid('Mango drink 1.2 L'), unitId: packs.get('Mango drink 1.2 L'), qtyMilli: 6000, unitPriceMinor: 69_600 }, { productId: pid('Salted potato chips 90 g'), unitId: packs.get('Salted potato chips 90 g'), qtyMilli: 4000, unitPriceMinor: 76_000 }] }));
  // Set up at the end of the history, so the bills before them stay without offers.
  h.at(h.today(0.995), 'offers', async () => {
    const home = (await h.owner.get<{ items: { id: string; name: string }[] }>('/categories')).items.find((c) => c.name === 'Home care')!.id;
    const offer = async (start: boolean, body: object) => {
      const o = await h.owner.post<{ id: string }>('/promotions', body);
      if (start) await h.owner.post(`/promotions/${o.id}/status`, { status: 'active' });
    };
    await offer(true, { name: 'Chips party pack', kind: 'multi_buy', buyQty: 3, priceMinor: 13_500, items: [{ role: 'buy', productId: pid('Salted potato chips 90 g') }] });
    await offer(true, { name: 'Biscuit bonus', kind: 'buy_get', buyQty: 2, getQty: 1, items: [{ role: 'buy', productId: pid('Marie biscuits 250 g') }] });
    await offer(true, { name: 'Clean home week', kind: 'percent', rate: 1000, items: [{ role: 'buy', categoryId: home }] });
    await offer(false, { name: 'Morning care set', kind: 'bundle', priceMinor: 24_500, items: [{ role: 'buy', productId: pid('Neem bath soap (pack of 4)') }, { role: 'buy', productId: pid('Herbal toothpaste 150 g') }] });
  });
  for (const d of [-13, -4]) {
    h.at(h.day(d, 21, 50), 'produce wastage', () => inv.post('/stock/adjustments', { warehouseId: wh, reason: 'wastage', note: 'Spoiled produce removed at closing', lines: [{ productId: pid('Tomato'), qtyMilli: -h.r.int(1500, 3500) }, { productId: pid('Banana (Robusta)'), qtyMilli: -h.r.int(1000, 2500) }, { productId: pid('Beans'), qtyMilli: -h.r.int(500, 1500) }] }));
  }
  h.at(h.day(-16, 20, 40), 'damage', () => inv.post('/stock/adjustments', { warehouseId: wh, reason: 'damage', note: 'Leaking oil pouches found during shelf check', lines: [{ productId: pid('Refined sunflower oil 1 L'), qtyMilli: -2000 }] }));
}
