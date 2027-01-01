/**
 * What the GST law says, and from which day. The rules live in the database (table `gst_rules`), so that a change of the law needs
 * no new version of the program: TeamGoDevs enters it, approves it with the number of the notification, and it counts from its day.
 * The server loads them from there; website and phone app get them with the session. **No GST rate, limit or date belongs anywhere else.**
 *
 * FIRST_GST_RULES is what the table was filled with. It is used until the rules have arrived, for example on a phone without a connection.
 */
export interface GstRuleValues {
  /** Rates to choose from (RATE_SCALE). */
  rates: number[];
  /** Goods whose rate follows the price of one piece before GST: shoes and clothes. */
  by_price: { rate: number; upToMinor: number; above: number };
  /** The table a new hotel starts with, by the price of a night before GST. The hotel can change its own. */
  hotel_rooms: { upToMinor: number | null; taxRate: number }[];
  /** What a new item starts with, also one the program adds itself, such as labour or delivery. Each business can change its own. */
  usual: { rate: number };
  /** Beauty and physical well-being services, SAC group 99972. Counts only once the team has approved it: see `serviceRate`. */
  beauty: { rate: number };
}
export type GstRuleKey = keyof GstRuleValues;
export type GstRule = { [K in GstRuleKey]: { key: K; /** YYYY-MM-DD, in India. */ from: string; value: GstRuleValues[K] } }[GstRuleKey];

export const FIRST_GST_RULES: readonly GstRule[] = [
  { key: 'rates', from: '2025-09-22', value: [0, 25, 300, 500, 1800, 4000] },
  { key: 'by_price', from: '2025-09-22', value: { rate: 500, upToMinor: 250_000, above: 1800 } },
  { key: 'hotel_rooms', from: '2025-09-22', value: [{ upToMinor: 750_000, taxRate: 500 }, { upToMinor: null, taxRate: 1800 }] },
  { key: 'usual', from: '2025-09-22', value: { rate: 1800 } },
];
export const GST_RULE_KEYS = ['rates', 'by_price', 'hotel_rooms', 'usual', 'beauty'] as const satisfies readonly GstRuleKey[];

/** Rates that ended on 21 September 2025. Items and old bills may still carry them; they are not offered for new ones. */
export const ENDED_GST_RATES: readonly number[] = [1200, 2800];

let rules: readonly GstRule[] = FIRST_GST_RULES;
/** Takes over the approved rules. A key without any rule keeps the one it started with, so nothing is ever billed without a rule. */
export function setGstRules(list: readonly GstRule[] | null | undefined) {
  if (!list) return;
  rules = [...FIRST_GST_RULES.filter((f) => !list.some((r) => r.key === f.key)), ...list].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
}

/** The day in India, as YYYY-MM-DD. */
export const indiaDay = (at: Date | number = Date.now()) => new Date(Number(at) + 19_800_000).toISOString().slice(0, 10);

/** Group 99972 only. Its neighbours under heading 9997, such as laundry (99971) or funerals (99973), have rates of their own. */
export const isBeautyService = (sac: string | null | undefined) => /^99972\d?$/.test(sac?.trim() ?? '');
/** The approved rule for beauty services that counts on a day, or none. */
export const beautyRule = (day: string = indiaDay()) => rules.filter((r) => r.key === 'beauty' && r.from <= day).at(-1)?.value as GstRuleValues['beauty'] | undefined;
/** What a new service starts with, by its SAC. */
export const serviceRate = (sac: string | null | undefined, day?: string) => (isBeautyService(sac) ? beautyRule(day) : undefined)?.rate ?? gstRule('usual', day).rate;

/** The rule that counts on a day. Before the first one we know, that first one. */
export function gstRule<K extends Exclude<GstRuleKey, 'beauty'>>(key: K, day: string = indiaDay()): GstRuleValues[K] {
  const mine = rules.filter((r) => r.key === key);
  return (mine.filter((r) => r.from <= day).at(-1) ?? mine[0]!).value as GstRuleValues[K];
}
