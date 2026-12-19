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
    permissions: ['core.*', 'catalog.*', 'inventory.*', 'purchasing.*', 'crm.*', 'pos.*', 'restaurant.*', 'retail.*', 'pharmacy.*', 'manufacturing.*', 'services.*', 'electronics.*', 'wholesale.*', 'hrm.*', 'accounting.account.view', 'accounting.expense.view', 'accounting.expense.create', 'automobile.*', 'logistics.*'],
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
      'automobile.vehicle.view', 'automobile.vehicle.create', 'automobile.vehicle.edit', 'automobile.job.view', 'automobile.job.create', 'automobile.job.edit', 'automobile.estimate.view', 'automobile.estimate.approve', 'automobile.reminder.view', 'automobile.reminder.manage',
      'logistics.shipment.view', 'logistics.shipment.create', 'logistics.shipment.edit', 'logistics.shipment.void', 'logistics.trip.view', 'logistics.trip.create', 'logistics.trip.edit', 'logistics.expense.view', 'logistics.expense.create', 'logistics.fleet.view', 'logistics.fleet.manage', 'logistics.freight.create', 'logistics.report.view',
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
      'automobile.vehicle.view', 'automobile.vehicle.create', 'automobile.vehicle.edit', 'automobile.job.view', 'automobile.job.create', 'automobile.job.edit', 'automobile.estimate.view', 'automobile.reminder.view',
    ],
  },
  {
    key: 'accountant',
    name: 'Accountant',
    description: 'Maintains books, reviews ledgers and financial reports.',
    permissions: ['accounting.*', 'core.audit.view', 'pos.sale.view', 'pos.report.view', 'pos.report.export', 'purchasing.receipt.view', 'purchasing.payment.view', 'purchasing.payment.create', 'purchasing.supplier.view', 'crm.customer.view', 'crm.receipt.view', 'crm.receipt.create', 'inventory.valuation.view', 'payroll.run.view', 'logistics.shipment.view', 'logistics.trip.view', 'logistics.expense.view', 'logistics.freight.create', 'logistics.report.view'],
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
    permissions: ['crm.customer.view', 'crm.customer.create', 'crm.customer.edit', 'crm.receipt.view', 'catalog.product.view', 'pos.sale.view', 'pos.sale.create', 'pos.sale.print', 'services.appointment.view', 'services.appointment.create', 'automobile.vehicle.view', 'automobile.vehicle.create', 'automobile.job.view', 'automobile.job.create', 'automobile.estimate.view', 'automobile.reminder.view', 'automobile.reminder.manage', 'logistics.shipment.view', 'logistics.shipment.create'],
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
      'automobile.vehicle.view', 'automobile.job.view', 'automobile.estimate.view', 'automobile.reminder.view', 'logistics.shipment.view', 'logistics.trip.view', 'logistics.expense.view', 'logistics.fleet.view', 'logistics.report.view',
    ],
  },
];
