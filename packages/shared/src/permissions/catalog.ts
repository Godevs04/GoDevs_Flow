/**
 * Permission catalogue.
 * Key format: `<module>.<resource>.<action>`. The module segment must match a module id
 * in the module catalogue so that permissions of inactive modules are never granted.
 */
export const ACTIONS = [
  'view',
  'create',
  'edit',
  'delete',
  'approve',
  'reject',
  'export',
  'print',
  'refund',
  'void',
  'manage',
  'configure',
] as const;
export type Action = (typeof ACTIONS)[number];

export interface ResourceDef {
  key: string;
  label: string;
  actions: readonly Action[];
  /** Sensitive resources (salaries, health records, financial statements) are highlighted in the role editor. */
  sensitive?: boolean;
}

export const PERMISSION_RESOURCES: Record<string, readonly ResourceDef[]> = {
  core: [
    { key: 'organization', label: 'Organisation profile', actions: ['view', 'configure'] },
    { key: 'branch', label: 'Branches', actions: ['view', 'create', 'edit', 'delete'] },
    { key: 'warehouse', label: 'Warehouses', actions: ['view', 'create', 'edit', 'delete'] },
    { key: 'user', label: 'Users', actions: ['view', 'create', 'edit', 'delete'] },
    { key: 'role', label: 'Roles & permissions', actions: ['view', 'manage'] },
    { key: 'module', label: 'Modules', actions: ['view', 'configure'] },
    { key: 'subscription', label: 'Subscription', actions: ['view', 'manage'] },
    { key: 'audit', label: 'Audit log', actions: ['view', 'export'] },
    { key: 'customization', label: 'No-code customisation (fields, forms, workflows, layouts)', actions: ['view', 'configure'] },
    { key: 'approval', label: 'Workflow approvals inbox', actions: ['view', 'approve'] },
    { key: 'form', label: 'Custom forms & submissions', actions: ['view', 'create', 'export'] },
    { key: 'dashboard', label: 'Personal home dashboard', actions: ['configure'] },
    { key: 'notification', label: 'Own notifications', actions: ['view'] },
  ],
  catalog: [
    { key: 'product', label: 'Products', actions: ['view', 'create', 'edit', 'delete', 'export'] },
    { key: 'category', label: 'Categories & brands', actions: ['view', 'manage'] },
    { key: 'price', label: 'Prices & costs', actions: ['view', 'edit', 'approve'], sensitive: true },
  ],
  inventory: [
    { key: 'stock', label: 'Stock balances & movements', actions: ['view', 'export'] },
    { key: 'adjustment', label: 'Stock adjustments', actions: ['view', 'create', 'approve'] },
    { key: 'transfer', label: 'Stock transfers', actions: ['view', 'create', 'approve'] },
    { key: 'count', label: 'Physical counts', actions: ['view', 'create', 'approve'] },
    { key: 'hold', label: 'Quarantine & batch recall', actions: ['view', 'create', 'approve'] },
    { key: 'valuation', label: 'Stock valuation', actions: ['view', 'export'], sensitive: true },
  ],
  pos: [
    { key: 'sale', label: 'Sales billing', actions: ['view', 'create', 'void', 'refund', 'print', 'export'] },
    { key: 'return', label: 'Returns outside the shop\'s policy', actions: ['approve'] },
    { key: 'discount', label: 'Manual discounts above limit', actions: ['approve'] },
    { key: 'promotion', label: 'Offers', actions: ['view', 'manage'] },
    { key: 'register', label: 'Cash register & shifts', actions: ['view', 'manage'] },
    { key: 'report', label: 'Sales & tax reports', actions: ['view', 'export'] },
    { key: 'template', label: 'Invoice designer & printers', actions: ['view', 'configure'] },
    { key: 'quotation', label: 'Quotations', actions: ['view', 'create', 'edit', 'print'] },
  ],
  purchasing: [
    { key: 'order', label: 'Purchase orders', actions: ['view', 'create', 'edit', 'approve', 'reject', 'print'] },
    { key: 'receipt', label: 'Goods receipts & purchase bills', actions: ['view', 'create'] },
    { key: 'return', label: 'Purchase returns', actions: ['view', 'create'] },
    { key: 'payment', label: 'Supplier payments', actions: ['view', 'create'] },
    { key: 'supplier', label: 'Suppliers', actions: ['view', 'create', 'edit', 'delete'] },
  ],
  crm: [
    { key: 'customer', label: 'Customers', actions: ['view', 'create', 'edit', 'delete', 'export'] },
    { key: 'receipt', label: 'Customer receipts', actions: ['view', 'create'] },
    { key: 'loyalty', label: 'Loyalty & memberships', actions: ['view', 'manage'] },
  ],
  accounting: [
    { key: 'summary', label: 'Money summary (cash, dues, GST)', actions: ['view'] },
    { key: 'account', label: 'Chart of accounts', actions: ['view', 'manage'] },
    { key: 'journal', label: 'Journal entries', actions: ['view', 'create', 'approve', 'void'] },
    { key: 'expense', label: 'Expenses', actions: ['view', 'create', 'void'] },
    { key: 'report', label: 'Financial statements', actions: ['view', 'export'], sensitive: true },
    { key: 'period', label: 'Financial periods', actions: ['view', 'manage'] },
    { key: 'gst', label: 'GST credit on purchases', actions: ['view', 'manage'], sensitive: true },
    { key: 'opening', label: 'Moving in: opening balances', actions: ['manage'], sensitive: true },
    { key: 'bank', label: 'Bank reconciliation', actions: ['view', 'manage'] },
    { key: 'asset', label: 'Fixed assets', actions: ['view', 'create', 'manage'] },
  ],
  hrm: [
    { key: 'employee', label: 'Employees', actions: ['view', 'create', 'edit', 'delete'], sensitive: true },
    { key: 'attendance', label: 'Attendance', actions: ['view', 'create', 'edit'] },
    { key: 'leave', label: 'Leave requests', actions: ['view', 'create', 'approve', 'reject'] },
    { key: 'holiday', label: 'Holiday calendar', actions: ['view', 'manage'] },
  ],
  payroll: [
    { key: 'run', label: 'Payroll runs', actions: ['view', 'create', 'approve'], sensitive: true },
    { key: 'structure', label: 'Salary structures & statutory rules', actions: ['view', 'manage'], sensitive: true },
    { key: 'payslip', label: 'Payslips', actions: ['view', 'print'], sensitive: true },
  ],
  restaurant: [
    { key: 'table', label: 'Floors & tables', actions: ['view', 'manage'] },
    { key: 'order', label: 'Table & takeaway orders', actions: ['view', 'create', 'edit', 'void'] },
    { key: 'kitchen', label: 'Kitchen display', actions: ['view', 'edit'] },
    { key: 'recipe', label: 'Recipes & food cost', actions: ['view', 'manage'] },
  ],
  retail: [
    { key: 'alteration', label: 'Alterations & tailoring', actions: ['view', 'create', 'edit'] },
  ],
  pharmacy: [
    { key: 'batch', label: 'Batches & expiry', actions: ['view', 'export'] },
    { key: 'prescription', label: 'Prescription register', actions: ['view'] },
  ],
  manufacturing: [
    { key: 'bom', label: 'Bills of materials', actions: ['view', 'manage'] },
    { key: 'workorder', label: 'Work orders', actions: ['view', 'create', 'edit', 'approve'] },
  ],
  services: [
    { key: 'job', label: 'Job cards & work orders', actions: ['view', 'create', 'edit', 'delete'] },
    { key: 'appointment', label: 'Appointments', actions: ['view', 'create', 'edit'] },
  ],
  electronics: [
    { key: 'warranty', label: 'Serials & warranty lookup', actions: ['view'] },
    { key: 'claim', label: 'Claims with suppliers', actions: ['view', 'create', 'edit'] },
  ],
  wholesale: [
    { key: 'credit', label: 'Credit limit overrides', actions: ['approve'] },
    { key: 'dispatch', label: 'Dispatch & delivery challans', actions: ['view', 'create', 'manage'] },
    { key: 'order', label: 'Sales orders', actions: ['view', 'create', 'approve'] },
    { key: 'pricelist', label: 'Price lists', actions: ['view', 'manage', 'approve'] },
    { key: 'dealer', label: 'Dealer classes & terms', actions: ['view', 'manage'] },
    { key: 'backorder', label: 'Back orders', actions: ['view', 'manage'] },
    { key: 'report', label: 'Wholesale reports', actions: ['view'] },
  ],
  hotel: [
    { key: 'room', label: 'Room types, rooms & tariffs', actions: ['view', 'manage'] },
    { key: 'reservation', label: 'Reservations, check-in & check-out', actions: ['view', 'create', 'edit', 'void'] },
    { key: 'folio', label: 'Guest folios, charges & deposits', actions: ['view', 'create', 'void', 'refund'] },
    { key: 'housekeeping', label: 'Housekeeping board', actions: ['view', 'edit', 'manage'] },
    { key: 'report', label: 'Occupancy & ADR reports', actions: ['view'] },
  ],
  healthcare: [
    { key: 'patient', label: 'Patient registration & demographics', actions: ['view', 'create', 'edit'] },
    { key: 'appointment', label: 'Clinic appointments & token queue', actions: ['view', 'create', 'edit'] },
    { key: 'doctor', label: 'Doctors, schedules & fees', actions: ['view', 'manage'] },
    { key: 'record', label: 'Clinical records (vitals, diagnosis, prescriptions)', actions: ['view', 'edit'], sensitive: true },
    { key: 'report', label: 'Clinic reports', actions: ['view'] },
    { key: 'settings', label: 'Clinic billing settings', actions: ['configure'] },
  ],
  salon: [
    { key: 'service', label: 'Service menu, durations & commission rates', actions: ['view', 'manage'] },
    { key: 'package', label: 'Packages & memberships', actions: ['view', 'create', 'manage'] },
    { key: 'client', label: 'Client history & preferences', actions: ['view', 'edit'] },
    { key: 'commission', label: 'Stylist commission report', actions: ['view'], sensitive: true },
  ],
  projects: [
    { key: 'project', label: 'Projects & milestones', actions: ['view', 'create', 'edit'] },
    { key: 'task', label: 'Tasks', actions: ['view', 'create', 'edit'] },
    { key: 'timesheet', label: 'Timesheets', actions: ['view', 'create'] },
    { key: 'cost', label: 'Project expenses, budget vs actual', actions: ['view', 'create'], sensitive: true },
    { key: 'billing', label: 'Milestone billing', actions: ['create'] },
  ],
  construction: [
    { key: 'site', label: 'Sites & project dashboard', actions: ['view', 'manage'] },
    { key: 'material', label: 'Material requests & site consumption', actions: ['view', 'create', 'approve'] },
    { key: 'contract', label: 'Contractor work orders & RA bills', actions: ['view', 'create', 'approve'] },
    { key: 'payment', label: 'Contractor payments & retention release', actions: ['create'] },
    { key: 'labour', label: 'Daily labour register', actions: ['view', 'create'] },
    { key: 'dpr', label: 'Daily progress reports', actions: ['view', 'create'] },
  ],
  agriculture: [
    { key: 'plot', label: 'Farms, plots & equipment', actions: ['view', 'manage'] },
    { key: 'cycle', label: 'Crop cycles', actions: ['view', 'create', 'edit'] },
    { key: 'input', label: 'Input application & farm expenses', actions: ['view', 'create'] },
    { key: 'harvest', label: 'Harvests', actions: ['view', 'create'] },
    { key: 'sale', label: 'Produce sales', actions: ['create'] },
    { key: 'procurement', label: 'Procurement from farmers', actions: ['create'] },
    { key: 'report', label: 'Crop-cycle profit & loss', actions: ['view'], sensitive: true },
  ],
  automobile: [
    { key: 'vehicle', label: 'Vehicle register & service history', actions: ['view', 'create', 'edit'] },
    { key: 'job', label: 'Workshop jobs: intake, inspection, parts issue, technicians', actions: ['view', 'create', 'edit'] },
    { key: 'estimate', label: 'Estimates & customer approval', actions: ['view', 'approve'] },
    { key: 'reminder', label: 'Service reminders', actions: ['view', 'manage'] },
  ],
  logistics: [
    { key: 'shipment', label: 'Shipments & consignment notes', actions: ['view', 'create', 'edit', 'void'] },
    { key: 'trip', label: 'Trips, dispatch & proof of delivery', actions: ['view', 'create', 'edit'] },
    { key: 'expense', label: 'Trip expenses', actions: ['view', 'create'] },
    { key: 'fleet', label: 'Fleet vehicles & drivers', actions: ['view', 'manage'] },
    { key: 'freight', label: 'Freight billing & GST settings', actions: ['create', 'configure'] },
    { key: 'report', label: 'Logistics reports & trip profitability', actions: ['view'] },
  ],
  education: [
    { key: 'student', label: 'Students & admissions', actions: ['view', 'create', 'edit'] },
    { key: 'batch', label: 'Courses & batches', actions: ['view', 'manage'] },
    { key: 'attendance', label: 'Student attendance', actions: ['view', 'create'] },
    { key: 'fee', label: 'Fee collection, concessions & dues', actions: ['view', 'create', 'approve'] },
    { key: 'report', label: 'Education reports', actions: ['view'] },
  ],
  'real-estate': [
    { key: 'project', label: 'Projects & units setup', actions: ['view', 'manage'] },
    { key: 'unit', label: 'Unit inventory, holds & blocks', actions: ['view', 'edit'] },
    { key: 'lead', label: 'Leads & site visits', actions: ['view', 'create', 'edit'] },
    { key: 'booking', label: 'Bookings, demands & documents', actions: ['view', 'create', 'edit', 'void'] },
    { key: 'receipt', label: 'Receipts against demands', actions: ['view', 'create'] },
    { key: 'commission', label: 'Sales & channel partner commission', actions: ['view'], sensitive: true },
    { key: 'report', label: 'Real estate collections reports', actions: ['view'] },
  ],
  ecommerce: [
    { key: 'order', label: 'Online orders & fulfilment', actions: ['view', 'edit', 'void', 'refund'] },
    { key: 'payment', label: 'Online payment reconciliation', actions: ['create'] },
    { key: 'listing', label: 'Online catalogue & storefront', actions: ['view', 'manage'] },
    { key: 'coupon', label: 'Coupons & promotions', actions: ['view', 'manage'] },
  ],
  documents: [
    { key: 'document', label: 'Documents & attachments', actions: ['view', 'create', 'edit', 'delete'] },
    { key: 'folder', label: 'Document folders', actions: ['manage'] },
  ],
};

// ---- SaaS billing & support access (platform work package) ----
// Granting TeamGoDevs read access to business data is sensitive; the API also requires the owner.
(PERMISSION_RESOURCES.core as ResourceDef[]).push({ key: 'support', label: 'TeamGoDevs support: access grants, and help requests of everyone', actions: ['view', 'manage'], sensitive: true });

// ---- Projects, construction, agriculture, real estate & education gap fixes (appended) ---------
// Adds actions to existing resources without rewriting their entries, so parallel edits merge cleanly.
{
  const add: Record<string, Record<string, Action[]>> = {
    construction: { material: ['void'], labour: ['void'], contract: ['void'] },
    agriculture: { input: ['void'], harvest: ['void'] },
    education: { attendance: ['manage'], fee: ['refund'] },
    'real-estate': { commission: ['approve', 'create'] },
  };
  for (const [moduleId, resources] of Object.entries(add)) {
    PERMISSION_RESOURCES[moduleId] = PERMISSION_RESOURCES[moduleId]!.map((r) => (resources[r.key] ? { ...r, actions: [...r.actions, ...resources[r.key]!.filter((a) => !r.actions.includes(a))] } : r));
  }
}

// ---- Operations packs (workshop, hotel, logistics) — append-only additions -------------------
/** Dispatching a trip despite expired vehicle documents / driver licence or an overloaded vehicle. */
PERMISSION_RESOURCES.logistics = [...(PERMISSION_RESOURCES.logistics ?? []), { key: 'override', label: 'Dispatch overrides (expired documents, overload)', actions: ['approve'] }];
// ---- end operations packs -------------------------------------------------------------------

// ---- HR completeness: reimbursements, performance reviews, exit settlement (appended) ----------
PERMISSION_RESOURCES.hrm = [
  ...(PERMISSION_RESOURCES.hrm ?? []),
  /** create = own claims (linked employee); manage = claims for anyone, see all, pay directly. */
  { key: 'reimbursement', label: 'Expense reimbursements', actions: ['view', 'create', 'approve', 'reject', 'manage'] },
  /** view = own and assigned reviews only; manage = cycles, assignments, every review, final rating. */
  { key: 'review', label: 'Performance reviews', actions: ['view', 'manage'], sensitive: true },
  { key: 'exit', label: 'Exits & full-and-final settlement', actions: ['view', 'create', 'approve'], sensitive: true },
];

export function permissionKey(moduleId: string, resource: string, action: Action): string {
  return `${moduleId}.${resource}.${action}`;
}

/** All concrete permission keys known to the catalogue. */
export function allPermissionKeys(): string[] {
  const keys: string[] = [];
  for (const [moduleId, resources] of Object.entries(PERMISSION_RESOURCES)) {
    for (const r of resources) for (const a of r.actions) keys.push(permissionKey(moduleId, r.key, a));
  }
  return keys;
}

const KNOWN = new Set(allPermissionKeys());

/** A grant is a concrete key, a module wildcard (`inventory.*`) or the owner wildcard (`*`). */
export function isValidGrant(grant: string): boolean {
  if (grant === '*') return true;
  if (grant.endsWith('.*')) return Object.hasOwn(PERMISSION_RESOURCES, grant.slice(0, -2));
  return KNOWN.has(grant);
}
