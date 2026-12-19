import type { H, OrgSpec, ProductSpec } from '../types';
import { cauveryCustomization } from './customization';

const w = (name: string, cat: string, unit: string, price: number, wholesale: number, cost: number, gst: number, hsn: string, open: number, weight = 1): ProductSpec => ({ name, cat, unit, price, wholesale, cost, gst, hsn, open, w: weight, q: [1, 3], reorder: Math.round(open / 5), incl: false });

export const cauvery: OrgSpec = {
  key: 'cauvery', seed: 404, name: 'Cauvery Traders', legalName: 'Cauvery Traders (Partnership firm)', industry: 'wholesale', plan: 'growth',
  modules: ['pos', 'purchasing', 'accounting', 'hrm', 'payroll', 'wholesale'],
  ownerEmail: 'owner@cauverytraders.demo', ownerName: 'Abdul Rahman', phone: '0452 234 5566', email: 'orders@cauverytraders.demo', pan: 'AAHFC9876P', gstin: '33AAHFC9876P1Z4',
  address: { line1: '7, Keezha Masi Street', city: 'Madurai', state: 'Tamil Nadu', postalCode: '625001' },
  upiId: 'cauverytraders@oksbi', invoiceTerms: 'Goods once sold will not be taken back. Interest at 18% p.a. on bills outstanding beyond the credit period. Subject to Madurai jurisdiction.',
  mainBranchName: 'Masi Street office',
  branches: [{ name: 'Godown', code: 'GDN', city: 'Madurai', line1: 'S.No 112, Kappalur Industrial Estate', postalCode: '625008', warehouses: [{ name: 'Main godown', code: 'GDN-WH', type: 'warehouse' }] }],
  staff: [
    { name: 'Vijay Anand', email: 'sales@cauverytraders.demo', role: 'sales_executive', branches: 'all' },
    { name: 'Revathi S', email: 'accounts@cauverytraders.demo', role: 'accountant', branches: 'all' },
    { name: 'Muthu Pandi', email: 'counter@cauverytraders.demo', role: 'cashier', branches: ['GDN'] },
  ],
  sellBranch: 'GDN', sellWarehouse: 'GDN-WH', buyWarehouse: 'GDN-WH', cashier: 'counter@cauverytraders.demo',
  categories: ['Rice & grains', 'Pulses', 'Edible oils', 'Sugar & jaggery', 'Spices', 'FMCG cartons'],
  products: [
    w('Ponni boiled rice 25 kg bag', 'Rice & grains', 'bag', 1_450, 1_360, 1_270, 5, '10063020', 260, 2),
    w('Idli rice 25 kg bag', 'Rice & grains', 'bag', 1_150, 1_080, 990, 5, '10063020', 180, 1.4),
    w('Basmati rice 25 kg bag', 'Rice & grains', 'bag', 2_850, 2_700, 2_480, 5, '10063020', 90, 0.8),
    w('Toor dal 30 kg bag', 'Pulses', 'bag', 4_650, 4_420, 4_150, 5, '07136000', 80, 1.2),
    w('Urad dal 30 kg bag', 'Pulses', 'bag', 4_200, 3_990, 3_750, 5, '07133100', 70, 1),
    w('Bengal gram 30 kg bag', 'Pulses', 'bag', 2_640, 2_510, 2_340, 5, '07132000', 60, 0.7),
    w('Sunflower oil 15 L tin', 'Edible oils', 'tin', 2_350, 2_240, 2_120, 5, '15121910', 120, 1.4),
    w('Groundnut oil 15 L tin', 'Edible oils', 'tin', 3_450, 3_290, 3_110, 5, '15089091', 60, 0.8),
    w('Gingelly oil 15 L tin', 'Edible oils', 'tin', 4_800, 4_590, 4_320, 5, '15155091', 30, 0.4),
    w('Sugar 50 kg bag', 'Sugar & jaggery', 'bag', 2_300, 2_190, 2_060, 5, '17019990', 150, 1.6),
    w('Palm jaggery 10 kg', 'Sugar & jaggery', 'box', 1_350, 1_280, 1_150, 5, '17011310', 40, 0.4),
    w('Red chilli whole 10 kg', 'Spices', 'bag', 2_600, 2_470, 2_250, 5, '09042110', 45, 0.5),
    w('Turmeric finger 10 kg', 'Spices', 'bag', 1_950, 1_860, 1_690, 5, '09103020', 40, 0.4),
    w('Coriander seed 10 kg', 'Spices', 'bag', 1_400, 1_330, 1_200, 5, '09092100', 40, 0.4),
    w('Toilet soap carton (144)', 'FMCG cartons', 'ctn', 3_960, 3_780, 3_420, 5, '34011190', 50, 0.6),
    w('Detergent cake carton (60)', 'FMCG cartons', 'ctn', 1_620, 1_540, 1_380, 18, '34011920', 60, 0.7),
    w('Biscuit carton (48 × 250 g)', 'FMCG cartons', 'ctn', 1_680, 1_600, 1_450, 5, '19053100', 70, 0.7),
    w('Matchbox bundle (10 × 10)', 'FMCG cartons', 'bdl', 520, 490, 430, 18, '36050010', 100, 0.5),
  ],
  customers: [
    { name: 'Sri Meenakshi Stores', phone: '9443211001', gstin: '33AAPFS1001M1Z2', city: 'Madurai', tier: 'wholesale', credit: 300_000, creditDays: 21, group: 'Kirana' },
    { name: 'Anbu Provisions', phone: '9443211002', gstin: '33ABAPA1002N1Z7', city: 'Thirumangalam', tier: 'wholesale', credit: 150_000, creditDays: 15, group: 'Kirana' },
    { name: 'Pandian Super Market', phone: '9443211003', gstin: '33AACFP1003P1Z5', city: 'Dindigul', tier: 'wholesale', credit: 500_000, creditDays: 30, group: 'Supermarket' },
    { name: 'Hotel Aryaas Madurai', phone: '0452 2531 222', gstin: '33AAGFH1004Q1Z3', city: 'Madurai', tier: 'wholesale', credit: 250_000, creditDays: 15, group: 'HoReCa' },
    { name: 'Velmurugan Traders', phone: '9443211005', gstin: '33AAQFV1005R1Z1', city: 'Sivakasi', tier: 'wholesale', credit: 200_000, creditDays: 21, group: 'Sub-dealer' },
    { name: 'Kerala Agencies, Kumily', phone: '04869 222 333', gstin: '32AAKFK1006S1Z9', city: 'Kumily', state: 'Kerala', tier: 'wholesale', credit: 400_000, creditDays: 30, group: 'Sub-dealer' },
    { name: 'Raja Mess', phone: '9443211007', city: 'Madurai', tier: 'wholesale', credit: 40_000, creditDays: 7, group: 'HoReCa' },
    { name: 'Walk-in retail', phone: '9000000000' },
  ],
  suppliers: [
    { name: 'Thanjavur Rice Mills', gstin: '33AACFT2001A1Z4', city: 'Thanjavur', state: 'Tamil Nadu', terms: 30, supplies: ['Rice & grains'] },
    { name: 'Virudhunagar Dal & Oil Merchants', gstin: '33AAEFV2002B1Z2', city: 'Virudhunagar', state: 'Tamil Nadu', terms: 21, supplies: ['Pulses', 'Edible oils', 'Spices'] },
    { name: 'Southern Sugar Agencies', gstin: '33AAGFS2003C1Z0', city: 'Madurai', state: 'Tamil Nadu', terms: 15, supplies: ['Sugar & jaggery'] },
    { name: 'Hindustan Distributors Madurai', gstin: '33AAHFH2004D1Z8', city: 'Madurai', state: 'Tamil Nadu', terms: 30, supplies: ['FMCG cartons'] },
  ],
  employees: [
    { name: 'Vijay Anand', designation: 'Sales executive', department: 'Sales', ctc: 32_000, joined: '2021-02-01', gender: 'male' },
    { name: 'Revathi S', designation: 'Accountant', department: 'Accounts', ctc: 34_000, joined: '2020-06-15', gender: 'female', branch: 'MAIN' },
    { name: 'Muthu Pandi', designation: 'Counter clerk', department: 'Sales', ctc: 18_000, joined: '2023-01-09', gender: 'male' },
    { name: 'Selvam K', designation: 'Godown in-charge', department: 'Godown', ctc: 24_000, joined: '2019-11-04', gender: 'male' },
    { name: 'Ramar P', designation: 'Loadman', department: 'Godown', ctc: 14_500, joined: '2024-04-01', gender: 'male' },
    { name: 'Karuppasamy M', designation: 'Loadman', department: 'Godown', ctc: 14_500, joined: '2024-04-01', gender: 'male' },
    { name: 'Jeyakumar S', designation: 'Driver', department: 'Logistics', ctc: 19_000, joined: '2022-08-22', gender: 'male' },
    { name: 'Saranya V', designation: 'Billing assistant', department: 'Accounts', ctc: 16_500, joined: '2025-03-03', gender: 'female', branch: 'MAIN' },
  ],
  capital: 4_000_000,
  sales: { perDay: [2, 4], lines: [1, 2], customerShare: 0, payMix: [0.7, 0.3, 0], open: [9, 19] },
  b2b: { perWeek: 10, lines: [2, 5], qtyScale: 4 },
  expenses: [
    { day: -28, code: '6100', payee: 'Kappalur estate owner', amount: 60_000, method: 'bank', note: 'Godown rent' },
    { day: -21, code: '6300', payee: 'Sri Murugan Lorry Service', amount: 18_500, method: 'cash', note: 'Delivery trips — Dindigul and Sivakasi' },
    { day: -18, code: '6200', payee: 'TANGEDCO', amount: 6_240, method: 'bank', note: 'Electricity — godown' },
    { day: -10, code: '6300', payee: 'Sri Murugan Lorry Service', amount: 22_000, method: 'bank', note: 'Delivery trips — Kumily (interstate)' },
    { day: -7, code: '6700', payee: 'Pandi Weighbridge', amount: 3_500, method: 'cash', note: 'Platform scale calibration' },
    { day: -2, code: '6900', payee: 'State Bank of India', amount: 590, method: 'bank', note: 'RTGS charges', tax: 90 },
  ],
  extra: (h: H) => { quotationHistory(h); dispatchHistory(h); cauveryCustomization(h); },
};

type Doc = { _id: string; number: string; totalMinor: number };
const iso = (d: Date) => d.toLocaleDateString('en-CA');

/** B2B quotes: bulk enquiries from hotels and sub-dealers, quoted at wholesale rates, some won, some lost. */
function quotationHistory(h: H) {
  const sales = h.user('sales@cauverytraders.demo');
  const branchId = h.branch.get('GDN')!;
  const id = (n: string) => h.products.get(n)!._id;
  const cust = (n: string) => h.customers.get(n)!._id;
  const quotes: { day: number; customer: string; lines: [string, number, number?][]; flow: ('sent' | 'accepted' | 'declined' | 'convert' | 'cancelled' | 'copy')[]; reason?: string; valid: number; paid?: number; note?: string }[] = [
    { day: -26, customer: 'Hotel Aryaas Madurai', lines: [['Ponni boiled rice 25 kg bag', 40], ['Toor dal 30 kg bag', 10], ['Sunflower oil 15 L tin', 20, 200]], flow: ['sent', 'accepted', 'convert'], valid: 10, paid: 0.5, note: 'Monthly kitchen supply, delivered to hotel store room' },
    { day: -21, customer: 'Kerala Agencies, Kumily', lines: [['Sugar 50 kg bag', 60], ['Basmati rice 25 kg bag', 25]], flow: ['sent', 'declined', 'copy'], reason: 'Got a lower rate from a Kottayam stockist', valid: 7 },
    { day: -17, customer: 'Pandian Super Market', lines: [['Idli rice 25 kg bag', 30], ['Urad dal 30 kg bag', 12], ['Groundnut oil 15 L tin', 10]], flow: ['sent', 'accepted', 'convert'], valid: 10, paid: 0 },
    { day: -12, customer: 'Velmurugan Traders', lines: [['Bengal gram 30 kg bag', 20, 150], ['Sugar 50 kg bag', 25]], flow: ['sent'], valid: 7, note: 'Rates subject to mandi price on dispatch day' },
    { day: -6, customer: 'Kerala Agencies, Kumily', lines: [['Sunflower oil 15 L tin', 40, 150], ['Gingelly oil 15 L tin', 15]], flow: ['sent', 'accepted', 'convert'], valid: 10, paid: 1 },
    { day: -3, customer: 'Hotel Aryaas Madurai', lines: [['Ponni boiled rice 25 kg bag', 40], ['Toor dal 30 kg bag', 10], ['Urad dal 30 kg bag', 6], ['Sunflower oil 15 L tin', 20, 200]], flow: ['sent', 'accepted'], valid: 12, note: 'Next month kitchen supply' },
    { day: -2, customer: 'Raja Mess', lines: [['Idli rice 25 kg bag', 8], ['Urad dal 30 kg bag', 2]], flow: ['sent', 'cancelled'], reason: 'Mess closed for renovation this month; will enquire again', valid: 7 },
    { day: 0, customer: 'Sri Meenakshi Stores', lines: [['Sugar 50 kg bag', 20], ['Toor dal 30 kg bag', 8], ['Sunflower oil 15 L tin', 12]], flow: [], valid: 10, note: 'Diwali stock-up enquiry' },
  ];
  for (const q of quotes) {
    let doc: Doc | null = null;
    const start = q.day === 0 ? h.today(0.35) : h.day(q.day, 11, 15);
    h.at(start, 'quotation', async () => {
      doc = await sales.post<Doc>('/quotations', {
        branchId, customerId: cust(q.customer), validUntil: iso(new Date(start.getTime() + q.valid * 86_400_000)),
        lines: q.lines.map(([n, qty, disc]) => ({ productId: id(n), qtyMilli: qty * 1000, discountRate: disc })),
        notes: q.note, terms: 'Rates ex-godown Kappalur. Freight extra beyond Madurai city. Payment within the agreed credit days.',
      });
    });
    q.flow.forEach((step, k) => {
      const at = q.day + k + 1 >= 0 ? h.today(0.5 + k * 0.1) : h.day(q.day + k + 1, 12 + k, 0);
      h.at(at, 'quotation step', async () => {
        if (!doc) return;
        if (step === 'convert') {
          const amount = Math.round(doc.totalMinor * (q.paid ?? 0));
          await h.owner.post(`/quotations/${doc._id}/convert`, { payments: amount ? [{ method: 'bank', amountMinor: amount, reference: `NEFT${String(doc._id).slice(-6).toUpperCase()}` }] : [] });
          h.stats.quotesWon = (h.stats.quotesWon ?? 0) + 1;
        } else if (step === 'copy') {
          // The declined quote is copied into a fresh one at today's rates and sent again.
          const copy = await sales.post<Doc>(`/quotations/${doc._id}/copy`);
          await sales.post(`/quotations/${copy._id}/status`, { status: 'sent' });
        } else {
          await sales.post(`/quotations/${doc._id}/status`, { status: step, reason: q.reason });
        }
      });
    });
  }
}

const VEHICLES = [['TN 59 AB 4471', 'Jeyakumar S', '9443255501'], ['TN 59 BX 0912', 'Murugan R', '9443255502']] as const;
const RECEIVERS: Record<string, string> = {
  'Sri Meenakshi Stores': 'Meenakshi Sundaram (owner)', 'Anbu Provisions': 'Anbu Selvan', 'Pandian Super Market': 'Ganesan (store keeper)',
  'Hotel Aryaas Madurai': 'Ravi, stores in-charge', 'Velmurugan Traders': 'Velmurugan', 'Kerala Agencies, Kumily': 'Biju Thomas', 'Raja Mess': 'Raja',
};

/** Godown evenings: load the day's credit invoices, deliver yesterday's loads in the morning. */
function dispatchHistory(h: H) {
  const { r, owner } = h;
  type Pending = { _id: string; number: string; totalMinor: number; ageDays: number; customer?: { name?: string } };
  type Line = { lineIndex: number; remainingMilli: number };
  for (let d = -30; d <= 0; d++) {
    const evening = d === 0 ? h.today(0.97) : h.day(d, 18, 15);
    h.at(evening, 'dispatch', async () => {
      const { items } = await owner.get<{ items: Pending[] }>('/dispatch/pending?days=3');
      for (const [k, inv] of items.entries()) {
        if (d === 0 && k === 0) continue; // today's last bill waits for tomorrow's lorry
        if (inv.totalMinor < 1_500_000 && r.chance(0.5)) {
          await owner.post(`/dispatch/invoices/${inv._id}/collected`);
          continue;
        }
        const view = await owner.get<{ lines: Line[] }>(`/dispatch/invoices/${inv._id}`);
        const split = inv.totalMinor > 15_000_000 && r.chance(0.5);
        const lines = view.lines.filter((l) => l.remainingMilli > 0).map((l) => ({ lineIndex: l.lineIndex, qtyMilli: split ? Math.max(1000, Math.floor(l.remainingMilli / 2000) * 1000) : l.remainingMilli }));
        if (!lines.length) continue;
        const [vehicleNo, driverName, driverPhone] = r.pick(VEHICLES);
        const kerala = (inv.customer?.name ?? '').includes('Kerala');
        const ch = await owner.post<{ _id: string; valueMinor: number }>('/dispatch', {
          invoiceId: inv._id, lines, packages: lines.reduce((a, l) => a + Math.ceil(l.qtyMilli / 1000), 0),
          ...(kerala ? { transporter: 'Sri Murugan Lorry Service', lrNumber: `SML/${r.int(4100, 4999)}` } : { vehicleNo, driverName, driverPhone }),
        });
        if (d === 0 && k === 1) continue; // prepared, loads in the morning
        const eway = ch.valueMinor > 5_000_000 ? { ewayBillNo: `33${r.int(1000_0000, 9999_9999)}${r.int(10, 99)}` } : {};
        await owner.post(`/dispatch/${ch._id}/dispatch`, eway);
      }
    });
    if (d < 0) {
      h.at(d + 1 === 0 ? h.today(0.25) : h.day(d + 1, 11, 40), 'delivery', async () => {
        const { items } = await owner.get<{ items: { _id: string; customer?: { name?: string }; date: string }[] }>('/dispatch?status=dispatched&limit=100');
        for (const [k, c] of items.entries()) {
          if (d === -1 && k < 2) continue; // still on the road
          await owner.post(`/dispatch/${c._id}/deliver`, { receivedBy: RECEIVERS[c.customer?.name ?? ''] ?? 'Counter staff', note: r.chance(0.1) ? 'One bag torn, replaced from van stock' : undefined });
        }
      });
    }
  }
}
