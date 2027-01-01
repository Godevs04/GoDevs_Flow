import { formatMoney } from '../money';
import type { StatementAvailable, TaxAmounts } from './gst-credit';
import { indiaDay } from './gst-rules';

/** What the website and the phone say about GST on purchases. One place, so that both always say the same. */
export type CreditFound = 'found' | 'differs' | 'unavailable' | 'missing';
export const CREDIT_FOUND: Record<CreditFound, { label: string; tone: 'positive' | 'warning' | 'danger' | 'neutral' }> = {
  found: { label: 'Found', tone: 'positive' }, differs: { label: 'Amount differs', tone: 'warning' }, unavailable: { label: 'No credit', tone: 'danger' }, missing: { label: 'Not in GSTR-2B', tone: 'neutral' },
};
export const CREDIT_STEP: Record<string, string> = {
  claim: 'Claimed', unclaim: 'Claim taken back', give_back: 'Given back, not paid for 180 days', claim_again: 'Claimed again after payment', lose: 'Booked as a cost', supplier_return: 'Goods returned to the supplier', cancel: 'Purchase cancelled',
};
export interface CreditMatch { result: CreditFound; document: { month: string; available: StatementAvailable; reason: string | null; reverseCharge: boolean; tax: TaxAmounts } | null }

/** One sentence on a bill that GSTR-2B does not simply confirm, or null. */
export function creditRemark(match: CreditMatch, billNo: string | null): string | null {
  const d = match.document;
  if (match.result === 'missing') return billNo ? 'No GSTR-2B read here has this bill. Ask the supplier to report it, or look on the portal.' : 'Without the number of the supplier’s bill it cannot be compared. Look for it on the portal.';
  if (match.result !== 'unavailable' || !d) return null;
  if (d.available === 'rejected') return 'Your business rejected this bill on the GST portal.';
  if (d.available === 'reversed') return 'The GST portal asks you to give this credit back: the supplier did not pay the tax (rule 37A). The program does not book this yet. Ask your accountant.';
  if (d.reverseCharge) return 'You owe this GST yourself (reverse charge). The program cannot claim it yet.';
  return `The GST portal says that there is no credit for this bill${d.reason ? ` (its letter: ${d.reason})` : ''}.`;
}

const PARTS: Record<string, string> = {
  isd: 'credit passed on by a head office (ISD)', isda: 'corrected credit passed on by a head office (ISD)', impg: 'goods imported from abroad', impga: 'corrected imports from abroad',
  impgsez: 'goods from a special economic zone', impgseza: 'corrected goods from a special economic zone',
};
/** What a GSTR-2B file had that the program does not use or could not check. */
export function statementNote({ section, count }: { section: string; count: number }): string {
  const [kind, what = ''] = section.split(/:(.*)/s);
  const entries = `${count} ${count === 1 ? 'entry' : 'entries'}`;
  if (section === 'unchecked') return 'The file has no readable summary, so the program cannot tell whether bills are missing.';
  if (section === 'declared') return `${entries} for which you stated on the portal how much credit to give back. The program does not use that amount.`;
  if (section === 'missing:reversed') return 'The summary names credit to give back (rule 37A) that the lists of this file do not show. Look at it on the portal.';
  if (section === 'missing:rejected') return `The summary counts ${entries} more that you rejected on the portal than the lists of this file show.`;
  if (kind === 'field') return `An unknown detail “${what}” in ${count} ${count === 1 ? 'place' : 'places'}. It was not used.`;
  if (kind === 'total') return `An unknown total “${what}” in the summary. It was not used.`;
  if (kind === 'rejected') return `${entries}: ${PARTS[what] ?? `“${what}”`}, rejected by you on the portal. Not used.`;
  return `${entries}: ${PARTS[section] ?? `“${section}”`}. The program does not count this credit yet.`;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** '2027-01' is January 2027. */
export const monthName = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
const before = (m: string) => { const k = Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 2; return `${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}`; };
/** Months a claim can stand in: from the newest bill or its GSTR-2B up to now, newest first. */
export function returnMonths(items: { billDate: string; match: CreditMatch }[], now = indiaDay().slice(0, 7)) {
  const first = items.reduce((a, c) => [a, c.billDate.slice(0, 7), c.match.document?.month ?? ''].sort().at(-1)!, '');
  const out: string[] = [];
  for (let m = now; m >= first && out.length < 24; m = before(m)) out.push(m);
  return out;
}
/** The return of a month is filed until the 20th of the next one, so until then the month before is the likely one. */
export const likelyMonth = (months: string[], today = indiaDay()) => (Number(today.slice(8)) <= 20 && months[1]) || months[0] || today.slice(0, 7);

export type CreditStepAsk = { what: 'give-back' | 'claim-again' | 'late' | 'goods' } | { what: 'unclaim'; entry: { id: string; totalMinor: number; returnMonth: string | null } };
/** What a person is asked before a step, and where it is sent. `lastDay` is written the way the screen writes days. */
export function creditStep(ask: CreditStepAsk, c: { id: string; toGiveBackMinor: number; claimAgainMinor: number; waitingMinor: number }, lastDay: string) {
  const asks = ask.what === 'give-back' || ask.what === 'claim-again' ? 'month' as const : ask.what === 'late' ? null : 'reason' as const;
  const money = (n: number) => formatMoney(n);
  const text = {
    'give-back': { title: `Give back ${money(c.toGiveBackMinor)}?`, body: 'This GST is added to the tax to pay again, for the part of the bill you have not paid. Once you pay the supplier you can claim it again.', button: 'Give back' },
    'claim-again': { title: `Claim ${money(c.claimAgainMinor)} again?`, body: 'You have paid the supplier meanwhile, so this GST can be claimed again.', button: 'Claim again' },
    late: { title: `Book ${money(c.waitingMinor)} as a cost?`, body: `The last day to claim this GST was ${lastDay}. It lowers your profit, and cannot be claimed afterwards.`, button: 'Book as a cost' },
    goods: { title: `Book ${money(c.waitingMinor)} as a cost?`, body: 'GST of goods that were lost, stolen, destroyed, written off or given away cannot be claimed. This cannot be undone here.', button: 'Book as a cost' },
    unclaim: { title: 'Take this claim back?', body: ask.what === 'unclaim' ? `${money(ask.entry.totalMinor)} leaves the claims for ${monthName(ask.entry.returnMonth!)} and waits again. If that return is filed already, correct it there too.` : '', button: 'Take back' },
  }[ask.what];
  return {
    ...text, asks, path: `/gst-credits/${c.id}/${ask.what === 'late' || ask.what === 'goods' ? 'lose' : ask.what}`,
    send: (v: { month: string; reason: string }) => (ask.what === 'unclaim' ? { entryId: ask.entry.id, reason: v.reason } : asks === 'month' ? { returnMonth: v.month } : { why: ask.what, ...(asks ? { reason: v.reason } : {}) }),
  };
}

/** What a person confirms before a claim. `missing`: how many of the bills stand in no GSTR-2B read here. */
export const claimQuestions = (count: number, missing: number) => ({
  received: 'The goods or services have arrived',
  forBusiness: 'They are for the business, not for private use',
  forBusinessHint: 'Some purchases give no credit even then, such as food for staff.',
  seen: missing > 0 ? `I saw ${missing === 1 ? 'this bill' : `these ${missing} bills`} in GSTR-2B on the GST portal` : null,
  seenHint: `${missing === count ? 'None of them is' : `${missing} of the chosen purchases are not`} in a GSTR-2B read here.`,
  note: 'The claim lowers the GST to pay in that month. Enter the same amounts in your GSTR-3B: the program files nothing.',
});
export const giveBackNote = (minor: number) => `This bill is unpaid for more than 180 days. The law asks you to give back ${formatMoney(minor)} with interest. The program does not work out the interest.`;
export const CREDIT_DISCLAIMER = 'The program compares and counts. It does not decide whether a credit is allowed, works out no interest, and files nothing. Ask a GST professional when you are not sure.';
