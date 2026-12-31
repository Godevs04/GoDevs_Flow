import type { H, OrgSpec, ProductSpec } from '../types';

const UK = { men: ['6', '7', '8', '9', '10'], women: ['4', '5', '6', '7', '8'], kids: ['10', '11', '12', '13'] };
/** GST on shoes follows the price of a pair. The rate is only a start value of the demo; every business sets its own. */
const shoe = (name: string, brand: string, cat: string, group: keyof typeof UK, colours: string[], price: number, cost: number, w: number, article: string, extra: Partial<ProductSpec> & { type?: string; upper?: string; sole?: string } = {}): ProductSpec => {
  const { type, upper, sole, ...rest } = extra;
  return { name, brand, cat, price, cost, mrp: Math.ceil(price * 1.15 / 10) * 10 - 1, wholesale: Math.round(price * 0.74 / 5) * 5, gst: 5, hsn: '6404', unit: 'pair', open: 7, reorder: 2, w, q: [1, 1], variants: { Colour: colours, Size: UK[group] },
    details: { gstByPrice: true, footwear: { articleNo: article, group, sizeSystem: 'UK', type, upper, sole } }, ...rest };
};

export const nadai: OrgSpec = {
  key: 'nadai', seed: 1901, name: 'Nadai Footwear', legalName: 'Nadai Footwear', industry: 'footwear', plan: 'professional',
  inspectsReturns: true,
  modules: ['pos', 'purchasing', 'wholesale', 'accounting', 'hrm', 'payroll'],
  ownerEmail: 'owner@nadaifootwear.demo', ownerName: 'Selvakumar P', phone: '0422 412 6070', email: 'shop@nadaifootwear.demo', pan: 'AAFFN2190K', gstin: '33AAFFN2190K1Z5',
  address: { line1: '58, Oppanakara Street', line2: 'Town Hall', city: 'Coimbatore', state: 'Tamil Nadu', postalCode: '641001' },
  upiId: 'nadaifootwear@okaxis', invoiceTerms: 'Unworn pairs are exchanged within 15 days with the bill and the box.',
  mainBranchName: 'Main store',
  branches: [{ name: 'Gandhipuram', code: 'GP', city: 'Coimbatore', line1: '12, Cross Cut Road', postalCode: '641012', warehouses: [{ name: 'Gandhipuram store', code: 'GP-ST', type: 'store' }] }],
  staff: [
    { name: 'Divya S', email: 'cashier@nadaifootwear.demo', role: 'cashier', branches: ['MAIN'] },
    { name: 'Arul M', email: 'manager@nadaifootwear.demo', role: 'store_manager', branches: ['GP'] },
    { name: 'Prakash R', email: 'sales@nadaifootwear.demo', role: 'sales_executive', branches: 'all' },
  ],
  sellBranch: 'MAIN', sellWarehouse: 'MAIN-ST', buyWarehouse: 'MAIN-ST', cashier: 'cashier@nadaifootwear.demo',
  categories: ['Men', 'Women', 'Kids', 'Sports', 'Sandals and slippers', 'Accessories'],
  products: [
    shoe('Runner', 'Vegam', 'Sports', 'men', ['Black', 'Blue', 'Grey'], 1899, 1120, 2.4, 'VG-201', { type: 'Running', upper: 'Mesh', sole: 'EVA' }),
    shoe('City Oxford', 'Arasan', 'Men', 'men', ['Black', 'Brown'], 2499, 1540, 1.4, 'AR-118', { type: 'Formal', upper: 'Leather', sole: 'Rubber', hsn: '6403' }),
    shoe('Weekend Loafer', 'Arasan', 'Men', 'men', ['Tan', 'Navy'], 1799, 1080, 1.1, 'AR-240', { type: 'Casual', upper: 'Leather', sole: 'TPR', hsn: '6403' }),
    shoe('Malar Flat', 'Poovai', 'Women', 'women', ['Black', 'Beige', 'Red'], 899, 510, 2, 'PV-075', { type: 'Flat', upper: 'Synthetic', sole: 'PU' }),
    shoe('Thendral Heel', 'Poovai', 'Women', 'women', ['Black', 'Gold'], 1299, 760, 0.9, 'PV-310', { type: 'Block heel', upper: 'Synthetic', sole: 'TPR' }),
    shoe('School Star', 'Mazhalai', 'Kids', 'kids', ['Black', 'White'], 799, 455, 1.6, 'MZ-040', { type: 'School', upper: 'Synthetic', sole: 'PVC' }),
    shoe('Aruvi Sandal', 'Vegam', 'Sandals and slippers', 'men', ['Black', 'Brown'], 699, 385, 1.7, 'VG-502', { type: 'Sandal', upper: 'Synthetic', sole: 'EVA' }),
    { name: 'Cotton socks (3 pairs)', cat: 'Accessories', brand: 'Vegam', price: 249, cost: 130, mrp: 299, gst: 5, hsn: '6115', open: 90, reorder: 15, w: 2, q: [1, 2] },
    { name: 'Shoe polish, black 40 g', cat: 'Accessories', price: 85, cost: 56, mrp: 90, gst: 18, hsn: '3405', open: 60, reorder: 12, w: 1, q: [1, 1] },
  ],
  customers: [
    { name: 'Meena Kumar', phone: '9843011201' }, { name: 'Harish V', phone: '9843011202' }, { name: 'Fathima B', phone: '9843011203' }, { name: 'Joseph A', phone: '9843011204' },
    { name: 'Pollachi Shoe Mart', phone: '9842055101', gstin: '33AAGFP5512L1Z2', city: 'Pollachi', tier: 'wholesale', credit: 1_50_000, creditDays: 30, group: 'Dealers' },
    { name: 'Erode Foot Palace', phone: '9842055102', gstin: '33AAHFE7713M1Z9', city: 'Erode', tier: 'wholesale', credit: 2_00_000, creditDays: 30, group: 'Dealers' },
    { name: 'Ooty Walkers', phone: '9842055103', city: 'Udhagamandalam', tier: 'wholesale', credit: 75_000, creditDays: 15, group: 'Dealers' },
  ],
  suppliers: [
    { name: 'Ambur Shoe Traders', gstin: '33AACFA4410Q1Z7', city: 'Ambur', state: 'Tamil Nadu', phone: '9443077001', terms: 30, supplies: ['Men', 'Sports', 'Sandals and slippers'] },
    { name: 'Southern Footwear Agency', gstin: '33AADFS8821R1Z4', city: 'Chennai', state: 'Tamil Nadu', phone: '9443077002', terms: 21, supplies: ['Women', 'Kids', 'Accessories'] },
  ],
  employees: [
    { name: 'Divya S', designation: 'Cashier', department: 'Store', ctc: 18_000, joined: '2024-03-11', gender: 'female' },
    { name: 'Arul M', designation: 'Store manager', department: 'Store', ctc: 32_000, joined: '2022-07-04', gender: 'male', branch: 'GP' },
    { name: 'Prakash R', designation: 'Dealer sales', department: 'Sales', ctc: 28_000, joined: '2023-01-16', gender: 'male' },
  ],
  capital: 1_800_000,
  sales: { perDay: [6, 11], lines: [1, 2], customerShare: 0.35, payMix: [0.3, 0.55, 0.15], open: [10, 21] },
  expenses: [
    { day: -27, code: '6100', payee: 'Oppanakara Street landlord', amount: 65_000, method: 'bank', note: 'Shop rent' },
    { day: -11, code: '6200', payee: 'TANGEDCO', amount: 8_940, method: 'upi', note: 'Electricity' },
  ],
  extra: footwearHistory,
};

const iso = (d: Date) => d.toLocaleDateString('en-CA');
async function footwearHistory(h: H) {
  const id = (name: string, colour: string, size: string) => h.products.get(`${name} — ${colour} / ${size}`)!.id;
  const [main, gp] = [h.wh.get('MAIN-ST')!, h.wh.get('GP-ST')!];
  const [mainBranch, gpBranch] = [h.branch.get('MAIN')!, h.branch.get('GP')!];
  const manager = h.user('manager@nadaifootwear.demo');
  await h.owner.patch('/settings/business', { tradeConfig: { sizeSystem: 'UK', returns: { days: 15, reasons: ['Different size', 'Different colour', 'Defect', 'Changed mind'], methods: ['cash', 'upi', 'bank', 'store_credit'], inspect: true, otherBranch: true }, nearExpiryDays: 30, minDaysOnReceipt: null } });
  await h.owner.post('/size-runs', { name: 'Men, carton of 12', sizes: [{ size: '6', qty: 1 }, { size: '7', qty: 3 }, { size: '8', qty: 4 }, { size: '9', qty: 3 }, { size: '10', qty: 1 }] });
  await h.owner.post('/size-runs', { name: 'Women, carton of 10', sizes: [{ size: '4', qty: 1 }, { size: '5', qty: 3 }, { size: '6', qty: 3 }, { size: '7', qty: 2 }, { size: '8', qty: 1 }] });
  const list = await h.owner.post<{ id: string }>('/price-lists', { name: 'Dealers', note: 'Agreed for this season', minOrderQtyMilli: 12_000, items: [
    { productId: h.products.get('Runner')!.id, minQtyMilli: 0, priceMinor: 139_000 }, { productId: h.products.get('Runner')!.id, minQtyMilli: 24_000, priceMinor: 134_000 },
    { productId: h.products.get('City Oxford')!.id, minQtyMilli: 0, priceMinor: 182_000 }, { productId: h.products.get('Aruvi Sandal')!.id, minQtyMilli: 0, priceMinor: 49_500 },
  ] });
  for (const c of ['Pollachi Shoe Mart', 'Erode Foot Palace']) await h.owner.patch(`/customers/${h.customers.get(c)!.id}`, { priceListId: list.id });

  // Terms by class: a discount where no price is agreed, more of it for sports shoes in quantity.
  const cat = new Map((await h.owner.get<{ items: { id: string; name: string }[] }>('/categories')).items.map((c) => [c.name, c.id]));
  const gold = await h.owner.post<{ id: string }>('/dealer-classes', { name: 'Gold dealers', note: 'More than 5 lakh a year', discountRate: 500, creditDays: 45 });
  const fresh = await h.owner.post<{ id: string }>('/dealer-classes', { name: 'New dealers', note: 'First six months', discountRate: 200, creditLimitMinor: 5_000_000, creditDays: 15 });
  await h.owner.put(`/customers/${h.customers.get('Erode Foot Palace')!.id}/dealer-terms`, { dealerClassId: gold.id, discountRate: null, branchIds: [] });
  await h.owner.put(`/customers/${h.customers.get('Ooty Walkers')!.id}/dealer-terms`, { dealerClassId: fresh.id, discountRate: null, branchIds: [mainBranch] });
  await h.owner.post('/price-lists', { name: 'Gold season offer', note: 'Until the end of the season', priority: 10, startsAt: iso(h.day(-20, 9)), endsAt: iso(h.day(60, 9)), items: [{ productId: h.products.get('Runner')!.id, minQtyMilli: 0, priceMinor: 132_000 }],
    rules: [{ categoryId: cat.get('Sports')!, minQtyMilli: 24_000, discountRate: 1200 }, { categoryId: cat.get('Women')!, minQtyMilli: 0, discountRate: 800 }], classIds: [gold.id] });

  // The branch opens with a mix from the main store.
  h.at(h.day(-24, 9, 30), 'first stock of the branch', async () => {
    const lines = ['7', '8', '9'].flatMap((s) => [{ productId: id('Runner', 'Black', s), qtyMilli: 2000 }, { productId: id('City Oxford', 'Black', s), qtyMilli: 2000 }]).concat(['5', '6', '7'].map((s) => ({ productId: id('Malar Flat', 'Black', s), qtyMilli: 2000 })));
    const t = await h.owner.post<{ id: string }>('/stock/transfers', { fromWarehouseId: main, toWarehouseId: gp, note: 'Opening mix for Gandhipuram', lines });
    await h.owner.post(`/stock/transfers/${t.id}/receive`, {});
  });
  // An order that came short, with two pairs refused at the door.
  h.at(h.day(-8, 12, 10), 'order by size', async () => {
    const want = { 6: 5, 7: 10, 8: 20, 9: 15, 10: 10 } as Record<string, number>;
    const po = await h.owner.post<{ id: string }>('/purchase-orders', { supplierId: h.suppliers.get('Ambur Shoe Traders')!.id, branchId: mainBranch, warehouseId: main, lines: Object.entries(want).map(([s, n]) => ({ productId: id('Runner', 'Black', s), qtyMilli: n * 1000, unitPriceMinor: 112_000, taxRate: 500 })) });
    await h.owner.post(`/purchase-orders/${po.id}/approve`, {});
    const came = { 6: 5, 7: 10, 8: 18, 9: 15, 10: 8 } as Record<string, number>;
    await h.owner.post('/purchases', { supplierId: h.suppliers.get('Ambur Shoe Traders')!.id, branchId: mainBranch, warehouseId: main, purchaseOrderId: po.id, supplierInvoiceNo: 'AST/2291',
      lines: Object.entries(came).map(([s, n]) => ({ productId: id('Runner', 'Black', s), qtyMilli: n * 1000, unitPriceMinor: 112_000, taxRate: 500, ...(s === '8' ? { rejectedQtyMilli: 2000, rejectReason: 'Sole not glued' } : {}) })) });
  });
  h.at(h.day(-5, 11, 20), 'dealer order', async () => {
    const o = await h.owner.post<{ id: string }>('/sales-orders', { branchId: mainBranch, customerId: h.customers.get('Pollachi Shoe Mart')!.id, customerRef: 'PSM/118', promisedAt: h.day(3, 10).toISOString().slice(0, 10), lines: ['7', '8', '9'].map((s) => ({ productId: id('Runner', 'Black', s), qtyMilli: 6000 })) });
    await h.owner.post(`/sales-orders/${o.id}/confirm`, {});
    await h.owner.post(`/sales-orders/${o.id}/deliver`, { lines: [0, 1].map((index) => ({ index, qtyMilli: 6000 })), payments: [] });
  });
  h.at(h.today(0.4), 'second dealer order', () => h.owner.post('/sales-orders', { branchId: mainBranch, customerId: h.customers.get('Erode Foot Palace')!.id, customerRef: 'EFP-77', lines: ['7', '8', '9'].map((s) => ({ productId: id('Aruvi Sandal', 'Brown', s), qtyMilli: 4000 })) }));
  // More pairs than there are: what is missing waits as a back order.
  h.at(h.day(-2, 15, 10), 'order of a new dealer', async () => {
    const o = await h.owner.post<{ id: string }>('/sales-orders', { branchId: mainBranch, customerId: h.customers.get('Ooty Walkers')!.id, customerRef: 'OW-9', promisedAt: iso(h.day(6, 10)), lines: [{ productId: id('Malar Flat', 'Beige', '6'), qtyMilli: 30_000 }, { productId: id('Aruvi Sandal', 'Brown', '8'), qtyMilli: 4000 }] });
    await h.owner.post(`/sales-orders/${o.id}/confirm`, {});
  });
  // Another size for a pair bought two days before.
  h.at(h.day(-3, 17, 5), 'size exchange', async () => {
    const line = (size: string) => [{ productId: id('City Oxford', 'Black', size), qtyMilli: 1000 }];
    const sale = await h.owner.post<{ id: string }>('/sales', { branchId: mainBranch, customerId: h.customers.get('Harish V')!.id, lines: line('8'), payments: h.pay(line('8'), 'upi') });
    await h.owner.post(`/sales/${sale.id}/exchange`, { returned: [{ index: 0, qtyMilli: 1000, condition: 'saleable' }], lines: line('9'), reason: 'Different size', payments: [], refundMethod: 'store_credit' });
  });
  h.at(h.day(-10, 19, 10), 'damaged pair', () => h.owner.post('/stock/adjustments', { warehouseId: main, reason: 'damage', note: 'Box got wet in the store room', lines: [{ productId: id('Malar Flat', 'Beige', '5'), qtyMilli: -1000 }] }));
  h.at(h.day(-1, 12, 40), 'pair kept back', () => h.owner.post('/stock/holds', { warehouseId: main, productId: id('Malar Flat', 'Red', '6'), qtyMilli: 1000, reason: 'Strap came off, supplier to look at it' }));
  h.at(h.today(0.6), 'branch asks for stock', () => manager.post('/stock/transfers/request', { fromWarehouseId: main, toWarehouseId: gp, note: 'Customers ask for size 8', lines: [{ productId: id('Runner', 'Blue', '8'), qtyMilli: 3000 }, { productId: id('Runner', 'Grey', '8'), qtyMilli: 2000 }] }));
  h.at(h.today(0.7), 'branch sale', () => manager.post('/sales', { branchId: gpBranch, lines: [{ productId: id('Runner', 'Black', '8'), qtyMilli: 1000 }], payments: h.pay([{ productId: id('Runner', 'Black', '8'), qtyMilli: 1000 }], 'upi') }));
}
