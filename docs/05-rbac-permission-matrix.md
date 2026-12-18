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
| Organisation Admin | Configures the organisation, users, roles and modules. | 6 |
| Branch Manager | Runs day-to-day operations of assigned branches. | 17 |
| Accountant | Maintains books, reviews ledgers and financial reports. | 6 |
| Cashier | Bills customers at the counter. | 6 |
| Sales Executive | Handles customers and sales documents. | 6 |
| Purchase Manager | Raises and approves purchases, manages suppliers. | 3 |
| Inventory Manager | Owns stock accuracy across warehouses. | 3 |
| HR Manager | Manages employees, attendance and leave. | 2 |
| Auditor | Read-only access to records and the audit log. | 13 |

## Matrix

Columns are system roles; a cell lists the actions that role holds on the resource.

### Core platform (`core`)

| Resource | Owner | Org Admin | Branch Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | HR Mgr | Auditor |
|---|---|---|---|---|---|---|---|---|---|---|
| Organisation profile | all | all | view | — | — | — | — | — | — | view |
| Branches | all | all | view | — | — | — | — | — | — | view |
| Warehouses | all | all | view | — | — | — | — | view | — | view |
| Users | all | all | view | — | — | — | — | — | — | view |
| Roles & permissions | all | all | — | — | — | — | — | — | — | view |
| Modules | all | all | — | — | — | — | — | — | — | — |
| Subscription | all | all | — | — | — | — | — | — | — | — |
| Audit log | all | all | — | view | — | — | — | — | — | all |

### Product catalogue (`catalog`)

| Resource | Owner | Org Admin | Branch Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | HR Mgr | Auditor |
|---|---|---|---|---|---|---|---|---|---|---|
| Products | all | all | view | — | view | view | view | all | — | — |
| Categories & brands | all | all | — | — | — | — | — | all | — | — |
| Price lists | all | all | — | — | — | — | — | all | — | — |

### Inventory (`inventory`)

| Resource | Owner | Org Admin | Branch Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | HR Mgr | Auditor |
|---|---|---|---|---|---|---|---|---|---|---|
| Stock balances | all | all | view | — | — | — | view | all | — | view |
| Stock adjustments | all | all | create, approve | — | — | — | — | all | — | — |
| Stock transfers | all | all | create, approve | — | — | — | — | all | — | — |
| Physical counts | all | all | — | — | — | — | — | all | — | — |
| Stock valuation ⚠︎ | all | all | — | view | — | — | — | all | — | — |

### POS & billing (`pos`)

| Resource | Owner | Org Admin | Branch Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | HR Mgr | Auditor |
|---|---|---|---|---|---|---|---|---|---|---|
| Sales billing | all | all | view, void, refund | view | view, create, print | view, create | — | — | — | view |
| Manual discounts | all | all | all | — | — | — | — | — | — | — |
| Cash register & shifts | all | all | manage | — | — | — | — | — | — | — |

### Purchasing (`purchasing`)

| Resource | Owner | Org Admin | Branch Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | HR Mgr | Auditor |
|---|---|---|---|---|---|---|---|---|---|---|
| Purchase orders | all | all | view, approve | — | — | — | all | — | — | view |
| Goods receipts | all | all | — | — | — | — | all | — | — | — |
| Purchase bills | all | all | — | view, approve | — | — | all | — | — | — |
| Suppliers | all | all | — | — | — | — | all | — | — | — |

### Customers (CRM) (`crm`)

| Resource | Owner | Org Admin | Branch Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | HR Mgr | Auditor |
|---|---|---|---|---|---|---|---|---|---|---|
| Customers | all | all | — | — | view, create | view, create, edit | — | — | — | — |
| Loyalty & memberships | all | all | — | — | — | — | — | — | — | — |

### Finance & accounting (`accounting`)

| Resource | Owner | Org Admin | Branch Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | HR Mgr | Auditor |
|---|---|---|---|---|---|---|---|---|---|---|
| Chart of accounts | all | — | — | all | — | — | — | — | — | view |
| Journal entries | all | — | — | all | — | — | — | — | — | view |
| Financial statements ⚠︎ | all | — | — | all | — | — | — | — | — | view |
| Financial periods | all | — | — | all | — | — | — | — | — | — |

### People (HRM) (`hrm`)

| Resource | Owner | Org Admin | Branch Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | HR Mgr | Auditor |
|---|---|---|---|---|---|---|---|---|---|---|
| Employees ⚠︎ | all | — | — | — | — | — | — | — | all | — |
| Attendance | all | — | — | — | — | — | — | — | all | — |
| Leave requests | all | — | — | — | — | — | — | — | all | — |

### Payroll (`payroll`)

| Resource | Owner | Org Admin | Branch Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | HR Mgr | Auditor |
|---|---|---|---|---|---|---|---|---|---|---|
| Payroll runs ⚠︎ | all | — | — | — | — | — | — | — | view | — |
| Salary structures ⚠︎ | all | — | — | — | — | — | — | — | — | — |

⚠︎ sensitive resource (salaries, statements); highlighted in the role editor.

Actions: `view`, `create`, `edit`, `delete`, `approve`, `reject`, `export`, `print`, `refund`, `void`, `manage`, `configure`.
