/**
 * Kanchi Kalanjiyam: a direct-to-consumer handloom saree brand from Kanchipuram that sells only
 * online. Stock lives in a dedicated online fulfilment warehouse; ~60 storefront orders are placed
 * through the public storefront API and fulfilled through the app over the last month. Also seeds
 * a small document library (supplier agreement with two versions, offer letters, rate cards).
 */
import { realNow } from '../clock';
import { Api, postRaw, SeedHttpError } from '../http';
import type { Doc, H, OrgSpec, ProductSpec } from '../types';

const SLUG = 'kanchi-kalanjiyam';

const silk = (name: string, price: number, open: number, extra: Partial<ProductSpec> = {}): ProductSpec => ({ name, cat: 'Kanchipuram silk sarees', price, gst: 5, cost: Math.round(price * 0.62), hsn: '50072090', open, reorder: 1, ...extra });
const soft = (name: string, price: number, open: number): ProductSpec => ({ name, cat: 'Soft silk sarees', price, gst: 5, cost: Math.round(price * 0.6), hsn: '50072090', open, reorder: 3 });
const cotton = (name: string, price: number, open: number): ProductSpec => ({ name, cat: 'Cotton sarees', price, gst: 5, cost: Math.round(price * 0.55), hsn: '52085290', open, reorder: 4 });

export const kanchi: OrgSpec = {
  key: 'kanchi', seed: 909, name: 'Kanchi Kalanjiyam', legalName: 'Kalanjiyam Handlooms Private Limited', industry: 'ecommerce', plan: 'enterprise',
  modules: ['ecommerce', 'documents', 'purchasing', 'accounting', 'hrm', 'payroll'],
  ownerEmail: 'owner@kanchi.demo', ownerName: 'Meenakshi Sundaram', phone: '044 2722 4410', email: 'care@kanchi.demo', pan: 'AAICK4521M', gstin: '33AAICK4521M1Z6',
  address: { line1: '14, Gandhi Road', line2: 'Periya Kanchipuram', city: 'Kanchipuram', state: 'Tamil Nadu', postalCode: '631501' },
  upiId: 'kanchikalanjiyam@okaxis', invoiceTerms: 'Handwoven products may show minor weave irregularities. Returns within 7 days of delivery, unused and with tags. Shipping is not refundable.',
  mainBranchName: 'Weaving studio (Pillaiyarpalayam)',
  branches: [{ name: 'Gandhi Road dispatch', code: 'KPM', city: 'Kanchipuram', line1: '14, Gandhi Road, Periya Kanchipuram', postalCode: '631501', warehouses: [{ name: 'Online fulfilment centre', code: 'KPM-WEB', type: 'warehouse' }] }],
  staff: [
    { name: 'Divya Ramanathan', email: 'ops@kanchi.demo', role: 'store_manager', branches: ['KPM'] },
    { name: 'Karthik Selvam', email: 'accounts@kanchi.demo', role: 'accountant', branches: 'all' },
  ],
  sellBranch: 'KPM', sellWarehouse: 'KPM-WEB', buyWarehouse: 'KPM-WEB', cashier: 'ops@kanchi.demo',
  categories: ['Kanchipuram silk sarees', 'Soft silk sarees', 'Cotton sarees', 'Menswear', 'Blouses & dupattas', 'Kids wear', 'Home linen', 'Accessories', 'Services'],
  products: [
    silk('Kanchipuram silk saree — temple border, mango yellow', 24_500, 5),
    silk('Kanchipuram silk saree — korvai, peacock blue & magenta', 32_000, 5),
    silk('Kanchipuram silk saree — kattam checks, parrot green', 18_900, 5),
    silk('Kanchipuram silk saree — vaira oosi, wine red', 21_500, 5),
    silk('Kanchipuram bridal silk — heavy zari, arakku red', 58_000, 5),
    silk('Kanchipuram silk saree — rudraksham butta, bottle green', 26_500, 5),
    silk('Kanchipuram silk saree — half-and-half, mustard & maroon', 29_800, 5),
    silk('Kanchipuram silk saree — mayil chakram, rani pink', 34_500, 5),
    silk('Kanchipuram silk saree — plain body, contrast pallu, ivory', 16_800, 5),
    silk('Kanchipuram silk saree — thread work, lavender', 12_900, 0),
    soft('Soft silk saree — zari butta, sea green', 4_850, 10),
    soft('Soft silk saree — floral jaal, coral', 5_200, 10),
    soft('Soft silk saree — temple border, navy', 4_450, 15),
    soft('Soft silk saree — checks, onion pink', 3_990, 15),
    soft('Semi-silk saree — daily wear, turmeric', 2_450, 20),
    soft('Arani silk saree — small butta, purple', 7_800, 10),
    cotton('Kanchi cotton saree — korvai border, indigo', 1_850, 20),
    cotton('Kanchi cotton saree — checks, sandal', 1_650, 20),
    cotton('Chettinad cotton saree — kattam, rust', 1_450, 20),
    cotton('Kovai cotton saree — zari line border, cream', 1_250, 25),
    cotton('Organic cotton saree — natural dye, madder red', 2_950, 10),
    cotton('Silk-cotton saree — gold border, peach', 3_400, 10),
    { name: 'Silk dhoti with angavastram — 2 inch zari', cat: 'Menswear', price: 2_850, gst: 5, cost: 1_700, hsn: '50072090', open: 15, reorder: 4 },
    { name: 'Pure silk dhoti — gold border, 9x5', cat: 'Menswear', price: 3_950, gst: 5, cost: 2_400, hsn: '50072090', open: 10, reorder: 3 },
    { name: 'Cotton veshti — 1 inch zari border', cat: 'Menswear', price: 850, gst: 5, cost: 460, hsn: '52085290', open: 30, reorder: 8 },
    { name: "Men's silk kurta", cat: 'Menswear', price: 2_450, gst: 5, cost: 1_350, hsn: '62059090', open: 5, variants: { Size: ['38', '40', '42', '44'] } },
    { name: 'Ready-made silk blouse — contrast', cat: 'Blouses & dupattas', price: 1_450, gst: 5, cost: 780, hsn: '62064000', open: 5, variants: { Size: ['34', '36', '38', '40', '42'] } },
    { name: 'Kanchi silk blouse piece — 1 m', cat: 'Blouses & dupattas', price: 950, gst: 5, cost: 520, hsn: '50072090', open: 30, reorder: 8 },
    { name: 'Pure silk dupatta', cat: 'Blouses & dupattas', price: 2_250, gst: 5, cost: 1_300, hsn: '62142010', open: 5, variants: { Colour: ['Magenta', 'Mustard', 'Emerald'] } },
    { name: 'Cotton silk stole — zari ends', cat: 'Blouses & dupattas', price: 1_150, gst: 5, cost: 620, hsn: '62149090', open: 15, reorder: 4 },
    { name: 'Kids pattu pavadai set', cat: 'Kids wear', price: 2_650, gst: 5, cost: 1_500, hsn: '62092000', open: 5, variants: { Age: ['2-3 yrs', '4-5 yrs', '6-7 yrs', '8-9 yrs'] } },
    { name: 'Boys silk shirt & veshti set', cat: 'Kids wear', price: 1_950, gst: 5, cost: 1_100, hsn: '62092000', open: 5, variants: { Age: ['2-3 yrs', '4-5 yrs', '6-7 yrs'] } },
    { name: 'Handloom cotton bedsheet — king', cat: 'Home linen', price: 1_850, gst: 5, cost: 1_000, hsn: '63041990', open: 10, reorder: 3 },
    { name: 'Silk cushion covers — set of 5', cat: 'Home linen', price: 1_650, gst: 5, cost: 880, hsn: '63049999', open: 10, reorder: 3 },
    { name: 'Handloom bath towel — set of 2', cat: 'Home linen', price: 650, gst: 5, cost: 330, hsn: '63026090', open: 25, reorder: 6 },
    { name: 'Kalamkari table runner', cat: 'Home linen', price: 890, gst: 5, cost: 450, hsn: '63049999', open: 15, reorder: 4 },
    { name: 'Saree storage bag — silk-lined', cat: 'Accessories', price: 450, gst: 18, cost: 190, hsn: '42029900', open: 40, reorder: 10 },
    { name: 'Brass saree pins — set of 6', cat: 'Accessories', price: 299, gst: 18, cost: 120, hsn: '71171900', open: 50, reorder: 12 },
    { name: 'Zari silk potli bag', cat: 'Accessories', price: 650, gst: 18, cost: 290, hsn: '42022990', open: 20, reorder: 5 },
    { name: 'Wooden gift box for silk sarees', cat: 'Accessories', price: 1_200, gst: 18, cost: 560, hsn: '44209090', open: 15, reorder: 4 },
    { name: 'Saree fall & pico finishing', cat: 'Services', kind: 'service', price: 150, gst: 5, cost: 0, hsn: '998821' },
  ],
  customers: [
    { name: 'Lakshmi Silks Boutique (Bengaluru)', phone: '9845012233', city: 'Bengaluru', state: 'Karnataka', group: 'Trade' },
  ],
  suppliers: [
    { name: 'Thirukachi Silk Weavers Co-operative Society', gstin: '33AAAAT4412C1Z9', city: 'Kanchipuram', state: 'Tamil Nadu', phone: '044 2722 2290', terms: 30, supplies: ['Kanchipuram silk sarees', 'Soft silk sarees', 'Menswear'] },
    { name: 'Arani Handloom Cluster', gstin: '33AABFA7781H1Z3', city: 'Arani', state: 'Tamil Nadu', phone: '04173 226 118', terms: 21, supplies: ['Cotton sarees', 'Blouses & dupattas', 'Kids wear'] },
    { name: 'Karur Home Textiles', gstin: '33AACFK6630K1Z4', city: 'Karur', state: 'Tamil Nadu', phone: '04324 241 560', terms: 21, supplies: ['Home linen', 'Accessories'] },
  ],
  employees: [
    { name: 'Divya Ramanathan', designation: 'E-commerce operations lead', department: 'Operations', ctc: 42_000, joined: '2023-02-06', gender: 'female', branch: 'KPM' },
    { name: 'Karthik Selvam', designation: 'Accountant', department: 'Finance', ctc: 36_000, joined: '2023-08-21', gender: 'male', branch: 'KPM' },
    { name: 'Saranya Murugan', designation: 'Catalogue & photography', department: 'Marketing', ctc: 28_000, joined: '2024-04-15', gender: 'female', branch: 'KPM' },
    { name: 'Prakash Elumalai', designation: 'Packing & dispatch', department: 'Operations', ctc: 17_500, joined: '2024-10-01', gender: 'male', branch: 'KPM' },
    { name: 'Tamilselvi Ganesan', designation: 'Customer care', department: 'Operations', ctc: 19_000, joined: '2025-03-10', gender: 'female', branch: 'KPM' },
    { name: 'Ramesh Kumaran', designation: 'Quality checker (weaving studio)', department: 'Studio', ctc: 24_000, joined: '2022-06-13', gender: 'male', branch: 'MAIN' },
  ],
  capital: 2_500_000,
  expenses: [
    { day: -28, code: '6100', payee: 'S. Kamakshi (landlord)', amount: 45_000, method: 'bank', note: 'Dispatch centre rent — Gandhi Road' },
    { day: -21, code: '6300', payee: 'Professional Couriers', amount: 9_850, method: 'bank', note: 'Courier charges — first fortnight', tax: 1_502 },
    { day: -16, code: '6800', payee: 'Meta Platforms (ads)', amount: 35_000, method: 'card', note: 'Instagram ads — Margazhi collection', tax: 5_339 },
    { day: -12, code: '6500', payee: 'Sri Balaji Packaging', amount: 8_400, method: 'upi', note: 'Saree boxes and muslin wraps', tax: 1_281 },
    { day: -7, code: '6300', payee: 'India Post (Speed Post)', amount: 4_620, method: 'upi', note: 'Speed Post bookings — North India orders' },
    { day: -6, code: '6200', payee: 'TANGEDCO', amount: 6_240, method: 'bank', note: 'Electricity — dispatch centre' },
  ],
  extra: kanchiHistory,
};

// ------------------------------------------------------------------ storefront history

const SHOPPERS: [name: string, city: number][] = [
  ['Anitha Raghavan', 0], ['Sowmya Natarajan', 0], ['Gayathri Subramanian', 0], ['Vidya Shankar', 1], ['Bhuvana Krishnamoorthy', 2], ['Priyanka Iyer', 3],
  ['Shruthi Hegde', 3], ['Kavitha Rao', 4], ['Lavanya Reddy', 5], ['Haritha Varma', 5], ['Aparna Menon', 6], ['Deepthi Nair', 7], ['Rohini Kulkarni', 8],
  ['Snehal Deshpande', 9], ['Neha Aggarwal', 10], ['Ritu Malhotra', 10], ['Moumita Banerjee', 11], ['Hetal Shah', 12], ['Sravani Chowdary', 13],
  ['Janani Venkatesan', 0], ['Mahalakshmi Pandian', 2], ['Revathy Arumugam', 1], ['Uma Maheswari', 14], ['Sharanya Balaji', 3], ['Nandini Pillai', 6],
  ['Pavithra Rangan', 0], ['Keerthana Sivakumar', 14], ['Ananya Joshi', 8], ['Swati Mishra', 10], ['Ramya Gopinath', 4], ['Archana Srinivas', 5],
  ['Sujatha Raman', 0], ['Vaishnavi Mohan', 1], ['Indu Prasad', 7],
];
const CITIES: { city: string; stateCode: string; pin: string; streets: string[] }[] = [
  { city: 'Chennai', stateCode: '33', pin: '600017', streets: ['Habibullah Road, T Nagar', 'Luz Church Road, Mylapore', '2nd Avenue, Anna Nagar', 'LB Road, Adyar'] },
  { city: 'Coimbatore', stateCode: '33', pin: '641002', streets: ['Race Course Road', 'DB Road, RS Puram', 'Avinashi Road, Peelamedu'] },
  { city: 'Madurai', stateCode: '33', pin: '625001', streets: ['North Veli Street', 'Bypass Road, SS Colony'] },
  { city: 'Bengaluru', stateCode: '29', pin: '560004', streets: ['DVG Road, Basavanagudi', '11th Main, Jayanagar', '80 Feet Road, Indiranagar'] },
  { city: 'Mysuru', stateCode: '29', pin: '570002', streets: ['Kalidasa Road, VV Mohalla', 'Chamaraja Double Road'] },
  { city: 'Hyderabad', stateCode: '36', pin: '500034', streets: ['Road No. 12, Banjara Hills', 'Street 5, Himayatnagar'] },
  { city: 'Kochi', stateCode: '32', pin: '682016', streets: ['MG Road, Ravipuram', 'Warriam Road'] },
  { city: 'Thiruvananthapuram', stateCode: '32', pin: '695014', streets: ['Sasthamangalam Road', 'Kowdiar Gardens'] },
  { city: 'Pune', stateCode: '27', pin: '411004', streets: ['Prabhat Road, Erandwane', 'Law College Road'] },
  { city: 'Mumbai', stateCode: '27', pin: '400016', streets: ['Lady Jamshedji Road, Mahim', 'Matunga East, King\'s Circle'] },
  { city: 'New Delhi', stateCode: '07', pin: '110024', streets: ['Lajpat Nagar II', 'Defence Colony, Block C'] },
  { city: 'Kolkata', stateCode: '19', pin: '700029', streets: ['Rashbehari Avenue', 'Southern Avenue'] },
  { city: 'Ahmedabad', stateCode: '24', pin: '380015', streets: ['Satellite Road', 'CG Road, Navrangpura'] },
  { city: 'Visakhapatnam', stateCode: '37', pin: '530017', streets: ['Dwaraka Nagar, 3rd Lane', 'Siripuram Junction'] },
  { city: 'Tiruchirappalli', stateCode: '33', pin: '620017', streets: ['Thillai Nagar 5th Cross', 'Srirangam North Chitrai Street'] },
];
const COURIERS: [string, (n: number) => string][] = [
  ['Professional Couriers', (n) => `PCKPM${String(n).padStart(7, '0')}`],
  ['India Post', (n) => `EK${String(n).padStart(9, '0')}IN`],
  ['DTDC', (n) => `D${String(n).padStart(9, '0')}`],
  ['Delhivery', (n) => `${String(n).padStart(12, '0')}`],
];

type Target = 'pending' | 'new' | 'confirmed' | 'packed' | 'shipped' | 'delivered' | 'cancel_new' | 'cancel_confirmed' | 'rto' | 'returned';
interface PublicItem { id: string; title: string; category: string | null; priceMinor: number; variants: { key: string; label: string; priceMinor: number; available: number }[] }

const DESCRIBE: Record<string, string> = {
  'Kanchipuram silk sarees': 'Handwoven on a pit loom in Kanchipuram with a separately woven border and pallu joined by the korvai technique. 6.3 m including an unstitched blouse piece. Dry clean only; store wrapped in muslin and refold every few months.',
  'Soft silk sarees': 'Lightweight soft silk that drapes easily for long days. 6.2 m including blouse piece. Dry clean recommended.',
  'Cotton sarees': 'Breathable handloom cotton for everyday wear. 5.5 m with blouse piece. Gentle hand wash separately in cold water; colours may bleed in the first wash.',
  Menswear: 'Handwoven for festivals and weddings. Dry clean or gentle hand wash.',
  'Blouses & dupattas': 'Woven to pair with our sarees. Dry clean recommended.',
  'Kids wear': 'Festive silk for little ones, stitched with a soft cotton lining. Choose the age that matches; sizes run true.',
  'Home linen': 'Handloom textiles for the home, woven in Karur and Kanchipuram. Machine wash gentle, dry in shade.',
  Accessories: 'Finishing touches for gifting and storing your silks.',
};

async function kanchiHistory(h: H) {
  const { owner, r } = h;
  const ops = h.user('ops@kanchi.demo');
  const accounts = h.user('accounts@kanchi.demo');
  const shopper = new Api('', 'storefront-shopper');
  const cutoff = realNow().getTime() - 3 * 60_000;
  const fmt = (d: Date) => d.toISOString().slice(0, 10);

  // storefront, listings and coupons
  h.at(h.day(-38, 10), 'storefront setup', async () => {
    await owner.put('/storefront', {
      slug: SLUG, enabled: true, displayName: 'Kanchi Kalanjiyam', tagline: 'Handwoven silks and cottons, straight from the looms of Kanchipuram',
      branchId: h.branch.get('KPM'), warehouseId: h.wh.get('KPM-WEB'), codEnabled: true, codMaxMinor: 2_500_000, onlinePayEnabled: true,
      shippingFeeMinor: 9_900, freeShippingAboveMinor: 299_900, supportPhone: '9790011450', supportEmail: 'care@kanchi.demo', accent: '#9d174d',
      returnPolicy: 'Returns within 7 days of delivery if unused with tags intact. Shipping charges are not refunded.',
    });
  });
  h.at(h.day(-38, 10, 30), 'publish listings', async () => {
    let sort = 0;
    for (const p of kanchi.products) {
      if (p.kind === 'service') continue;
      const doc = h.products.get(p.name)!;
      await owner.put(`/online-listings/${doc._id}`, {
        published: p.name !== 'Kalamkari table runner', title: p.name, description: DESCRIBE[p.cat ?? ''] ?? '', images: [], sort: (sort += 10),
      });
    }
  });
  h.at(h.day(-37, 11), 'coupons', async () => {
    await owner.post('/coupons', { code: 'WELCOME10', description: 'First order: 10% off up to ₹500', kind: 'percent', rate: 1000, maxDiscountMinor: 50_000, minOrderMinor: 99_900, perCustomerLimit: 1 });
    await owner.post('/coupons', { code: 'MARGAZHI15', description: 'Margazhi festival: 15% off on ₹3,000+', kind: 'percent', rate: 1500, maxDiscountMinor: 300_000, minOrderMinor: 300_000, validFrom: fmt(h.day(-36, 12)), validTo: fmt(h.day(-15, 12)) });
    await owner.post('/coupons', { code: 'FLASH300', description: 'Weekend flash sale: ₹300 off, first 3 orders', kind: 'flat', flatMinor: 30_000, minOrderMinor: 150_000, usageLimit: 3, validFrom: fmt(h.day(-15, 12)), validTo: fmt(h.day(-9, 12)) });
    await owner.post('/coupons', { code: 'PONGAL500', description: 'Pongal: ₹500 off on ₹6,000+', kind: 'flat', flatMinor: 50_000, minOrderMinor: 600_000, usageLimit: 200, validFrom: fmt(h.day(-10, 12)), validTo: fmt(h.day(25, 12)) });
    await owner.post('/coupons', { code: 'SILK1000', description: 'Silk week: ₹1,000 off Kanchipuram silks', kind: 'flat', flatMinor: 100_000, minOrderMinor: 1_500_000, validFrom: fmt(h.day(5, 12)), validTo: fmt(h.day(12, 12)) });
  });

  // ~60 orders over the last 30 days
  const usedPhones = new Set<string>();
  const people = SHOPPERS.map(([name, city], i) => ({ name, city: CITIES[city]!, phone: `9${String(788_100_000 + i * 7_919).slice(0, 9)}`, email: i % 3 === 0 ? `${name.split(' ')[0]!.toLowerCase()}.${i}@mail.demo` : undefined, house: 3 + ((i * 17) % 140) }));
  let flash = 0;
  const N = 60;
  for (let i = 0; i < N; i++) {
    const d = -30 + Math.floor((i * 31) / N);
    const placed = d === 0 ? h.today(0.15 + 0.2 * (i % 4)) : h.day(d, 9 + ((i * 7) % 13), (i * 13) % 60);
    if (placed.getTime() > cutoff) continue;
    const old = [
      'delivered', 'delivered', 'cancel_new', 'delivered', 'rto', 'delivered', 'delivered', 'returned', 'delivered', 'cancel_confirmed', 'delivered', 'delivered',
    ] as const;
    const target: Target = d <= -6 ? old[i % old.length]! : d <= -3 ? (['shipped', 'delivered', 'shipped', 'packed'] as const)[i % 4]! : d < 0 ? (['confirmed', 'packed', 'new', 'pending'] as const)[i % 4]! : (['new', 'pending', 'confirmed', 'new'] as const)[i % 4]!;
    const st = { id: '', alive: true, online: false, total: 0, lines: 0 };
    const step = (at: Date, label: string, run: () => Promise<unknown>) => {
      if (at.getTime() > cutoff) return;
      h.at(at, label, async () => {
        if (!st.alive || !st.id) return;
        try {
          await run();
        } catch (e) {
          if (e instanceof SeedHttpError && ['INSUFFICIENT_STOCK', 'INVALID_STATE'].includes(e.code ?? '')) {
            st.alive = false;
            h.stats.onlineStopped = (h.stats.onlineStopped ?? 0) + 1;
            return;
          }
          throw e;
        }
      });
    };
    const hours = (n: number) => new Date(placed.getTime() + n * 3_600_000);
    const later = (days: number, hour: number, minute = 0) => h.day(d + days, hour, minute);

    h.at(placed, 'online order', async () => {
      const repeat = usedPhones.size > 4 && r.chance(0.22);
      const again = repeat ? r.pick([...usedPhones]) : '';
      const person = repeat ? people.find((p) => p.phone === again)! : r.pick(people);
      const { items } = await shopper.get<{ items: PublicItem[] }>(`/store/${SLUG}/products`);
      const pool = items.flatMap((it) => it.variants.filter((v) => v.available > 0).map((v) => ({ it, v })));
      if (!pool.length) return;
      const n = target === 'returned' ? 1 : r.weighted([1, 2, 3], (k) => (k === 1 ? 6 : k === 2 ? 3 : 1));
      const chosen = r.sample(pool, n * 2).filter((x, k, a) => a.findIndex((y) => y.it.id === x.it.id) === k).slice(0, n);
      const cart = chosen.map(({ v }) => ({ key: v.key, qty: v.priceMinor < 300_000 && v.available > 2 && r.chance(0.25) ? 2 : 1 }));
      const goods = cart.reduce((s, c, k) => s + chosen[k]!.v.priceMinor * c.qty, 0);
      const coin = r.chance(0.38);
      // Today's unconfirmed orders are COD: their stock is held from checkout until someone confirms them.
      const online = goods > 2_400_000 || target === 'pending' || (target !== 'cancel_new' && !(target === 'new' && d === 0) && coin);
      let couponCode: string | undefined;
      if (!target.startsWith('cancel') && r.chance(0.45)) {
        if (d >= -15 && d <= -10 && flash < 3 && goods >= 160_000) couponCode = 'FLASH300';
        else if (d >= -9 && goods >= 620_000) couponCode = 'PONGAL500';
        else if (d >= -34 && d <= -17 && goods >= 310_000) couponCode = 'MARGAZHI15';
        else if (!usedPhones.has(person.phone) && goods >= 100_000) couponCode = 'WELCOME10';
      }
      const c = person.city;
      let res: { number: string; token: string; totalMinor: number };
      try {
        res = await shopper.post(`/store/${SLUG}/orders`, {
          checkoutKey: `seed-kanchi-${String(i).padStart(4, '0')}-checkout`, items: cart, couponCode, paymentMethod: online ? 'online' : 'cod',
          customer: { name: person.name, phone: person.phone, email: person.email },
          address: { line1: `${person.house}, ${r.pick(c.streets)}`, city: c.city, stateCode: c.stateCode, postalCode: c.pin, landmark: r.chance(0.3) ? 'Near the temple tank' : undefined },
          note: r.chance(0.12) ? 'Please gift wrap — it is for my mother' : undefined,
        });
      } catch (e) {
        if (e instanceof SeedHttpError && e.code === 'INSUFFICIENT_STOCK') return;
        throw e;
      }
      if (couponCode === 'FLASH300') flash++;
      usedPhones.add(person.phone);
      const list = await owner.get<{ items: Doc[] }>(`/online-orders?q=${encodeURIComponent(res.number)}&limit=1`);
      st.id = list.items[0]!._id;
      st.online = online;
      st.total = res.totalMinor;
      st.lines = cart.length;
    });

    const utr = () => `UTR${r.int(310_000_000, 399_999_999)}`;
    if (target !== 'pending') step(hours(0.3), 'online payment', async () => {
      if (st.online) await accounts.post(`/online-orders/${st.id}/payment`, { method: r.pick(['upi', 'upi', 'bank'] as const), reference: utr() });
    });
    if (target === 'pending' || target === 'new') continue;
    if (target === 'cancel_new') {
      step(hours(2.5), 'cancel order', () => owner.post(`/online-orders/${st.id}/cancel`, { reason: r.pick(['Customer asked to cancel — ordered the wrong colour', 'Duplicate order placed by the customer']) }));
      continue;
    }
    step(hours(3), 'confirm order', () => ops.post(`/online-orders/${st.id}/confirm`));
    if (target === 'confirmed') continue;
    if (target === 'cancel_confirmed') {
      step(later(1, 10, 15), 'cancel order', () => owner.post(`/online-orders/${st.id}/cancel`, { reason: 'Customer changed plans before dispatch' }));
      step(later(2, 12), 'refund prepaid order', async () => {
        if (st.online) await owner.post(`/online-orders/${st.id}/refund-payment`, { method: 'upi', reference: utr() });
      });
      continue;
    }
    step(later(1, 11, 30), 'pack order', () => ops.post(`/online-orders/${st.id}/pack`));
    if (target === 'packed') continue;
    const [courier, awb] = r.pick(COURIERS);
    step(later(1, 17), 'ship order', () => ops.post(`/online-orders/${st.id}/ship`, { courierName: courier, awb: awb(4_410_000 + i * 137) }));
    if (target === 'shipped') continue;
    if (target === 'rto') {
      step(later(7, 12), 'returned to origin', () => owner.post(`/online-orders/${st.id}/rto`, { reason: r.pick(['Address not reachable; returned by courier', 'Customer refused delivery']), refundMethod: st.online ? 'upi' : undefined }));
      continue;
    }
    step(later(4, 13, 20), 'deliver order', () => ops.post(`/online-orders/${st.id}/deliver`, { codMethod: 'bank', reference: `COD remittance ${courier} week ${Math.ceil((31 + d) / 7)}` }));
    if (target === 'returned') {
      step(later(7, 15), 'customer return', async () => {
        const o = await owner.get<{ order: { lines: { qtyMilli: number }[] } }>(`/online-orders/${st.id}`);
        await owner.post(`/online-orders/${st.id}/return`, { lines: o.order.lines.map((l, index) => ({ index, qtyMilli: l.qtyMilli })), refundMethod: 'upi', reason: 'Colour looks different from the photo', restock: true });
      });
    }
  }

  // document library
  const folders = new Map<string, string>();
  const supplier = h.suppliers.get('Thirukachi Silk Weavers Co-operative Society')!._id;
  let agreement = '';
  let oldCard = '';
  h.at(h.day(-39, 15), 'document folders', async () => {
    for (const [name, color] of [['Supplier agreements', 'amber'], ['Staff records', 'sky'], ['Courier & logistics', 'emerald'], ['Tax & compliance', 'slate']] as const) {
      folders.set(name, (await owner.post<Doc>('/documents/folders', { name, color }))._id);
    }
    const old = await upload(owner, { folderId: folders.get('Courier & logistics')!, title: 'Courier rate card (2025)' }, 'courier-rates-2025.csv', 'text/csv', csv([['Zone', 'Up to 500 g (Rs)', 'Each extra 500 g (Rs)'], ['Within Tamil Nadu', '45', '25'], ['South India', '60', '35'], ['Rest of India', '85', '50']]));
    oldCard = old._id;
  });
  h.at(h.day(-36, 16), 'supplier agreement', async () => {
    const d = await upload(owner, { entityType: 'supplier', entityId: supplier, folderId: folders.get('Supplier agreements')!, title: 'Weaving supply agreement', note: 'Signed copy; renew every financial year' }, 'weaving-supply-agreement.pdf', 'application/pdf', pdf('Weaving supply agreement — draft for signature', [
      'Between Kalanjiyam Handlooms Private Limited and Thirukachi Silk Weavers Co-operative Society.',
      'Scope: supply of handwoven Kanchipuram silk and soft silk sarees to agreed designs.',
      'Lead time: 21 days from purchase order. Payment: 30 days from goods receipt.',
      'Quality: sarees are checked at our studio; defective pieces are returned within 7 days.',
      'This is sample data generated for a demo organisation.',
    ]));
    agreement = d._id;
  });
  h.at(h.day(-34, 11), 'offer letters', async () => {
    for (const name of ['Prakash Elumalai', 'Tamilselvi Ganesan']) {
      await upload(owner, { entityType: 'employee', entityId: h.employees.get(name)!._id, folderId: folders.get('Staff records')!, title: `Offer letter — ${name}` }, `offer-letter-${name.split(' ')[0]!.toLowerCase()}.pdf`, 'application/pdf', pdf(`Offer letter — ${name}`, [
        `Dear ${name.split(' ')[0]},`, 'We are pleased to offer you a position at Kanchi Kalanjiyam, Kanchipuram.',
        'Your designation, salary and joining date are as recorded in the employee profile.', 'Please sign and return a copy of this letter.', 'This is sample data generated for a demo organisation.',
      ]));
    }
    await upload(owner, { entityType: 'employee', entityId: h.employees.get('Divya Ramanathan')!._id, folderId: folders.get('Staff records')!, title: 'Joining checklist' }, 'joining-checklist.txt', 'text/plain', text('Joining checklist\n\n- Signed offer letter received\n- Bank details for salary recorded\n- Storefront and app login created\n- Dispatch process walkthrough done\n'));
  });
  h.at(h.day(-30, 12), 'rate card', async () => {
    await upload(owner, { folderId: folders.get('Courier & logistics')!, title: 'Courier rate card (2026)', note: 'Negotiated rates for parcels up to 2 kg' }, 'courier-rates-2026.csv', 'text/csv', csv([['Zone', 'Up to 500 g (Rs)', 'Each extra 500 g (Rs)'], ['Within Tamil Nadu', '42', '22'], ['South India', '55', '30'], ['Rest of India', '78', '45']]));
    await owner.req('DELETE', `/documents/${oldCard}`);
  });
  h.at(h.day(-26, 15), 'care guide', async () => {
    await upload(owner, { entityType: 'product', entityId: h.products.get('Kanchipuram bridal silk — heavy zari, arakku red')!._id, title: 'Care guide for silk sarees' }, 'silk-care-guide.pdf', 'application/pdf', pdf('Caring for your Kanchipuram silk', [
      'Dry clean only. Do not wring or soak.', 'Store wrapped in muslin, away from direct sunlight.', 'Refold every two to three months to protect the zari along the folds.', 'Air the saree for an hour after wearing before storing.',
    ]));
  });
  h.at(h.day(-20, 17), 'compliance checklist', async () => {
    await upload(owner, { folderId: folders.get('Tax & compliance')!, title: 'Monthly GST filing checklist' }, 'gst-filing-checklist.txt', 'text/plain', text('Monthly GST filing checklist\n\n1. Export the sales register and credit notes from Reports.\n2. Reconcile COD remittances with courier statements.\n3. Match purchase bills with supplier invoices.\n4. Share the working file with the tax consultant by the 8th.\n'));
  });
  h.at(h.day(-12, 10, 30), 'agreement v2', async () => {
    await postRaw(owner, `/documents/${agreement}/versions`, pdf('Weaving supply agreement — signed', [
      'Between Kalanjiyam Handlooms Private Limited and Thirukachi Silk Weavers Co-operative Society.',
      'Scope: supply of handwoven Kanchipuram silk and soft silk sarees to agreed designs.',
      'Lead time: 21 days from purchase order. Payment: 30 days from goods receipt.',
      'Signed by both parties. This is sample data generated for a demo organisation.',
    ]), 'application/pdf', 'weaving-supply-agreement-signed.pdf');
  });
}

function upload(api: Api, meta: Record<string, string | undefined>, fileName: string, mime: string, data: Uint8Array) {
  const q = new URLSearchParams(Object.entries(meta).filter((e): e is [string, string] => Boolean(e[1])));
  return postRaw<Doc>(api, `/documents?${q}`, data, mime, fileName);
}

const text = (s: string) => new Uint8Array(Buffer.from(s, 'utf8'));
const csv = (rows: string[][]) => text(`${rows.map((r) => r.join(',')).join('\n')}\n`);

/** A small, valid one-page PDF with plain text lines. */
export function pdf(title: string, lines: string[]): Uint8Array {
  const esc = (s: string) => s.replace(/[—–]/g, '-').replace(/[^\x20-\x7e]/g, '').replace(/[\\()]/g, (c) => `\\${c}`);
  const body = ['BT', '/F1 16 Tf', '56 780 Td', `(${esc(title)}) Tj`, '/F1 11 Tf', '0 -30 Td', ...lines.flatMap((l) => [`(${esc(l)}) Tj`, '0 -18 Td']), 'ET'].join('\n');
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(body, 'latin1')} >>\nstream\n${body}\nendstream`,
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(Buffer.byteLength(out, 'latin1'));
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(out, 'latin1'));
}
