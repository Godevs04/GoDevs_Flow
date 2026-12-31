import type { TradeSetup } from './config';
import { SIZE_SYSTEMS } from './sizes';

export type SetupKey = keyof TradeSetup;
export interface SetupQuestion {
  key: SetupKey;
  label: string;
  options: readonly { value: string; label: string }[];
  /** Shown while this answer is chosen, or always under `''`. */
  hints?: Readonly<Record<string, string>>;
}
/** What the plan and the trade allow. Empty: no limit. */
export interface SetupRoom { dealers?: boolean; branches?: number | null; places?: number | null }

/** Trades that sell goods over the counter. */
const SHOPS = ['retail', 'boutique', 'supermarket', 'pharmacy', 'electronics', 'footwear', 'dairy'];
/** Trades that keep goods but have no shop, or not only one. */
const KEEP_GOODS = ['wholesale', 'restaurant', 'manufacturing', 'automobile', 'construction', 'agriculture', 'ecommerce', 'other'];
const ALTERATIONS: SetupQuestion = { key: 'alterations', label: 'Alterations or stitching', options: [{ value: 'yes', label: 'Yes, we do' }, { value: 'no', label: 'No' }] };
/** The one question of a trade's own. */
const OWN: Readonly<Record<string, SetupQuestion>> = {
  footwear: { key: 'sizeSystem', label: 'Sizes are in', options: SIZE_SYSTEMS.map((s) => ({ value: s, label: s })), hints: { '': 'Each style can have its own' } },
  retail: ALTERATIONS, boutique: ALTERATIONS,
  dairy: { key: 'expiryDays', label: 'Show as expiring soon', options: ['7', '15', '30', '60', '90'].map((d) => ({ value: d, label: `${d} days before` })) },
};

/**
 * The few questions about a business, at sign-up and later under Settings. A question is asked only where its answer changes
 * something: nothing about stock in a clinic, and nothing the plan has no room for.
 */
export function setupQuestions(industry: string | null | undefined, room: SetupRoom = {}): SetupQuestion[] {
  const i = industry ?? '';
  const shop = SHOPS.includes(i);
  const own = OWN[i];
  const more = (limit: number | null | undefined) => limit == null || limit > 1;
  return [
    ...(shop && room.dealers ? [{ key: 'sells' as const, label: 'You sell to', options: [{ value: 'retail_only', label: 'Customers in the shop' }, { value: 'retail_wholesale', label: 'Customers and dealers' }], hints: { retail_wholesale: 'What you can do for dealers depends on your plan' } }] : []),
    ...(own ? [own] : []),
    ...(i && more(room.branches) ? [{ key: 'shops' as const, label: shop ? 'Shops' : 'Branches', options: [{ value: 'one', label: 'One' }, { value: 'several', label: 'More than one' }], hints: { several: 'Start with the main one and add the others later. Your plan says how many' } }] : []),
    ...((shop || KEEP_GOODS.includes(i)) && more(room.places) ? [{ key: 'stock' as const, label: 'Stock is kept', options: [{ value: 'shop', label: shop ? 'In the shop' : 'In one place' }, { value: 'stock_room', label: 'Also in a stock room' }] }] : []),
  ];
}
export const setupTitle = (industry: string | null | undefined) => (SHOPS.includes(industry ?? '') ? 'About your shop' : 'About your business');
/** What to show under a question for the answer that is chosen. */
export const hintOf = (q: Pick<SetupQuestion, 'hints'>, value: string) => q.hints?.[value] ?? q.hints?.[''];
/** Only the answers this business was asked for. */
export const onlyAsked = (questions: readonly SetupQuestion[], given: Partial<TradeSetup>) => Object.fromEntries(questions.filter((q) => given[q.key] !== undefined).map((q) => [q.key, given[q.key]])) as Partial<TradeSetup>;
