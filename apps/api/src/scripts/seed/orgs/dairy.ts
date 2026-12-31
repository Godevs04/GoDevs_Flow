import type { H, OrgSpec, ProductSpec } from '../types';

const pack = (name: string, cat: string, brand: string, net: number, netUnit: 'g' | 'kg' | 'ml' | 'l', price: number, cost: number, shelf: number, open: number, w = 1, storage = 'Keep below 8 °C', gst = 5, hsn = '0405'): ProductSpec => ({
  name, cat, brand, price, cost, mrp: Math.ceil(price * 1.04), gst, hsn, unit: 'pack', tracking: 'batch', shelf, fresh: shelf <= 30, open, w, q: [1, 2], reorder: Math.round(open / 5),
  details: { food: { netMilli: net * 1000, netUnit, manufacturer: brand, storage, shelfLifeDays: shelf } },
});

export const amirtham: OrgSpec = {
  key: 'amirtham', seed: 2001, name: 'Amirtham Dairy Store', legalName: 'Amirtham Dairy Store', industry: 'dairy', plan: 'enterprise',
  inspectsReturns: true,
  modules: ['pos', 'purchasing', 'supermarket', 'accounting', 'hrm', 'payroll'],
  ownerEmail: 'owner@amirthamdairy.demo', ownerName: 'Kalaivani T', phone: '0427 233 4410', email: 'shop@amirthamdairy.demo', pan: 'AAJFA3301H', gstin: '33AAJFA3301H1Z3',
  address: { line1: '21, Cherry Road', city: 'Salem', state: 'Tamil Nadu', postalCode: '636007' },
  upiId: 'amirtham@okicici', invoiceTerms: 'Please check the date on the pack. Chilled goods are not taken back once they have left the shop.',
  mainBranchName: 'Cherry Road',
  branches: [{ name: 'Fairlands', code: 'FL', city: 'Salem', line1: '4, Sarada College Road', postalCode: '636016', warehouses: [{ name: 'Fairlands store', code: 'FL-ST', type: 'store' }] }],
  staff: [
    { name: 'Suresh K', email: 'cashier@amirthamdairy.demo', role: 'cashier', branches: ['MAIN'] },
    { name: 'Banu R', email: 'stock@amirthamdairy.demo', role: 'inventory_manager', branches: 'all' },
  ],
  sellBranch: 'MAIN', sellWarehouse: 'MAIN-ST', buyWarehouse: 'MAIN-ST', cashier: 'cashier@amirthamdairy.demo',
  categories: ['Ghee', 'Butter and cheese', 'Paneer and curd', 'Milk and drinks', 'Sweets and snacks', 'Other foods'],
  products: [
    pack('Cow ghee 100 g', 'Ghee', 'Pasumai', 100, 'g', 82, 66, 270, 80, 1, 'Cool and dry place', 5, '0405'),
    pack('Cow ghee 500 g', 'Ghee', 'Pasumai', 500, 'g', 375, 312, 270, 90, 1.6, 'Cool and dry place', 5, '0405'),
    pack('Cow ghee 1 kg', 'Ghee', 'Pasumai', 1, 'kg', 720, 605, 270, 80, 1.1, 'Cool and dry place', 5, '0405'),
    pack('Table butter 100 g', 'Butter and cheese', 'Vennai', 100, 'g', 62, 51, 180, 130, 1.8),
    pack('Table butter 500 g', 'Butter and cheese', 'Vennai', 500, 'g', 295, 248, 180, 75, 0.9),
    pack('Cheese slices 200 g', 'Butter and cheese', 'Vennai', 200, 'g', 155, 126, 120, 75, 0.9, undefined, 5, '0406'),
    pack('Paneer 200 g', 'Paneer and curd', 'Pasumai', 200, 'g', 95, 76, 15, 60, 2.2, 'Keep below 4 °C', 0, '0406'),
    pack('Set curd 400 g', 'Paneer and curd', 'Pasumai', 400, 'g', 45, 36, 10, 80, 2.4, 'Keep below 4 °C', 5, '0403'),
    pack('Long-life milk 1 l', 'Milk and drinks', 'Karavai', 1, 'l', 74, 62, 150, 120, 2, 'Cool and dry place', 0, '0401'),
    pack('Buttermilk 200 ml', 'Milk and drinks', 'Karavai', 200, 'ml', 15, 11, 20, 140, 2.2, 'Keep below 8 °C', 5, '0403'),
    pack('Badam milk 180 ml', 'Milk and drinks', 'Karavai', 180, 'ml', 35, 26, 120, 100, 1.4, 'Cool and dry place', 5, '0402'),
    pack('Milk peda 250 g', 'Sweets and snacks', 'Amirtham', 250, 'g', 160, 118, 30, 40, 1, 'Cool and dry place', 5, '2106'),
    { name: 'Carry bag', cat: 'Other foods', price: 10, cost: 4, gst: 18, hsn: '4819', open: 300, reorder: 50, w: 1, q: [1, 1] },
  ],
  customers: [
    { name: 'Vasanthi M', phone: '9865033101' }, { name: 'Ganesh B', phone: '9865033102' }, { name: 'Rahima S', phone: '9865033103' },
    { name: 'Hotel Saravana Mess', phone: '9865033190', credit: 25_000, creditDays: 15, group: 'Business' },
  ],
  suppliers: [
    { name: 'Pasumai Milk Foods', gstin: '33AAKFP6612C1Z8', city: 'Salem', state: 'Tamil Nadu', phone: '9442066001', terms: 7, supplies: ['Ghee', 'Paneer and curd'] },
    { name: 'Vennai Agencies', gstin: '33AALFV2204D1Z1', city: 'Erode', state: 'Tamil Nadu', phone: '9442066002', terms: 15, supplies: ['Butter and cheese', 'Sweets and snacks'] },
    { name: 'Karavai Distributors', gstin: '33AAHFK4421D1Z6', city: 'Namakkal', state: 'Tamil Nadu', phone: '9442066003', terms: 10, supplies: ['Milk and drinks', 'Other foods'] },
  ],
  employees: [
    { name: 'Suresh K', designation: 'Cashier', department: 'Store', ctc: 16_500, joined: '2024-06-03', gender: 'male' },
    { name: 'Banu R', designation: 'Stock keeper', department: 'Store', ctc: 19_000, joined: '2023-08-21', gender: 'female' },
  ],
  capital: 900_000,
  sales: { perDay: [12, 18], lines: [1, 4], customerShare: 0.25, payMix: [0.4, 0.55, 0.05], open: [7, 21] },
  expenses: [{ day: -26, code: '6100', payee: 'Cherry Road landlord', amount: 28_000, method: 'bank', note: 'Shop rent' }, { day: -12, code: '6200', payee: 'TANGEDCO', amount: 14_260, method: 'upi', note: 'Electricity, cold room' }],
  extra: dairyHistory,
};

async function dairyHistory(h: H) {
  const id = (n: string) => h.products.get(n)!.id;
  const wh = h.wh.get('MAIN-ST')!;
  const branchId = h.branch.get('MAIN')!;
  const stock = h.user('stock@amirthamdairy.demo');
  const on = (d: number) => h.day(d, 12).toISOString().slice(0, 10);
  const supplier = (n: string) => h.suppliers.get(n)!.id;
  await h.owner.patch('/settings/business', { tradeConfig: { sizeSystem: 'UK', returns: { days: 2, reasons: ['Date is over', 'Pack is open', 'Wrong product'], methods: ['cash', 'upi', 'store_credit'], inspect: true, otherBranch: false }, nearExpiryDays: 15, minDaysOnReceipt: 3, expiryNotices: { enabled: true, days: [15, 7, 3], onExpiry: true } } });
  type Row = { batchId: string; batchNo: string; product: { id: string } | null };
  const batches = async () => (await stock.get<{ items: Row[] }>('/stock/batches?all=true')).items;
  const batch = async (n: string) => (await batches()).find((x) => x.product?.id === id(n))?.batchId;
  // Fresh goods come every four days: paneer, curd and drinks do not keep longer.
  const fresh: [string, string, number, number, number, number][] = [['Paneer 200 g', 'Pasumai Milk Foods', 24, 7600, 0, 15], ['Set curd 400 g', 'Pasumai Milk Foods', 24, 3600, 500, 10], ['Buttermilk 200 ml', 'Karavai Distributors', 24, 1100, 500, 20], ['Milk peda 250 g', 'Vennai Agencies', 16, 11_800, 500, 30]];
  for (let d = -34; d <= -2; d += 4) {
    for (const who of new Set(fresh.map((f) => f[1]))) {
      h.at(h.day(d, 6, 40), 'fresh delivery', () => stock.post('/purchases', { supplierId: supplier(who), branchId, warehouseId: wh, supplierInvoiceNo: `${who.slice(0, 2).toUpperCase()}/${7000 + d}`,
        lines: fresh.filter((f) => f[1] === who).map(([n, , qty, cost, taxRate, shelf]) => ({ productId: id(n), qtyMilli: qty * 1000, unitPriceMinor: cost, taxRate, batchNo: `${n.slice(0, 2).toUpperCase()}${String(40 + d)}F`, packedDate: on(d - 1), expiryDate: on(d - 1 + shelf) })) }));
    }
  }
  h.at(h.day(-4, 7, 20), 'morning delivery', () => stock.post('/purchases', { supplierId: supplier('Pasumai Milk Foods'), branchId, warehouseId: wh, supplierInvoiceNo: 'PMF/6613', lines: [
    { productId: id('Paneer 200 g'), qtyMilli: 40_000, unitPriceMinor: 7600, taxRate: 0, batchNo: 'PN2412A', packedDate: on(-5), expiryDate: on(10), rejectedQtyMilli: 4000, rejectReason: 'Pack was swollen' },
    { productId: id('Set curd 400 g'), qtyMilli: 48_000, unitPriceMinor: 3600, taxRate: 500, batchNo: 'SC2412B', packedDate: on(-5), expiryDate: on(5) },
    { productId: id('Cow ghee 500 g'), qtyMilli: 24_000, unitPriceMinor: 31_200, taxRate: 500, batchNo: 'GH0911', packedDate: on(-20), bestBeforeDate: on(250), expiryDate: on(250) },
  ] }));
  h.at(h.day(-20, 7, 40), 'short dated', () => stock.post('/purchases', { supplierId: supplier('Karavai Distributors'), branchId, warehouseId: wh, supplierInvoiceNo: 'KD-1187', lines: [{ productId: id('Buttermilk 200 ml'), qtyMilli: 30_000, unitPriceMinor: 1100, taxRate: 500, batchNo: 'BM2211', packedDate: on(-21), expiryDate: on(-1) }] }));
  h.at(h.day(-2, 16, 10), 'packs kept back', async () => stock.post('/stock/holds', { warehouseId: wh, productId: id('Table butter 100 g'), qtyMilli: 3000, batchId: await batch('Table butter 100 g'), reason: 'Wrapper torn, supplier to replace' }));
  h.at(h.day(-5, 11, 15), 'last packs of a batch', () => h.owner.post('/purchases', { supplierId: supplier('Karavai Distributors'), branchId, warehouseId: wh, supplierInvoiceNo: 'KD-1204', lines: [{ productId: id('Badam milk 180 ml'), qtyMilli: 24_000, unitPriceMinor: 2000, taxRate: 500, batchNo: 'BD0812', packedDate: on(-120), expiryDate: on(-1) }] }));
  // Once a week the packs whose date is over leave the shelf.
  for (const d of [-22, -15, -8, -2]) h.at(h.day(d, 20, 10), 'expired packs', async () => {
    const old = (await stock.get<{ items: { batchId: string; warehouseId: string; daysLeft: number | null; qtyMilli: number; quarantinedMilli: number; product: { id: string } | null }[] }>('/stock/batches?days=1')).items.filter((b) => b.daysLeft !== null && b.daysLeft < 0 && b.warehouseId === wh && b.qtyMilli > b.quarantinedMilli);
    if (old.length) await stock.post('/stock/adjustments', { warehouseId: wh, reason: 'expiry', note: 'Weekly check of the cold shelf', lines: old.map((b) => ({ productId: b.product!.id, batchId: b.batchId, qtyMilli: b.quarantinedMilli - b.qtyMilli })) });
  });
  h.at(h.day(-6, 8, 30), 'broken packs', async () => stock.post('/stock/adjustments', { warehouseId: wh, reason: 'damage', note: 'Tray fell while unloading', lines: [{ productId: id('Long-life milk 1 l'), qtyMilli: -3000, batchId: await batch('Long-life milk 1 l') }] }));
  h.at(h.today(0.5), 'batch stopped', async () => {
    const b = (await batches()).find((x) => x.batchNo === 'SC2412B');
    if (b) await stock.post(`/stock/batches/${b.batchId}/status`, { status: 'quarantined', reason: 'Supplier asked us to wait for a test' });
  });
}
