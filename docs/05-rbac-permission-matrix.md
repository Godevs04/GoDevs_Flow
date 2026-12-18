# RBAC and Permission Matrix

_Generated from `packages/shared/src/permissions` by `pnpm docs:rbac`. Do not edit by hand._

A permission is `module.resource.action`. A request is allowed only when **all** hold (evaluated in the API, `packages/shared/src/permissions/evaluate.ts`):

1. the module is activated for the organisation and the subscription is in good standing (or grace);
2. one of the user's roles grants the key, `module.*`, or `*` (Owner only);
3. for branch-scoped records, the branch is in the user's branch access (or the user has all-branch access).

Anti-escalation: a user can only grant, or assign roles containing, permissions they themselves hold; they cannot edit users who hold more than they do. The Owner role and the owner account are locked.

## System roles

| Role | Description | Grants |
|---|---|---|
| Owner 🔒 | Full control of the organisation, including billing. | 1 |
| Organisation Admin | Configures the organisation, users, roles and modules. | 17 |
| Branch Manager | Runs day-to-day operations of assigned branches. | 66 |
| Store Manager | Runs the shop floor: billing, stock and customers for assigned branches. | 25 |
| Accountant | Maintains books, reviews ledgers and financial reports. | 14 |
| Cashier | Bills customers at the counter. | 11 |
| Sales Executive | Handles customers and sales documents. | 10 |
| Purchase Manager | Raises and approves purchases, manages suppliers. | 4 |
| Inventory Manager | Owns stock accuracy across warehouses. | 5 |
| Warehouse Manager | Receives goods, moves stock and runs physical counts at assigned warehouses. | 13 |
| HR Manager | Manages employees, attendance and leave. | 3 |
| Payroll Executive | Prepares monthly payroll and payslips for approval. | 7 |
| Restaurant Manager | Runs the floor, menu, recipes and billing of the restaurant. | 16 |
| Kitchen Manager | Works the kitchen display and manages recipes and ingredient stock. | 9 |
| Auditor | Read-only access to records and the audit log. | 18 |

## Matrix

Columns are system roles; a cell lists the actions that role holds on the resource.

### Core platform (`core`)

| Resource | Owner | Org Admin | Branch Mgr | Store Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | Warehouse Mgr | HR Mgr | Payroll Executive | Restaurant Mgr | Kitchen Mgr | Auditor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Organisation profile | all | all | view | — | — | — | — | — | — | — | — | — | — | — | view |
| Branches | all | all | view | — | — | — | — | — | — | — | — | — | — | — | view |
| Warehouses | all | all | view | — | — | — | — | — | view | view | — | — | — | — | view |
| Users | all | all | view | — | — | — | — | — | — | — | — | — | — | — | view |
| Roles & permissions | all | all | — | — | — | — | — | — | — | — | — | — | — | — | view |
| Modules | all | all | — | — | — | — | — | — | — | — | — | — | — | — | — |
| Subscription | all | all | — | — | — | — | — | — | — | — | — | — | — | — | — |
| Audit log | all | all | — | — | view | — | — | — | — | — | — | — | — | — | all |

### Product catalogue (`catalog`)

| Resource | Owner | Org Admin | Branch Mgr | Store Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | Warehouse Mgr | HR Mgr | Payroll Executive | Restaurant Mgr | Kitchen Mgr | Auditor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Products | all | all | view, create, edit | view, create, edit | — | view | view | view, create | all | view | — | — | view, create, edit | view | — |
| Categories & brands | all | all | — | — | — | — | — | — | all | — | — | — | — | — | — |
| Prices & costs ⚠︎ | all | all | — | — | — | — | — | — | all | — | — | — | — | — | — |

### Inventory (`inventory`)

| Resource | Owner | Org Admin | Branch Mgr | Store Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | Warehouse Mgr | HR Mgr | Payroll Executive | Restaurant Mgr | Kitchen Mgr | Auditor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Stock balances & movements | all | all | view | view | — | — | — | view | all | view | — | — | view | view | view |
| Stock adjustments | all | all | all | view, create | — | — | — | — | all | view, create | — | — | create | view, create | — |
| Stock transfers | all | all | all | view, create | — | — | — | — | all | all | — | — | — | — | — |
| Physical counts | all | all | view, create | — | — | — | — | — | all | view, create | — | — | — | — | — |
| Stock valuation ⚠︎ | all | all | — | — | view | — | — | — | all | — | — | — | — | — | view |

### POS & billing (`pos`)

| Resource | Owner | Org Admin | Branch Mgr | Store Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | Warehouse Mgr | HR Mgr | Payroll Executive | Restaurant Mgr | Kitchen Mgr | Auditor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Sales billing | all | all | view, create, void, refund, print | view, create, refund, print | view | view, create, print | view, create, print | — | — | — | — | — | view, create, void, refund, print | — | view |
| Manual discounts above limit | all | all | all | — | — | — | — | — | — | — | — | — | — | — | — |
| Cash register & shifts | all | all | all | all | — | view | — | — | — | — | — | — | all | — | — |
| Sales & tax reports | all | all | view | view | all | — | — | — | — | — | — | — | view | — | view |
| Invoice designer & printers | all | all | — | — | — | — | — | — | — | — | — | — | — | — | — |

### Purchasing (`purchasing`)

| Resource | Owner | Org Admin | Branch Mgr | Store Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | Warehouse Mgr | HR Mgr | Payroll Executive | Restaurant Mgr | Kitchen Mgr | Auditor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Purchase orders | all | all | view, create, approve | — | — | — | — | all | — | view | — | — | — | — | view |
| Goods receipts & purchase bills | all | all | view, create | — | view | — | — | all | view | view, create | — | — | — | — | view |
| Purchase returns | all | all | — | — | — | — | — | all | — | — | — | — | — | — | — |
| Supplier payments | all | all | — | — | all | — | — | all | — | — | — | — | — | — | — |
| Suppliers | all | all | view | — | view | — | — | all | — | — | — | — | — | — | — |

### Customers (CRM) (`crm`)

| Resource | Owner | Org Admin | Branch Mgr | Store Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | Warehouse Mgr | HR Mgr | Payroll Executive | Restaurant Mgr | Kitchen Mgr | Auditor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Customers | all | all | view, create, edit | view, create, edit | view | view, create | view, create, edit | — | — | — | — | — | view, create | — | view |
| Customer receipts | all | all | all | all | all | — | view | — | — | — | — | — | — | — | — |
| Loyalty & memberships | all | all | — | — | — | — | — | — | — | — | — | — | — | — | — |

### Finance & accounting (`accounting`)

| Resource | Owner | Org Admin | Branch Mgr | Store Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | Warehouse Mgr | HR Mgr | Payroll Executive | Restaurant Mgr | Kitchen Mgr | Auditor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Chart of accounts | all | view | — | — | all | — | — | — | — | — | — | — | — | — | view |
| Journal entries | all | — | — | — | all | — | — | — | — | — | — | — | — | — | view |
| Expenses | all | view, create | view, create | — | all | — | — | — | — | — | — | — | — | — | view |
| Financial statements ⚠︎ | all | — | — | — | all | — | — | — | — | — | — | — | — | — | view |
| Financial periods | all | — | — | — | all | — | — | — | — | — | — | — | — | — | — |

### People (HRM) (`hrm`)

| Resource | Owner | Org Admin | Branch Mgr | Store Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | Warehouse Mgr | HR Mgr | Payroll Executive | Restaurant Mgr | Kitchen Mgr | Auditor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Employees ⚠︎ | all | all | — | — | — | — | — | — | — | — | all | view | — | — | — |
| Attendance | all | all | view, create | — | — | — | — | — | — | — | all | view | — | — | — |
| Leave requests | all | all | view, approve, reject | — | — | — | — | — | — | — | all | — | — | — | — |
| Holiday calendar | all | all | — | — | — | — | — | — | — | — | all | — | — | — | — |

### Payroll (`payroll`)

| Resource | Owner | Org Admin | Branch Mgr | Store Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | Warehouse Mgr | HR Mgr | Payroll Executive | Restaurant Mgr | Kitchen Mgr | Auditor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Payroll runs ⚠︎ | all | — | — | — | view | — | — | — | — | — | view | view, create | — | — | — |
| Salary structures & statutory rules ⚠︎ | all | — | — | — | — | — | — | — | — | — | — | view | — | — | — |
| Payslips ⚠︎ | all | — | — | — | — | — | — | — | — | — | view | all | — | — | — |

### Restaurant (`restaurant`)

| Resource | Owner | Org Admin | Branch Mgr | Store Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | Warehouse Mgr | HR Mgr | Payroll Executive | Restaurant Mgr | Kitchen Mgr | Auditor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Floors & tables | all | all | view | — | — | view | — | — | — | — | — | — | all | — | — |
| Table & takeaway orders | all | all | all | — | — | view, create, edit | — | — | — | — | — | — | all | view | — |
| Kitchen display | all | all | view | — | — | — | — | — | — | — | — | — | all | all | — |
| Recipes & food cost | all | all | view | — | — | — | — | — | — | — | — | — | all | all | — |

### Retail & boutique (`retail`)

| Resource | Owner | Org Admin | Branch Mgr | Store Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | Warehouse Mgr | HR Mgr | Payroll Executive | Restaurant Mgr | Kitchen Mgr | Auditor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Alterations & tailoring | all | all | all | all | — | — | — | — | — | — | — | — | — | — | — |

### Pharmacy (`pharmacy`)

| Resource | Owner | Org Admin | Branch Mgr | Store Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | Warehouse Mgr | HR Mgr | Payroll Executive | Restaurant Mgr | Kitchen Mgr | Auditor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Batches & expiry | all | all | view | view | — | — | — | — | view | — | — | — | — | — | — |
| Prescription register | all | all | all | — | — | — | — | — | — | — | — | — | — | — | — |

### Manufacturing (`manufacturing`)

| Resource | Owner | Org Admin | Branch Mgr | Store Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | Warehouse Mgr | HR Mgr | Payroll Executive | Restaurant Mgr | Kitchen Mgr | Auditor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Bills of materials | all | all | view | — | — | — | — | — | — | — | — | — | — | — | — |
| Work orders | all | all | view, create, edit | — | — | — | — | — | — | — | — | — | — | — | — |

### Service business (`services`)

| Resource | Owner | Org Admin | Branch Mgr | Store Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | Warehouse Mgr | HR Mgr | Payroll Executive | Restaurant Mgr | Kitchen Mgr | Auditor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Job cards & work orders | all | all | view, create, edit | — | — | — | — | — | — | — | — | — | — | — | — |
| Appointments | all | all | all | — | — | — | view, create | — | — | — | — | — | — | — | — |

### Electronics (`electronics`)

| Resource | Owner | Org Admin | Branch Mgr | Store Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | Warehouse Mgr | HR Mgr | Payroll Executive | Restaurant Mgr | Kitchen Mgr | Auditor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Serials & warranty lookup | all | all | all | all | — | — | — | — | — | — | — | — | — | — | — |

### Wholesale & distribution (`wholesale`)

| Resource | Owner | Org Admin | Branch Mgr | Store Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | Warehouse Mgr | HR Mgr | Payroll Executive | Restaurant Mgr | Kitchen Mgr | Auditor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Credit limit overrides | all | all | — | — | — | — | — | — | — | — | — | — | — | — | — |

⚠︎ sensitive resource (salaries, statements); highlighted in the role editor.

Actions: `view`, `create`, `edit`, `delete`, `approve`, `reject`, `export`, `print`, `refund`, `void`, `manage`, `configure`.
