import { setClock } from '../clock';
import type { Doc, H, OrgSpec } from '../types';
import { rs } from '../types';

/**
 * A Coimbatore developer with two apartment projects (~80 units): an under-construction project
 * billed by construction milestones with GST, and a ready project the developer has configured as
 * GST-exempt. Leads arrive from walk-ins, portals and channel partners, go through site visits,
 * and some book: booking amounts, demand notes, receipts, agreements, one cancellation, and holds.
 */
export const kovaiprime: OrgSpec = {
  key: 'kovaiprime', seed: 1010, name: 'Kovai Prime Developers', legalName: 'Kovai Prime Developers Private Limited', industry: 'real-estate', plan: 'growth',
  modules: ['pos', 'purchasing', 'accounting', 'hrm', 'payroll', 'real-estate'],
  ownerEmail: 'owner@kovaiprime.demo', ownerName: 'R. Senthilnathan', phone: '0422 456 7788', email: 'sales@kovaiprime.demo', pan: 'AAGCK2468P', gstin: '33AAGCK2468P1Z5',
  address: { line1: '1042, Avinashi Road', line2: 'Peelamedu', city: 'Coimbatore', state: 'Tamil Nadu', postalCode: '641004' },
  upiId: 'kovaiprime@okhdfcbank', invoiceTerms: 'Payments by cheque/RTGS in favour of Kovai Prime Developers Pvt Ltd only. Interest as per the agreement for sale on delayed payments. Subject to Coimbatore jurisdiction.',
  mainBranchName: 'Avinashi Road sales office',
  branches: [],
  staff: [
    { name: 'Vinoth Raj', email: 'sales@kovaiprime.demo', role: 'sales_executive', branches: 'all' },
    { name: 'Shanthi Priya', email: 'crm@kovaiprime.demo', role: 'branch_manager', branches: 'all' },
    { name: 'Bala Murugan', email: 'accounts@kovaiprime.demo', role: 'accountant', branches: 'all' },
  ],
  sellBranch: 'MAIN', sellWarehouse: 'MAIN-ST', buyWarehouse: 'MAIN-ST', cashier: 'accounts@kovaiprime.demo',
  categories: ['Buyer upgrades'],
  products: [
    { name: 'Modular kitchen upgrade kit', cat: 'Buyer upgrades', price: 1_85_000, gst: 18, cost: 1_22_000, hsn: '94034000', open: 6, w: 0, incl: false },
    { name: 'Wardrobe upgrade kit (per bedroom)', cat: 'Buyer upgrades', price: 68_000, gst: 18, cost: 44_000, hsn: '94036000', open: 10, w: 0, incl: false },
  ],
  customers: [],
  suppliers: [{ name: 'Sri Ganapathy Interiors', gstin: '33AAQFS5521L1Z8', city: 'Coimbatore', state: 'Tamil Nadu', phone: '0422 257 3344', terms: 30, supplies: ['Buyer upgrades'] }],
  employees: [
    { name: 'Ganesh Kumar', designation: 'Sales manager', department: 'Sales', ctc: 95_000, joined: '2020-08-03', gender: 'male' },
    { name: 'Vinoth Raj', designation: 'Sales executive', department: 'Sales', ctc: 42_000, joined: '2022-06-13', gender: 'male' },
    { name: 'Preethi S', designation: 'Sales executive', department: 'Sales', ctc: 40_000, joined: '2023-03-01', gender: 'female' },
    { name: 'Arun Prasad', designation: 'Sales executive', department: 'Sales', ctc: 38_000, joined: '2024-01-22', gender: 'male' },
    { name: 'Shanthi Priya', designation: 'CRM executive', department: 'Customer relations', ctc: 36_000, joined: '2022-09-05', gender: 'female' },
    { name: 'Bala Murugan', designation: 'Accounts executive', department: 'Accounts', ctc: 34_000, joined: '2021-11-15', gender: 'male' },
    { name: 'Karthikeyan R', designation: 'Site engineer', department: 'Projects', ctc: 60_000, joined: '2021-04-05', gender: 'male' },
  ],
  capital: 25_000_000,
  expenses: [
    { day: -48, code: '6800', payee: 'Kovai Outdoor Media', amount: 1_20_000, method: 'bank', note: 'Hoardings — Saravanampatti & Avinashi Road', tax: 18_305 },
    { day: -40, code: '6100', payee: 'Peelamedu Estates', amount: 85_000, method: 'bank', note: 'Sales office rent' },
    { day: -30, code: '6800', payee: 'Property portal subscription', amount: 60_000, method: 'card', note: 'Listing package — quarterly', tax: 9_153 },
    { day: -18, code: '6500', payee: 'Arasan Printers', amount: 22_000, method: 'upi', note: 'Brochures and floor-plan booklets', tax: 3_356 },
    { day: -10, code: '6100', payee: 'Peelamedu Estates', amount: 85_000, method: 'bank', note: 'Sales office rent' },
    { day: -5, code: '6200', payee: 'TANGEDCO', amount: 18_400, method: 'bank', note: 'Electricity — sales office & model flat' },
  ],
  extra: realEstateHistory,
};

const FIRST = ['Ramesh', 'Suresh', 'Lakshmi', 'Karthik', 'Divya', 'Senthil', 'Anitha', 'Prakash', 'Meena', 'Rajesh', 'Kavitha', 'Ashok', 'Deepa', 'Vijay', 'Gowri', 'Mohan', 'Saranya', 'Bharath', 'Nithya', 'Imran', 'Jennifer', 'Sathish', 'Uma', 'Venkatesh', 'Revathi', 'Dinesh', 'Hemalatha', 'Ravi', 'Sangeetha', 'Arvind'];
const LAST = ['Babu', 'Kumar', 'Natarajan', 'Raman', 'Subramaniam', 'Krishnamurthy', 'Palaniappan', 'Iyer', 'Gounder', 'Chettiar', 'Rahman', 'Thomas', 'Nair', 'Sundaram', 'Velu'];
const SOURCES: [string, number][] = [['walk_in', 3], ['website', 2], ['property_portal', 3], ['channel_partner', 2.5], ['referral', 1.5], ['hoarding', 1], ['social', 1]];
const REQS = ['2BHK under ₹70 lakh, near school', '3BHK, east facing, higher floor', '2BHK for parents, lift and ground-floor access', '3BHK ready to move', 'Investment — 2BHK with rental potential', '2BHK near IT corridor', '3BHK with covered car park'];
const LOST = ['Bought elsewhere — Saravanampatti', 'Budget too low', 'Loan eligibility not enough', 'Prefers independent house', 'Not reachable after visit', 'Postponed purchase by a year'];

async function realEstateHistory(h: H) {
  const { owner, r } = h;
  const sales = h.user('sales@kovaiprime.demo');
  const crm = h.user('crm@kovaiprime.demo');
  const accounts = h.user('accounts@kovaiprime.demo');
  const branchId = h.branch.get('MAIN')!;
  await owner.patch('/settings/business', { loyaltyPointsPer100: 0 });
  const emp = (n: string) => h.employees.get(n)!._id;
  await owner.patch(`/employees/${emp('Ganesh Kumar')}`, { isCommissionEarner: true, commissionRate: 25 });
  for (const n of ['Vinoth Raj', 'Preethi S', 'Arun Prasad']) await owner.patch(`/employees/${emp(n)}`, { isCommissionEarner: true, commissionRate: 50 });
  const execs = ['Vinoth Raj', 'Preethi S', 'Arun Prasad'];

  const partners: Doc[] = [];
  for (const p of [{ name: 'Senthil Kumar', firm: 'Kovai Realty Services', phone: '9843012345', rate: 100 }, { name: 'Mohammed Ashraf', firm: 'Ashraf Properties', phone: '9787054321', rate: 150 }, { name: 'Lalitha Ramesh', firm: 'Homefinder Coimbatore', phone: '9944067890', rate: 125 }]) {
    partners.push(await owner.post<Doc>('/re/partners', { ...p, branchId }));
  }
  // Late-payment interest as written in the sale agreement, and TDS on commission (194H). These are
  // demo values: check the agreement and the current TDS rate and limit before relying on them.
  await owner.patch('/re/settings', { lateInterest: { annualRate: 1800, graceDays: 7 }, tds194h: { enabled: true, rate: 200, annualThresholdMinor: rs(20_000) } });

  const meadows = await owner.post<Doc>('/re/projects', {
    branchId, code: 'PMW', name: 'Prime Meadows', kind: 'apartments', location: 'Saravanampatti, near KGISL', city: 'Coimbatore', registrationNo: 'TN/11/Building/0123/2025', blocks: ['A', 'B'],
    gst: { mode: 'taxable', rate: 500, sac: '995411' }, defaultBookingAmountMinor: rs(300_000), status: 'under_construction',
    milestones: [
      { key: 'agreement', label: 'On agreement for sale', shareRate: 2000 }, { key: 'foundation', label: 'On completion of foundation', shareRate: 1500 },
      { key: 'slab1', label: 'On first-floor roof slab', shareRate: 1000 }, { key: 'slab3', label: 'On third-floor roof slab', shareRate: 1000 },
      { key: 'slab5', label: 'On fifth-floor roof slab', shareRate: 1000 }, { key: 'brickwork', label: 'On brickwork & plastering', shareRate: 1000 },
      { key: 'flooring', label: 'On flooring & fixtures', shareRate: 1000 }, { key: 'possession', label: 'On handing over possession', shareRate: 1500 },
    ],
  });
  const vista = await owner.post<Doc>('/re/projects', {
    branchId, code: 'PVS', name: 'Prime Vista', kind: 'apartments', location: 'Vadavalli, Maruthamalai Road', city: 'Coimbatore', registrationNo: 'TN/11/Building/0087/2023', blocks: ['C1', 'C2'],
    gst: { mode: 'exempt', rate: 0 }, defaultBookingAmountMinor: rs(500_000), status: 'ready',
    milestones: [{ key: 'agreement', label: 'On agreement for sale', shareRate: 3000 }, { key: 'registration', label: 'On sale deed registration', shareRate: 7000 }],
  });
  const runs: [Doc, Record<string, unknown>][] = [
    [meadows, { block: 'A', fromFloor: 1, toFloor: 5, perFloor: 2, startNo: 1, type: '2BHK', facing: 'East', carpetSqft: 860, superSqft: 1_150, ratePerSqftMinor: rs(5_200), floorRiseMinor: rs(50) }],
    [meadows, { block: 'A', fromFloor: 1, toFloor: 5, perFloor: 2, startNo: 3, type: '3BHK', facing: 'North', carpetSqft: 1_120, superSqft: 1_480, ratePerSqftMinor: rs(5_200), floorRiseMinor: rs(50) }],
    [meadows, { block: 'B', fromFloor: 1, toFloor: 5, perFloor: 3, startNo: 1, type: '2BHK', facing: 'West', carpetSqft: 840, superSqft: 1_120, ratePerSqftMinor: rs(5_050), floorRiseMinor: rs(50) }],
    [meadows, { block: 'B', fromFloor: 1, toFloor: 5, perFloor: 1, startNo: 4, type: '3BHK', facing: 'East', carpetSqft: 1_150, superSqft: 1_520, ratePerSqftMinor: rs(5_200), floorRiseMinor: rs(50) }],
    [vista, { block: 'C1', fromFloor: 0, toFloor: 4, perFloor: 4, startNo: 1, type: '2BHK', facing: 'East', carpetSqft: 900, superSqft: 1_210, ratePerSqftMinor: rs(5_900), floorRiseMinor: rs(40) }],
    [vista, { block: 'C2', fromFloor: 0, toFloor: 4, perFloor: 2, startNo: 1, type: '3BHK', facing: 'North', carpetSqft: 1_180, superSqft: 1_560, ratePerSqftMinor: rs(5_900), floorRiseMinor: rs(40) }],
    [vista, { block: 'C2', fromFloor: 0, toFloor: 4, perFloor: 2, startNo: 3, type: '2BHK', facing: 'South', carpetSqft: 880, superSqft: 1_180, ratePerSqftMinor: rs(5_750), floorRiseMinor: rs(40) }],
  ];
  for (const [p, body] of runs) await owner.post(`/re/projects/${p._id}/units`, body);
  const unitsOf = async (p: Doc) => (await owner.get<{ items: (Doc & { number: string; block: string; status: string; type: string; floor: number; basePriceMinor: number })[] }>(`/re/units?projectId=${p._id}`)).items;
  const landowner = (await unitsOf(meadows)).find((u) => u.block === 'B' && u.number === '101')!;
  await owner.post(`/re/units/${landowner._id}/block`, { reason: 'Landowner share under the joint development agreement' });

  // ---- leads
  interface LeadPlan { day: number; name: string; phone: string; source: string; exec: string; partner?: Doc; project: Doc; path: 'cold' | 'contacted' | 'visit' | 'noshow' | 'negotiation' | 'lost' | 'book'; bookDay?: number; id?: string; visitId?: string }
  const plans: LeadPlan[] = [];
  const bookingDays = [-52, -47, -44, -40, -36, -33, -29, -26, -21, -17, -12, -8, -5];
  for (let i = 0; i < 62; i++) {
    const day = -Math.max(1, Math.round(58 * (1 - i / 62)) - r.int(0, 2));
    const source = r.weighted(SOURCES, (s) => s[1])[0];
    const project = r.chance(0.65) ? meadows : vista;
    const roll = r.next();
    const path: LeadPlan['path'] = roll < 0.12 ? 'cold' : roll < 0.3 ? 'contacted' : roll < 0.45 ? 'visit' : roll < 0.52 ? 'noshow' : roll < 0.66 ? 'negotiation' : roll < 0.82 ? 'lost' : 'contacted';
    plans.push({ day, name: `${r.pick(FIRST)} ${r.pick(LAST)}`, phone: `9${String(842_100_000 + i * 104_729).slice(0, 9)}`, source, exec: execs[i % 3]!, partner: source === 'channel_partner' ? r.pick(partners) : undefined, project, path });
  }
  // Leads that book: one per booking day, created two to three weeks earlier and visited.
  for (const [k, bd] of bookingDays.entries()) {
    plans.push({ day: Math.max(bd - 14 - (k % 6), -59), name: `${FIRST[(k * 7 + 3) % FIRST.length]} ${LAST[(k * 5 + 2) % LAST.length]}`, phone: `9${String(865_300_000 + k * 7_919).slice(0, 9)}`, source: k % 3 === 0 ? 'channel_partner' : k % 3 === 1 ? 'property_portal' : 'walk_in', exec: execs[k % 3]!, partner: k % 3 === 0 ? partners[k % partners.length] : undefined, project: k % 3 === 2 ? vista : meadows, path: 'book', bookDay: bd });
  }
  plans.sort((a, b) => a.day - b.day);

  for (const [i, l] of plans.entries()) {
    h.at(h.day(l.day, 10 + (i % 8), (i * 7) % 60), 'lead', async () => {
      const x = await sales.post<Doc>('/re/leads', {
        branchId, projectId: l.project._id, name: l.name, phone: l.phone, source: l.source, channelPartnerId: l.partner?._id, assignedTo: emp(l.exec),
        requirement: r.pick(REQS), budgetMinor: rs(r.int(55, 95) * 100_000), nextFollowUp: h.day(Math.min(l.day + 1, 2), 11).toISOString(),
      });
      l.id = x._id;
    });
    if (l.path === 'cold') continue;
    const t = (d: number, hr: number) => (l.day + d >= 0 ? h.today(Math.min(0.95, 0.3 + i / 200 + d / 50)) : h.day(l.day + d, hr, (i * 11) % 60));
    if (l.day + 1 > 0) continue;
    h.at(t(1, 12), 'lead contacted', () => sales.post(`/re/leads/${l.id}/stage`, { stage: 'contacted', note: 'Called — shared brochure and price sheet on WhatsApp' }));
    if (l.path === 'contacted') continue;
    if (l.path === 'lost' && r.chance(0.5)) {
      if (l.day + 4 <= 0) h.at(t(4, 15), 'lead lost', () => sales.post(`/re/leads/${l.id}/stage`, { stage: 'lost', lostReason: r.pick(LOST) }));
      continue;
    }
    const visitDay = l.day + 3;
    h.at(t(2, 11), 'visit scheduled', async () => {
      const x = await sales.post<{ visits: { _id: string }[] }>(`/re/leads/${l.id}/visits`, { scheduledAt: h.day(Math.min(visitDay, 1), 11, 0).toISOString(), withName: l.exec });
      l.visitId = x.visits.at(-1)!._id;
    });
    if (visitDay >= 0) continue;
    h.at(h.day(visitDay, 12, 30), 'site visit', () => sales.post(`/re/leads/${l.id}/visits/${l.visitId}`, l.path === 'noshow'
      ? { status: 'no_show', feedback: 'Did not come; asked to reschedule next weekend' }
      : { status: 'done', feedback: r.pick(['Liked the model flat and amenities', 'Wants a higher floor; checking loan eligibility', 'Family visit — positive, comparing with one other project', 'Asked for best price and payment plan']) }));
    if (l.path === 'noshow' || l.path === 'visit') continue;
    if (l.path === 'lost') {
      if (visitDay + 3 <= 0) h.at(t(6, 16), 'lead lost', () => sales.post(`/re/leads/${l.id}/stage`, { stage: 'lost', lostReason: r.pick(LOST) }));
      continue;
    }
    if (visitDay + 2 <= 0) h.at(h.day(visitDay + 2, 17), 'negotiation', () => sales.post(`/re/leads/${l.id}/stage`, { stage: 'negotiation', note: 'Discussed floor, discount and payment plan' }));
  }

  // ---- bookings
  const bookingPlans = plans.filter((l) => l.path === 'book');
  type Bk = { id?: string; schedule?: { _id: string; key: string; amountMinor: number }[]; project: Doc; day: number; exec: string; bankLoan: boolean };
  const bookings: Bk[] = [];
  const wantType = ['2BHK', '3BHK', '2BHK', '2BHK', '3BHK'];
  for (const [k, l] of bookingPlans.entries()) {
    const b: Bk = { project: l.project, day: l.bookDay!, exec: l.exec, bankLoan: k % 4 !== 1 };
    bookings.push(b);
    h.at(h.day(l.bookDay!, 12, 10 + k), 'booking', async () => {
      const units = (await unitsOf(l.project)).filter((u) => u.status === 'available' && u.type === wantType[k % wantType.length]);
      const unit = units[(k * 3) % units.length]!;
      const bookingAmount = l.project === vista ? 500_000 : r.pick([200_000, 300_000, 300_000, 500_000]);
      const gst = l.project === vista ? 0 : Math.round(bookingAmount * 0.05);
      const part = k % 5 === 3;
      const paid = part ? bookingAmount / 2 : bookingAmount + gst;
      // Hold first (the buyer asked for two days to arrange the cheque), then book.
      await sales.post(`/re/units/${unit._id}/hold`, { hours: 48, leadId: l.id, name: l.name });
      const x = await sales.post<Doc & { schedule: { _id: string; key: string; amountMinor: number }[] }>('/re/bookings', {
        unitId: unit._id, leadId: l.id, customer: { name: l.name, phone: l.phone }, salesPersonId: emp(l.exec), channelPartnerId: l.partner?._id,
        discountMinor: rs(r.pick([0, 50_000, 100_000, 150_000])), bookingAmountMinor: rs(bookingAmount),
        payments: [{ method: 'bank', amountMinor: rs(paid), reference: `CHQ ${r.int(100000, 999999)} — ${r.pick(['HDFC Bank', 'SBI', 'Indian Bank', 'ICICI Bank', 'Canara Bank'])}` }],
        notes: l.partner ? `Introduced by ${l.partner.name}` : undefined,
      });
      b.id = x._id;
      b.schedule = x.schedule;
      if (part) {
        setClock(l.bookDay! + 4 >= 0 ? h.today(0.7) : h.day(l.bookDay! + 4, 11));
        await accounts.post(`/re/bookings/${x._id}/receipts`, { scheduleId: x.schedule[0]!._id, amountMinor: rs(bookingAmount / 2 + gst), method: 'bank', reference: `NEFT${r.int(100000, 999999)}`, note: 'Balance booking amount' });
      }
    });
    // KYC documents collected a couple of days later.
    h.at(h.day(Math.min(l.bookDay! + 2, 0), 15, k), 'kyc', async () => {
      for (const key of ['application', 'kyc_pan', 'kyc_address', 'photos']) await crm.post(`/re/bookings/${b.id}/documents`, { key, status: key === 'kyc_pan' ? 'verified' : 'received' });
      if (!b.bankLoan) await crm.post(`/re/bookings/${b.id}/documents`, { key: 'loan', status: 'not_applicable', note: 'Self-funded' });
    });
    // Agreement milestone demand a week after booking; receipts mostly on time, some late or short.
    const demandDay = l.bookDay! + 7;
    if (demandDay > -1) continue;
    h.at(h.day(demandDay, 11, 30 + k), 'agreement demand', () => crm.post(`/re/bookings/${b.id}/demands`, { scheduleId: b.schedule!.find((s) => s.key === 'agreement')!._id, dueDays: 15 }));
    const behaviour = k % 5;
    const payDay = demandDay + (behaviour === 2 ? 25 : 12);
    if (behaviour !== 4 && payDay <= 0) {
      h.at(payDay === 0 ? h.today(0.5) : h.day(payDay, 14, k), 'agreement receipt', async () => {
        const d = await accounts.get<{ schedule: { _id: string; key: string; demand?: { balanceMinor: number } }[] }>(`/re/bookings/${b.id}`);
        const row = d.schedule.find((s) => s.key === 'agreement')!;
        const due = row.demand?.balanceMinor ?? 0;
        if (!due) return;
        const amt = behaviour === 3 ? Math.round(due * 0.6 / 100) * 100 : due;
        await accounts.post(`/re/bookings/${b.id}/receipts`, { scheduleId: row._id, amountMinor: amt, method: 'bank', reference: b.bankLoan ? `Loan disbursal ${r.pick(['HDFC', 'SBI', 'LIC HFL'])} ${r.int(10000, 99999)}` : `RTGS${r.int(100000, 999999)}` });
      });
    }
    // Agreement registered for the early, fully paid buyers.
    if (k < 4 && behaviour !== 4 && demandDay + 10 <= 0) {
      h.at(h.day(demandDay + 10, 16, k), 'agreement registered', () => crm.post(`/re/bookings/${b.id}/agreement`, { date: h.day(demandDay + 10, 12).toISOString().slice(0, 10), note: `Registered at Sub-Registrar office, ${l.project === vista ? 'Vadavalli' : 'Gandhipuram'}` }));
    }
  }
  // Foundation completed at Prime Meadows: demand raised to every active buyer there.
  h.at(h.day(-9, 10, 30), 'foundation demands', async () => {
    const list = await crm.get<{ items: { _id: string; status: string; projectId: string; schedule: { _id: string; key: string; demandInvoiceId?: string }[] }[] }>(`/re/bookings?projectId=${meadows._id}&status=active,sold`);
    for (const b of list.items) {
      const row = b.schedule.find((s) => s.key === 'foundation');
      if (row && !row.demandInvoiceId) await crm.post(`/re/bookings/${b._id}/demands`, { scheduleId: row._id, dueDays: 21 });
    }
  });
  // One cancellation: home loan was not sanctioned. The branch manager handles it.
  const cancelled = bookings[4]!;
  h.at(h.day(cancelled.day + 9, 17, 45), 'booking cancelled', async () => {
    const d = await crm.get<{ schedule: { demand?: { balanceMinor: number; paidMinor: number } }[] }>(`/re/bookings/${cancelled.id}`);
    if (d.schedule.some((s) => s.demand && s.demand.paidMinor > 0 && s.demand.balanceMinor > 0)) return;
    await crm.post(`/re/bookings/${cancelled.id}/cancel`, { reason: 'Home loan not sanctioned — buyer withdrew; booking amount refunded', refundMethod: 'bank' });
  });
  // Late-payment interest: the buyers who paid the agreement demand late (or not yet) get a separate interest demand.
  h.at(h.today(0.42), 'interest demands', async () => {
    let raised = 0;
    for (const b of bookings) {
      if (!b.id || raised >= 2) continue;
      const q = await crm.get<{ totalMinor: number }>(`/re/bookings/${b.id}/interest`);
      if (q.totalMinor < rs(100)) continue;
      await crm.post(`/re/bookings/${b.id}/interest`, { dueDays: 15, note: 'Interest on delayed agreement instalment' });
      raised += 1;
    }
  });
  // Commission month-end: the accountant approves what has been earned on collections and pays it.
  h.at(h.today(0.48), 'commission payouts', async () => {
    const list = await accounts.get<{ items: { bookingId: string; _id: string; party: string; accruedMinor: number; approvedMinor: number; bookingStatus: string }[] }>('/re/commissions');
    const due = list.items.filter((c) => c.bookingStatus !== 'cancelled' && c.accruedMinor > c.approvedMinor);
    for (const c of [...due.filter((x) => x.party === 'channel_partner'), ...due.filter((x) => x.party !== 'channel_partner').slice(0, 2)]) {
      await accounts.post(`/re/bookings/${c.bookingId}/commissions/${c._id}/approve`);
      await accounts.post(`/re/bookings/${c.bookingId}/commissions/${c._id}/pay`, { method: 'bank', reference: `NEFT${r.int(100000, 999999)}` });
    }
  });
  // Two units on hold today for buyers arranging their booking cheques.
  h.at(h.today(0.6), 'holds', async () => {
    const free = (await unitsOf(meadows)).filter((u) => u.status === 'available');
    const fresh = plans.filter((p) => p.path === 'negotiation' && p.id).slice(-2);
    for (const [i, p] of fresh.entries()) if (free[i * 5]) await sales.post(`/re/units/${free[i * 5]!._id}/hold`, { hours: 48, leadId: p.id, name: p.name });
  });
}
