/**
 * Books history common to every demo organisation: fixed assets bought from the bank account,
 * monthly depreciation, a bank statement imported and reconciled (with an uncleared payment and
 * bank charges left to explain the difference), and, for the wholesaler, a period lock after filing.
 */
import { realNow } from './clock';
import { dayAt } from './engine';
import { rs, type H } from './types';

type AssetSpec = { name: string; category: string; cost: number; method: 'slm' | 'wdv'; lifeYears?: number; wdvPct?: number; location?: string };

const KITS: Record<string, AssetSpec[]> = {
  restaurant: [
    { name: 'Commercial 4-burner gas range', category: 'Kitchen equipment', cost: 85_000, method: 'slm', lifeYears: 8, location: 'Main kitchen' },
    { name: 'Visi cooler 400 L', category: 'Kitchen equipment', cost: 42_000, method: 'slm', lifeYears: 6 },
    { name: 'Billing PC with thermal printer', category: 'Computers', cost: 56_500, method: 'wdv', wdvPct: 40 },
  ],
  manufacturing: [
    { name: 'Radial drilling machine', category: 'Plant & machinery', cost: 1_85_000, method: 'wdv', wdvPct: 15, location: 'Machine shop' },
    { name: 'Screw air compressor 10 HP', category: 'Plant & machinery', cost: 1_42_000, method: 'slm', lifeYears: 15 },
    { name: 'Office desktop', category: 'Computers', cost: 48_500, method: 'wdv', wdvPct: 40 },
  ],
  default: [
    { name: 'Billing PC with thermal printer', category: 'Computers', cost: 58_000, method: 'wdv', wdvPct: 40, location: 'Counter' },
    { name: 'Display racks and counter', category: 'Furniture & equipment', cost: 1_20_000, method: 'slm', lifeYears: 10 },
    { name: 'Inverter with batteries', category: 'Electrical fittings', cost: 38_500, method: 'slm', lifeYears: 5 },
  ],
};

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const ym = (d: Date) => iso(d).slice(0, 7);

export function scheduleBooks(h: H) {
  const { spec, owner } = h;
  if (!spec.modules.includes('accounting')) return;
  const kit = KITS[spec.industry] ?? KITS.default!;
  const buys = [-38, -38, -12];
  kit.forEach((a, i) => {
    const d = dayAt(buys[i]!, 15);
    h.at(d, `asset ${a.name}`, () => owner.post('/assets', {
      name: a.name, category: a.category, location: a.location, purchaseDate: iso(d), costMinor: rs(a.cost), salvageMinor: rs(Math.round(a.cost * 0.05)), method: a.method,
      usefulLifeMonths: a.method === 'slm' ? (a.lifeYears ?? 5) * 12 : undefined, wdvRateBps: a.method === 'wdv' ? (a.wdvPct ?? 15) * 100 : undefined,
      funding: { mode: 'paid', method: 'bank' },
    }));
  });

  // Depreciation for every month that has ended, run on the 2nd of the next month.
  const first = dayAt(-38, 15);
  const now = realNow().getTime(); // the seed clock is frozen in the past while scheduling
  for (let m = new Date(first.getFullYear(), first.getMonth(), 1); ; m = new Date(m.getFullYear(), m.getMonth() + 1, 1)) {
    const runAt = new Date(m.getFullYear(), m.getMonth() + 1, 2, 10, 0);
    if (runAt.getTime() >= now - 3_600_000) break;
    const month = ym(m);
    h.at(runAt, `depreciation ${month}`, () => owner.post('/assets/depreciation', { month }));
  }

  // Bank statement up to four days ago, imported three days ago.
  h.at(dayAt(-3, 18), 'bank statement', async () => {
    const bank = h.accounts.get('1010')!;
    const upto = dayAt(-4, 12);
    const ws = await owner.get<{ uncleared: { _id: string; number: string; date: string; memo?: string; amountMinor: number }[] }>(`/bank/${bank}/workspace?to=${iso(upto)}`);
    const items = ws.uncleared;
    // The latest payment is a cheque the supplier has not presented yet.
    const pending = [...items].reverse().find((i) => i.amountMinor < 0);
    const narration = (i: { memo?: string; amountMinor: number }) => `${i.amountMinor > 0 ? 'NEFT CR' : 'NEFT DR'} ${(i.memo ?? 'TRANSFER').replace(/[—–]/g, '-').toUpperCase()}`.slice(0, 120);
    const lines = items.filter((i) => i !== pending).map((i) => ({ date: iso(new Date(i.date)), description: narration(i), reference: `UTR${String(Math.abs(i.amountMinor) % 1_000_000).padStart(6, '0')}`, amountMinor: i.amountMinor }));
    const monthEnd = new Date(upto.getFullYear(), upto.getMonth(), 0);
    const chargeDay = monthEnd > dayAt(-40, 12) ? monthEnd : upto;
    lines.push({ date: iso(chargeDay), description: 'SMS ALERT CHARGES INCL GST', reference: 'CHG', amountMinor: -1_770 });
    lines.push({ date: iso(upto), description: 'NEFT OUTWARD CHARGES', reference: 'CHG', amountMinor: -590 });
    if (!lines.length) return;
    await owner.post(`/bank/${bank}/import`, { lines });
    await owner.post(`/bank/${bank}/auto-match`);
    const after = await owner.get<{ statement: { _id: string; description: string; status: string }[] }>(`/bank/${bank}/workspace?to=${iso(upto)}`);
    const sms = after.statement.find((l) => l.description.startsWith('SMS ALERT') && l.status === 'unmatched');
    if (sms) await owner.post(`/bank/lines/${sms._id}/post`, { accountId: h.accounts.get('6900'), memo: 'Bank SMS alert charges' });
  });

  // The wholesaler has filed last month's GST return and locked the month.
  if (spec.key === 'cauvery') {
    h.at(dayAt(-1, 19), 'books lock', () => {
      const d = dayAt(-1, 12);
      const lastOfPrev = new Date(d.getFullYear(), d.getMonth(), 0);
      return owner.put('/books/lock', { lockedThrough: iso(lastOfPrev), note: 'GSTR-1 and GSTR-3B filed' });
    });
  }
}
