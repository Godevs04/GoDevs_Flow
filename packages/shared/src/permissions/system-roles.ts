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
    permissions: ['core.*', 'catalog.*', 'inventory.*', 'purchasing.*', 'crm.*', 'pos.*'],
  },
  {
    key: 'branch_manager',
    name: 'Branch Manager',
    description: 'Runs day-to-day operations of assigned branches.',
    permissions: [
      ...view('core', 'organization', 'branch', 'warehouse', 'user'),
      'catalog.product.view', 'inventory.stock.view', 'inventory.adjustment.create', 'inventory.adjustment.approve',
      'inventory.transfer.create', 'inventory.transfer.approve', 'pos.sale.view', 'pos.sale.void', 'pos.sale.refund',
      'pos.discount.approve', 'pos.register.manage', 'purchasing.order.approve', 'purchasing.order.view',
    ],
  },
  {
    key: 'accountant',
    name: 'Accountant',
    description: 'Maintains books, reviews ledgers and financial reports.',
    permissions: ['accounting.*', 'core.audit.view', 'pos.sale.view', 'purchasing.bill.view', 'purchasing.bill.approve', 'inventory.valuation.view'],
  },
  {
    key: 'cashier',
    name: 'Cashier',
    description: 'Bills customers at the counter.',
    permissions: ['pos.sale.view', 'pos.sale.create', 'pos.sale.print', 'catalog.product.view', 'crm.customer.view', 'crm.customer.create'],
  },
  {
    key: 'sales_executive',
    name: 'Sales Executive',
    description: 'Handles customers and sales documents.',
    permissions: ['crm.customer.view', 'crm.customer.create', 'crm.customer.edit', 'catalog.product.view', 'pos.sale.view', 'pos.sale.create'],
  },
  {
    key: 'purchase_manager',
    name: 'Purchase Manager',
    description: 'Raises and approves purchases, manages suppliers.',
    permissions: ['purchasing.*', 'catalog.product.view', 'inventory.stock.view'],
  },
  {
    key: 'inventory_manager',
    name: 'Inventory Manager',
    description: 'Owns stock accuracy across warehouses.',
    permissions: ['inventory.*', 'catalog.*', 'core.warehouse.view'],
  },
  {
    key: 'hr_manager',
    name: 'HR Manager',
    description: 'Manages employees, attendance and leave.',
    permissions: ['hrm.*', 'payroll.run.view'],
  },
  {
    key: 'auditor',
    name: 'Auditor',
    description: 'Read-only access to records and the audit log.',
    permissions: [
      ...view('core', 'organization', 'branch', 'warehouse', 'user', 'role', 'audit'),
      'core.audit.export', 'accounting.account.view', 'accounting.journal.view', 'accounting.report.view',
      'inventory.stock.view', 'pos.sale.view', 'purchasing.order.view',
    ],
  },
];
