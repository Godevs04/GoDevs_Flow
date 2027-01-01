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
      { path: '/app/approvals', label: 'Approvals', icon: 'Inbox', permission: 'core.approval.view' },
      { path: '/app/forms', label: 'Forms', icon: 'ClipboardPen', permission: 'core.form.view' },
      { path: '/app/customization', label: 'Customisation', icon: 'Wand2', permission: 'core.customization.view' },
    ],
  },
  {
    id: 'catalog', name: 'Product catalogue', description: 'Products, variants, attributes, categories, barcodes and prices.', category: 'foundation', version: '1.0.0', dependencies: [], industries: ALL, implemented: true,
    nav: [{ path: '/app/products', label: 'Products', icon: 'Package', permission: 'catalog.product.view' }, { path: '/app/categories', label: 'Categories', icon: 'Tags', permission: 'catalog.category.view' }],
  },
  {
    id: 'crm', name: 'Customers (CRM)', description: 'Customer profiles, credit limits, receipts, loyalty and statements.', category: 'foundation', version: '1.0.0', dependencies: [], industries: ALL, implemented: true,
    nav: [{ path: '/app/customers', label: 'Customers', icon: 'Contact', permission: 'crm.customer.view' }],
  },
  {
    id: 'inventory', name: 'Inventory', description: 'Stock ledger, batches, serials, transfers, adjustments, counts and valuation.', category: 'operations', version: '1.0.0', dependencies: ['catalog'], industries: ALL, implemented: true,
    nav: [{ path: '/app/stock', label: 'Stock', icon: 'Boxes', permission: 'inventory.stock.view' }, { path: '/app/reorder', label: 'What to reorder', icon: 'ShoppingCart', permission: 'inventory.stock.view' }, { path: '/app/stock/movements', label: 'Stock ledger', icon: 'ArrowLeftRight', permission: 'inventory.stock.view' }, { path: '/app/stock/adjustments', label: 'Adjustments', icon: 'SlidersHorizontal', permission: 'inventory.adjustment.view' }, { path: '/app/stock/quarantine', label: 'Quarantine', icon: 'ShieldAlert', permission: 'inventory.hold.view' }, { path: '/app/stock/transfers', label: 'Transfers', icon: 'Truck', permission: 'inventory.transfer.view' }, { path: '/app/stock/counts', label: 'Stock counts', icon: 'ClipboardCheck', permission: 'inventory.count.view' }],
  },
  {
    id: 'accounting', name: 'Finance & accounting', description: 'Double-entry ledger, journals, expenses, statements, bank reconciliation, fixed assets and year-end close.', category: 'finance', version: '1.0.0', dependencies: [], industries: ALL, implemented: true,
    nav: [{ path: '/app/money', label: 'Money', icon: 'IndianRupee', permission: 'accounting.summary.view' }, { path: '/app/accounts', label: 'Chart of accounts', icon: 'Landmark', permission: 'accounting.account.view' }, { path: '/app/journals', label: 'Journals', icon: 'BookOpen', permission: 'accounting.journal.view' }, { path: '/app/expenses', label: 'Expenses', icon: 'ReceiptIndianRupee', permission: 'accounting.expense.view' }, { path: '/app/gst-credit', label: 'GST on purchases', icon: 'Percent', permission: 'accounting.gst.view' }, { path: '/app/financials', label: 'Financial statements', icon: 'LineChart', permission: 'accounting.report.view' }, { path: '/app/bank', label: 'Bank reconciliation', icon: 'Banknote', permission: 'accounting.bank.view' }, { path: '/app/assets', label: 'Fixed assets', icon: 'Armchair', permission: 'accounting.asset.view' }, { path: '/app/periods', label: 'Year end & locks', icon: 'LockKeyhole', permission: 'accounting.period.view' }],
  },
  {
    id: 'pos', name: 'POS & billing', description: 'Keyboard-first billing, GST invoices, payments, returns, registers and print designer.', category: 'operations', version: '1.0.0', dependencies: ['catalog', 'inventory', 'crm'], industries: ALL, implemented: true,
    nav: [{ path: '/app/pos', label: 'New bill', icon: 'ScanBarcode', permission: 'pos.sale.create' }, { path: '/app/sales', label: 'Sales', icon: 'Receipt', permission: 'pos.sale.view' }, { path: '/app/quotations', label: 'Quotations', icon: 'FileText', permission: 'pos.quotation.view' }, { path: '/app/offers', label: 'Offers', icon: 'BadgePercent', permission: 'pos.promotion.view' }, { path: '/app/registers', label: 'Cash registers', icon: 'Wallet', permission: 'pos.register.view' }, { path: '/app/reports', label: 'Reports', icon: 'BarChart3', permission: 'pos.report.view' }, { path: '/app/print-designer', label: 'Invoice designer', icon: 'Printer', permission: 'pos.template.view' }],
  },
  {
    id: 'purchasing', name: 'Purchasing', description: 'Suppliers, purchase orders, goods receipts with bills, returns and payments.', category: 'operations', version: '1.0.0', dependencies: ['catalog', 'inventory'], industries: ALL, implemented: true,
    nav: [{ path: '/app/suppliers', label: 'Suppliers', icon: 'Handshake', permission: 'purchasing.supplier.view' }, { path: '/app/purchase-orders', label: 'Purchase orders', icon: 'ClipboardList', permission: 'purchasing.order.view' }, { path: '/app/purchases', label: 'Goods receipts', icon: 'PackageCheck', permission: 'purchasing.receipt.view' }],
  },
  {
    id: 'hrm', name: 'People (HRM)', description: 'Employees, attendance, leave and holiday calendar.', category: 'people', version: '1.0.0', dependencies: [], industries: ALL, implemented: true,
    nav: [{ path: '/app/employees', label: 'Employees', icon: 'IdCard', permission: 'hrm.employee.view' }, { path: '/app/attendance', label: 'Attendance', icon: 'CalendarCheck', permission: 'hrm.attendance.view' }, { path: '/app/leave', label: 'Leave', icon: 'CalendarOff', permission: 'hrm.leave.view' }],
  },
  {
    id: 'payroll', name: 'Payroll', description: 'Salary structures, configurable statutory rules, payroll runs and payslips.', category: 'people', version: '1.0.0', dependencies: ['hrm', 'accounting'], industries: ALL, implemented: true,
    nav: [{ path: '/app/payroll', label: 'Payroll', icon: 'BadgeIndianRupee', permission: 'payroll.run.view' }],
  },
  {
    id: 'projects', name: 'Projects & tasks', description: 'Projects, tasks, milestones, budgets and timesheets.', category: 'operations', version: '1.0.0', dependencies: [], industries: ALL, implemented: true,
    nav: [{ path: '/app/projects', label: 'Projects', icon: 'FolderKanban', permission: 'projects.project.view' }, { path: '/app/timesheets', label: 'Timesheets', icon: 'Timer', permission: 'projects.timesheet.view' }],
  },
  {
    id: 'documents', name: 'Documents', description: 'Attachments, versions and secure document sharing.', category: 'foundation', version: '1.0.0', dependencies: [], industries: ALL, implemented: true,
    nav: [{ path: '/app/documents', label: 'Documents', icon: 'FolderOpen', permission: 'documents.document.view' }],
  },
  {
    id: 'restaurant', name: 'Restaurant', description: 'Floors, tables, KOT, kitchen display, recipes and food cost.', category: 'industry', version: '1.0.0', dependencies: ['pos'], industries: ['restaurant', 'hotel'], implemented: true,
    nav: [{ path: '/app/restaurant', label: 'Floor & orders', icon: 'LayoutGrid', permission: 'restaurant.order.view' }, { path: '/app/kitchen', label: 'Kitchen display', icon: 'ChefHat', permission: 'restaurant.kitchen.view' }, { path: '/app/recipes', label: 'Recipes', icon: 'CookingPot', permission: 'restaurant.recipe.view' }],
  },
  {
    id: 'retail', name: 'Retail & boutique', description: 'Attribute variant matrix, alterations, tailoring and measurements.', category: 'industry', version: '1.0.0', dependencies: ['pos'], industries: ['retail', 'boutique'], implemented: true,
    nav: [{ path: '/app/alterations', label: 'Alterations', icon: 'Scissors', permission: 'retail.alteration.view' }],
  },
  {
    id: 'supermarket', name: 'Supermarket', description: 'Weighed-item barcodes, batch expiry, replenishment and department reports.', category: 'industry', version: '1.0.0', dependencies: ['pos', 'purchasing'], industries: ['supermarket', 'dairy'], implemented: true,
    nav: [{ path: '/app/expiry', label: 'Batches & expiry', icon: 'CalendarClock', permission: 'inventory.stock.view' }],
  },
  {
    id: 'wholesale', name: 'Wholesale & distribution', description: 'Wholesale price tier, credit limits, credit sales, outstanding tracking, and dispatch with delivery challans, e-way bill check and proof of delivery.', category: 'industry', version: '1.0.0', dependencies: ['pos', 'purchasing', 'crm'], industries: ['wholesale', 'footwear'], implemented: true,
    nav: [{ path: '/app/sales-orders', label: 'Sales orders', icon: 'ClipboardCheck', permission: 'wholesale.order.view' }, { path: '/app/price-lists', label: 'Price lists', icon: 'Tags', permission: 'wholesale.pricelist.view' }, { path: '/app/dealers', label: 'Dealer classes', icon: 'Handshake', permission: 'wholesale.dealer.view' }, { path: '/app/back-orders', label: 'Back orders', icon: 'PackageSearch', permission: 'wholesale.backorder.view' }, { path: '/app/dispatch', label: 'Dispatch', icon: 'Truck', permission: 'wholesale.dispatch.view' }],
  },
  {
    id: 'pharmacy', name: 'Pharmacy', description: 'Medicine details, batch and expiry control (FEFO), prescription register.', category: 'industry', version: '1.0.0', dependencies: ['pos', 'purchasing'], industries: ['pharmacy'], implemented: true,
    nav: [{ path: '/app/expiry', label: 'Batches & expiry', icon: 'Pill', permission: 'pharmacy.batch.view' }],
  },
  {
    id: 'electronics', name: 'Electronics', description: 'Serial/IMEI tracking, warranty lookup and cards, and claims with suppliers.', category: 'industry', version: '1.0.0', dependencies: ['pos'], industries: ['electronics'], implemented: true,
    nav: [{ path: '/app/warranty', label: 'Warranty lookup', icon: 'BadgeCheck', permission: 'electronics.warranty.view' }, { path: '/app/claims', label: 'Supplier claims', icon: 'Undo2', permission: 'electronics.claim.view' }],
  },
  {
    id: 'manufacturing', name: 'Manufacturing', description: 'BOM, work orders, material issue, production, QC, wastage and costing.', category: 'industry', version: '1.0.0', dependencies: ['inventory', 'purchasing'], industries: ['manufacturing'], implemented: true,
    nav: [{ path: '/app/boms', label: 'Bills of materials', icon: 'Network', permission: 'manufacturing.bom.view' }, { path: '/app/work-orders', label: 'Work orders', icon: 'Factory', permission: 'manufacturing.workorder.view' }],
  },
  {
    id: 'services', name: 'Service business', description: 'Job cards, technicians, parts and labour, appointments and SLA tracking.', category: 'industry', version: '1.0.0', dependencies: ['crm', 'pos'], industries: ['services', 'automobile', 'salon', 'electronics'], implemented: true,
    nav: [{ path: '/app/jobs', label: 'Job cards', icon: 'Wrench', permission: 'services.job.view' }, { path: '/app/appointments', label: 'Appointments', icon: 'CalendarClock', permission: 'services.appointment.view' }],
  },
  {
    id: 'hotel', name: 'Hotel', description: 'Rooms, reservations, check-in/out, housekeeping and folios.', category: 'industry', version: '1.0.0', dependencies: ['crm', 'pos'], industries: ['hotel'], implemented: true,
    nav: [{ path: '/app/front-desk', label: 'Front desk', icon: 'ConciergeBell', permission: 'hotel.reservation.view' }, { path: '/app/room-chart', label: 'Room chart', icon: 'CalendarRange', permission: 'hotel.reservation.view' }, { path: '/app/housekeeping', label: 'Housekeeping', icon: 'SprayCan', permission: 'hotel.housekeeping.view' }, { path: '/app/rooms', label: 'Rooms & rates', icon: 'BedDouble', permission: 'hotel.room.view' }, { path: '/app/hotel-reports', label: 'Occupancy & ADR', icon: 'Gauge', permission: 'hotel.report.view' }],
  },
  {
    id: 'healthcare', name: 'Clinics', description: 'Patients, appointments, doctor schedules, token queue, consultation records and billing. Not a certified EMR.', category: 'industry', version: '1.0.0', dependencies: ['crm', 'pos', 'hrm'], industries: ['healthcare'], implemented: true,
    nav: [
      { path: '/app/clinic/reception', label: 'Reception', icon: 'CalendarPlus', permission: 'healthcare.appointment.view' },
      { path: '/app/clinic/queue', label: "Doctor's queue", icon: 'Stethoscope', permission: 'healthcare.record.view' },
      { path: '/app/clinic/patients', label: 'Patients', icon: 'HeartPulse', permission: 'healthcare.patient.view' },
      { path: '/app/clinic/setup', label: 'Doctors & fees', icon: 'Hospital', permission: 'healthcare.doctor.view' },
      { path: '/app/clinic/reports', label: 'Clinic reports', icon: 'ChartColumn', permission: 'healthcare.report.view' },
    ],
  },
  {
    id: 'salon', name: 'Salon & spa', description: 'Stylist calendar, service menu, prepaid packages, memberships, visit billing and commissions.', category: 'industry', version: '1.0.0', dependencies: ['services', 'hrm'], industries: ['salon'], implemented: true,
    nav: [
      { path: '/app/salon/calendar', label: 'Stylist calendar', icon: 'CalendarDays', permission: 'services.appointment.view' },
      { path: '/app/salon/services', label: 'Service menu', icon: 'Scissors', permission: 'salon.service.view' },
      { path: '/app/salon/packages', label: 'Packages & memberships', icon: 'Ticket', permission: 'salon.package.view' },
      { path: '/app/salon/clients', label: 'Client history', icon: 'UserRound', permission: 'salon.client.view' },
      { path: '/app/salon/commissions', label: 'Commissions', icon: 'Percent', permission: 'salon.commission.view' },
    ],
  },
  {
    id: 'automobile', name: 'Automobile workshop', description: 'Vehicles, job cards, parts, technicians and service history.', category: 'industry', version: '1.0.0', dependencies: ['services', 'inventory'], industries: ['automobile'], implemented: true,
    nav: [{ path: '/app/workshop', label: 'Workshop bays', icon: 'SquareKanban', permission: 'automobile.job.view' }, { path: '/app/workshop/vehicles', label: 'Vehicles', icon: 'Car', permission: 'automobile.vehicle.view' }, { path: '/app/workshop/reminders', label: 'Service reminders', icon: 'BellRing', permission: 'automobile.reminder.view' }],
  },
  {
    id: 'construction', name: 'Construction', description: 'Projects, budgets, site inventory, contractors and progress.', category: 'industry', version: '1.0.0', dependencies: ['projects', 'inventory'], industries: ['construction'], implemented: true,
    nav: [{ path: '/app/construction/sites', label: 'Site dashboard', icon: 'HardHat', permission: 'construction.site.view' }, { path: '/app/construction/materials', label: 'Site materials', icon: 'PackageOpen', permission: 'construction.material.view' }, { path: '/app/construction/progress', label: 'Daily progress', icon: 'NotebookPen', permission: 'construction.dpr.view' }, { path: '/app/construction/contractors', label: 'Contractor bills', icon: 'FilePenLine', permission: 'construction.contract.view' }, { path: '/app/construction/labour', label: 'Labour register', icon: 'Hammer', permission: 'construction.labour.view' }],
  },
  {
    id: 'education', name: 'Education', description: 'Students, courses, batches, fees and attendance.', category: 'industry', version: '1.0.0', dependencies: ['crm'], industries: ['education'], implemented: true,
    nav: [{ path: '/app/students', label: 'Students', icon: 'GraduationCap', permission: 'education.student.view' }, { path: '/app/class-batches', label: 'Batches & attendance', icon: 'CalendarDays', permission: 'education.batch.view' }, { path: '/app/fee-counter', label: 'Fee counter', icon: 'IndianRupee', permission: 'education.fee.create' }, { path: '/app/fee-dues', label: 'Dues & reports', icon: 'AlarmClock', permission: 'education.fee.view' }],
  },
  {
    id: 'logistics', name: 'Logistics', description: 'Shipments, vehicles, drivers, dispatch and freight billing.', category: 'industry', version: '1.0.0', dependencies: ['crm', 'pos', 'accounting'], industries: ['logistics'], implemented: true,
    nav: [{ path: '/app/logistics/shipments', label: 'Shipments', icon: 'PackagePlus', permission: 'logistics.shipment.view' }, { path: '/app/logistics/dispatch', label: 'Dispatch board', icon: 'Route', permission: 'logistics.trip.view' }, { path: '/app/logistics/billing', label: 'Freight billing', icon: 'ReceiptText', permission: 'logistics.freight.create' }, { path: '/app/logistics/fleet', label: 'Fleet & drivers', icon: 'Container', permission: 'logistics.fleet.view' }, { path: '/app/logistics/reports', label: 'Logistics reports', icon: 'ChartNoAxesColumn', permission: 'logistics.report.view' }],
  },
  {
    id: 'real-estate', name: 'Real estate', description: 'Properties, units, leads, bookings and payment schedules.', category: 'industry', version: '1.0.0', dependencies: ['crm'], industries: ['real-estate'], implemented: true,
    nav: [{ path: '/app/re-units', label: 'Unit inventory', icon: 'Building', permission: 'real-estate.unit.view' }, { path: '/app/re-leads', label: 'Leads', icon: 'SquareKanban', permission: 'real-estate.lead.view' }, { path: '/app/re-bookings', label: 'Bookings', icon: 'FilePen', permission: 'real-estate.booking.view' }, { path: '/app/re-collections', label: 'Collections', icon: 'HandCoins', permission: 'real-estate.report.view' }],
  },
  {
    id: 'agriculture', name: 'Agriculture', description: 'Crops, farm inputs, expenses, harvests and sales.', category: 'industry', version: '1.0.0', dependencies: ['inventory', 'purchasing'], industries: ['agriculture'], implemented: true,
    nav: [{ path: '/app/farm/crops', label: 'Plots & crops', icon: 'Sprout', permission: 'agriculture.cycle.view' }, { path: '/app/farm/inputs', label: 'Inputs & expenses', icon: 'Tractor', permission: 'agriculture.input.view' }, { path: '/app/farm/harvests', label: 'Harvest & sales', icon: 'Wheat', permission: 'agriculture.harvest.view' }, { path: '/app/farm/pnl', label: 'Crop P&L', icon: 'Scale', permission: 'agriculture.report.view' }],
  },
  {
    id: 'ecommerce', name: 'E-commerce', description: 'Online catalogue, cart, checkout, orders and inventory sync.', category: 'industry', version: '1.0.0', dependencies: ['catalog', 'inventory', 'crm', 'pos'], industries: ['ecommerce'], implemented: true,
    nav: [{ path: '/app/online-orders', label: 'Online orders', icon: 'ShoppingBag', permission: 'ecommerce.order.view' }, { path: '/app/online-catalogue', label: 'Online catalogue', icon: 'Globe', permission: 'ecommerce.listing.view' }, { path: '/app/coupons', label: 'Coupons', icon: 'TicketPercent', permission: 'ecommerce.coupon.view' }],
  },
];

export const INDUSTRIES = [
  'restaurant', 'retail', 'boutique', 'supermarket', 'wholesale', 'pharmacy', 'electronics', 'manufacturing',
  'hotel', 'healthcare', 'salon', 'automobile', 'construction', 'education', 'logistics', 'real-estate',
  'services', 'agriculture', 'ecommerce', 'footwear', 'dairy', 'other',
] as const;
export type Industry = (typeof INDUSTRIES)[number];

// ---- SaaS billing & support access (platform work package): Administration screens ----
MODULE_CATALOG.find((m) => m.id === 'core')!.nav.push(
  { path: '/app/subscription', label: 'Subscription & billing', icon: 'CreditCard', permission: 'core.subscription.view' },
  { path: '/app/support-access', label: 'Support access', icon: 'LifeBuoy', permission: 'core.support.view' },
);

const byId = new Map(MODULE_CATALOG.map((m) => [m.id, m]));
export function getModule(id: string): ModuleDef | undefined {
  return byId.get(id);
}

// ---- HR completeness navigation (appended) ------------------------------------------------------
getModule('hrm')?.nav.push(
  { path: '/app/reimbursements', label: 'Reimbursements', icon: 'ReceiptText', permission: 'hrm.reimbursement.create' },
  { path: '/app/reviews', label: 'Performance reviews', icon: 'Star', permission: 'hrm.review.view' },
  { path: '/app/exits', label: 'Exits & settlement', icon: 'DoorOpen', permission: 'hrm.exit.view' },
);
