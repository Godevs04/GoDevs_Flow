import { requiredChain } from '../modules/dependencies';

import type { TradeSetup } from './config';
export * from './sizes';
export * from './details';
export * from './config';
export * from './questions';

/**
 * What makes the one shared product feel right for a trade. This is data, not code: the server applies it when a
 * business signs up, and the website and the phone app read the same words, setup steps, dashboard and reports from it.
 * Raise `version` when something is added; applying it again adds only what is missing and never touches a customer's own changes.
 */
export interface IndustryExperience {
  /** Never changes once a business uses it. */
  key: 'retail' | 'supermarket' | 'electronics' | 'footwear' | 'dairy';
  version: number;
  /**
   * open:  offered at signup and when changing trade.
   * pilot: built, not yet offered. TeamGoDevs opens it in the console (billing settings, "Trades open for signup").
   */
  status: 'open' | 'pilot';
  name: string;
  /** One sentence for the person choosing. */
  about: string;
  /** Values of the business's industry that use it. */
  industries: readonly string[];
  /** Part of every plan for this trade, and switched on at signup. What they depend on comes with them. */
  modules: readonly string[];
  /** Switched on at signup when the plan includes them. */
  planModules: readonly string[];
  /** Starting groups for the item list. */
  categories: readonly string[];
  /** Roles a business of this kind usually hands out, in the order people think of them. */
  roles: readonly string[];
  words: { item: string; items: string; category: string; categories: string };
  /** How a new item starts. Every value can be changed on the item. */
  newItem: { tracking: 'none' | 'batch' | 'serial'; variants: readonly string[]; unit?: string; /** Section of `ProductDetails` shown on the item. */ details?: 'footwear' | 'food' };
  insights: readonly InsightKey[];
  reports: readonly string[];
  steps: readonly SetupStepKey[];
}

export type InsightKey = 'average_bill' | 'items_per_bill' | 'best_items' | 'slow_stock' | 'size_gaps' | 'bills_by_hour' | 'departments' | 'expiring' | 'reorder' | 'brands' | 'warranty_ending' | 'open_repairs' | 'open_claims';
export type SetupStepKey = 'profile' | 'items' | 'sizes' | 'weighed' | 'reorder_levels' | 'serials' | 'warranty' | 'suppliers' | 'stock' | 'team' | 'shift' | 'first_bill';

export const INDUSTRY_EXPERIENCES: readonly IndustryExperience[] = [
  {
    key: 'retail', version: 2, status: 'open', name: 'Retail and boutique', about: 'Clothes and accessories with sizes and colours, and alterations.', industries: ['retail', 'boutique'],
    modules: ['retail', 'purchasing'], planModules: ['accounting', 'hrm', 'documents'],
    categories: ['Women', 'Men', 'Kids', 'Accessories'],
    roles: ['store_manager', 'cashier', 'tailor', 'inventory_manager', 'accountant'],
    words: { item: 'Design', items: 'Designs', category: 'Category', categories: 'Categories' },
    newItem: { tracking: 'none', variants: ['Size', 'Colour'] },
    insights: ['average_bill', 'items_per_bill', 'best_items', 'slow_stock', 'size_gaps'],
    reports: ['item-sales', 'size-gaps', 'slow-stock', 'departments'],
    steps: ['profile', 'items', 'sizes', 'suppliers', 'stock', 'team', 'shift', 'first_bill'],
  },
  {
    key: 'supermarket', version: 2, status: 'open', name: 'Small supermarket and grocery', about: 'Fast billing, loose items by weight, departments, expiry and reordering.', industries: ['supermarket'],
    modules: ['supermarket'], planModules: ['accounting', 'hrm', 'documents'],
    categories: ['Grocery and staples', 'Fruits and vegetables', 'Dairy and bakery', 'Snacks and drinks', 'Home care', 'Personal care'],
    roles: ['store_manager', 'cashier', 'inventory_manager', 'purchase_manager', 'accountant'],
    words: { item: 'Item', items: 'Items', category: 'Department', categories: 'Departments' },
    newItem: { tracking: 'none', variants: [] },
    insights: ['average_bill', 'items_per_bill', 'bills_by_hour', 'expiring', 'reorder', 'departments'],
    reports: ['departments', 'offers', 'reorder', 'expiring', 'hours', 'slow-stock'],
    steps: ['profile', 'items', 'weighed', 'reorder_levels', 'suppliers', 'stock', 'team', 'shift', 'first_bill'],
  },
  {
    key: 'electronics', version: 2, status: 'open', name: 'Electronics and appliances', about: 'Serial numbers and IMEI, warranty, repairs and claims with suppliers.', industries: ['electronics'],
    modules: ['electronics', 'services', 'purchasing'], planModules: ['accounting', 'hrm', 'documents'],
    categories: ['Phones', 'Computers', 'TV and audio', 'Kitchen appliances', 'Large appliances', 'Accessories'],
    roles: ['store_manager', 'sales_executive', 'technician', 'cashier', 'inventory_manager', 'accountant'],
    words: { item: 'Product', items: 'Products', category: 'Category', categories: 'Categories' },
    newItem: { tracking: 'serial', variants: [] },
    insights: ['average_bill', 'brands', 'warranty_ending', 'open_repairs', 'open_claims', 'slow_stock'],
    reports: ['brands', 'warranty-ending', 'slow-stock', 'item-sales'],
    steps: ['profile', 'items', 'serials', 'warranty', 'suppliers', 'stock', 'team', 'shift', 'first_bill'],
  },
  {
    key: 'footwear', version: 1, status: 'pilot', name: 'Footwear', about: 'Shoes and sandals by size and colour, with size exchange and cartons of mixed sizes.', industries: ['footwear'],
    modules: ['purchasing', 'wholesale'], planModules: ['accounting', 'hrm', 'documents'],
    categories: ['Men', 'Women', 'Kids', 'Sports', 'Sandals and slippers', 'Accessories'],
    roles: ['store_manager', 'cashier', 'sales_executive', 'inventory_manager', 'purchase_manager', 'accountant'],
    words: { item: 'Style', items: 'Styles', category: 'Category', categories: 'Categories' },
    newItem: { tracking: 'none', variants: ['Colour', 'Size'], unit: 'pair', details: 'footwear' },
    insights: ['average_bill', 'items_per_bill', 'best_items', 'size_gaps', 'slow_stock', 'brands'],
    reports: ['sizes', 'colours', 'size-curve', 'size-gaps', 'brands', 'stock-ageing', 'slow-stock', 'margins', 'returns', 'channels', 'suppliers', 'reorder'],
    steps: ['profile', 'items', 'sizes', 'suppliers', 'stock', 'team', 'shift', 'first_bill'],
  },
  {
    key: 'dairy', version: 1, status: 'pilot', name: 'Dairy and packaged foods', about: 'Packed milk products, ghee, paneer and other foods with batches, expiry dates and quick receiving.', industries: ['dairy'],
    modules: ['supermarket'], planModules: ['accounting', 'hrm', 'documents'],
    categories: ['Ghee', 'Butter and cheese', 'Paneer and curd', 'Milk and drinks', 'Sweets and snacks', 'Other foods'],
    roles: ['store_manager', 'cashier', 'inventory_manager', 'purchase_manager', 'accountant'],
    words: { item: 'Product', items: 'Products', category: 'Category', categories: 'Categories' },
    newItem: { tracking: 'batch', variants: ['Pack size'], details: 'food' },
    insights: ['average_bill', 'expiring', 'reorder', 'best_items', 'departments', 'bills_by_hour'],
    reports: ['expiring', 'batches', 'losses', 'margins', 'buy-sell', 'reorder', 'suppliers', 'departments', 'slow-stock'],
    steps: ['profile', 'items', 'reorder_levels', 'suppliers', 'stock', 'team', 'shift', 'first_bill'],
  },
];

export const experienceFor = (industry: string | null | undefined) => INDUSTRY_EXPERIENCES.find((e) => e.industries.includes(industry ?? ''));

/** Whether a business may choose this trade now. Trades without a ready setup were always open and stay so. */
export const mayChoose = (industry: string, opened: readonly string[] = []) => experienceFor(industry)?.status !== 'pilot' || opened.includes(industry);

/** Industries whose setup is built but opened by TeamGoDevs. */
export const PILOT_INDUSTRIES = ['footwear', 'dairy'] as const;

const DEFAULT_WORDS: IndustryExperience['words'] = { item: 'Product', items: 'Products', category: 'Category', categories: 'Categories' };
export const wordsFor = (industry: string | null | undefined) => experienceFor(industry)?.words ?? DEFAULT_WORDS;

/** The trade's own modules with everything they need, in the order they can be switched on. */
export function experienceModules(industry: string | null | undefined): string[] {
  const e = experienceFor(industry);
  if (!e) return [];
  return [...new Set(e.modules.flatMap((m) => [...requiredChain(m), m]))].filter((m) => m !== 'core');
}

/** Modules a business is entitled to: its plan, and the one industry experience every plan includes. */
export const includedModulesFor = (planModules: readonly string[], industry: string | null | undefined) => [...new Set([...planModules, ...experienceModules(industry)])];

/** Whether a business of this trade can get the dealer functions: from its plan, or because its trade brings them. */
export const dealersFor = (planModules: readonly string[], industry: string | null | undefined) => includedModulesFor(planModules, industry).includes('wholesale');

/** What to switch on for a new business: its trade's modules, then those of its plan that the trade uses every day, less what its owner said it does not do. */
export function modulesToActivate(planModules: readonly string[], industry: string | null | undefined, said: Partial<Pick<TradeSetup, 'sells' | 'alterations'>> = {}): string[] {
  const e = experienceFor(industry);
  if (!e) return [];
  const daily = said.sells === 'retail_wholesale' ? [...e.planModules, 'wholesale'] : e.planModules;
  const extra = daily.filter((m) => planModules.includes(m)).flatMap((m) => [...requiredChain(m), m]);
  // They stay part of the plan, so the business can switch them on when that changes.
  const not = [...(said.sells === 'retail_only' ? ['wholesale'] : []), ...(said.alterations === 'no' ? ['retail'] : [])];
  return [...new Set([...experienceModules(industry), ...extra])].filter((m) => m !== 'core' && !not.includes(m));
}
