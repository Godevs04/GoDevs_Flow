/**
 * Predefined roles created for every organisation. They are marked `system`:
 * the Owner role cannot be edited or deleted; the others can be edited by the org admin.
 */
export interface SystemRoleDef {
  key: string;
  name: string;
  description: string;
  permissions: string[];
  locked?: boolean;
}

const view = (m: string, ...r: string[]) => r.map((x) => `${m}.${x}.view`);

export const SYSTEM_ROLES: SystemRoleDef[] = [
  { key: 'owner', name: 'Owner', description: 'Full control of the organisation, including billing.', permissions: ['*'], locked: true },
  {
    key: 'org_admin',
    name: 'Organisation Admin',
    description: 'Configures the organisation, users, roles and modules.',
    permissions: ['core.*', 'catalog.*', 'inventory.*', 'purchasing.*', 'crm.*', 'pos.*', 'restaurant.*', 'retail.*', 'pharmacy.*', 'manufacturing.*', 'services.*', 'electronics.*', 'wholesale.*', 'hrm.*', 'accounting.account.view', 'accounting.expense.view', 'accounting.expense.create'],
  },
  {
    key: 'branch_manager',
    name: 'Branch Manager',
    description: 'Runs day-to-day operations of assigned branches.',
    permissions: [
      ...view('core', 'organization', 'branch', 'warehouse', 'user'),
      'catalog.product.view', 'catalog.product.create', 'catalog.product.edit', 'inventory.stock.view', 'inventory.adjustment.view', 'inventory.adjustment.create', 'inventory.adjustment.approve',
      'inventory.transfer.view', 'inventory.transfer.create', 'inventory.transfer.approve', 'inventory.count.view', 'inventory.count.create',
      'pos.sale.view', 'pos.sale.create', 'pos.sale.print', 'pos.sale.void', 'pos.sale.refund', 'pos.discount.approve', 'pos.register.view', 'pos.register.manage', 'pos.report.view',
      'crm.customer.view', 'crm.customer.create', 'crm.customer.edit', 'crm.receipt.view', 'crm.receipt.create',
      'purchasing.order.view', 'purchasing.order.create', 'purchasing.order.approve', 'purchasing.receipt.view', 'purchasing.receipt.create', 'purchasing.supplier.view',
      'restaurant.table.view', 'restaurant.order.view', 'restaurant.order.create', 'restaurant.order.edit', 'restaurant.order.void', 'restaurant.kitchen.view', 'restaurant.recipe.view',
      'retail.alteration.view', 'retail.alteration.create', 'retail.alteration.edit', 'pharmacy.batch.view', 'pharmacy.prescription.view',
      'services.job.view', 'services.job.create', 'services.job.edit', 'services.appointment.view', 'services.appointment.create', 'services.appointment.edit',
      'manufacturing.bom.view', 'manufacturing.workorder.view', 'manufacturing.workorder.create', 'manufacturing.workorder.edit', 'electronics.warranty.view',
      'hrm.attendance.view', 'hrm.attendance.create', 'hrm.leave.view', 'hrm.leave.approve', 'hrm.leave.reject', 'accounting.expense.view', 'accounting.expense.create',
    ],
  },
  {
    key: 'store_manager',
    name: 'Store Manager',
    description: 'Runs the shop floor: billing, stock and customers for assigned branches.',
    permissions: [
      'catalog.product.view', 'catalog.product.create', 'catalog.product.edit', 'inventory.stock.view', 'inventory.adjustment.view', 'inventory.adjustment.create',
      'inventory.transfer.view', 'inventory.transfer.create', 'pos.sale.view', 'pos.sale.create', 'pos.sale.print', 'pos.sale.refund', 'pos.register.view', 'pos.register.manage', 'pos.report.view',
      'crm.customer.view', 'crm.customer.create', 'crm.customer.edit', 'crm.receipt.view', 'crm.receipt.create', 'retail.alteration.view', 'retail.alteration.create', 'retail.alteration.edit',
      'pharmacy.batch.view', 'electronics.warranty.view',
    ],
  },
  {
    key: 'accountant',
    name: 'Accountant',
    description: 'Maintains books, reviews ledgers and financial reports.',
    permissions: ['accounting.*', 'core.audit.view', 'pos.sale.view', 'pos.report.view', 'pos.report.export', 'purchasing.receipt.view', 'purchasing.payment.view', 'purchasing.payment.create', 'purchasing.supplier.view', 'crm.customer.view', 'crm.receipt.view', 'crm.receipt.create', 'inventory.valuation.view', 'payroll.run.view'],
  },
  {
    key: 'cashier',
    name: 'Cashier',
    description: 'Bills customers at the counter.',
    permissions: ['pos.sale.view', 'pos.sale.create', 'pos.sale.print', 'pos.register.view', 'catalog.product.view', 'crm.customer.view', 'crm.customer.create', 'restaurant.table.view', 'restaurant.order.view', 'restaurant.order.create', 'restaurant.order.edit'],
  },
  {
    key: 'sales_executive',
    name: 'Sales Executive',
    description: 'Handles customers and sales documents.',
    permissions: ['crm.customer.view', 'crm.customer.create', 'crm.customer.edit', 'crm.receipt.view', 'catalog.product.view', 'pos.sale.view', 'pos.sale.create', 'pos.sale.print', 'services.appointment.view', 'services.appointment.create'],
  },
  {
    key: 'purchase_manager',
    name: 'Purchase Manager',
    description: 'Raises and approves purchases, manages suppliers.',
    permissions: ['purchasing.*', 'catalog.product.view', 'catalog.product.create', 'inventory.stock.view'],
  },
  {
    key: 'inventory_manager',
    name: 'Inventory Manager',
    description: 'Owns stock accuracy across warehouses.',
    permissions: ['inventory.*', 'catalog.*', 'core.warehouse.view', 'purchasing.receipt.view', 'pharmacy.batch.view'],
  },
  {
    key: 'warehouse_manager',
    name: 'Warehouse Manager',
    description: 'Receives goods, moves stock and runs physical counts at assigned warehouses.',
    permissions: ['inventory.stock.view', 'inventory.transfer.view', 'inventory.transfer.create', 'inventory.transfer.approve', 'inventory.count.view', 'inventory.count.create', 'inventory.adjustment.view', 'inventory.adjustment.create', 'purchasing.receipt.view', 'purchasing.receipt.create', 'purchasing.order.view', 'catalog.product.view', 'core.warehouse.view'],
  },
  {
    key: 'hr_manager',
    name: 'HR Manager',
    description: 'Manages employees, attendance and leave.',
    permissions: ['hrm.*', 'payroll.run.view', 'payroll.payslip.view'],
  },
  {
    key: 'payroll_executive',
    name: 'Payroll Executive',
    description: 'Prepares monthly payroll and payslips for approval.',
    permissions: ['payroll.run.view', 'payroll.run.create', 'payroll.structure.view', 'payroll.payslip.view', 'payroll.payslip.print', 'hrm.employee.view', 'hrm.attendance.view'],
  },
  {
    key: 'restaurant_manager',
    name: 'Restaurant Manager',
    description: 'Runs the floor, menu, recipes and billing of the restaurant.',
    permissions: ['restaurant.*', 'pos.sale.view', 'pos.sale.create', 'pos.sale.print', 'pos.sale.void', 'pos.sale.refund', 'pos.register.view', 'pos.register.manage', 'pos.report.view', 'catalog.product.view', 'catalog.product.create', 'catalog.product.edit', 'inventory.stock.view', 'inventory.adjustment.create', 'crm.customer.view', 'crm.customer.create'],
  },
  {
    key: 'kitchen_manager',
    name: 'Kitchen Manager',
    description: 'Works the kitchen display and manages recipes and ingredient stock.',
    permissions: ['restaurant.kitchen.view', 'restaurant.kitchen.edit', 'restaurant.recipe.view', 'restaurant.recipe.manage', 'restaurant.order.view', 'inventory.stock.view', 'inventory.adjustment.view', 'inventory.adjustment.create', 'catalog.product.view'],
  },
  {
    key: 'auditor',
    name: 'Auditor',
    description: 'Read-only access to records and the audit log.',
    permissions: [
      ...view('core', 'organization', 'branch', 'warehouse', 'user', 'role', 'audit'),
      'core.audit.export', 'accounting.account.view', 'accounting.journal.view', 'accounting.report.view', 'accounting.expense.view',
      'inventory.stock.view', 'inventory.valuation.view', 'pos.sale.view', 'pos.report.view', 'purchasing.order.view', 'purchasing.receipt.view', 'crm.customer.view',
    ],
  },
];

// ---- Projects, construction and agriculture (appended) ----------------------------------------
{
  const PROJECT_WORK = ['projects.project.view', 'projects.task.view', 'projects.task.create', 'projects.task.edit', 'projects.timesheet.view', 'projects.timesheet.create'];
  const extra: Record<string, string[]> = {
    org_admin: ['projects.*', 'construction.*', 'agriculture.*'],
    branch_manager: [
      ...PROJECT_WORK, 'projects.project.create', 'projects.project.edit', 'projects.cost.view', 'projects.cost.create',
      'construction.site.view', 'construction.material.view', 'construction.material.create', 'construction.material.approve', 'construction.labour.view', 'construction.labour.create',
      'construction.dpr.view', 'construction.dpr.create', 'construction.contract.view',
      'agriculture.plot.view', 'agriculture.cycle.view', 'agriculture.cycle.create', 'agriculture.cycle.edit', 'agriculture.input.view', 'agriculture.input.create',
      'agriculture.harvest.view', 'agriculture.harvest.create', 'agriculture.sale.create', 'agriculture.procurement.create',
    ],
    accountant: ['projects.project.view', 'projects.cost.view', 'projects.cost.create', 'projects.timesheet.view', 'construction.site.view', 'construction.contract.view', 'construction.payment.create', 'agriculture.cycle.view', 'agriculture.report.view'],
    purchase_manager: ['construction.material.view', 'construction.material.approve', 'construction.contract.view', 'agriculture.procurement.create'],
    inventory_manager: ['construction.material.view', 'construction.material.create', 'agriculture.input.view', 'agriculture.harvest.view'],
    warehouse_manager: ['construction.material.view', 'construction.material.create'],
    auditor: ['projects.project.view', 'projects.cost.view', 'projects.timesheet.view', 'construction.site.view', 'construction.contract.view', 'agriculture.cycle.view', 'agriculture.report.view'],
  };
  for (const r of SYSTEM_ROLES) r.permissions.push(...(extra[r.key] ?? []));
  SYSTEM_ROLES.push(
    {
      key: 'project_manager', name: 'Project Manager', description: 'Plans projects, tasks and milestones, tracks budgets and bills milestones.',
      permissions: ['projects.*', 'construction.*', 'crm.customer.view', 'catalog.product.view', 'inventory.stock.view', 'inventory.transfer.view', 'inventory.transfer.create', 'purchasing.order.view', 'purchasing.order.create', 'purchasing.supplier.view', 'hrm.employee.view', 'accounting.account.view', 'accounting.expense.view', 'pos.sale.view'],
    },
    {
      key: 'site_engineer', name: 'Site Engineer', description: 'Runs a construction site: material requests and issues, labour register and daily progress.',
      permissions: [...PROJECT_WORK, 'construction.site.view', 'construction.material.view', 'construction.material.create', 'construction.labour.view', 'construction.labour.create', 'construction.dpr.view', 'construction.dpr.create', 'construction.contract.view', 'catalog.product.view', 'inventory.stock.view', 'inventory.transfer.view', 'inventory.transfer.approve', 'purchasing.receipt.view', 'purchasing.receipt.create', 'purchasing.order.view'],
    },
    {
      key: 'farm_manager', name: 'Farm Manager', description: 'Manages plots, crop cycles, input application, farm expenses, harvests and produce sales.',
      permissions: ['agriculture.*', 'catalog.product.view', 'inventory.stock.view', 'purchasing.supplier.view', 'purchasing.supplier.create', 'purchasing.receipt.view', 'crm.customer.view', 'crm.customer.create', 'accounting.account.view', 'accounting.expense.view', 'pos.sale.view'],
    },
  );
}
