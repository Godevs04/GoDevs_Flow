import type { ProductDetails } from '@godevsflow/shared/industry';
import type { Api } from './http';
import type { Rng } from './rng';

/** Product definition in rupees (converted to paise by the engine). */
export interface ProductSpec {
  name: string;
  cat?: string;
  price: number;
  gst: number;
  cost: number;
  hsn?: string;
  unit?: string;
  kind?: 'standard' | 'service' | 'raw_material' | 'semi_finished' | 'finished_good' | 'menu_item' | 'ingredient' | 'medicine';
  /** Opening stock in units (whole or fractional, e.g. 12.5 kg). */
  open?: number;
  tracking?: 'batch' | 'serial';
  /** Shelf life in days for batch items (expiry = receipt date + shelf). */
  shelf?: number;
  /** Keeps for a few days only: it comes with the trade's own deliveries, never as opening stock. */
  fresh?: boolean;
  mrp?: number;
  wholesale?: number;
  reorder?: number;
  incl?: boolean;
  plu?: string;
  drug?: { genericName: string; schedule?: 'OTC' | 'H' | 'H1' | 'G'; manufacturer?: string };
  menu?: { station: string; foodType: 'veg' | 'non_veg' | 'egg'; modifiers?: { name: string; price: number }[] };
  /** Recipe as [ingredient name, qty in units]. */
  /** [ingredient, qty per plate, expected wastage % (trim, peel, bones) — consumed on top of the net qty] */
  recipe?: [string, number, number?][];
  warranty?: number;
  brand?: string;
  offer?: number;
  /** Relative sales frequency (default 1; 0 = never sold at the counter). */
  w?: number;
  /** Quantity per sale line in units [min, max]; weighed items use fractional values. */
  q?: [number, number];
  variants?: Record<string, string[]>;
  /** Facts of the trade: article number of a shoe, net content of a pack. */
  details?: ProductDetails;
}

export interface CustomerSpec {
  name: string;
  phone?: string;
  gstin?: string;
  city?: string;
  state?: string;
  tier?: 'retail' | 'wholesale';
  credit?: number;
  creditDays?: number;
  group?: string;
  measurements?: Record<string, string>;
  email?: string;
}

export interface SupplierSpec {
  name: string;
  gstin?: string;
  city: string;
  state: string;
  phone?: string;
  terms?: number;
  /** Category names (or product names) this supplier supplies. */
  supplies: string[];
}

export interface EmployeeSpec {
  name: string;
  designation: string;
  department: string;
  ctc: number;
  joined: string;
  gender: 'female' | 'male';
  branch?: string;
  esi?: boolean;
  phone?: string;
}

export interface OrgSpec {
  key: string;
  seed: number;
  name: string;
  legalName: string;
  industry: string;
  plan: 'growth' | 'enterprise';
  modules: string[];
  /** Features agreed beside the plan, for functions no plan on sale has yet. */
  agreed?: string[];
  /** The shop looks at returned goods first, so every return says in which state they are. */
  inspectsReturns?: boolean;
  ownerEmail: string;
  ownerName: string;
  phone: string;
  email: string;
  pan: string;
  gstin: string;
  address: { line1: string; line2?: string; city: string; state: string; postalCode: string };
  upiId?: string;
  invoiceTerms?: string;
  mainBranchName: string;
  branches: { name: string; code: string; city: string; line1?: string; postalCode?: string; warehouses: { name: string; code: string; type: 'store' | 'warehouse' | 'kitchen' | 'production' }[] }[];
  staff: { name: string; email: string; role: string; branches: string[] | 'all' }[];
  /** Branch and warehouse where daily selling happens; where stock is received and opened. */
  sellBranch: string;
  sellWarehouse: string;
  buyWarehouse: string;
  cashier: string;
  categories: string[];
  products: ProductSpec[];
  customers: CustomerSpec[];
  suppliers: SupplierSpec[];
  employees: EmployeeSpec[];
  capital: number;
  sales?: { perDay: [number, number]; lines: [number, number]; customerShare: number; payMix: [number, number, number]; open: [number, number] };
  /** B2B credit selling on top of counter sales (wholesale / manufacturing). */
  b2b?: { perWeek: number; lines: [number, number]; qtyScale: number };
  expenses: { day: number; code: string; payee: string; amount: number; method: 'cash' | 'bank' | 'upi' | 'card'; note?: string; tax?: number }[];
  /** Industry-specific setup and history; called once master data exists. */
  extra?: (h: H) => void | Promise<void>;
  suspended?: boolean;
  noHistory?: boolean;
}

export interface Doc {
  id: string;
  [k: string]: unknown;
}

export interface SaleRec {
  id: string;
  number: string;
  totalMinor: number;
  customerId?: string;
  day: number;
  lineCount: number;
}

/** Shared state while seeding one organisation. */
export interface H {
  spec: OrgSpec;
  r: Rng;
  orgId: string;
  owner: Api;
  user: (email: string) => Api;
  branch: Map<string, string>;
  wh: Map<string, string>;
  products: Map<string, Doc & { salePriceMinor: number; taxRate: number; priceIncludesTax: boolean; kind: string; tracking: string; unit: string }>;
  spec4: Map<string, ProductSpec>;
  customers: Map<string, Doc>;
  suppliers: Map<string, Doc>;
  employees: Map<string, Doc>;
  accounts: Map<string, string>;
  sales: SaleRec[];
  /** Schedule an event at a moment; events run in time order. */
  at: (when: Date, label: string, run: () => Promise<unknown>) => void;
  /** Local time `days` before today (negative = past). */
  day: (offset: number, hour: number, minute?: number) => Date;
  /** A moment earlier today, `frac` of the way through today's trading window. */
  today: (frac: number) => Date;
  pay: (lines: { productId: string; qtyMilli: number }[], method: 'cash' | 'upi' | 'card', tier?: string) => { method: string; amountMinor: number }[];
  stats: Record<string, number>;
  /** Employee id → last working day (YYYY-MM-DD); attendance stops after it. */
  leftOn: Map<string, string>;
}

export const rs = (rupees: number) => Math.round(rupees * 100);
export const units = (u: number) => Math.round(u * 1000);
