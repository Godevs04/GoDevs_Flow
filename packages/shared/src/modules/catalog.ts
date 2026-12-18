/**
 * Module catalogue — the code-side source of truth for what modules exist,
 * what they depend on and whether their implementation ships in this build.
 *
 * `implemented: false` modules are kept in `draft` and cannot be published by the
 * platform admin, so tenants can never activate a module whose workflows are not built.
 */
export type ModuleCategory = 'foundation' | 'operations' | 'finance' | 'people' | 'industry' | 'platform';

export interface NavItem {
  path: string;
  label: string;
  icon: string; // lucide icon name
  permission: string;
}

export interface ModuleDef {
  id: string;
  name: string;
  description: string;
  category: ModuleCategory;
  version: string;
  dependencies: string[];
  industries: string[];
  implemented: boolean;
  /** Core is not purchasable and cannot be deactivated. */
  alwaysOn?: boolean;
  nav: NavItem[];
}

const ALL = ['*'];

export const MODULE_CATALOG: ModuleDef[] = [
  {
    id: 'core',
    name: 'Core platform',
    description: 'Organisation, branches, warehouses, users, roles and audit log.',
    category: 'foundation',
    version: '1.0.0',
    dependencies: [],
    industries: ALL,
    implemented: true,
    alwaysOn: true,
    nav: [
      { path: '/app/branches', label: 'Branches & warehouses', icon: 'Building2', permission: 'core.branch.view' },
      { path: '/app/users', label: 'Users', icon: 'Users', permission: 'core.user.view' },
      { path: '/app/roles', label: 'Roles', icon: 'ShieldCheck', permission: 'core.role.view' },
      { path: '/app/modules', label: 'Modules', icon: 'Blocks', permission: 'core.module.view' },
      { path: '/app/audit', label: 'Audit log', icon: 'ScrollText', permission: 'core.audit.view' },
      { path: '/app/settings', label: 'Organisation', icon: 'Settings2', permission: 'core.organization.view' },
    ],
  },
  { id: 'catalog', name: 'Product catalogue', description: 'Products, variants, attributes, categories, brands, barcodes and price lists.', category: 'foundation', version: '0.1.0', dependencies: [], industries: ALL, implemented: false, nav: [] },
  { id: 'crm', name: 'Customers (CRM)', description: 'Customer profiles, groups, credit limits, loyalty and statements.', category: 'foundation', version: '0.1.0', dependencies: [], industries: ALL, implemented: false, nav: [] },
  { id: 'inventory', name: 'Inventory', description: 'Stock ledger, batches, serials, transfers, adjustments, counts and valuation.', category: 'operations', version: '0.1.0', dependencies: ['catalog'], industries: ALL, implemented: false, nav: [] },
  { id: 'pos', name: 'POS & billing', description: 'Keyboard-first billing, payments, returns, cash registers and shifts.', category: 'operations', version: '0.1.0', dependencies: ['catalog', 'inventory', 'crm'], industries: ALL, implemented: false, nav: [] },
  { id: 'purchasing', name: 'Purchasing', description: 'Suppliers, purchase orders, goods receipts, bills and returns.', category: 'operations', version: '0.1.0', dependencies: ['catalog', 'inventory'], industries: ALL, implemented: false, nav: [] },
  { id: 'accounting', name: 'Finance & accounting', description: 'Double-entry ledger, journals, statements, bank reconciliation.', category: 'finance', version: '0.1.0', dependencies: [], industries: ALL, implemented: false, nav: [] },
  { id: 'hrm', name: 'People (HRM)', description: 'Employees, departments, attendance, shifts and leave.', category: 'people', version: '0.1.0', dependencies: [], industries: ALL, implemented: false, nav: [] },
  { id: 'payroll', name: 'Payroll', description: 'Salary structures, payroll runs, payslips and statutory components.', category: 'people', version: '0.1.0', dependencies: ['hrm', 'accounting'], industries: ALL, implemented: false, nav: [] },
  { id: 'projects', name: 'Projects & tasks', description: 'Projects, tasks, milestones, budgets and timesheets.', category: 'operations', version: '0.1.0', dependencies: [], industries: ALL, implemented: false, nav: [] },
  { id: 'documents', name: 'Documents', description: 'Attachments, versions and secure document sharing.', category: 'foundation', version: '0.1.0', dependencies: [], industries: ALL, implemented: false, nav: [] },
  { id: 'restaurant', name: 'Restaurant', description: 'Floors, tables, KOT, kitchen display, recipes and food cost.', category: 'industry', version: '0.1.0', dependencies: ['pos'], industries: ['restaurant'], implemented: false, nav: [] },
  { id: 'retail', name: 'Retail & boutique', description: 'Attribute variants, alterations, tailoring and measurements.', category: 'industry', version: '0.1.0', dependencies: ['pos'], industries: ['retail', 'boutique'], implemented: false, nav: [] },
  { id: 'supermarket', name: 'Supermarket', description: 'Weighed items, promotions, replenishment and departments.', category: 'industry', version: '0.1.0', dependencies: ['pos', 'purchasing'], industries: ['supermarket'], implemented: false, nav: [] },
  { id: 'wholesale', name: 'Wholesale & distribution', description: 'Tiered pricing, credit sales, challans, dispatch and territories.', category: 'industry', version: '0.1.0', dependencies: ['pos', 'purchasing', 'crm'], industries: ['wholesale'], implemented: false, nav: [] },
  { id: 'pharmacy', name: 'Pharmacy', description: 'Medicine catalogue, batch and expiry control, prescriptions.', category: 'industry', version: '0.1.0', dependencies: ['pos', 'purchasing'], industries: ['pharmacy'], implemented: false, nav: [] },
  { id: 'electronics', name: 'Electronics', description: 'Serial/IMEI tracking, warranties, repairs and claims.', category: 'industry', version: '0.1.0', dependencies: ['pos'], industries: ['electronics'], implemented: false, nav: [] },
  { id: 'manufacturing', name: 'Manufacturing', description: 'BOM, work orders, consumption, QC and production costing.', category: 'industry', version: '0.1.0', dependencies: ['inventory', 'purchasing'], industries: ['manufacturing'], implemented: false, nav: [] },
  { id: 'hotel', name: 'Hotel', description: 'Rooms, reservations, check-in/out, housekeeping and folios.', category: 'industry', version: '0.1.0', dependencies: ['crm'], industries: ['hotel'], implemented: false, nav: [] },
  { id: 'healthcare', name: 'Clinics', description: 'Patients, appointments, doctor schedules and consultation billing.', category: 'industry', version: '0.1.0', dependencies: ['crm'], industries: ['healthcare'], implemented: false, nav: [] },
  { id: 'salon', name: 'Salon & spa', description: 'Appointments, staff, packages, memberships and commissions.', category: 'industry', version: '0.1.0', dependencies: ['crm'], industries: ['salon'], implemented: false, nav: [] },
  { id: 'automobile', name: 'Automobile workshop', description: 'Vehicles, job cards, parts, technicians and service history.', category: 'industry', version: '0.1.0', dependencies: ['crm', 'inventory'], industries: ['automobile'], implemented: false, nav: [] },
  { id: 'construction', name: 'Construction', description: 'Projects, budgets, site inventory, contractors and progress.', category: 'industry', version: '0.1.0', dependencies: ['projects', 'inventory'], industries: ['construction'], implemented: false, nav: [] },
  { id: 'education', name: 'Education', description: 'Students, courses, batches, fees and attendance.', category: 'industry', version: '0.1.0', dependencies: ['crm'], industries: ['education'], implemented: false, nav: [] },
  { id: 'logistics', name: 'Logistics', description: 'Shipments, vehicles, drivers, dispatch and freight billing.', category: 'industry', version: '0.1.0', dependencies: ['crm'], industries: ['logistics'], implemented: false, nav: [] },
  { id: 'real-estate', name: 'Real estate', description: 'Properties, units, leads, bookings and payment schedules.', category: 'industry', version: '0.1.0', dependencies: ['crm'], industries: ['real-estate'], implemented: false, nav: [] },
  { id: 'services', name: 'Service business', description: 'Service requests, work orders, technicians, SLAs and contracts.', category: 'industry', version: '0.1.0', dependencies: ['crm'], industries: ['services'], implemented: false, nav: [] },
  { id: 'agriculture', name: 'Agriculture', description: 'Crops, farm inputs, expenses, harvests and sales.', category: 'industry', version: '0.1.0', dependencies: ['inventory', 'purchasing'], industries: ['agriculture'], implemented: false, nav: [] },
  { id: 'ecommerce', name: 'E-commerce', description: 'Online catalogue, cart, checkout, orders and inventory sync.', category: 'industry', version: '0.1.0', dependencies: ['catalog', 'inventory', 'crm'], industries: ['ecommerce'], implemented: false, nav: [] },
];

export const INDUSTRIES = [
  'restaurant', 'retail', 'boutique', 'supermarket', 'wholesale', 'pharmacy', 'electronics', 'manufacturing',
  'hotel', 'healthcare', 'salon', 'automobile', 'construction', 'education', 'logistics', 'real-estate',
  'services', 'agriculture', 'ecommerce', 'other',
] as const;
export type Industry = (typeof INDUSTRIES)[number];

const byId = new Map(MODULE_CATALOG.map((m) => [m.id, m]));
export function getModule(id: string): ModuleDef | undefined {
  return byId.get(id);
}
