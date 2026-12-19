import { setClock } from '../clock';
import { sell } from '../engine';
import type { Doc, H, OrgSpec, ProductSpec } from '../types';

const unit = (name: string, brand: string, cat: string, price: number, cost: number, open: number, warranty: number, hsn: string, gst = 18): ProductSpec => ({ name, brand, cat, price, cost, gst, hsn, open, tracking: 'serial', warranty, w: 0, mrp: price });
const acc = (name: string, cat: string, price: number, cost: number, open: number, hsn: string, w = 1): ProductSpec => ({ name, cat, price, cost, gst: 18, hsn, open, w, q: [1, 2], mrp: price, reorder: Math.round(open / 5) });
const part = (name: string, price: number, cost: number, open: number, hsn: string): ProductSpec => ({ name, cat: 'Spare parts', price, cost, gst: 18, hsn, open, w: 0.15, q: [1, 1], incl: false, reorder: Math.round(open / 4) });

export const sakthi: OrgSpec = {
  key: 'sakthi', seed: 707, name: 'Sakthi Electronics & Service', legalName: 'Sakthi Electronics', industry: 'electronics', plan: 'enterprise',
  modules: ['pos', 'purchasing', 'accounting', 'hrm', 'payroll', 'electronics', 'services'],
  ownerEmail: 'owner@sakthielectronics.demo', ownerName: 'Shanmugasundaram P', phone: '0422 2300 445', email: 'care@sakthielectronics.demo', pan: 'ABMFS7788K', gstin: '33ABMFS7788K1Z4',
  address: { line1: '305, Mettupalayam Road', line2: 'Saibaba Colony', city: 'Coimbatore', state: 'Tamil Nadu', postalCode: '641011' },
  upiId: 'sakthielectronics@okicici', invoiceTerms: 'Warranty as per manufacturer terms from the invoice date; keep this bill for warranty claims. Service jobs not collected within 30 days are not our responsibility.',
  mainBranchName: 'Saibaba Colony showroom',
  branches: [],
  staff: [
    { name: 'Gokul Raj', email: 'service@sakthielectronics.demo', role: 'branch_manager', branches: ['MAIN'] },
    { name: 'Nisha Thomas', email: 'cashier@sakthielectronics.demo', role: 'cashier', branches: ['MAIN'] },
  ],
  sellBranch: 'MAIN', sellWarehouse: 'MAIN-ST', buyWarehouse: 'MAIN-ST', cashier: 'cashier@sakthielectronics.demo',
  categories: ['Mobiles', 'Televisions', 'Air conditioners', 'Refrigerators', 'Accessories', 'Spare parts', 'Services'],
  products: [
    unit('Zenvo X5 5G (8/128 GB)', 'Zenvo', 'Mobiles', 18_999, 16_200, 8, 12, '85171300'),
    unit('Zenvo Lite 4 (4/64 GB)', 'Zenvo', 'Mobiles', 9_499, 8_050, 8, 12, '85171300'),
    unit('Aurix 43" 4K smart TV', 'Aurix', 'Televisions', 27_990, 23_400, 4, 24, '85287217'),
    unit('Aurix 55" 4K QLED TV', 'Aurix', 'Televisions', 46_990, 39_800, 4, 24, '85287217'),
    unit('KelvinCool 1.5 T 3-star inverter split AC', 'KelvinCool', 'Air conditioners', 36_490, 30_900, 6, 12, '84151010'),
    unit('KelvinCool 1 T 5-star inverter split AC', 'KelvinCool', 'Air conditioners', 33_990, 28_700, 4, 12, '84151010'),
    unit('FrostLine 260 L double-door refrigerator', 'FrostLine', 'Refrigerators', 27_490, 23_100, 4, 12, '84182100'),
    acc('Fast charger 33 W', 'Accessories', 999, 520, 60, '85044030', 1.2),
    acc('Tempered glass screen guard', 'Accessories', 299, 90, 150, '70072900', 1.6),
    acc('Wireless earbuds', 'Accessories', 1_799, 1_050, 40, '85183020', 0.8),
    acc('TV wall mount 32–55"', 'Accessories', 1_250, 640, 30, '83025000', 0.5),
    acc('Voltage stabiliser for AC', 'Accessories', 2_890, 1_950, 20, '85044090', 0.4),
    acc('HDMI cable 2 m', 'Accessories', 449, 160, 60, '85444299', 0.6),
    part('AC compressor capacitor 45 µF', 650, 280, 40, '85322500'), part('Refrigerant gas R32 (per kg)', 1_400, 780, 30, '29034500'),
    part('Fridge thermostat', 850, 420, 20, '90321010'), part('TV power board (43")', 2_400, 1_450, 8, '85299090'), part('Phone display assembly (X5)', 3_900, 2_700, 10, '85177990'),
    { name: 'AC installation (split)', cat: 'Services', kind: 'service', price: 1_500, gst: 18, cost: 0, hsn: '998719', w: 0 },
    { name: 'AC general service', cat: 'Services', kind: 'service', price: 699, gst: 18, cost: 0, hsn: '998719', w: 0 },
    { name: 'TV wall mounting', cat: 'Services', kind: 'service', price: 499, gst: 18, cost: 0, hsn: '998719', w: 0 },
  ],
  customers: [
    { name: 'Ravi Kumar', phone: '9443300011' }, { name: 'Meena Subramani', phone: '9442211887' }, { name: 'Ashwin Prabhu', phone: '9600123456' },
    { name: 'Sheela Thomas', phone: '9787123450' }, { name: 'Gopinath V', phone: '9894512345' }, { name: 'Lakshmi Hospital', gstin: '33AABTL7001J1Z5', phone: '0422 2430 000', credit: 200_000, creditDays: 30, group: 'Institution' },
  ],
  suppliers: [
    { name: 'Southern Consumer Durables Distribution', gstin: '33AACCS8001K1Z1', city: 'Chennai', state: 'Tamil Nadu', terms: 30, supplies: ['Mobiles', 'Televisions', 'Air conditioners', 'Refrigerators'] },
    { name: 'Gandhipuram Mobile Accessories', gstin: '33AADFG8002L1Z9', city: 'Coimbatore', state: 'Tamil Nadu', terms: 15, supplies: ['Accessories'] },
    { name: 'Kovai Spares Centre', gstin: '33AAEFK8003M1Z7', city: 'Coimbatore', state: 'Tamil Nadu', terms: 21, supplies: ['Spare parts'] },
  ],
  employees: [
    { name: 'Gokul Raj', designation: 'Service manager', department: 'Service', ctc: 42_000, joined: '2020-09-14', gender: 'male' },
    { name: 'Nisha Thomas', designation: 'Cashier', department: 'Showroom', ctc: 19_000, joined: '2023-04-17', gender: 'female' },
    { name: 'Prabhu S', designation: 'AC technician', department: 'Service', ctc: 24_000, joined: '2021-06-07', gender: 'male' },
    { name: 'Manoj Kumar', designation: 'AC technician', department: 'Service', ctc: 22_000, joined: '2022-12-12', gender: 'male' },
    { name: 'Venkatesh R', designation: 'TV & appliance technician', department: 'Service', ctc: 23_000, joined: '2022-03-21', gender: 'male' },
    { name: 'Faizal Ahmed', designation: 'Mobile technician', department: 'Service', ctc: 21_000, joined: '2023-08-01', gender: 'male' },
    { name: 'Divya Bharathi', designation: 'Sales executive', department: 'Showroom', ctc: 20_000, joined: '2024-02-19', gender: 'female' },
    { name: 'Arun Prasath', designation: 'Sales executive', department: 'Showroom', ctc: 20_000, joined: '2024-05-06', gender: 'male' },
    { name: 'Sathya Narayanan', designation: 'Delivery & installation helper', department: 'Service', ctc: 15_000, joined: '2025-03-10', gender: 'male' },
  ],
  capital: 3_500_000,
  sales: { perDay: [3, 6], lines: [1, 2], customerShare: 0.4, payMix: [0.35, 0.5, 0.15], open: [10, 21] },
  expenses: [
    { day: -28, code: '6100', payee: 'Mettupalayam Road Buildings', amount: 90_000, method: 'bank', note: 'Showroom and service centre rent' },
    { day: -18, code: '6200', payee: 'TANGEDCO', amount: 21_300, method: 'bank', note: 'Electricity — showroom demo units' },
    { day: -13, code: '6800', payee: 'Dinamalar classifieds', amount: 8_500, method: 'bank', note: 'Year-end sale advertisement', tax: 1_297 },
    { day: -7, code: '6300', payee: 'Sri Balaji Transports', amount: 4_200, method: 'cash', note: 'Appliance deliveries — Thudiyalur, Vadavalli' },
    { day: -3, code: '6500', payee: 'Fuel — service vans', amount: 6_400, method: 'upi', note: 'Diesel for two service vans' },
  ],
  extra: electronicsHistory,
};

const PEOPLE = [['Karthikeyan M', '9442233101'], ['Priya Dharshini', '9442233102'], ['Suresh Babu', '9442233103'], ['Anitha Joseph', '9442233104'], ['Venkatraman S', '9442233105'], ['Fathima Rizwana', '9442233106'], ['Harish Kumar', '9442233107'], ['Deepika R', '9442233108']];

async function electronicsHistory(h: H) {
  const { r, owner } = h;
  const branchId = h.branch.get('MAIN')!;
  const cashier = h.user('cashier@sakthielectronics.demo');
  const svc = h.user('service@sakthielectronics.demo');
  const id = (n: string) => h.products.get(n)!._id;
  const units = [...h.products.values()].filter((p) => h.spec4.get(p._id)!.tracking === 'serial');
  const sold: { serial: string; product: string; customer: string; phone: string }[] = [];

  // a demo unit moves, by serial number, from the showroom store to the service centre's display bench:
  // dispatched one evening (in transit), received the next morning
  h.at(h.day(-30, 17, 30), 'serial transfer', async () => {
    const bench = await owner.post<Doc>('/warehouses', { branchId, name: 'Service centre demo bench', code: 'MAIN-SVC', type: 'store' });
    h.wh.set('MAIN-SVC', bench._id);
    const tv = id('Aurix 43" 4K smart TV');
    const detail = await owner.get<{ serials: { serialNo: string; warehouseId?: string }[] }>(`/products/${tv}`);
    const sn = detail.serials.find((x) => String(x.warehouseId) === h.wh.get('MAIN-ST'))?.serialNo;
    if (!sn) return;
    const t = await owner.post<Doc>('/stock/transfers', { fromWarehouseId: h.wh.get('MAIN-ST'), toWarehouseId: bench._id, note: 'Demo unit for the service centre display — customers compare picture modes', lines: [{ productId: tv, qtyMilli: 1000, serialNos: [sn] }] });
    setClock(h.day(-29, 10, 15));
    await svc.post(`/stock/transfers/${t._id}/receive`);
  });

  // durable sales with serial numbers (after the first consignment on day -36)
  for (let d = -35; d <= 0; d++) {
    const n = r.int(0, 2) + ([0, 6].includes(h.day(d, 12).getDay()) ? 1 : 0);
    for (let k = 0; k < n; k++) {
      const p = r.pick(units);
      const [name, phone] = r.pick(PEOPLE);
      h.at(d === 0 ? h.today(0.3 + k * 0.2) : h.day(d, 11 + k * 3, 20), 'serial sale', async () => {
        const detail = await cashier.get<{ serials: { serialNo: string; warehouseId?: string }[] }>(`/products/${p._id}`);
        // only units on the showroom floor can be billed (demo units sit in the service centre)
        const sn = detail.serials.find((x) => String(x.warehouseId) === h.wh.get('MAIN-ST'))?.serialNo;
        if (!sn) return;
        const extra = (p.name as string).startsWith('Zenvo') ? [{ productId: id('Tempered glass screen guard'), qtyMilli: 1000 }] : (p.name as string).includes('TV') ? [{ productId: id('TV wall mount 32–55"'), qtyMilli: 1000 }] : [];
        await sell(h, cashier, { branchId, newCustomer: { name, phone }, lines: [{ productId: p._id, qtyMilli: 1000, serialNos: [sn] }, ...extra] }, r.chance(0.5) ? 'card' : 'upi', d);
        sold.push({ serial: sn, product: p.name as string, customer: name!, phone: phone! });
      });
    }
  }

  // service desk: job cards across every stage
  const jobs: { day: number; kind: string; brand: string; model: string; complaint: string; parts: [string, number][]; labour: [string, number][]; flow: string[]; tech: string; warrantyFromSale?: boolean; priority?: string }[] = [
    { day: -27, kind: 'Air conditioner', brand: 'KelvinCool', model: '1.5 T split', complaint: 'Not cooling, outdoor fan not running', parts: [['AC compressor capacitor 45 µF', 1]], labour: [['Capacitor replacement and gas check', 650]], flow: ['diagnosed', 'in_progress', 'ready', 'delivered'], tech: 'Prabhu S' },
    { day: -22, kind: 'Refrigerator', brand: 'FrostLine', model: '260 L', complaint: 'Freezer over-cooling, food freezing in lower section', parts: [['Fridge thermostat', 1]], labour: [['Thermostat replacement', 500]], flow: ['diagnosed', 'in_progress', 'ready', 'delivered'], tech: 'Venkatesh R' },
    { day: -18, kind: 'Mobile phone', brand: 'Zenvo', model: 'X5 5G', complaint: 'Display cracked after a fall', parts: [['Phone display assembly (X5)', 1]], labour: [['Display replacement', 400]], flow: ['diagnosed', 'awaiting_parts', 'in_progress', 'ready', 'delivered'], tech: 'Faizal Ahmed' },
    { day: -12, kind: 'Television', brand: 'Aurix', model: '43" 4K', complaint: 'No power, standby light off', parts: [['TV power board (43")', 1]], labour: [['Power board replacement', 600]], flow: ['diagnosed', 'in_progress', 'ready', 'delivered'], tech: 'Venkatesh R', warrantyFromSale: true },
    { day: -8, kind: 'Air conditioner', brand: 'KelvinCool', model: '1 T split', complaint: 'Water leaking from indoor unit', parts: [], labour: [['Drain pipe cleaning and service', 699]], flow: ['diagnosed', 'in_progress', 'ready', 'delivered'], tech: 'Manoj Kumar' },
    { day: -5, kind: 'Air conditioner', brand: 'Other brand', model: '1.5 T window', complaint: 'Gas leak suspected, poor cooling', parts: [['Refrigerant gas R32 (per kg)', 1]], labour: [['Leak arrest and gas charging', 1_200]], flow: ['diagnosed', 'in_progress'], tech: 'Prabhu S' },
    { day: -4, kind: 'Mobile phone', brand: 'Zenvo', model: 'Lite 4', complaint: 'Charging port loose', parts: [], labour: [['Charging port cleaning', 250]], flow: ['diagnosed', 'awaiting_parts'], tech: 'Faizal Ahmed' },
    { day: -2, kind: 'Television', brand: 'Aurix', model: '55" QLED', complaint: 'Lines on screen after a power surge', parts: [], labour: [['Panel diagnosis', 500]], flow: ['diagnosed'], tech: 'Venkatesh R', priority: 'high', warrantyFromSale: true },
    { day: -1, kind: 'Refrigerator', brand: 'FrostLine', model: '260 L', complaint: 'Unusual noise from compressor', parts: [], labour: [], flow: [], tech: 'Venkatesh R' },
    { day: 0, kind: 'Air conditioner', brand: 'KelvinCool', model: '1.5 T split', complaint: 'Remote not working, display shows E4', parts: [], labour: [], flow: [], tech: 'Manoj Kumar', priority: 'urgent' },
    { day: -6, kind: 'Mobile phone', brand: 'Zenvo', model: 'X5 5G', complaint: 'Phone restarts on its own', parts: [], labour: [['Software reflash', 300]], flow: ['diagnosed', 'in_progress', 'ready'], tech: 'Faizal Ahmed' },
  ];
  for (const j of jobs) {
    let jobId = '';
    const start = j.day === 0 ? h.today(0.4) : h.day(j.day, 10, 30);
    h.at(start, 'job card', async () => {
      const fromSale = j.warrantyFromSale ? sold.find((s) => s.product.includes(j.model.split(' ')[0]!)) ?? sold[0] : undefined;
      const [name, phone] = fromSale ? [fromSale.customer, fromSale.phone] : r.pick(PEOPLE);
      const job = await svc.post<Doc>('/jobs', {
        branchId, customer: { name, phone }, asset: { kind: j.kind, brand: j.brand, model: j.model, serialNo: fromSale?.serial },
        complaint: j.complaint, technician: j.tech, priority: j.priority ?? 'normal', slaHours: j.kind === 'Mobile phone' ? 24 : 48, advanceMinor: 0,
        parts: j.parts.map(([n, q]) => ({ productId: id(n), qtyMilli: q * 1000 })), labour: j.labour.map(([name2, price]) => ({ name: name2, hoursMilli: 1000, unitPriceMinor: price * 100 })),
      });
      jobId = job._id;
    });
    j.flow.forEach((status, k) => {
      const at = j.day + k + 1 > 0 ? h.today(0.5 + k * 0.05) : h.day(j.day + Math.min(k, 3), 15 + k, 10);
      h.at(at, 'job status', async () => {
        if (status === 'delivered') {
          const view = await svc.get<{ job: { estimateMinor: number; warranty?: boolean } }>(`/jobs/${jobId}`);
          const method = r.chance(0.6) ? 'upi' : 'cash';
          const est = view.job.estimateMinor;
          try {
            await cashier.post(`/jobs/${jobId}/deliver`, { payments: est ? [{ method, amountMinor: method === 'cash' ? Math.ceil((est * 1.18 + 1) / 10_000) * 10_000 + 10_000 : Math.round(est * 1.18) }] : [] });
          } catch {
            await cashier.post(`/jobs/${jobId}/deliver`, { payments: [{ method: 'cash', amountMinor: Math.ceil((est * 1.2 + 1) / 10_000) * 10_000 + 10_000 }] });
          }
          return;
        }
        await svc.post(`/jobs/${jobId}/status`, { status, note: status === 'awaiting_parts' ? 'Part ordered from Kovai Spares Centre' : status === 'ready' ? 'Customer called — ready for pickup' : undefined });
      });
    });
  }

  // appointments: installation and service visits
  const techs = ['Prabhu S', 'Manoj Kumar', 'Venkatesh R', 'Sathya Narayanan'];
  const visits: [number, number, string, string, string[]][] = [
    [-9, 11, 'Prabhu S', 'completed', ['AC installation (split)']], [-7, 15, 'Manoj Kumar', 'completed', ['AC general service']], [-4, 12, 'Venkatesh R', 'completed', ['TV wall mounting']],
    [-2, 10, 'Prabhu S', 'no_show', ['AC general service']], [0, 10, 'Prabhu S', 'arrived', ['AC installation (split)']], [0, 13, 'Manoj Kumar', 'confirmed', ['AC general service']],
    [0, 16, 'Venkatesh R', 'booked', ['TV wall mounting']], [1, 11, 'Manoj Kumar', 'confirmed', ['AC general service']], [1, 15, 'Prabhu S', 'booked', ['AC installation (split)']], [2, 10, 'Sathya Narayanan', 'booked', ['TV wall mounting']],
  ];
  for (const [d, hour, tech, status, services] of visits) {
    const [name, phone] = r.pick(PEOPLE);
    h.at(d > 0 || d === 0 ? h.today(0.1) : h.day(d - 1, 18), 'appointment', async () => {
      const a = await svc.post<Doc>('/appointments', { branchId, customer: { name, phone }, serviceIds: services.map(id), staffId: h.employees.get(tech)!._id, start: h.day(d, hour).toISOString(), note: `${r.pick(['Gandhipuram', 'Vadavalli', 'Peelamedu', 'Singanallur'])} — call before arriving` });
      if (status === 'booked') return;
      const steps = status === 'completed' ? ['confirmed', 'arrived', 'completed'] : status === 'arrived' ? ['confirmed', 'arrived'] : [status];
      for (const s of steps) await svc.post(`/appointments/${a._id}/status`, { status: s });
      if (status === 'completed') await cashier.post(`/appointments/${a._id}/bill`, { payments: [{ method: 'cash', amountMinor: 200_000 }] });
    });
  }
  void techs;
  void owner;
}
