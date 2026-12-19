import { SeedHttpError } from '../http';
import { units, type Doc, type H, type OrgSpec, type ProductSpec } from '../types';

const ing = (name: string, unit: string, cost: number, open: number, cat = 'Kitchen stores'): ProductSpec => ({ name, unit, cost, price: 0, gst: 0, kind: 'ingredient', cat, open, w: 0, reorder: Math.round(open / 5) });
const dish = (name: string, price: number, station: string, foodType: 'veg' | 'non_veg' | 'egg', recipe: [string, number, number?][], cat: string, w = 1, modifiers?: { name: string; price: number }[]): ProductSpec => ({
  name, price, gst: 5, cost: 0, kind: 'menu_item', cat, hsn: '996331', unit: 'plate', menu: { station, foodType, modifiers }, recipe, w,
});

export const annapoorna: OrgSpec = {
  key: 'annapoorna', seed: 101, name: 'Annapoorna Kitchens', legalName: 'Annapoorna Kitchens Private Limited', industry: 'restaurant', plan: 'enterprise',
  modules: ['pos', 'purchasing', 'accounting', 'hrm', 'payroll', 'restaurant'],
  ownerEmail: 'owner@annapoorna.demo', ownerName: 'Meenakshi Sundaram', phone: '0422 2541 880', email: 'accounts@annapoorna.demo', pan: 'AAKCA1234F', gstin: '33AAKCA1234F1Z5',
  address: { line1: '14, Bharathi Park Road', line2: 'Saibaba Colony', city: 'Coimbatore', state: 'Tamil Nadu', postalCode: '641011' },
  upiId: 'annapoornakitchens@okaxis', invoiceTerms: 'Prices include GST at 5%. Service charge is not levied. Thank you — visit again!',
  mainBranchName: 'Saibaba Colony (central store)',
  branches: [{ name: 'RS Puram', code: 'RSP', city: 'Coimbatore', line1: '62, DB Road, RS Puram', postalCode: '641002', warehouses: [{ name: 'RS Puram kitchen', code: 'RSP-KIT', type: 'kitchen' }] }],
  staff: [
    { name: 'Karthik Rajan', email: 'manager@annapoorna.demo', role: 'branch_manager', branches: ['MAIN', 'RSP'] },
    { name: 'Divya Prakash', email: 'cashier@annapoorna.demo', role: 'cashier', branches: ['RSP'] },
    { name: 'Senthil Kumar', email: 'accounts@annapoorna.demo', role: 'accountant', branches: 'all' },
    { name: 'Murugan Chef', email: 'kitchen@annapoorna.demo', role: 'kitchen_manager', branches: ['RSP'] },
  ],
  sellBranch: 'RSP', sellWarehouse: 'RSP-KIT', buyWarehouse: 'RSP-KIT', cashier: 'cashier@annapoorna.demo',
  categories: ['Breakfast & tiffin', 'Meals & rice', 'North Indian', 'Tandoor', 'Beverages', 'Desserts', 'Kitchen stores', 'Packaged'],
  products: [
    ing('Ponni raw rice', 'kg', 58, 140), ing('Basmati rice', 'kg', 118, 70), ing('Urad dal', 'kg', 138, 45), ing('Toor dal', 'kg', 148, 30),
    ing('Sunflower oil', 'ltr', 158, 60), ing('Ghee', 'kg', 620, 18), ing('Onion', 'kg', 34, 110), ing('Tomato', 'kg', 28, 80), ing('Potato', 'kg', 32, 60),
    ing('Chicken (curry cut)', 'kg', 235, 70), ing('Mutton', 'kg', 760, 20), ing('Paneer', 'kg', 380, 30), ing('Milk', 'ltr', 52, 220), ing('Curd', 'kg', 70, 60),
    ing('Filter coffee powder', 'kg', 680, 8), ing('Tea powder', 'kg', 420, 5), ing('Sugar', 'kg', 44, 60), ing('Maida', 'kg', 42, 70), ing('Atta', 'kg', 46, 40),
    ing('Biryani masala', 'kg', 420, 8), ing('Coconut', 'pcs', 28, 120), ing('Lemon', 'kg', 110, 12), ing('Rose syrup', 'ltr', 240, 8), ing('Almonds', 'kg', 880, 5),
    dish('Plain dosa', 70, 'Dosa counter', 'veg', [['Urad dal', 0.03], ['Ponni raw rice', 0.08], ['Sunflower oil', 0.015]], 'Breakfast & tiffin', 1.2),
    dish('Masala dosa', 95, 'Dosa counter', 'veg', [['Urad dal', 0.03], ['Ponni raw rice', 0.08], ['Potato', 0.08, 15], ['Onion', 0.03, 10], ['Sunflower oil', 0.015]], 'Breakfast & tiffin', 2, [{ name: 'Extra chutney', price: 10 }, { name: 'Cheese', price: 40 }]),
    dish('Ghee roast', 120, 'Dosa counter', 'veg', [['Urad dal', 0.03], ['Ponni raw rice', 0.08], ['Ghee', 0.02]], 'Breakfast & tiffin', 1.1),
    dish('Onion uthappam', 100, 'Dosa counter', 'veg', [['Urad dal', 0.03], ['Ponni raw rice', 0.09], ['Onion', 0.06, 10], ['Sunflower oil', 0.015]], 'Breakfast & tiffin', 0.7),
    dish('Idli (2 pcs)', 50, 'Dosa counter', 'veg', [['Urad dal', 0.025], ['Ponni raw rice', 0.07]], 'Breakfast & tiffin', 1.6),
    dish('Medu vada (2 pcs)', 60, 'Dosa counter', 'veg', [['Urad dal', 0.06], ['Sunflower oil', 0.03], ['Onion', 0.01, 10]], 'Breakfast & tiffin', 1.2),
    dish('Ven pongal', 80, 'Dosa counter', 'veg', [['Ponni raw rice', 0.08], ['Toor dal', 0.03], ['Ghee', 0.015]], 'Breakfast & tiffin', 0.8),
    dish('South Indian veg meals', 160, 'Main kitchen', 'veg', [['Ponni raw rice', 0.25], ['Toor dal', 0.04], ['Tomato', 0.05, 5], ['Potato', 0.05, 15], ['Curd', 0.08], ['Sunflower oil', 0.02]], 'Meals & rice', 1.8, [{ name: 'Extra rice', price: 30 }]),
    dish('Chicken biryani', 240, 'Main kitchen', 'non_veg', [['Basmati rice', 0.18], ['Chicken (curry cut)', 0.2, 8], ['Onion', 0.08, 10], ['Tomato', 0.04, 5], ['Sunflower oil', 0.03], ['Biryani masala', 0.01], ['Curd', 0.03]], 'Meals & rice', 2.2, [{ name: 'Extra raita', price: 20 }, { name: 'Boiled egg', price: 20 }]),
    dish('Mutton biryani', 320, 'Main kitchen', 'non_veg', [['Basmati rice', 0.18], ['Mutton', 0.18, 10], ['Onion', 0.08, 10], ['Ghee', 0.02], ['Biryani masala', 0.012]], 'Meals & rice', 0.9),
    dish('Veg biryani', 190, 'Main kitchen', 'veg', [['Basmati rice', 0.18], ['Potato', 0.06, 15], ['Onion', 0.07, 10], ['Sunflower oil', 0.025], ['Biryani masala', 0.008]], 'Meals & rice', 0.8),
    dish('Curd rice', 90, 'Main kitchen', 'veg', [['Ponni raw rice', 0.15], ['Curd', 0.15], ['Milk', 0.05]], 'Meals & rice', 0.9),
    dish('Lemon rice', 90, 'Main kitchen', 'veg', [['Ponni raw rice', 0.17], ['Lemon', 0.02, 25], ['Sunflower oil', 0.015]], 'Meals & rice', 0.6),
    dish('Paneer butter masala', 220, 'Main kitchen', 'veg', [['Paneer', 0.15, 3], ['Tomato', 0.1, 5], ['Onion', 0.05, 10], ['Ghee', 0.02], ['Milk', 0.05]], 'North Indian', 1.1),
    dish('Chettinad chicken', 260, 'Main kitchen', 'non_veg', [['Chicken (curry cut)', 0.25, 8], ['Onion', 0.1, 10], ['Tomato', 0.06, 5], ['Sunflower oil', 0.03], ['Coconut', 0.25, 40]], 'North Indian', 1),
    dish('Kerala parotta (2 pcs)', 60, 'Main kitchen', 'veg', [['Maida', 0.14], ['Sunflower oil', 0.02]], 'North Indian', 1.5),
    dish('Butter naan', 55, 'Tandoor', 'veg', [['Maida', 0.1], ['Ghee', 0.01]], 'Tandoor', 1.2),
    dish('Tandoori roti', 35, 'Tandoor', 'veg', [['Atta', 0.08]], 'Tandoor', 0.8),
    dish('Chicken tikka', 280, 'Tandoor', 'non_veg', [['Chicken (curry cut)', 0.3, 8], ['Curd', 0.05], ['Biryani masala', 0.008]], 'Tandoor', 0.8),
    dish('Paneer tikka', 240, 'Tandoor', 'veg', [['Paneer', 0.2, 3], ['Curd', 0.04], ['Onion', 0.05, 10]], 'Tandoor', 0.6),
    dish('Filter coffee', 35, 'Beverages', 'veg', [['Milk', 0.12], ['Filter coffee powder', 0.008], ['Sugar', 0.012]], 'Beverages', 2.2),
    dish('Masala tea', 30, 'Beverages', 'veg', [['Milk', 0.1], ['Tea powder', 0.006], ['Sugar', 0.012]], 'Beverages', 1.4),
    dish('Fresh lime soda', 60, 'Beverages', 'veg', [['Lemon', 0.03, 25], ['Sugar', 0.02]], 'Beverages', 0.8),
    dish('Rose milk', 70, 'Beverages', 'veg', [['Milk', 0.2], ['Rose syrup', 0.03], ['Sugar', 0.015]], 'Beverages', 0.6),
    dish('Badam milk', 80, 'Beverages', 'veg', [['Milk', 0.2], ['Almonds', 0.015], ['Sugar', 0.02]], 'Beverages', 0.5),
    dish('Gulab jamun (2 pcs)', 60, 'Main kitchen', 'veg', [['Milk', 0.05], ['Sugar', 0.04], ['Maida', 0.02], ['Sunflower oil', 0.02]], 'Desserts', 0.7),
    dish('Rava kesari', 50, 'Dosa counter', 'veg', [['Sugar', 0.04], ['Ghee', 0.02], ['Atta', 0.03]], 'Desserts', 0.5),
    { name: 'Packaged drinking water 1 L', cat: 'Packaged', price: 20, gst: 18, cost: 9, hsn: '22011010', unit: 'btl', open: 300, w: 1, q: [1, 2], reorder: 60 },
  ],
  customers: [
    { name: 'Vignesh Balaji', phone: '9443012781' }, { name: 'Sangeetha Raman', phone: '9842211096' }, { name: 'Arjun Natarajan', phone: '9790045123' },
    { name: 'Kavitha Subramaniam', phone: '9894456210' }, { name: 'Prakash Industries (staff canteen)', phone: '0422 2577 100', gstin: '33AACCP4455K1Z9', credit: 50_000, creditDays: 30, group: 'Corporate' },
  ],
  suppliers: [
    { name: 'Kovai Fresh Vegetables', city: 'Coimbatore', state: 'Tamil Nadu', phone: '9443377120', terms: 7, supplies: ['Onion', 'Tomato', 'Potato', 'Lemon', 'Coconut'] },
    { name: 'Sri Murugan Provision Stores', gstin: '33AAQFS7788L1Z3', city: 'Coimbatore', state: 'Tamil Nadu', phone: '0422 2393 456', terms: 15, supplies: ['Ponni raw rice', 'Basmati rice', 'Urad dal', 'Toor dal', 'Sunflower oil', 'Sugar', 'Maida', 'Atta', 'Biryani masala', 'Filter coffee powder', 'Tea powder', 'Rose syrup', 'Almonds', 'Ghee', 'Packaged drinking water 1 L'] },
    { name: 'Nilgiris Dairy & Meats', gstin: '33AAGCN9911P1Z6', city: 'Coimbatore', state: 'Tamil Nadu', phone: '9361200345', terms: 7, supplies: ['Milk', 'Curd', 'Paneer', 'Chicken (curry cut)', 'Mutton'] },
  ],
  employees: [
    { name: 'Murugan Selvam', designation: 'Head chef', department: 'Kitchen', ctc: 42_000, joined: '2022-03-14', gender: 'male' },
    { name: 'Raju Perumal', designation: 'Dosa master', department: 'Kitchen', ctc: 22_000, joined: '2023-06-01', gender: 'male' },
    { name: 'Lakshmi Devi', designation: 'Cook', department: 'Kitchen', ctc: 18_500, joined: '2024-01-08', gender: 'female' },
    { name: 'Abdul Kareem', designation: 'Tandoor cook', department: 'Kitchen', ctc: 21_000, joined: '2023-11-20', gender: 'male' },
    { name: 'Saravanan K', designation: 'Captain', department: 'Service', ctc: 19_000, joined: '2022-08-16', gender: 'male' },
    { name: 'Priya Mohan', designation: 'Steward', department: 'Service', ctc: 15_500, joined: '2024-07-01', gender: 'female' },
    { name: 'Manikandan R', designation: 'Steward', department: 'Service', ctc: 15_000, joined: '2025-02-10', gender: 'male' },
    { name: 'Divya Prakash', designation: 'Cashier', department: 'Front office', ctc: 20_000, joined: '2023-04-03', gender: 'female' },
    { name: 'Karthik Rajan', designation: 'Restaurant manager', department: 'Management', ctc: 55_000, joined: '2021-09-01', gender: 'male' },
    { name: 'Selvi Arumugam', designation: 'Housekeeping', department: 'Service', ctc: 13_500, joined: '2025-05-19', gender: 'female' },
  ],
  capital: 1_500_000,
  expenses: [
    { day: -28, code: '6100', payee: 'K. Ramasamy (landlord)', amount: 85_000, method: 'bank', note: 'Rent for RS Puram premises' },
    { day: -19, code: '6200', payee: 'TANGEDCO', amount: 23_480, method: 'bank', note: 'Electricity — commercial LT' },
    { day: -17, code: '6500', payee: 'Indane gas agency', amount: 15_960, method: 'upi', note: '8 commercial LPG cylinders', tax: 2_434 },
    { day: -11, code: '6700', payee: 'Cool Point Refrigeration', amount: 4_500, method: 'cash', note: 'Walk-in cooler gas top-up' },
    { day: -6, code: '6800', payee: 'Kovai Print House', amount: 3_200, method: 'upi', note: 'Takeaway menu cards' },
    { day: -2, code: '6500', payee: 'Indane gas agency', amount: 11_970, method: 'upi', note: '6 commercial LPG cylinders', tax: 1_826 },
  ],
  extra: restaurantHistory,
};

const BREAKFAST = ['Plain dosa', 'Masala dosa', 'Ghee roast', 'Onion uthappam', 'Idli (2 pcs)', 'Medu vada (2 pcs)', 'Ven pongal', 'Filter coffee', 'Masala tea', 'Rava kesari'];
const MEALS = ['South Indian veg meals', 'Chicken biryani', 'Mutton biryani', 'Veg biryani', 'Curd rice', 'Lemon rice', 'Paneer butter masala', 'Chettinad chicken', 'Kerala parotta (2 pcs)', 'Butter naan', 'Tandoori roti', 'Chicken tikka', 'Paneer tikka', 'Fresh lime soda', 'Rose milk', 'Badam milk', 'Gulab jamun (2 pcs)', 'Packaged drinking water 1 L', 'Masala dosa', 'Filter coffee'];

async function restaurantHistory(h: H) {
  const { owner, r } = h;
  const branchId = h.branch.get('RSP')!;
  const cashier = h.user('cashier@annapoorna.demo');
  const captain = h.user('manager@annapoorna.demo');
  const kitchen = h.user('kitchen@annapoorna.demo');
  const ground = await owner.post<Doc>('/restaurant/floors', { branchId, name: 'Ground floor', sort: 1 });
  const ac = await owner.post<Doc>('/restaurant/floors', { branchId, name: 'AC hall', sort: 2 });
  const tables: Doc[] = [];
  for (let i = 0; i < 8; i++) tables.push(await owner.post<Doc>('/restaurant/tables', { branchId, floorId: ground._id, name: `T${i + 1}`, seats: i < 2 ? 2 : i === 7 ? 6 : 4, shape: i === 7 ? 'long' : i % 3 === 0 ? 'round' : 'square', x: (i % 4) * 6 + 1, y: Math.floor(i / 4) * 6 + 1 }));
  for (let i = 0; i < 6; i++) tables.push(await owner.post<Doc>('/restaurant/tables', { branchId, floorId: ac._id, name: `A${i + 1}`, seats: i === 5 ? 8 : 4, shape: i === 5 ? 'long' : 'square', x: (i % 3) * 7 + 1, y: Math.floor(i / 3) * 6 + 1 }));
  const pid = (n: string) => h.products.get(n)!._id;

  const items = (menu: string[], n: number) => r.sample(menu, n).map((name) => {
    const p = h.products.get(name)!;
    const mods = h.spec4.get(p._id)!.menu?.modifiers;
    return { productId: pid(name), qtyMilli: units(r.chance(0.3) ? 2 : 1), modifiers: mods && r.chance(0.25) ? [mods[0]!.name] : [], note: r.chance(0.1) ? r.pick(['Less spicy', 'No onion', 'Extra crispy', 'Parcel the gravy separately']) : undefined };
  });
  const bill = async (orderId: string, split: boolean) => {
    const o = await cashier.get<{ amountMinor: number; items: { _id: string; status: string; qtyMilli: number; unitPriceMinor: number; modifiers?: { priceMinor: number }[] }[] }>(`/restaurant/orders/${orderId}`);
    const lineTotal = (i: (typeof o.items)[number]) => Math.round(((i.unitPriceMinor + (i.modifiers ?? []).reduce((a, m) => a + m.priceMinor, 0)) * i.qtyMilli) / 1000);
    const method = r.next() < 0.45 ? 'upi' : r.next() < 0.75 ? 'cash' : 'card';
    const attempt = async (payments: { method: string; amountMinor: number }[], itemIds?: string[]) => {
      try {
        return await cashier.post<Doc & { number: string; totalMinor: number }>(`/restaurant/orders/${orderId}/bill`, { itemIds, payments });
      } catch (e) {
        if (!(e instanceof SeedHttpError) || e.code !== 'VALIDATION_FAILED') throw e;
        return cashier.post<Doc & { number: string; totalMinor: number }>(`/restaurant/orders/${orderId}/bill`, { itemIds, payments: [{ method: 'cash', amountMinor: Math.ceil((payments[0]!.amountMinor + 1) / 10_000) * 10_000 + 10_000 }] });
      }
    };
    const live = o.items.filter((i) => i.status !== 'cancelled');
    if (split && live.length >= 2) {
      const first = live.slice(0, Math.ceil(live.length / 2));
      const a = await attempt([{ method: 'upi', amountMinor: first.reduce((s, i) => s + lineTotal(i), 0) }], first.map((i) => i._id));
      h.sales.push({ id: a._id, number: a.number, totalMinor: a.totalMinor, day: 0, lineCount: first.length });
      const rest = await cashier.get<{ amountMinor: number }>(`/restaurant/orders/${orderId}`);
      const b = await attempt([{ method: 'upi', amountMinor: rest.amountMinor }]);
      h.sales.push({ id: b._id, number: b.number, totalMinor: b.totalMinor, day: 0, lineCount: live.length - first.length });
      return;
    }
    const inv = await attempt([{ method, amountMinor: o.amountMinor }]);
    h.sales.push({ id: inv._id, number: inv.number, totalMinor: inv.totalMinor, day: 0, lineCount: live.length });
  };

  for (let d = -30; d <= 0; d++) {
    const weekend = [0, 6].includes(h.day(d, 12).getDay());
    const slots: { hour: number; minute: number; menu: string[] }[] = [];
    const nB = r.int(3, 5) + (weekend ? 2 : 0);
    const nL = r.int(5, 7) + (weekend ? 2 : 0);
    const nD = r.int(4, 6) + (weekend ? 2 : 0);
    for (let k = 0; k < nB; k++) slots.push({ hour: 8, minute: Math.floor((150 * k) / nB), menu: BREAKFAST });
    for (let k = 0; k < nL; k++) slots.push({ hour: 12, minute: Math.floor((180 * k) / nL), menu: MEALS });
    for (let k = 0; k < nD; k++) slots.push({ hour: 19, minute: Math.floor((170 * k) / nD), menu: MEALS });
    let shift = '';
    const openAt = d === 0 ? h.today(0.01) : h.day(d, 7, 45);
    h.at(openAt, 'open register', async () => {
      shift = (await cashier.post<Doc>('/registers/open', { branchId, register: 'Counter 1', openingFloatMinor: 300_000 }))._id;
    });
    slots.forEach((s, k) => {
      const start = d === 0 ? h.today(0.05 + (0.75 * k) / slots.length) : h.day(d, s.hour, s.minute);
      const kind = r.next();
      const pool = d === 0 ? tables.filter((_, i) => ![1, 4, 9, 11].includes(i)) : tables;
      const table = pool[(((k * 5 + d * 3) % pool.length) + pool.length) % pool.length]!;
      const type = kind < 0.72 ? 'dine_in' : kind < 0.9 ? 'takeaway' : 'delivery';
      let orderId = '';
      h.at(start, 'restaurant order', async () => {
        const body = {
          branchId, type, tableId: type === 'dine_in' ? table._id : undefined, covers: type === 'dine_in' ? r.int(1, 4) : undefined,
          customer: type === 'delivery' ? { name: r.pick(['Ganesh', 'Harini', 'Rahul', 'Fathima', 'Suresh']), phone: `98${r.int(40000000, 99999999)}`, address: `${r.int(2, 140)}, ${r.pick(['Thadagam Road', 'Avarampalayam', 'Gandhipuram', 'Race Course'])}, Coimbatore` } : type === 'takeaway' ? { name: r.pick(['Walk-in', 'Mohan', 'Revathi', 'Imran']) } : undefined,
          items: items(s.menu, r.int(2, type === 'dine_in' ? 5 : 3)),
        };
        try {
          orderId = (await captain.post<Doc>('/restaurant/orders', body))._id;
        } catch (e) {
          if (e instanceof SeedHttpError && e.code === 'INVALID_STATE') return; // table still busy
          throw e;
        }
        await captain.post(`/restaurant/orders/${orderId}/kot`);
      });
      const done = new Date(start.getTime() + (type === 'dine_in' ? 42 : 14) * 60_000);
      if (d === 0 && done.getTime() > h.today(0.84).getTime()) return; // still open at the moment of seeding
      h.at(done, 'restaurant bill', async () => {
        if (orderId) await bill(orderId, type === 'dine_in' && r.chance(0.08));
      });
    });
    if (d < 0) {
      h.at(h.day(d, 22, 50), 'close register', async () => {
        const v = await cashier.get<{ expectedCashMinor: number }>(`/registers/${shift}`);
        const diff = r.chance(0.8) ? 0 : r.pick([-3000, 2000]);
        await cashier.post(`/registers/${shift}/close`, { countedCashMinor: Math.max(0, v.expectedCashMinor + diff), note: diff ? 'Difference noted in the day book' : undefined });
      });
    }
  }

  // Right now: four tables are eating, kitchen is working through the tickets.
  const live = [
    { t: 1, menu: ['Chicken biryani', 'Butter naan', 'Paneer butter masala', 'Fresh lime soda'], status: ['ready', 'preparing', 'preparing', 'served'] },
    { t: 4, menu: ['South Indian veg meals', 'Curd rice', 'Rose milk'], status: ['served', 'sent', 'ready'] },
    { t: 9, menu: ['Mutton biryani', 'Chettinad chicken', 'Kerala parotta (2 pcs)', 'Gulab jamun (2 pcs)'], status: ['preparing', 'preparing', 'ready', 'sent'] },
    { t: 11, menu: ['Masala dosa', 'Filter coffee', 'Ghee roast'], status: ['sent', 'sent', 'sent'] },
  ];
  live.forEach((o, k) => {
    h.at(h.today(0.88 + k * 0.02), 'open table', async () => {
      const order = await captain.post<{ _id: string }>('/restaurant/orders', { branchId, type: 'dine_in', tableId: tables[o.t]!._id, covers: r.int(2, 4), items: o.menu.map((n) => ({ productId: pid(n), qtyMilli: 1000 })) });
      await captain.post(`/restaurant/orders/${order._id}/kot`);
      const ids = (await captain.get<{ items: { _id: string }[] }>(`/restaurant/orders/${order._id}`)).items.map((i) => i._id);
      for (const [i, st] of o.status.entries()) {
        const path = ['preparing', 'ready', 'served'];
        for (const step of path.slice(0, path.indexOf(st) + 1)) await kitchen.post(`/restaurant/kitchen/${order._id}/items/${ids[i]}`, { status: step });
      }
    });
  });
  h.at(h.today(0.97), 'takeaway in kitchen', async () => {
    const o = await cashier.post<{ _id: string }>('/restaurant/orders', { branchId, type: 'takeaway', customer: { name: 'Mohan (phone order)' }, items: [{ productId: pid('Veg biryani'), qtyMilli: 2000 }, { productId: pid('Medu vada (2 pcs)'), qtyMilli: 1000 }] });
    await cashier.post(`/restaurant/orders/${o._id}/kot`);
  });

  // reservations
  h.at(h.day(-1, 18), 'reservations', async () => {
    const today8 = h.day(0, 20);
    await captain.post('/restaurant/reservations', { branchId, name: 'Ashok Kumar', phone: '9944055123', at: today8.toISOString(), covers: 6, tableId: tables[13]!._id, note: 'Birthday — cake from outside allowed' });
    await captain.post('/restaurant/reservations', { branchId, name: 'Nandhini S', phone: '9789012345', at: h.day(0, 20, 30).toISOString(), covers: 4, note: 'Prefers AC hall' });
    await captain.post('/restaurant/reservations', { branchId, name: 'Sterling Tech team lunch', phone: '0422 4500 900', at: h.day(1, 13).toISOString(), covers: 12, note: 'Set veg meals, bill to company' });
    const c = await captain.post<Doc>('/restaurant/reservations', { branchId, name: 'Ramesh', phone: '9840099887', at: h.day(-1, 20).toISOString(), covers: 2 });
    await captain.post(`/restaurant/reservations/${c._id}/no_show`);
  });

  // kitchen wastage
  for (const d of [-10, -3]) {
    h.at(h.day(d, 23, 10), 'wastage', () => kitchen.post('/stock/adjustments', { warehouseId: h.wh.get('RSP-KIT'), reason: 'wastage', note: 'End of day — spoiled items discarded', lines: [{ productId: pid('Milk'), qtyMilli: -units(r.int(3, 6)) }, { productId: pid('Tomato'), qtyMilli: -units(r.int(2, 4)) }] }));
  }
}
