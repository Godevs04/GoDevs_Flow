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
    permissions: ['core.*', 'catalog.*', 'inventory.*', 'purchasing.*', 'crm.*', 'pos.*', 'restaurant.*', 'retail.*', 'pharmacy.*', 'manufacturing.*', 'services.*', 'electronics.*', 'wholesale.*', 'hrm.*', 'accounting.account.view', 'accounting.summary.view', 'accounting.gst.view', 'accounting.expense.view', 'accounting.expense.create', 'hotel.*', 'salon.*', 'healthcare.patient.view', 'healthcare.patient.create', 'healthcare.patient.edit', 'healthcare.appointment.view', 'healthcare.appointment.create', 'healthcare.appointment.edit', 'healthcare.doctor.view', 'healthcare.doctor.manage', 'healthcare.report.view', 'healthcare.settings.configure', 'automobile.*', 'logistics.*', 'education.*', 'real-estate.*'],
  },
  {
    key: 'branch_manager',
    name: 'Branch Manager',
    description: 'Runs day-to-day operations of assigned branches.',
    permissions: [
      ...view('core', 'organization', 'branch', 'warehouse', 'user'),
      'catalog.product.view', 'catalog.product.create', 'catalog.product.edit', 'inventory.stock.view', 'inventory.adjustment.view', 'inventory.adjustment.create', 'inventory.adjustment.approve',
      'inventory.transfer.view', 'inventory.transfer.create', 'inventory.transfer.approve', 'inventory.count.view', 'inventory.count.create', 'wholesale.dispatch.view', 'wholesale.dispatch.create', 'wholesale.dispatch.manage',
      'pos.sale.view', 'pos.sale.create', 'pos.sale.print', 'pos.sale.void', 'pos.sale.refund', 'pos.discount.approve', 'pos.register.view', 'pos.register.manage', 'pos.report.view',
      'crm.customer.view', 'crm.customer.create', 'crm.customer.edit', 'crm.receipt.view', 'crm.receipt.create',
      'purchasing.order.view', 'purchasing.order.create', 'purchasing.order.approve', 'purchasing.receipt.view', 'purchasing.receipt.create', 'purchasing.supplier.view',
      'restaurant.table.view', 'restaurant.order.view', 'restaurant.order.create', 'restaurant.order.edit', 'restaurant.order.void', 'restaurant.kitchen.view', 'restaurant.recipe.view',
      'retail.alteration.view', 'retail.alteration.create', 'retail.alteration.edit', 'pharmacy.batch.view', 'pharmacy.prescription.view',
      'services.job.view', 'services.job.create', 'services.job.edit', 'services.appointment.view', 'services.appointment.create', 'services.appointment.edit',
      'manufacturing.bom.view', 'manufacturing.workorder.view', 'manufacturing.workorder.create', 'manufacturing.workorder.edit', 'electronics.warranty.view',
      'hrm.attendance.view', 'hrm.attendance.create', 'hrm.leave.view', 'hrm.leave.approve', 'hrm.leave.reject', 'accounting.summary.view', 'accounting.expense.view', 'accounting.expense.create',
      'hotel.room.view', 'hotel.room.manage', 'hotel.reservation.view', 'hotel.reservation.create', 'hotel.reservation.edit', 'hotel.reservation.void', 'hotel.folio.view', 'hotel.folio.create', 'hotel.folio.void', 'hotel.folio.refund', 'hotel.housekeeping.view', 'hotel.housekeeping.edit', 'hotel.housekeeping.manage', 'hotel.report.view',
      'salon.service.view', 'salon.package.view', 'salon.package.create', 'salon.client.view', 'salon.client.edit', 'salon.commission.view',
      'healthcare.patient.view', 'healthcare.patient.create', 'healthcare.patient.edit', 'healthcare.appointment.view', 'healthcare.appointment.create', 'healthcare.appointment.edit', 'healthcare.doctor.view', 'healthcare.report.view',
      'automobile.vehicle.view', 'automobile.vehicle.create', 'automobile.vehicle.edit', 'automobile.job.view', 'automobile.job.create', 'automobile.job.edit', 'automobile.estimate.view', 'automobile.estimate.approve', 'automobile.reminder.view', 'automobile.reminder.manage',
      'logistics.shipment.view', 'logistics.shipment.create', 'logistics.shipment.edit', 'logistics.shipment.void', 'logistics.trip.view', 'logistics.trip.create', 'logistics.trip.edit', 'logistics.expense.view', 'logistics.expense.create', 'logistics.fleet.view', 'logistics.fleet.manage', 'logistics.freight.create', 'logistics.report.view',
      'education.student.view', 'education.student.create', 'education.student.edit', 'education.batch.view', 'education.batch.manage', 'education.attendance.view', 'education.attendance.create', 'education.fee.view', 'education.fee.create', 'education.fee.approve', 'education.report.view',
      'real-estate.project.view', 'real-estate.unit.view', 'real-estate.unit.edit', 'real-estate.lead.view', 'real-estate.lead.create', 'real-estate.lead.edit', 'real-estate.booking.view', 'real-estate.booking.create', 'real-estate.booking.edit', 'real-estate.receipt.view', 'real-estate.receipt.create', 'real-estate.report.view',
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
    permissions: ['accounting.*', 'core.audit.view', 'pos.sale.view', 'pos.report.view', 'pos.report.export', 'purchasing.receipt.view', 'purchasing.payment.view', 'purchasing.payment.create', 'purchasing.supplier.view', 'crm.customer.view', 'crm.receipt.view', 'crm.receipt.create', 'inventory.valuation.view', 'payroll.run.view', 'hotel.folio.view', 'hotel.report.view', 'logistics.shipment.view', 'logistics.trip.view', 'logistics.expense.view', 'logistics.freight.create', 'logistics.report.view', 'education.fee.view', 'education.report.view', 'real-estate.booking.view', 'real-estate.receipt.view', 'real-estate.receipt.create', 'real-estate.commission.view', 'real-estate.report.view'],
  },
  {
    key: 'cashier',
    name: 'Cashier',
    description: 'Bills customers at the counter.',
    permissions: ['pos.sale.view', 'pos.sale.create', 'pos.sale.print', 'pos.register.view', 'catalog.product.view', 'crm.customer.view', 'crm.customer.create', 'restaurant.table.view', 'restaurant.order.view', 'restaurant.order.create', 'restaurant.order.edit', 'education.student.view', 'education.fee.view', 'education.fee.create'],
  },
  {
    key: 'sales_executive',
    name: 'Sales Executive',
    description: 'Handles customers and sales documents.',
    permissions: ['crm.customer.view', 'crm.customer.create', 'crm.customer.edit', 'crm.receipt.view', 'catalog.product.view', 'pos.sale.view', 'pos.sale.create', 'pos.sale.print', 'pos.quotation.view', 'pos.quotation.create', 'pos.quotation.edit', 'pos.quotation.print', 'wholesale.dispatch.view', 'services.appointment.view', 'services.appointment.create', 'automobile.vehicle.view', 'automobile.vehicle.create', 'automobile.job.view', 'automobile.job.create', 'automobile.estimate.view', 'automobile.reminder.view', 'automobile.reminder.manage', 'logistics.shipment.view', 'logistics.shipment.create', 'education.student.view', 'education.student.create', 'education.batch.view', 'real-estate.project.view', 'real-estate.unit.view', 'real-estate.unit.edit', 'real-estate.lead.view', 'real-estate.lead.create', 'real-estate.lead.edit', 'real-estate.booking.view', 'real-estate.booking.create'],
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
    permissions: ['inventory.stock.view', 'inventory.transfer.view', 'inventory.transfer.create', 'inventory.transfer.approve', 'inventory.count.view', 'inventory.count.create', 'inventory.adjustment.view', 'inventory.adjustment.create', 'purchasing.receipt.view', 'purchasing.receipt.create', 'purchasing.order.view', 'catalog.product.view', 'core.warehouse.view', 'wholesale.dispatch.view', 'wholesale.dispatch.create', 'wholesale.dispatch.manage'],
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
      'core.audit.export', 'accounting.account.view', 'accounting.journal.view', 'accounting.report.view', 'accounting.gst.view', 'accounting.expense.view', 'accounting.bank.view', 'accounting.asset.view', 'accounting.period.view',
      'inventory.stock.view', 'inventory.valuation.view', 'pos.sale.view', 'pos.report.view', 'purchasing.order.view', 'purchasing.receipt.view', 'crm.customer.view',
      'hotel.room.view', 'hotel.reservation.view', 'hotel.folio.view', 'hotel.housekeeping.view', 'hotel.report.view',
      'automobile.vehicle.view', 'automobile.job.view', 'automobile.estimate.view', 'automobile.reminder.view', 'logistics.shipment.view', 'logistics.trip.view', 'logistics.expense.view', 'logistics.fleet.view', 'logistics.report.view',
    ],
  },
  {
    key: 'front_office',
    name: 'Front Office Executive',
    description: 'Takes reservations, checks guests in and out, posts folio charges and collects payments.',
    permissions: [
      'hotel.room.view', 'hotel.reservation.view', 'hotel.reservation.create', 'hotel.reservation.edit', 'hotel.folio.view', 'hotel.folio.create', 'hotel.housekeeping.view',
      'pos.sale.view', 'pos.sale.create', 'pos.sale.print', 'pos.register.view', 'crm.customer.view', 'crm.customer.create', 'crm.customer.edit', 'crm.receipt.view', 'catalog.product.view', 'restaurant.order.view',
    ],
  },
  {
    key: 'housekeeping',
    name: 'Housekeeping Supervisor',
    description: 'Runs the housekeeping board: assigns rooms to staff and marks them clean or out of order.',
    permissions: ['hotel.room.view', 'hotel.housekeeping.view', 'hotel.housekeeping.edit', 'hotel.housekeeping.manage', 'hotel.reservation.view', 'hrm.employee.view'],
  },
  {
    key: 'clinic_reception',
    name: 'Clinic Reception',
    description: 'Registers patients, books doctors, runs the token queue and bills visits. Cannot open clinical records.',
    permissions: [
      'healthcare.patient.view', 'healthcare.patient.create', 'healthcare.patient.edit', 'healthcare.appointment.view', 'healthcare.appointment.create', 'healthcare.appointment.edit', 'healthcare.doctor.view',
      'pos.sale.view', 'pos.sale.create', 'pos.sale.print', 'pos.register.view', 'pos.register.manage', 'crm.customer.view', 'crm.customer.create', 'catalog.product.view',
    ],
  },
  {
    key: 'doctor',
    name: 'Doctor',
    description: 'Sees the day queue and writes consultation records and prescriptions.',
    permissions: ['healthcare.patient.view', 'healthcare.appointment.view', 'healthcare.appointment.edit', 'healthcare.doctor.view', 'healthcare.record.view', 'healthcare.record.edit', 'catalog.product.view'],
  },
  {
    key: 'salon_front_desk',
    name: 'Salon Front Desk',
    description: 'Books stylists, checks clients out, sells packages and memberships.',
    permissions: [
      'services.appointment.view', 'services.appointment.create', 'services.appointment.edit', 'salon.service.view', 'salon.package.view', 'salon.package.create', 'salon.client.view', 'salon.client.edit',
      'pos.sale.view', 'pos.sale.create', 'pos.sale.print', 'pos.register.view', 'pos.register.manage', 'crm.customer.view', 'crm.customer.create', 'catalog.product.view',
    ],
  },
  {
    key: 'faculty',
    name: 'Faculty',
    description: 'Teaches batches: views students and marks attendance.',
    permissions: ['education.student.view', 'education.batch.view', 'education.attendance.view', 'education.attendance.create'],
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
      permissions: ['agriculture.*', 'catalog.product.view', 'catalog.product.create', 'inventory.stock.view', 'purchasing.supplier.view', 'purchasing.supplier.create', 'purchasing.receipt.view', 'crm.customer.view', 'crm.customer.create', 'accounting.account.view', 'accounting.expense.view', 'pos.sale.view'],
    },
  );
}

/**
 * Customisation engine (Phase 5): everyone gets their own notifications and home layout; roles that
 * decide things get the approvals inbox; front-line roles can fill custom forms.
 */
const CUSTOMIZATION_GRANTS: Record<string, string[]> = {
  branch_manager: ['core.approval.view', 'core.approval.approve', 'core.form.view', 'core.form.create', 'core.form.export'],
  store_manager: ['core.approval.view', 'core.approval.approve', 'core.form.view', 'core.form.create'],
  accountant: ['core.approval.view', 'core.approval.approve', 'core.form.view'],
  cashier: ['core.form.view', 'core.form.create'],
  sales_executive: ['core.form.view', 'core.form.create'],
  purchase_manager: ['core.approval.view', 'core.approval.approve'],
  inventory_manager: ['core.approval.view', 'core.approval.approve'],
  warehouse_manager: ['core.approval.view', 'core.approval.approve', 'core.form.view', 'core.form.create'],
  hr_manager: ['core.approval.view', 'core.approval.approve', 'core.form.view', 'core.form.create'],
  restaurant_manager: ['core.approval.view', 'core.approval.approve', 'core.form.view', 'core.form.create'],
  kitchen_manager: ['core.form.view', 'core.form.create'],
  auditor: ['core.approval.view', 'core.form.view', 'core.customization.view'],
};
for (const r of SYSTEM_ROLES) {
  if (r.locked || r.permissions.includes('core.*')) continue;
  r.permissions.push('core.notification.view', 'core.dashboard.configure', ...(CUSTOMIZATION_GRANTS[r.key] ?? []));
}

/** E-commerce and document grants for the predefined roles (kept separate so packs merge cleanly). */
const ECOMMERCE_DOCUMENTS_GRANTS: Record<string, string[]> = {
  org_admin: ['ecommerce.*', 'documents.*'],
  branch_manager: ['ecommerce.order.view', 'ecommerce.order.edit', 'ecommerce.order.void', 'ecommerce.order.refund', 'ecommerce.listing.view', 'ecommerce.coupon.view', 'documents.document.view', 'documents.document.create', 'documents.document.edit'],
  store_manager: ['ecommerce.order.view', 'ecommerce.order.edit', 'ecommerce.listing.view', 'documents.document.view', 'documents.document.create'],
  accountant: ['ecommerce.order.view', 'ecommerce.payment.create', 'documents.document.view', 'documents.document.create'],
  inventory_manager: ['ecommerce.order.view', 'ecommerce.order.edit', 'ecommerce.listing.view', 'documents.document.view'],
  warehouse_manager: ['ecommerce.order.view', 'ecommerce.order.edit', 'documents.document.view'],
  purchase_manager: ['documents.document.view', 'documents.document.create'],
  hr_manager: ['documents.document.view', 'documents.document.create', 'documents.document.edit'],
  sales_executive: ['ecommerce.order.view'],
  auditor: ['ecommerce.order.view', 'ecommerce.listing.view', 'ecommerce.coupon.view', 'documents.document.view'],
};
for (const role of SYSTEM_ROLES) role.permissions.push(...(ECOMMERCE_DOCUMENTS_GRANTS[role.key] ?? []));

/**
 * Projects, construction, agriculture, real estate & education gap fixes (appended): reversals,
 * refunds, attendance re-marking, commission payouts; the front-office cashier admits students and
 * collects fees; branch managers can cancel real-estate bookings.
 */
const PACK_GAP_GRANTS: Record<string, string[]> = {
  branch_manager: [
    'construction.material.void', 'construction.labour.void', 'agriculture.input.void', 'agriculture.harvest.void',
    'education.attendance.manage', 'education.fee.refund', 'real-estate.booking.void',
  ],
  accountant: ['construction.contract.void', 'real-estate.commission.approve', 'real-estate.commission.create', 'education.student.view', 'education.fee.create', 'education.fee.refund'],
  cashier: ['education.student.create', 'education.batch.view'],
};
for (const role of SYSTEM_ROLES) role.permissions.push(...(PACK_GAP_GRANTS[role.key] ?? []));

// ---- Operations packs (workshop, hotel, logistics) — append-only additions -------------------
/**
 * Counter staff open workshop and service jobs to deliver and bill them (view + deliver, which needs
 * `pos.sale.create`); store managers record estimate approvals and move job stages; branch managers
 * may dispatch a trip past expired documents or overload (with a reason).
 */
const OPERATIONS_PACK_GRANTS: Record<string, string[]> = {
  cashier: ['automobile.job.view', 'automobile.estimate.view', 'services.job.view'],
  store_manager: ['automobile.estimate.approve', 'services.job.view', 'services.job.edit'],
  branch_manager: ['logistics.override.approve'],
};
for (const role of SYSTEM_ROLES) role.permissions.push(...(OPERATIONS_PACK_GRANTS[role.key] ?? []));
// ---- end operations packs -------------------------------------------------------------------

/** HR completeness (reimbursements, reviews, exits): grants for the predefined roles, plus a self-service role. */
const HR_COMPLETENESS_GRANTS: Record<string, string[]> = {
  branch_manager: ['hrm.reimbursement.view', 'hrm.reimbursement.create', 'hrm.reimbursement.approve', 'hrm.reimbursement.reject', 'hrm.review.view'],
  store_manager: ['hrm.reimbursement.create', 'hrm.review.view'],
  accountant: ['hrm.reimbursement.view', 'hrm.reimbursement.create', 'hrm.reimbursement.manage', 'hrm.exit.view'],
  payroll_executive: ['hrm.reimbursement.view', 'hrm.reimbursement.create', 'hrm.exit.view', 'hrm.exit.create'],
  restaurant_manager: ['hrm.reimbursement.create', 'hrm.review.view'],
  kitchen_manager: ['hrm.reimbursement.create', 'hrm.review.view'],
  inventory_manager: ['hrm.reimbursement.create', 'hrm.review.view'],
  warehouse_manager: ['hrm.reimbursement.create', 'hrm.review.view'],
  purchase_manager: ['hrm.reimbursement.create', 'hrm.review.view'],
  sales_executive: ['hrm.reimbursement.create', 'hrm.review.view'],
};
for (const role of SYSTEM_ROLES) role.permissions.push(...(HR_COMPLETENESS_GRANTS[role.key] ?? []));
SYSTEM_ROLES.push({
  key: 'employee_self_service', name: 'Employee self-service',
  description: 'For any staff member linked to an employee record: submit expense claims with the bill, and fill in their own performance reviews.',
  permissions: ['hrm.reimbursement.create', 'hrm.review.view', 'documents.document.view', 'documents.document.create', 'core.notification.view', 'core.dashboard.configure'],
});

/**
 * Everyday work of the launch industries: the person running a shop receives goods and books repairs, the stock keeper
 * receives goods, and the salesperson checks warranties. New businesses get these; roles of existing ones are not changed.
 */
const INDUSTRY_GRANTS: Record<string, string[]> = {
  branch_manager: ['wholesale.dealer.view', 'wholesale.backorder.view', 'wholesale.backorder.manage', 'wholesale.report.view', 'inventory.hold.view', 'inventory.hold.create', 'inventory.hold.approve', 'pos.return.approve', 'wholesale.order.view', 'wholesale.order.create', 'wholesale.order.approve', 'wholesale.pricelist.view', 'pos.promotion.view', 'pos.promotion.manage', 'electronics.claim.view', 'electronics.claim.create', 'electronics.claim.edit', 'purchasing.supplier.create'],
  store_manager: ['wholesale.dealer.view', 'wholesale.backorder.view', 'inventory.hold.view', 'inventory.hold.create', 'wholesale.order.view', 'wholesale.order.create', 'wholesale.pricelist.view', 'pos.promotion.view', 'pos.promotion.manage', 'purchasing.supplier.view', 'purchasing.supplier.create', 'purchasing.receipt.view', 'purchasing.receipt.create', 'services.job.create', 'electronics.claim.view', 'electronics.claim.create', 'electronics.claim.edit', 'accounting.expense.view', 'accounting.expense.create'],
  inventory_manager: ['purchasing.supplier.view', 'purchasing.receipt.create', 'electronics.warranty.view', 'electronics.claim.view', 'electronics.claim.create', 'electronics.claim.edit'],
  sales_executive: ['wholesale.dealer.view', 'wholesale.backorder.view', 'wholesale.order.view', 'wholesale.order.create', 'pos.register.view', 'electronics.warranty.view', 'services.job.view', 'services.job.create', 'inventory.stock.view', 'retail.alteration.view', 'retail.alteration.create'],
  warehouse_manager: ['wholesale.backorder.view', 'wholesale.backorder.manage', 'inventory.hold.view', 'inventory.hold.create', 'wholesale.order.view'],
  cashier: ['electronics.warranty.view', 'retail.alteration.view'],
};
for (const role of SYSTEM_ROLES) role.permissions.push(...(INDUSTRY_GRANTS[role.key] ?? []).filter((p) => !role.permissions.includes(p)));
SYSTEM_ROLES.push(
  {
    key: 'technician', name: 'Technician', description: 'Repairs what customers bring in and follows up claims with suppliers.',
    permissions: ['services.job.view', 'services.job.edit', 'electronics.warranty.view', 'electronics.claim.view', 'electronics.claim.create', 'electronics.claim.edit', 'catalog.product.view', 'inventory.stock.view', 'purchasing.supplier.view', 'core.notification.view', 'core.dashboard.configure'],
  },
  {
    key: 'tailor', name: 'Tailor', description: 'Sees alteration and stitching orders and marks them ready.',
    permissions: ['retail.alteration.view', 'retail.alteration.edit', 'core.notification.view', 'core.dashboard.configure'],
  },
);
