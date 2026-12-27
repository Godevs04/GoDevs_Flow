/**
 * What a plan can include, and how plan, add-ons and exceptions add up for one business.
 *
 * Every question "may this business do that?" is answered from here: the server decides with `resolveEntitlements`,
 * the web and phone apps only show the answer. No other code compares plan names.
 */

/** A `switch` is on or off, a `limit` is how many at once, an `allowance` is how many in a calendar month. */
export type FeatureKind = 'switch' | 'limit' | 'allowance';
/**
 * available: works and may be sold.
 * preview:   built, but not approved for sale. A plan or add-on that has it cannot be published.
 * planned:   not built. It cannot be switched on for anyone.
 */
export type FeatureState = 'available' | 'preview' | 'planned';

export interface FeatureDef {
  name: string;
  kind: FeatureKind;
  state: FeatureState;
  group: 'Apps' | 'Operations' | 'Capacity' | 'Integrations' | 'Automation' | 'Insight' | 'Service';
  /** Unit of a limit or an allowance. */
  unit?: string;
  /** What the business gains, in one sentence. Shown where the feature is missing. */
  benefit: string;
  /** Beginnings of the permissions that need this feature. */
  permissions?: readonly string[];
  /** The module it is a part of. A business that cannot have the module is not told that it gains or loses the feature. */
  module?: string;
  /** At the end of an allowance: refuse, or only tell. Billing at the counter never depends on one. */
  atLimit?: 'refuse' | 'tell';
}

export const FEATURES = {
  'mobile.access': { name: 'Android and iPhone app', kind: 'switch', state: 'available', group: 'Apps', benefit: 'Run the business from your phone: sales, stock, barcode scanning, receiving goods and cash.' },
  'purchasing.orders': { name: 'Purchase orders', kind: 'switch', state: 'available', group: 'Operations', benefit: 'Order from suppliers in writing, approve orders, and receive goods against them.', permissions: ['purchasing.order.'] },
  'wholesale.price_lists': { name: 'Price lists', kind: 'switch', state: 'available', group: 'Operations', benefit: 'Give each dealer the agreed price of every item.', permissions: ['wholesale.pricelist.'], module: 'wholesale' },
  'wholesale.sales_orders': { name: 'Sales orders', kind: 'switch', state: 'available', group: 'Operations', benefit: 'Take orders, keep stock for them and deliver in parts.', permissions: ['wholesale.order.'], module: 'wholesale' },
  'wholesale.advanced': { name: 'Advanced wholesale', kind: 'switch', state: 'available', group: 'Operations', benefit: 'Dealer classes, quantity prices and discounts by category, approval of price changes, credit checks on orders, back orders and wholesale reports.', permissions: ['wholesale.dealer.', 'wholesale.backorder.', 'wholesale.report.', 'wholesale.pricelist.approve'], module: 'wholesale' },
  'automation.approvals': { name: 'Approval workflows', kind: 'switch', state: 'available', group: 'Automation', benefit: 'Send large orders or leave to the right person before they go through.' },
  users: { name: 'Users', kind: 'limit', state: 'available', group: 'Capacity', unit: 'users', benefit: 'Give more of your team their own sign-in and rights.' },
  branches: { name: 'Branches', kind: 'limit', state: 'available', group: 'Capacity', unit: 'branches', benefit: 'Manage more locations from one account.' },
  warehouses: { name: 'Stock locations', kind: 'limit', state: 'available', group: 'Capacity', unit: 'stock locations', benefit: 'Track stock separately in more places.' },
  'storage.files_mb': { name: 'File storage', kind: 'limit', state: 'available', group: 'Capacity', unit: 'MB', benefit: 'Keep more bills, contracts and photos with your records.' },
  'api.public_access': { name: 'Public API', kind: 'switch', state: 'available', group: 'Integrations', benefit: 'Connect your website, tools and reports to GoDevsFlow.' },
  'api.webhooks': { name: 'Webhooks', kind: 'switch', state: 'available', group: 'Integrations', benefit: 'Tell your other systems the moment something happens.' },
  'api.calls': { name: 'API requests', kind: 'allowance', state: 'available', group: 'Integrations', unit: 'requests a month', benefit: 'Let your connected systems exchange more data.', atLimit: 'refuse' },
  'automation.runs': { name: 'Workflow runs', kind: 'allowance', state: 'available', group: 'Automation', unit: 'runs a month', benefit: 'Automate more of the daily routine.', atLimit: 'tell' },
  'messages.email': { name: 'Emails sent', kind: 'allowance', state: 'available', group: 'Automation', unit: 'emails a month', benefit: 'Send more notices by email.', atLimit: 'tell' },
  'messages.whatsapp': { name: 'WhatsApp messages', kind: 'allowance', state: 'available', group: 'Automation', unit: 'messages a month', benefit: 'Reach your team on WhatsApp more often.', atLimit: 'tell' },

  'automation.advanced': { name: 'Advanced automation', kind: 'switch', state: 'planned', group: 'Automation', benefit: 'Schedules, branches and actions in other systems.' },
  'analytics.advanced': { name: 'Advanced analytics', kind: 'switch', state: 'planned', group: 'Insight', benefit: 'Build your own reports and dashboards.' },
  'portal.customer': { name: 'Customer portal', kind: 'switch', state: 'planned', group: 'Integrations', benefit: 'Let customers see their bills and orders.' },
  'portal.supplier': { name: 'Supplier portal', kind: 'switch', state: 'planned', group: 'Integrations', benefit: 'Let suppliers confirm orders and send bills.' },
  'industry.additional_pack': { name: 'Additional industry', kind: 'switch', state: 'planned', group: 'Operations', benefit: 'Run a second kind of business in the same account.' },
  'ai.assistant': { name: 'AI assistant', kind: 'switch', state: 'planned', group: 'Insight', benefit: 'Ask questions about your business in plain words.' },
  'ai.ocr': { name: 'Reading bills from photos', kind: 'allowance', state: 'planned', group: 'Insight', unit: 'pages a month', benefit: 'Reduce typing: bills are read from a picture.' },
  'messages.sms': { name: 'SMS messages', kind: 'allowance', state: 'planned', group: 'Automation', unit: 'messages a month', benefit: 'Send short notices to any phone.' },
  'infrastructure.dedicated': { name: 'Dedicated database and deployment', kind: 'switch', state: 'planned', group: 'Service', benefit: 'Your own installation, separate from other customers.' },
  'branding.white_label': { name: 'Your own branding', kind: 'switch', state: 'planned', group: 'Service', benefit: 'Show your brand in place of ours.' },
  'support.priority': { name: 'Priority support', kind: 'switch', state: 'planned', group: 'Service', benefit: 'Agreed answer times.' },
} as const satisfies Record<string, FeatureDef>;

export type FeatureId = keyof typeof FEATURES;
export const FEATURE_IDS = Object.keys(FEATURES) as FeatureId[];
export const isFeature = (id: string): id is FeatureId => Object.hasOwn(FEATURES, id);
export const featureDef = (id: FeatureId): FeatureDef => FEATURES[id];

/** Limits with a column of their own on plans and subscriptions. Everything else is in `features`. */
export const COLUMN_LIMITS = ['users', 'branches', 'warehouses'] as const;
export type ColumnLimit = (typeof COLUMN_LIMITS)[number];
const isColumn = (id: string): id is ColumnLimit => (COLUMN_LIMITS as readonly string[]).includes(id);

/** A switch is true or false. For limits and allowances null means unlimited. What is not listed is off, or zero. */
export type FeatureValue = boolean | number | null;
export type FeatureValues = Partial<Record<FeatureId, FeatureValue>>;

/** Why a set of values cannot be stored, by feature. Empty means it is fine. */
export function featureProblems(values: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [id, v] of Object.entries(values)) {
    if (!isFeature(id)) { out[id] = 'There is no such feature'; continue; }
    const f = featureDef(id);
    if (isColumn(id)) out[id] = 'This limit has its own field';
    else if (f.kind === 'switch' && typeof v !== 'boolean') out[id] = 'Must be on or off';
    else if (f.kind !== 'switch' && v !== null && !(Number.isSafeInteger(v) && (v as number) >= 0)) out[id] = 'Enter a whole number, or leave it empty for unlimited';
    else if (f.state === 'planned' && v !== false && v !== 0) out[id] = `${f.name} is not built yet and cannot be included`;
  }
  return out;
}

/** Features that keep a plan or an add-on from being published, because they are not approved for sale. */
export const notForSale = (values: FeatureValues) => FEATURE_IDS.filter((id) => featureDef(id).state !== 'available' && values[id] !== undefined && values[id] !== false && values[id] !== 0);

/** What one unit of an add-on brings: a switch turned on, or an amount added to a limit or an allowance. */
export type AddonGrants = Partial<Record<FeatureId, true | number>>;

export interface EntitlementInput {
  limits: Record<ColumnLimit, number | null>;
  features: FeatureValues;
  addons?: readonly { grants: AddonGrants; quantity: number }[];
  /** Agreed exceptions. They replace the value of plan and add-ons. */
  overrides?: readonly { feature: string; value: FeatureValue }[];
}
export interface Entitlements {
  switches: FeatureId[];
  /** Limits and monthly allowances; null is unlimited. */
  limits: Partial<Record<FeatureId, number | null>>;
}

export function resolveEntitlements(x: EntitlementInput): Entitlements {
  const switches: FeatureId[] = [];
  const limits: Entitlements['limits'] = {};
  const overrides = new Map((x.overrides ?? []).map((o) => [o.feature, o.value]));
  for (const id of FEATURE_IDS) {
    const f = featureDef(id);
    if (f.state === 'planned') continue;
    const own = isColumn(id) ? x.limits[id] : x.features[id];
    if (f.kind === 'switch') {
      const on = overrides.has(id) ? overrides.get(id) : own === true || x.addons?.some((a) => a.quantity > 0 && a.grants[id] === true);
      if (on === true) switches.push(id);
    } else {
      const base = own === null ? null : typeof own === 'number' ? own : 0;
      const more = (x.addons ?? []).reduce((n, a) => n + (typeof a.grants[id] === 'number' ? (a.grants[id] as number) * a.quantity : 0), 0);
      const o = overrides.get(id);
      limits[id] = overrides.has(id) && typeof o !== 'boolean' ? (o ?? null) : base === null ? null : base + more;
    }
  }
  return { switches, limits };
}

/** Beginnings of permissions that no role can use, because the business does not have the feature they belong to. */
export const heldBackPermissions = (e: Pick<Entitlements, 'switches'>): string[] =>
  FEATURE_IDS.flatMap((id) => (featureDef(id).permissions && !e.switches.includes(id) ? [...featureDef(id).permissions!] : []));

/** The feature a held-back permission belongs to. */
export function featureOfPermission(permission: string): FeatureId | undefined {
  // One right of a resource can need more than the rest of it: the closest match decides.
  let best: { id: FeatureId; length: number } | undefined;
  for (const id of FEATURE_IDS) for (const p of featureDef(id).permissions ?? []) if (permission.startsWith(p) && p.length > (best?.length ?? 0)) best = { id, length: p.length };
  return best?.id;
}

/**
 * The approved packaging, used to set up a new installation, the demo data and the tests. Amounts that nobody has
 * approved are left unlimited (null) here; TeamGoDevs sets them per plan in the console.
 */
const COUNTED = { 'automation.runs': null, 'messages.email': null, 'messages.whatsapp': null } satisfies FeatureValues;
const GROWTH = { 'mobile.access': true, 'purchasing.orders': true, 'wholesale.price_lists': true, 'wholesale.sales_orders': true, 'automation.approvals': true, 'storage.files_mb': null, ...COUNTED } satisfies FeatureValues;
const PROFESSIONAL = { ...GROWTH, 'wholesale.advanced': true, 'api.public_access': true, 'api.webhooks': true, 'api.calls': null } satisfies FeatureValues;
export const APPROVED_FEATURES: Record<'starter' | 'growth' | 'professional' | 'enterprise', FeatureValues> = {
  starter: { 'storage.files_mb': null, ...COUNTED },
  growth: GROWTH,
  professional: PROFESSIONAL,
  enterprise: PROFESSIONAL,
};

/** Share of a limit from which the customer is told that it is filling up. */
export const NEAR_LIMIT = 0.8;
export type LimitLevel = 'ok' | 'near' | 'full';
export function limitLevel(used: number, limit: number | null | undefined): LimitLevel {
  if (limit == null) return 'ok';
  return used >= limit ? 'full' : used >= limit * NEAR_LIMIT ? 'near' : 'ok';
}
export * from './public-api';
