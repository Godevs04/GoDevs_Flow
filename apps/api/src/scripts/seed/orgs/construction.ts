import { setClock } from '../clock';
import type { Doc, H, OrgSpec, ProductSpec } from '../types';
import { rs, units } from '../types';

const mat = (name: string, cat: string, unit: string, cost: number, gst: number, hsn: string, open: number): ProductSpec => ({ name, cat, unit, cost, price: 0, gst, hsn, kind: 'raw_material', open, w: 0, incl: false, reorder: Math.round(open / 5) });

/** A builder in Erode with two live sites (a residence and a textile warehouse) and one finished job. */
export const bhavani: OrgSpec = {
  key: 'bhavani', seed: 909, name: 'Bhavani Builders', legalName: 'Bhavani Builders & Developers', industry: 'construction', plan: 'enterprise',
  modules: ['pos', 'purchasing', 'accounting', 'hrm', 'payroll', 'construction'],
  ownerEmail: 'owner@bhavani.demo', ownerName: 'Ramasamy Gounder', phone: '0424 2258 410', email: 'office@bhavani.demo', pan: 'AAGFB5321K', gstin: '33AAGFB5321K1Z3',
  address: { line1: '48, Perundurai Road', line2: 'Near Collectorate', city: 'Erode', state: 'Tamil Nadu', postalCode: '638011' },
  upiId: 'bhavanibuilders@okicici', invoiceTerms: 'Payable within 10 days of the milestone being reached. Works contract service; quantities as per measurement sheet.',
  mainBranchName: 'Erode office & central store',
  branches: [],
  staff: [
    { name: 'Arun Prakash', email: 'pm@bhavani.demo', role: 'project_manager', branches: 'all' },
    { name: 'Karthikeyan S', email: 'site@bhavani.demo', role: 'site_engineer', branches: 'all' },
    { name: 'Revathi M', email: 'accounts@bhavani.demo', role: 'accountant', branches: 'all' },
    { name: 'Saravanan P', email: 'stores@bhavani.demo', role: 'inventory_manager', branches: 'all' },
  ],
  sellBranch: 'MAIN', sellWarehouse: 'MAIN-ST', buyWarehouse: 'MAIN-ST', cashier: 'owner@bhavani.demo',
  categories: ['Cement', 'Steel', 'Aggregates & masonry', 'Hardware'],
  products: [
    mat('OPC 53 grade cement', 'Cement', 'bag', 385, 28, '25232930', 600),
    mat('PPC cement', 'Cement', 'bag', 360, 28, '25232930', 300),
    mat('TMT bar Fe550 8 mm', 'Steel', 'kg', 63, 18, '72142090', 3000),
    mat('TMT bar Fe550 12 mm', 'Steel', 'kg', 61, 18, '72142090', 5000),
    mat('TMT bar Fe550 16 mm', 'Steel', 'kg', 61, 18, '72142090', 3000),
    mat('Binding wire', 'Steel', 'kg', 78, 18, '72171010', 300),
    mat('M-sand (concrete)', 'Aggregates & masonry', 'cft', 58, 5, '25059000', 3000),
    mat('P-sand (plastering)', 'Aggregates & masonry', 'cft', 68, 5, '25059000', 1500),
    mat('Blue metal 20 mm', 'Aggregates & masonry', 'cft', 48, 5, '25171010', 2500),
    mat('Red brick (chamber)', 'Aggregates & masonry', 'nos', 9.5, 12, '69041000', 20000),
    mat('Solid block 6 inch', 'Aggregates & masonry', 'nos', 42, 18, '68101190', 3000),
    mat('Waterproofing compound', 'Hardware', 'kg', 160, 18, '38244090', 200),
    mat('PVC pipe 4 inch (6 m)', 'Hardware', 'nos', 920, 18, '39172390', 60),
    mat('Shuttering plywood 12 mm', 'Hardware', 'sheet', 1450, 18, '44123900', 80),
  ],
  customers: [
    { name: 'Dr. K. Senthilkumar', phone: '9842712345', city: 'Erode', credit: 1_500_000, creditDays: 10 },
    { name: 'Sri Murugan Textiles', gstin: '33AAKFS6612Q1Z9', phone: '0424 2531 777', city: 'Perundurai', credit: 3_500_000, creditDays: 15, group: 'Commercial' },
    { name: 'Kumaran Weaving Mills', gstin: '33AAECK7710R1Z2', phone: '0424 2242 909', city: 'Chithode', credit: 500_000, creditDays: 15, group: 'Commercial' },
  ],
  suppliers: [
    { name: 'Annai Cement Agencies', gstin: '33AAPFA1201C1Z5', city: 'Erode', state: 'Tamil Nadu', terms: 15, supplies: ['Cement'] },
    { name: 'Bharathi Steels', gstin: '33AABFB2202D1Z3', city: 'Erode', state: 'Tamil Nadu', terms: 21, supplies: ['Steel'] },
    { name: 'Chitra Bricks & Blue Metals', gstin: '33AAHFC3303E1Z1', city: 'Bhavani', state: 'Tamil Nadu', terms: 15, supplies: ['Aggregates & masonry'] },
    { name: 'Kongu Hardware & Pipes', gstin: '33AAKFK4404F1Z9', city: 'Erode', state: 'Tamil Nadu', terms: 30, supplies: ['Hardware'] },
    { name: 'Sakthi PEB Structures', gstin: '33AAMCS5505G1Z7', city: 'Coimbatore', state: 'Tamil Nadu', terms: 30, supplies: [] },
    { name: 'Selvam Plumbing Works', gstin: '33AAQFS6606H1Z5', city: 'Erode', state: 'Tamil Nadu', terms: 15, supplies: [] },
    { name: 'Thangaraj Labour Contractor', city: 'Erode', state: 'Tamil Nadu', terms: 7, supplies: [] },
    { name: 'Velmurugan Shuttering Works', gstin: '33AARFV7707J1Z3', city: 'Erode', state: 'Tamil Nadu', terms: 15, supplies: [] },
    { name: 'Vinayaga Electricals', gstin: '33AASFV8808K1Z1', city: 'Erode', state: 'Tamil Nadu', terms: 21, supplies: [] },
  ],
  employees: [
    { name: 'Arun Prakash', designation: 'Project manager', department: 'Projects', ctc: 72_000, joined: '2018-06-01', gender: 'male' },
    { name: 'Karthikeyan S', designation: 'Site engineer', department: 'Projects', ctc: 38_000, joined: '2021-02-15', gender: 'male' },
    { name: 'Pradeep Kumar R', designation: 'Site engineer', department: 'Projects', ctc: 36_000, joined: '2022-07-11', gender: 'male' },
    { name: 'Meena R', designation: 'Quantity surveyor', department: 'Planning', ctc: 42_000, joined: '2020-09-01', gender: 'female' },
    { name: 'Revathi M', designation: 'Accounts executive', department: 'Accounts', ctc: 30_000, joined: '2021-11-08', gender: 'female' },
    { name: 'Saravanan P', designation: 'Storekeeper', department: 'Stores', ctc: 22_000, joined: '2023-01-16', gender: 'male' },
    { name: 'Muthusamy K', designation: 'Site supervisor', department: 'Projects', ctc: 26_000, joined: '2019-04-22', gender: 'male' },
    { name: 'Jayakumar V', designation: 'Driver', department: 'Logistics', ctc: 18_000, joined: '2024-03-04', gender: 'male' },
  ],
  capital: 9_000_000,
  expenses: [
    { day: -30, code: '6100', payee: 'K. Palanisamy (landlord)', amount: 32_000, method: 'bank', note: 'Office rent — Perundurai Road', tax: 0 },
    { day: -26, code: '6200', payee: 'TANGEDCO', amount: 6_840, method: 'upi', note: 'Office and central store power', tax: 0 },
    { day: -16, code: '6300', payee: 'Indian Oil — Erode', amount: 18_400, method: 'card', note: 'Diesel — site vehicle and generator', tax: 0 },
    { day: -9, code: '6700', payee: 'Sri Ganapathy Engineering', amount: 14_160, method: 'cash', note: 'Concrete mixer repair', tax: 2_160 },
  ],
  extra: constructionHistory,
};

type Phase = [name: string, start: number, end: number];

async function constructionHistory(h: H) {
  const { owner } = h;
  const pm = h.user('pm@bhavani.demo');
  const site = h.user('site@bhavani.demo');
  const accounts = h.user('accounts@bhavani.demo');
  const branchId = h.branch.get('MAIN')!;
  const central = h.wh.get('MAIN-ST')!;
  const pid = (n: string) => h.products.get(n)!._id;
  const sup = (n: string) => h.suppliers.get(n)!._id;
  const cust = (n: string) => h.customers.get(n)!._id;
  const emp = (n: string) => ({ kind: 'employee' as const, id: h.employees.get(n)!._id });
  const iso = (d: number) => h.day(d, 12).toISOString().slice(0, 10);
  const working = (d: number) => h.day(d, 12).getDay() !== 0;
  const step = (base: Date, minutes: number) => setClock(new Date(base.getTime() + minutes * 60_000));

  const P: Record<string, { id: string; code: string; site: string; ms: Record<string, string>; tasks: Record<string, string> }> = {};

  // ---------------------------------------------------------------- projects, sites, milestones and tasks
  const project = (key: string, at: number, body: Record<string, unknown>, milestones: [string, number, number][], tasks: [string, string, string, number | null, string, number?][]) => {
    h.at(h.day(at, 10), `project ${key}`, async () => {
      const p = await pm.post<Doc & { code: string }>('/projects', { branchId, kind: 'construction', status: 'active', manager: emp('Arun Prakash'), ...body });
      P[key] = { id: p._id, code: p.code, site: '', ms: {}, tasks: {} };
      for (const [name, due, amount] of milestones) {
        const m = await pm.post<Doc>(`/projects/${p._id}/milestones`, { name, dueDate: iso(due), amountMinor: rs(amount) });
        P[key]!.ms[name] = m._id;
      }
      for (const [title, who, status, due, priority, est] of tasks) {
        const t = await pm.post<Doc>(`/projects/${p._id}/tasks`, { title, assignee: emp(who), status, dueDate: due == null ? undefined : iso(due), priority, estimateHoursMilli: est ? units(est) : undefined });
        P[key]!.tasks[title] = t._id;
      }
      if (body.withSite !== false) {
        const s = await pm.post<{ site: { warehouseId: string } }>(`/construction/projects/${p._id}/site`, { address: body.siteAddress, city: body.siteCity });
        P[key]!.site = s.site.warehouseId;
      }
    });
  };

  project('res', -47, {
    name: 'Residence for Dr. K. Senthilkumar, Thindal', code: 'BB-2611', customerId: cust('Dr. K. Senthilkumar'), startDate: iso(-46), endDate: iso(240),
    budget: { labourMinor: rs(1_400_000), materialMinor: rs(3_800_000), subcontractMinor: rs(1_200_000), expenseMinor: rs(400_000) }, contractValueMinor: rs(7_800_000),
    description: 'G+1 residence, 3,200 sq ft built-up, RCC framed structure with brick infill. Drawings rev C.', siteAddress: 'Plot 14, Vasavi Nagar, Thindal', siteCity: 'Erode',
  }, [
    ['Advance on agreement', -46, 780_000], ['Foundation & plinth', -22, 1_170_000], ['Ground floor roof slab', 12, 1_560_000],
    ['First floor roof slab', 60, 1_560_000], ['Brickwork & plastering', 130, 1_170_000], ['Finishing & handover', 240, 1_560_000],
  ], [
    ['Soil test & structural drawing approval', 'Arun Prakash', 'done', -40, 'high', 12],
    ['Footing excavation & PCC', 'Karthikeyan S', 'done', -38, 'normal', 30],
    ['Footings & column starters', 'Karthikeyan S', 'done', -30, 'normal', 40],
    ['Plinth beam & DPC', 'Karthikeyan S', 'done', -24, 'normal', 32],
    ['Ground floor columns', 'Muthusamy K', 'done', -14, 'normal', 36],
    ['Ground floor brickwork', 'Muthusamy K', 'in_progress', 4, 'normal', 60],
    ['GF roof slab — shuttering & reinforcement', 'Karthikeyan S', 'in_progress', 6, 'high', 48],
    ['GF roof slab — concrete pour (RMC booking)', 'Karthikeyan S', 'todo', 10, 'urgent', 16],
    ['Electrical conduit layout for GF slab', 'Meena R', 'review', 3, 'high', 10],
    ['Plumbing sleeves & concealed lines — GF', 'Muthusamy K', 'todo', 8, 'normal', 20],
    ['Client walkthrough — tile & colour selection', 'Arun Prakash', 'todo', -2, 'normal', 4],
    ['First floor column layout check', 'Meena R', 'todo', 25, 'low', 6],
  ]);
  project('wh', -44, {
    name: 'Warehouse for Sri Murugan Textiles, SIPCOT Perundurai', code: 'BB-2612', customerId: cust('Sri Murugan Textiles'), startDate: iso(-42), endDate: iso(140),
    budget: { labourMinor: rs(1_600_000), materialMinor: rs(6_200_000), subcontractMinor: rs(3_800_000), expenseMinor: rs(600_000) }, contractValueMinor: rs(14_200_000),
    description: '12,000 sq ft pre-engineered steel warehouse with RCC footings, plinth and trimix flooring.', siteAddress: 'Plot B-27, SIPCOT Industrial Growth Centre', siteCity: 'Perundurai',
  }, [
    ['Mobilisation advance', -43, 1_420_000], ['Excavation & footings', -14, 2_130_000], ['Pedestals & plinth beam', 6, 2_130_000],
    ['PEB structure erection', 55, 4_260_000], ['Trimix flooring', 110, 2_840_000], ['Handover', 140, 1_420_000],
  ], [
    ['Site survey & column grid marking', 'Pradeep Kumar R', 'done', -38, 'high', 10],
    ['Excavation for 28 footings', 'Pradeep Kumar R', 'done', -30, 'normal', 40],
    ['Footing PCC & reinforcement', 'Pradeep Kumar R', 'done', -21, 'normal', 50],
    ['Footing & pedestal concrete', 'Pradeep Kumar R', 'done', -13, 'normal', 40],
    ['Anchor bolt fixing — PEB templates', 'Meena R', 'in_progress', 2, 'urgent', 16],
    ['Plinth beam', 'Muthusamy K', 'in_progress', 7, 'high', 36],
    ['Blockwork — office & toilet block', 'Muthusamy K', 'in_progress', 15, 'normal', 40],
    ['PEB shop drawings approval', 'Arun Prakash', 'review', 1, 'high', 8],
    ['EB HT connection application follow-up', 'Arun Prakash', 'todo', 20, 'normal', 6],
    ['Trimix flooring — subcontractor quotes', 'Meena R', 'todo', 30, 'low', 6],
  ]);
  project('wall', -50, {
    name: 'Compound wall & gate, Kumaran Weaving Mills', code: 'BB-2608', customerId: cust('Kumaran Weaving Mills'), startDate: iso(-48), endDate: iso(-24),
    budget: { labourMinor: rs(180_000), materialMinor: rs(0), subcontractMinor: rs(0), expenseMinor: rs(40_000) }, contractValueMinor: rs(640_000),
    description: '210 m compound wall in solid block with MS gate; client supplied blocks and cement.', withSite: false,
  }, [['Completion & handover', -24, 640_000]], [
    ['Wall alignment & footing', 'Muthusamy K', 'done', -42, 'normal', 12],
    ['Blockwork & coping', 'Muthusamy K', 'done', -30, 'normal', 30],
    ['MS gate fabrication & fixing', 'Muthusamy K', 'done', -25, 'normal', 10],
  ]);

  // ---------------------------------------------------------------- billing milestones to the clients
  const bill = (key: string, ms: string, completeAt: number, billAt: number, paid: number, ref?: string) => {
    h.at(h.day(completeAt, 10, 30), `milestone ${ms}`, () => pm.post(`/projects/${P[key]!.id}/milestones/${P[key]!.ms[ms]}/complete`));
    h.at(h.day(billAt, 11), `bill ${ms}`, () => pm.post(`/projects/${P[key]!.id}/milestones/${P[key]!.ms[ms]}/bill`, { payments: paid ? [{ method: 'bank', amountMinor: rs(paid), reference: ref }] : [] }));
  };
  bill('res', 'Advance on agreement', -46, -46, 920_400, 'NEFT-SBI-118276');
  bill('wh', 'Mobilisation advance', -43, -43, 1_675_600, 'RTGS-HDFC-55021');
  bill('wall', 'Completion & handover', -24, -23, 755_200, 'NEFT-IOB-31207');
  bill('res', 'Foundation & plinth', -22, -21, 800_000, 'NEFT-SBI-121904');
  bill('wh', 'Excavation & footings', -14, -13, 0);
  // a payment received later against the outstanding foundation bill
  h.at(h.day(-6, 12), 'customer receipt', async () => {
    const c = await owner.get<{ customer: { balanceMinor: number } }>(`/customers/${cust('Dr. K. Senthilkumar')}`);
    const due = c.customer.balanceMinor ?? 0;
    if (due > 0) await accounts.post(`/customers/${cust('Dr. K. Senthilkumar')}/receipts`, { amountMinor: due, method: 'bank', reference: 'NEFT-SBI-123388', note: 'Balance of foundation bill', branchId });
  });
  h.at(h.day(-22, 18), 'close wall project', () => pm.patch(`/projects/${P.wall!.id}`, { status: 'completed' }));

  // ---------------------------------------------------------------- project expenses
  const expense = (key: string, d: number, code: string, payee: string, amount: number, tax: number, method: string, note: string) =>
    h.at(h.day(d, 16), 'project expense', () => accounts.post(`/projects/${P[key]!.id}/expenses`, { date: iso(d), accountId: h.accounts.get(code), payee, amountMinor: rs(amount), taxMinor: rs(tax), method, note }));
  expense('res', -45, '6500', 'Geo-Tech Soil Labs, Coimbatore', 21_240, 3_240, 'bank', 'Soil investigation — 2 bore holes');
  expense('res', -41, '6500', 'Mani Earth Movers', 28_000, 0, 'cash', 'JCB hire for footing excavation — 14 hours');
  expense('wh', -41, '6500', 'Mani Earth Movers', 96_000, 0, 'bank', 'JCB & tipper hire — excavation for 28 footings');
  expense('wh', -39, '6200', 'TANGEDCO', 14_500, 0, 'bank', 'Temporary EB connection — deposit and first bill');
  expense('wall', -40, '6300', 'Erode Transport Co.', 8_600, 0, 'cash', 'Gate and steel transport to Chithode');
  expense('res', -20, '6500', 'Sri Lakshmi Water Supply', 7_200, 0, 'cash', 'Water tankers for curing — 12 loads');
  expense('wh', -20, '6500', 'Sri Lakshmi Water Supply', 12_000, 0, 'cash', 'Water tankers — footing curing');
  expense('wh', -8, '6300', 'Erode Transport Co.', 9_800, 0, 'upi', 'Anchor bolt templates from Coimbatore');

  // ---------------------------------------------------------------- material requests → PO / transfer → receipt at site
  type Line = [string, number];
  const req = (key: string, d: number, lines: Line[], note?: string) => {
    const ref = { id: '' };
    h.at(h.day(d, 9, 15), 'material request', async () => {
      const m = await site.post<Doc>('/construction/material-requests', { projectId: P[key]!.id, requiredBy: iso(d + 2), note, lines: lines.map(([n, q]) => ({ productId: pid(n), qtyMilli: units(q) })) });
      ref.id = m._id;
    });
    return ref;
  };
  const approve = (ref: { id: string }, d: number) => h.at(h.day(d, 11), 'approve request', () => pm.post(`/construction/material-requests/${ref.id}/approve`, {}));
  const viaPo = (ref: { id: string }, key: string, d: number, supplier: string, lines: [string, number, number][], grnDay: number | null, invoice: string) => {
    h.at(h.day(d, 12, 30), 'request → PO', async () => {
      const r = await pm.post<{ document: Doc & { status: string } }>(`/construction/material-requests/${ref.id}/fulfil`, { via: 'purchase_order', supplierId: sup(supplier), expectedDate: iso(grnDay ?? d + 3), lines: lines.map(([n, q, price]) => ({ productId: pid(n), qtyMilli: units(q), unitPriceMinor: rs(price) })) });
      const po = r.document;
      if (po.status === 'pending_approval') {
        step(h.day(d, 12, 30), 90);
        await owner.post(`/purchase-orders/${po._id}/approve`);
      }
      if (grnDay == null) return;
      setClock(h.day(grnDay, 15, 10));
      await site.post('/purchases', { supplierId: sup(supplier), branchId, warehouseId: P[key]!.site, purchaseOrderId: po._id, supplierInvoiceNo: invoice, supplierInvoiceDate: iso(grnDay), lines: lines.map(([n, q, price]) => ({ productId: pid(n), qtyMilli: units(q), unitPriceMinor: rs(price) })) });
    });
  };
  const viaTransfer = (ref: { id: string }, key: string, d: number, lines: Line[], receiveDay: number | null) => {
    h.at(h.day(d, 13), 'request → transfer', async () => {
      const r = await pm.post<{ document: Doc }>(`/construction/material-requests/${ref.id}/fulfil`, { via: 'transfer', fromWarehouseId: central, lines: lines.map(([n, q]) => ({ productId: pid(n), qtyMilli: units(q) })) });
      if (receiveDay == null) return;
      setClock(h.day(receiveDay, 10, 30));
      await site.post(`/stock/transfers/${r.document._id}/receive`);
      step(h.day(receiveDay, 10, 30), 20);
      await pm.post(`/construction/material-requests/${ref.id}/close`, {}).catch(() => undefined);
    });
  };

  let r = req('res', -46, [['TMT bar Fe550 12 mm', 2500], ['TMT bar Fe550 8 mm', 800], ['Binding wire', 60]], 'Footing and column starter steel');
  approve(r, -46);
  viaPo(r, 'res', -45, 'Bharathi Steels', [['TMT bar Fe550 12 mm', 2500, 61], ['TMT bar Fe550 8 mm', 800, 63], ['Binding wire', 60, 78]], -43, 'BS/2611');
  r = req('res', -45, [['OPC 53 grade cement', 150], ['M-sand (concrete)', 600], ['Blue metal 20 mm', 500]], 'Footing PCC and concrete');
  approve(r, -45);
  viaPo(r, 'res', -45, 'Annai Cement Agencies', [['OPC 53 grade cement', 150, 385]], -44, 'ACA/7781');
  viaPo(r, 'res', -45, 'Chitra Bricks & Blue Metals', [['M-sand (concrete)', 600, 58], ['Blue metal 20 mm', 500, 48]], -44, 'CBM/1204');
  r = req('wh', -42, [['TMT bar Fe550 16 mm', 3000], ['TMT bar Fe550 12 mm', 2000], ['OPC 53 grade cement', 200]], 'Footings — 28 nos');
  approve(r, -42);
  viaPo(r, 'wh', -42, 'Bharathi Steels', [['TMT bar Fe550 16 mm', 3000, 61], ['TMT bar Fe550 12 mm', 2000, 61]], -40, 'BS/2640');
  viaPo(r, 'wh', -42, 'Annai Cement Agencies', [['OPC 53 grade cement', 200, 383]], -40, 'ACA/7802');
  r = req('res', -36, [['Red brick (chamber)', 8000], ['OPC 53 grade cement', 100]], 'Plinth brickwork');
  approve(r, -36);
  viaTransfer(r, 'res', -36, [['Red brick (chamber)', 8000], ['OPC 53 grade cement', 100]], -35);
  r = req('wh', -30, [['Blue metal 20 mm', 900], ['M-sand (concrete)', 700], ['OPC 53 grade cement', 150]], 'Footing concrete');
  approve(r, -30);
  viaTransfer(r, 'wh', -30, [['Blue metal 20 mm', 900], ['M-sand (concrete)', 700], ['OPC 53 grade cement', 150]], -29);
  const rejected = req('wh', -26, [['Shuttering plywood 12 mm', 40]], 'Pedestal shuttering');
  h.at(h.day(-25, 10), 'reject request', () => pm.post(`/construction/material-requests/${rejected.id}/reject`, { note: 'Shuttering is in Velmurugan’s scope — use their ply' }));
  r = req('res', -20, [['TMT bar Fe550 8 mm', 600], ['OPC 53 grade cement', 120], ['Shuttering plywood 12 mm', 20]], 'GF columns and slab prep');
  approve(r, -20);
  viaTransfer(r, 'res', -20, [['TMT bar Fe550 8 mm', 600], ['OPC 53 grade cement', 120], ['Shuttering plywood 12 mm', 20]], -19);
  r = req('wh', -18, [['Solid block 6 inch', 2500], ['OPC 53 grade cement', 100]], 'Office block masonry');
  approve(r, -18);
  viaPo(r, 'wh', -17, 'Chitra Bricks & Blue Metals', [['Solid block 6 inch', 2500, 42]], -16, 'CBM/1288');
  viaPo(r, 'wh', -15, 'Annai Cement Agencies', [['OPC 53 grade cement', 100, 388]], -13, 'ACA/7899');
  r = req('wh', -7, [['TMT bar Fe550 12 mm', 1000]], 'Plinth beam steel');
  approve(r, -7);
  viaPo(r, 'wh', -7, 'Bharathi Steels', [['TMT bar Fe550 12 mm', 1000, 62]], -5, 'BS/2702');
  r = req('res', -6, [['Waterproofing compound', 80], ['PVC pipe 4 inch (6 m)', 20]], 'Sunken slab waterproofing and drain lines');
  approve(r, -6);
  viaPo(r, 'res', -5, 'Kongu Hardware & Pipes', [['Waterproofing compound', 80, 160], ['PVC pipe 4 inch (6 m)', 20, 915]], null, '');
  r = req('res', -1, [['Red brick (chamber)', 6000]], 'GF brickwork — second lot');
  approve(r, -1);
  req('wh', -2, [['TMT bar Fe550 16 mm', 1500]], 'Pedestal extension for mezzanine — awaiting drawing');

  // ---------------------------------------------------------------- consumption at site (real stock issues charged to the project)
  const use = (key: string, d: number, activity: string, lines: Line[]) =>
    h.at(h.day(d, 18), 'site issue', () => site.post('/construction/issues', { projectId: P[key]!.id, date: iso(d), activity, lines: lines.map(([n, q]) => ({ productId: pid(n), qtyMilli: units(q) })) }));
  use('res', -42, 'Footing PCC', [['OPC 53 grade cement', 40], ['M-sand (concrete)', 100], ['Blue metal 20 mm', 130]]);
  use('res', -40, 'Footing reinforcement', [['TMT bar Fe550 12 mm', 900], ['TMT bar Fe550 8 mm', 200], ['Binding wire', 15]]);
  use('res', -38, 'Footing concrete', [['OPC 53 grade cement', 60], ['M-sand (concrete)', 130], ['Blue metal 20 mm', 200]]);
  use('res', -33, 'Column starters', [['TMT bar Fe550 12 mm', 600], ['TMT bar Fe550 8 mm', 150], ['Binding wire', 12]]);
  use('res', -31, 'Plinth brickwork', [['Red brick (chamber)', 3500], ['OPC 53 grade cement', 40], ['M-sand (concrete)', 100]]);
  use('res', -27, 'Plinth beam', [['TMT bar Fe550 12 mm', 400], ['TMT bar Fe550 8 mm', 120], ['OPC 53 grade cement', 50], ['M-sand (concrete)', 80], ['Blue metal 20 mm', 100], ['Binding wire', 10]]);
  use('res', -18, 'Ground floor columns', [['TMT bar Fe550 12 mm', 450], ['TMT bar Fe550 8 mm', 200], ['OPC 53 grade cement', 30], ['Binding wire', 10]]);
  use('res', -15, 'Ground floor brickwork', [['Red brick (chamber)', 3000], ['OPC 53 grade cement', 45], ['M-sand (concrete)', 80]]);
  use('res', -11, 'GF slab shuttering & rebar', [['Shuttering plywood 12 mm', 8], ['TMT bar Fe550 8 mm', 300], ['Binding wire', 10]]);
  use('res', -8, 'Ground floor brickwork', [['Red brick (chamber)', 1200], ['OPC 53 grade cement', 25], ['M-sand (concrete)', 50]]);
  use('res', -3, 'Lintel beams', [['OPC 53 grade cement', 20], ['TMT bar Fe550 8 mm', 100], ['M-sand (concrete)', 40], ['Blue metal 20 mm', 50]]);
  use('wh', -28, 'Footing PCC', [['OPC 53 grade cement', 45], ['M-sand (concrete)', 120], ['Blue metal 20 mm', 180]]);
  use('wh', -25, 'Footing reinforcement', [['TMT bar Fe550 16 mm', 1200], ['TMT bar Fe550 12 mm', 600]]);
  use('wh', -22, 'Footing concrete', [['OPC 53 grade cement', 80], ['M-sand (concrete)', 180], ['Blue metal 20 mm', 300]]);
  use('wh', -18, 'Pedestal reinforcement', [['TMT bar Fe550 16 mm', 900], ['TMT bar Fe550 12 mm', 500]]);
  use('wh', -15, 'Pedestal concrete', [['OPC 53 grade cement', 60], ['M-sand (concrete)', 120], ['Blue metal 20 mm', 200]]);
  use('wh', -11, 'Plinth beam', [['TMT bar Fe550 12 mm', 400], ['OPC 53 grade cement', 50], ['M-sand (concrete)', 100], ['Blue metal 20 mm', 150]]);
  use('wh', -9, 'Office block masonry', [['Solid block 6 inch', 1200], ['OPC 53 grade cement', 30], ['M-sand (concrete)', 80]]);
  use('wh', -4, 'Office block masonry', [['Solid block 6 inch', 900], ['OPC 53 grade cement', 25], ['M-sand (concrete)', 60]]);

  // ---------------------------------------------------------------- daily labour register and progress reports
  const plans: Record<string, { from: number; to: number; phases: Phase[]; crews: (d: number) => [string, number, number][]; payable?: boolean }> = {
    res: {
      from: -45, to: 0,
      phases: [['Excavation', -45, -41], ['Footings', -42, -36], ['Column starters', -35, -32], ['Plinth beam & DPC', -31, -24], ['Ground floor columns', -22, -14], ['Ground floor brickwork', -17, 6], ['GF roof slab shuttering', -12, 8]],
      crews: (d) => (d < -36 ? [['mason', 2, 900], ['helper', 6, 600], ['bar_bender', 2, 900]] : d < -20 ? [['mason', 3, 900], ['helper', 6, 600], ['bar_bender', 2, 900]] : [['mason', 4, 950], ['helper', 7, 620], ['carpenter', 3, 950], ['bar_bender', 2, 900]]),
    },
    wh: {
      from: -40, to: 0, payable: true,
      phases: [['Excavation', -40, -30], ['Footing PCC & rebar', -29, -21], ['Footings & pedestals', -23, -12], ['Plinth beam', -11, 7], ['Office block masonry', -9, 15]],
      crews: (d) => (d < -30 ? [['helper', 10, 600], ['operator', 1, 1200]] : d < -12 ? [['mason', 4, 900], ['helper', 10, 600], ['bar_bender', 3, 900]] : [['mason', 5, 950], ['helper', 8, 620], ['bar_bender', 2, 900], ['welder', 1, 1000]]),
    },
    wall: {
      from: -46, to: -25,
      phases: [['Footing', -46, -40], ['Blockwork', -40, -29], ['Coping & gate', -29, -25]],
      crews: () => [['mason', 2, 900], ['helper', 3, 600]],
    },
  };
  const rainy = new Set([-34, -33, -19, -10]);
  for (const [key, plan] of Object.entries(plans)) {
    for (let d = plan.from; d <= plan.to; d++) {
      if (!working(d)) continue;
      const crew = plan.crews(d).map(([trade, n, wage]) => ({ trade, headcount: Math.max(1, n + h.r.int(-1, 1)), wageMinor: rs(wage) }));
      h.at(d === 0 ? h.today(0.6) : h.day(d, 18, 20), 'labour sheet', () => site.post('/construction/labour', {
        projectId: P[key]!.id, date: iso(d), lines: crew, method: plan.payable ? 'payable' : 'cash', supplierId: plan.payable ? sup('Thangaraj Labour Contractor') : undefined,
        note: plan.payable ? 'Thangaraj gang — weekly settlement' : undefined,
      }));
      if (key === 'wall') continue;
      const activities = plan.phases.filter(([, s]) => s <= d).map(([name, s, e]) => ({ name, percent: Math.max(0, Math.min(100, Math.round(((d - s + 1) / (e - s + 1)) * 20) * 5)) }));
      const weather = rainy.has(d) ? (d === -19 ? 'heavy_rain' : 'light_rain') : d % 5 === 0 ? 'cloudy' : 'sunny';
      h.at(d === 0 ? h.today(0.7) : h.day(d, 19, 10), 'progress report', () => site.post('/construction/dpr', {
        projectId: P[key]!.id, date: iso(d), weather, activities,
        notes: `${activities.filter((a) => a.percent < 100).map((a) => `${a.name} at ${a.percent}%`).join('; ') || 'Phase complete'}.`,
        hindrances: rainy.has(d) ? 'Rain from 2 pm — concreting deferred, curing only' : d === -16 && key === 'wh' ? 'Steel delivery delayed by half a day' : undefined,
      }));
    }
  }
  // the labour contractor is settled weekly
  for (const d of [-26, -19, -12, -5]) {
    h.at(h.day(d, 17, 45), 'labour contractor settlement', async () => {
      const s = await owner.get<{ supplier: { balanceMinor: number } }>(`/suppliers/${sup('Thangaraj Labour Contractor')}`);
      if (s.supplier.balanceMinor > 0) await accounts.post(`/suppliers/${sup('Thangaraj Labour Contractor')}/payments`, { amountMinor: s.supplier.balanceMinor, method: 'bank', reference: `NEFT${h.r.int(100000, 999999)}`, note: 'Weekly labour settlement — Thangaraj gang' });
    });
  }

  // ---------------------------------------------------------------- contractors: work orders, RA bills, retention, payments
  const C: Record<string, string> = {};
  const B: Record<string, string> = {};
  const wo = (name: string, key: string, d: number, supplier: string, scope: string, value: number) =>
    h.at(h.day(d, 15), 'work order', async () => {
      C[name] = (await pm.post<Doc>('/construction/contracts', { projectId: P[key]!.id, supplierId: sup(supplier), scope, valueMinor: rs(value), taxRate: 1800, retentionRate: 500 }))._id;
    });
  const ra = (name: string, bill: string, d: number, work: number, description: string) =>
    h.at(h.day(d, 12), 'RA bill', async () => {
      B[bill] = (await pm.post<Doc>(`/construction/contracts/${C[name]}/bills`, { date: iso(d), workDoneMinor: rs(work), description }))._id;
    });
  const approveRa = (bill: string, d: number) => h.at(h.day(d, 16), 'approve RA bill', () => pm.post(`/construction/ra-bills/${B[bill]}/approve`));
  const payC = (name: string, d: number, amount: number | 'all', reference: string) =>
    h.at(h.day(d, 11, 30), 'contractor payment', async () => {
      const list = await accounts.get<{ items: { _id: string; outstandingMinor: number }[] }>('/construction/contracts');
      const c = list.items.find((x) => x._id === C[name]);
      const amt = amount === 'all' ? c?.outstandingMinor ?? 0 : rs(amount);
      if (amt > 0) await accounts.post(`/construction/contracts/${C[name]}/payments`, { amountMinor: amt, method: 'bank', reference });
    });
  // TDS on contractor bills (194C): 1% for individuals/HUFs, 2% for others, above ₹30,000 a bill or
  // ₹1,00,000 a year. These are the organisation's settings, seeded with the rates current when this
  // demo was written — check them with your tax adviser before relying on them.
  h.at(h.day(-41, 10), 'TDS settings', () => owner.patch('/construction/settings', { tds194c: { enabled: true, individualRate: 100, otherRate: 200, singleThresholdMinor: rs(30_000), annualThresholdMinor: rs(1_00_000) } }));
  wo('shutter', 'res', -40, 'Velmurugan Shuttering Works', 'Centering & shuttering — columns, beams and slabs (G+1)', 680_000);
  wo('plumb', 'res', -9, 'Selvam Plumbing Works', 'Plumbing & sanitary — concealed lines and fixtures (G+1)', 340_000);
  wo('elec', 'wh', -30, 'Vinayaga Electricals', 'Electrical — LT panel, cabling and high-bay lighting', 960_000);
  wo('peb', 'wh', -28, 'Sakthi PEB Structures', 'PEB structure — design, supply and erection (12,000 sq ft)', 3_200_000);
  ra('shutter', 'sh1', -28, 210_000, 'Footings, column starters and plinth beam shuttering');
  approveRa('sh1', -27);
  payC('shutter', -26, 'all', 'NEFT-IOB-30871');
  ra('elec', 'el1', -16, 120_000, 'Earth pits and cable trenches');
  approveRa('el1', -15);
  payC('elec', -14, 'all', 'NEFT-IOB-31544');
  ra('shutter', 'sh2', -11, 185_000, 'Ground floor columns and slab shuttering — part');
  approveRa('sh2', -10);
  payC('shutter', -7, 100_000, 'NEFT-IOB-32010');
  ra('peb', 'pb1', -6, 800_000, 'Design, shop drawings and primary steel fabrication — 25%');
  approveRa('pb1', -5);
  payC('peb', -2, 500_000, 'RTGS-IOB-32266');
  ra('plumb', 'pl1', -3, 45_000, 'GF sleeves and sunken slab drain lines');
  // The plumbing order is amended for the extra first-floor toilet (the amendment is kept on the work order).
  h.at(h.day(-2, 17), 'work order revised', () => pm.post(`/construction/contracts/${C.plumb}/revise`, { valueMinor: rs(385_000), scope: 'Plumbing & sanitary — concealed lines and fixtures (G+1), incl. extra FF toilet', reason: 'Client added a first-floor toilet — rate as per BOQ' }));
  // An unregistered individual (no GSTIN, so no GST and no input credit) for curing and site clearance:
  // TDS is deducted at the individual rate once the bill crosses the limit.
  h.at(h.day(-20, 15, 20), 'work order (unregistered)', async () => {
    C.curing = (await pm.post<Doc>('/construction/contracts', { projectId: P.wh!.id, supplierId: sup('Thangaraj Labour Contractor'), scope: 'Curing, site clearance and debris removal', valueMinor: rs(90_000), taxRate: 0, retentionRate: 0, contractorType: 'individual_huf' }))._id;
  });
  ra('curing', 'cu1', -4, 42_000, 'Curing of footings and plinth; clearing of excavated earth');
  approveRa('cu1', -3);
  ra('shutter', 'sh3', -1, 95_000, 'GF slab shuttering — balance');

  // ---------------------------------------------------------------- timesheets of the project team (last three weeks)
  for (let d = -20; d <= -1; d++) {
    if (!working(d)) continue;
    h.at(h.day(d, 19, 40), 'timesheets', async () => {
      const t = (key: string, title: string) => P[key]!.tasks[title];
      const book = (key: string, who: string, hours: number, task?: string, note?: string) =>
        pm.post('/timesheets', { projectId: P[key]!.id, taskId: task, date: iso(d), person: emp(who), hoursMilli: units(hours), note });
      await book('res', 'Karthikeyan S', 6, t('res', d < -14 ? 'Ground floor columns' : 'GF roof slab — shuttering & reinforcement'));
      await book('res', 'Karthikeyan S', 2.5, t('res', 'Ground floor brickwork'));
      await book('wh', 'Pradeep Kumar R', 8.5, t('wh', d < -13 ? 'Footing & pedestal concrete' : 'Plinth beam'));
      await book('res', 'Muthusamy K', 4, t('res', 'Ground floor brickwork'));
      await book('wh', 'Muthusamy K', 4.5, t('wh', 'Blockwork — office & toilet block'));
      if (d % 2 === 0) await book('res', 'Meena R', 3, t('res', 'Electrical conduit layout for GF slab'), 'Measurement sheet and BBS');
      if (d % 2 !== 0) await book('wh', 'Meena R', 4, t('wh', 'Anchor bolt fixing — PEB templates'), 'Template check with PEB vendor drawings');
      if (d % 3 === 0) await book('wh', 'Arun Prakash', 2, t('wh', 'PEB shop drawings approval'));
    });
  }
}
