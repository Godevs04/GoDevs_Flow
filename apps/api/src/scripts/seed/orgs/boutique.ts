import type { Doc, H, OrgSpec } from '../types';
import { vastraCustomization } from './customization';

const M = (bust: number, waist: number, shoulder: number, sleeve: number, length: number) => ({ Bust: `${bust}`, Waist: `${waist}`, Shoulder: `${shoulder}`, 'Sleeve length': `${sleeve}`, 'Blouse length': `${length}` });

export const vastra: OrgSpec = {
  key: 'vastra', seed: 202, name: 'Vastra Boutique', legalName: 'Vastra Fashions LLP', industry: 'boutique', plan: 'growth',
  modules: ['pos', 'purchasing', 'accounting', 'hrm', 'payroll', 'retail'],
  ownerEmail: 'owner@vastra.demo', ownerName: 'Priya Venkatesh', phone: '044 2434 6170', email: 'hello@vastra.demo', pan: 'AAFCV5678K', gstin: '33AAFCV5678K1Z2',
  address: { line1: '21, Usman Road', line2: 'T Nagar', city: 'Chennai', state: 'Tamil Nadu', postalCode: '600017' },
  upiId: 'vastraboutique@okicici', invoiceTerms: 'Exchange within 7 days with this bill and tags intact. Silk sarees and stitched garments are not returnable. No cash refunds on offer items.',
  mainBranchName: 'Mylapore (godown & studio)',
  branches: [{ name: 'T Nagar', code: 'TNR', city: 'Chennai', line1: '21, Usman Road, T Nagar', postalCode: '600017', warehouses: [{ name: 'T Nagar floor', code: 'TNR-ST', type: 'store' }] }],
  staff: [
    { name: 'Lakshmi Narayanan', email: 'store@vastra.demo', role: 'branch_manager', branches: ['TNR'] },
    { name: 'Arun Bose', email: 'cashier@vastra.demo', role: 'cashier', branches: ['TNR'] },
  ],
  sellBranch: 'TNR', sellWarehouse: 'TNR-ST', buyWarehouse: 'TNR-ST', cashier: 'cashier@vastra.demo',
  categories: ['Sarees', 'Kurtis & suits', 'Menswear', 'Kidswear', 'Accessories', 'Fabric', 'Tailoring'],
  products: [
    { name: 'Kanchipuram silk saree — temple border', cat: 'Sarees', price: 12_500, gst: 5, cost: 8_200, hsn: '50072090', open: 12, w: 0.35, q: [1, 1], reorder: 4 },
    { name: 'Soft silk saree', cat: 'Sarees', price: 3_200, offer: 2_900, gst: 5, cost: 2_050, hsn: '50072090', open: 24, w: 0.9, q: [1, 1], reorder: 6 },
    { name: 'Chettinad cotton saree', cat: 'Sarees', price: 1_450, gst: 5, cost: 820, hsn: '52083190', open: 36, w: 1.2, q: [1, 2], reorder: 8 },
    { name: 'Cotton kurti', cat: 'Kurtis & suits', price: 899, gst: 5, cost: 480, hsn: '62114290', open: 14, w: 2.4, q: [1, 2], variants: { Size: ['S', 'M', 'L', 'XL'], Colour: ['Indigo', 'Maroon'] } },
    { name: 'Anarkali suit set', cat: 'Kurtis & suits', price: 2_450, gst: 5, cost: 1_400, hsn: '62044290', open: 9, w: 1, q: [1, 1], variants: { Size: ['M', 'L', 'XL'], Colour: ['Teal', 'Peach'] } },
    { name: 'Palazzo pants', cat: 'Kurtis & suits', price: 699, gst: 5, cost: 340, hsn: '62046290', open: 16, w: 1, q: [1, 2], variants: { Size: ['M', 'L', 'XL'] } },
    { name: "Men's linen shirt", cat: 'Menswear', price: 1_299, gst: 5, cost: 720, hsn: '62052000', open: 11, w: 1.1, q: [1, 2], variants: { Size: ['38', '40', '42', '44'], Colour: ['White', 'Sky blue'] } },
    { name: 'Silk dhoti with angavastram', cat: 'Menswear', price: 1_850, gst: 5, cost: 1_100, hsn: '50072090', open: 16, w: 0.6, q: [1, 1], reorder: 4 },
    { name: 'Kids pattu pavadai', cat: 'Kidswear', price: 1_650, gst: 5, cost: 950, hsn: '62092000', open: 10, w: 0.6, q: [1, 1], variants: { Age: ['2-3 yrs', '4-5 yrs', '6-7 yrs'] } },
    { name: 'Chiffon dupatta', cat: 'Accessories', price: 450, offer: 399, gst: 5, cost: 210, hsn: '62141090', open: 45, w: 1, q: [1, 2], reorder: 10 },
    { name: 'Oxidised jhumka earrings', cat: 'Accessories', price: 349, gst: 18, cost: 150, hsn: '71171900', open: 60, w: 0.9, q: [1, 2], reorder: 12 },
    { name: 'Blouse fabric (running)', cat: 'Fabric', price: 360, gst: 5, cost: 165, hsn: '52083290', unit: 'mtr', open: 140, w: 0.8, q: [0.8, 1.2], reorder: 30 },
    { name: 'Blouse stitching', cat: 'Tailoring', kind: 'service', price: 650, gst: 5, cost: 0, hsn: '998821', w: 0.7, q: [1, 1] },
    { name: 'Saree fall & pico', cat: 'Tailoring', kind: 'service', price: 150, gst: 5, cost: 0, hsn: '998821', w: 0.6, q: [1, 1] },
  ],
  customers: [
    { name: 'Anjali Ramesh', phone: '9840012345', measurements: M(34, 29, 14, 11, 15), group: 'Regular' },
    { name: 'Deepa Krishnan', phone: '9884056789', measurements: M(36, 31, 14.5, 10, 14.5), group: 'Regular' },
    { name: 'Meera Srinivasan', phone: '9790023456', measurements: M(32, 27, 13.5, 12, 15) },
    { name: 'Revathi Gopal', phone: '9444098765', measurements: M(38, 33, 15, 11, 15.5), group: 'Regular' },
    { name: 'Swathi Iyer', phone: '9962034567' }, { name: 'Harini Balasubramanian', phone: '9003045678' }, { name: 'Pooja Menon', phone: '9176056789' },
    { name: 'Nithya Sundar', phone: '9840567123', measurements: M(35, 30, 14, 9, 14) },
    { name: 'Kalyan Silks & Bridal (Coimbatore)', gstin: '33AAGFK3344C1Z1', city: 'Coimbatore', credit: 150_000, creditDays: 30, group: 'Trade' },
  ],
  suppliers: [
    { name: 'Kanchi Silk Weavers Co-operative', gstin: '33AAAAK1111K1Z5', city: 'Kanchipuram', state: 'Tamil Nadu', phone: '044 2722 1188', terms: 30, supplies: ['Sarees', 'Menswear'] },
    { name: 'Tiruppur Knit Fashions', gstin: '33AABFT2222T1Z8', city: 'Tiruppur', state: 'Tamil Nadu', phone: '0421 2234 567', terms: 21, supplies: ['Kurtis & suits', 'Kidswear'] },
    { name: 'Surat Ethnic House', gstin: '24AAFCS3333S1Z2', city: 'Surat', state: 'Gujarat', phone: '0261 2345 678', terms: 30, supplies: ['Accessories', 'Fabric', 'Anarkali suit set'] },
  ],
  employees: [
    { name: 'Lakshmi Narayanan', designation: 'Store manager', department: 'Store', ctc: 38_000, joined: '2022-01-10', gender: 'female', branch: 'TNR' },
    { name: 'Arun Bose', designation: 'Cashier', department: 'Store', ctc: 19_500, joined: '2023-07-03', gender: 'male', branch: 'TNR' },
    { name: 'Kalaivani M', designation: 'Sales associate', department: 'Store', ctc: 15_500, joined: '2024-03-18', gender: 'female', branch: 'TNR' },
    { name: 'Rekha Shankar', designation: 'Sales associate', department: 'Store', ctc: 15_000, joined: '2024-09-02', gender: 'female', branch: 'TNR' },
    { name: 'Ganesan Tailor', designation: 'Master tailor', department: 'Studio', ctc: 26_000, joined: '2021-11-15', gender: 'male', branch: 'MAIN' },
    { name: 'Fathima Banu', designation: 'Tailor', department: 'Studio', ctc: 17_000, joined: '2023-05-22', gender: 'female', branch: 'MAIN' },
    { name: 'Vinoth Kumar', designation: 'Stock keeper', department: 'Godown', ctc: 16_000, joined: '2024-12-02', gender: 'male', branch: 'MAIN' },
    { name: 'Sujatha R', designation: 'Visual merchandiser', department: 'Store', ctc: 22_000, joined: '2025-06-16', gender: 'female', branch: 'TNR' },
  ],
  capital: 1_200_000,
  sales: { perDay: [6, 10], lines: [1, 3], customerShare: 0.45, payMix: [0.25, 0.55, 0.2], open: [10, 21] },
  expenses: [
    { day: -28, code: '6100', payee: 'Usman Road Properties', amount: 1_25_000, method: 'bank', note: 'Showroom rent — T Nagar' },
    { day: -26, code: '6100', payee: 'R. Kamala (landlord)', amount: 32_000, method: 'bank', note: 'Godown & studio rent — Mylapore' },
    { day: -18, code: '6200', payee: 'TANGEDCO', amount: 18_650, method: 'bank', note: 'Electricity — showroom' },
    { day: -15, code: '6800', payee: 'Meta Platforms (ads)', amount: 12_000, method: 'card', note: 'Instagram promotion — Margazhi collection', tax: 1_831 },
    { day: -8, code: '6300', payee: 'Professional Couriers', amount: 2_450, method: 'upi', note: 'Saree dispatch to customers' },
    { day: -4, code: '6500', payee: 'Chennai Packaging Co', amount: 6_800, method: 'upi', note: 'Printed carry bags', tax: 1_037 },
  ],
  extra: async (h: H) => (await boutiqueHistory(h), vastraCustomization(h)),
};

async function boutiqueHistory(h: H) {
  const branchId = h.branch.get('TNR')!;
  const store = h.user('store@vastra.demo');
  const c = (n: string) => h.customers.get(n)!._id;
  const jobs: { day: number; customer: string; items: { garment: string; work: string; charge: number }[]; flow: string[]; tailor: string; due: number; advance: number }[] = [
    { day: -24, customer: 'Anjali Ramesh', items: [{ garment: 'Silk saree blouse', work: 'Princess cut, back hooks, piping', charge: 950 }], flow: ['in_progress', 'ready', 'delivered'], tailor: 'Ganesan', due: -18, advance: 500 },
    { day: -15, customer: 'Deepa Krishnan', items: [{ garment: 'Anarkali suit', work: 'Shorten length by 2 inches, take in waist', charge: 350 }], flow: ['in_progress', 'ready', 'delivered'], tailor: 'Fathima', due: -11, advance: 0 },
    { day: -6, customer: 'Revathi Gopal', items: [{ garment: 'Bridal blouse', work: 'Aari work on sleeves, padded', charge: 4_200 }, { garment: 'Saree', work: 'Fall & pico', charge: 150 }], flow: ['in_progress'], tailor: 'Ganesan', due: 4, advance: 2_000 },
    { day: -3, customer: 'Nithya Sundar', items: [{ garment: 'Cotton kurti', work: 'Sleeve alteration — elbow length', charge: 200 }], flow: ['in_progress', 'ready'], tailor: 'Fathima', due: 0, advance: 0 },
    { day: -1, customer: 'Meera Srinivasan', items: [{ garment: 'Soft silk blouse', work: 'Boat neck, three-quarter sleeves', charge: 750 }], flow: [], tailor: 'Ganesan', due: 5, advance: 300 },
    { day: 0, customer: 'Anjali Ramesh', items: [{ garment: 'Pattu pavadai', work: 'Stitch to measurement for 5-year-old', charge: 900 }], flow: [], tailor: 'Fathima', due: 6, advance: 500 },
  ];
  for (const j of jobs) {
    let id = '';
    h.at(j.day === 0 ? h.today(0.5) : h.day(j.day, 12, 30), 'alteration', async () => {
      const a = await store.post<Doc>('/alterations', { branchId, customerId: c(j.customer), kind: j.items[0]!.garment.includes('Pattu') ? 'stitching' : 'alteration', tailor: j.tailor, dueDate: h.day(j.due, 12).toISOString().slice(0, 10), advanceMinor: j.advance * 100, advanceMethod: j.advance >= 1_000 ? 'upi' : 'cash', items: j.items.map((i) => ({ garment: i.garment, work: i.work, chargeMinor: i.charge * 100 })) });
      id = a._id;
    });
    j.flow.forEach((status, k) => {
      const d = Math.min(j.day + k + 1, j.due);
      h.at(d >= 0 ? h.today(0.6 + k * 0.05) : h.day(d, 17, 15), 'alteration status', async () => {
        if (status !== 'delivered') return store.post(`/alterations/${id}/status`, { status, note: status === 'ready' ? 'Customer informed on WhatsApp' : undefined });
        // delivery is its own step that bills the work (as the Deliver dialog does: the full quoted total)
        // the advance (a receipt taken at the counter) is adjusted; the customer pays the balance
        const q = await store.post<{ totalMinor: number; dueMinor?: number }>(`/alterations/${id}/deliver`, { preview: true });
        const due = q.dueMinor ?? q.totalMinor;
        return store.post(`/alterations/${id}/deliver`, { payments: due > 0 ? [{ method: 'upi', amountMinor: due }] : [], excessAdvance: 'cash' });
      });
    });
  }
}
