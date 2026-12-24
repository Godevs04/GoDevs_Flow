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
| Organisation Admin | Configures the organisation, users, roles and modules. | 39 |
| Branch Manager | Runs day-to-day operations of assigned branches. | 208 |
| Store Manager | Runs the shop floor: billing, stock and customers for assigned branches. | 61 |
| Accountant | Maintains books, reviews ledgers and financial reports. | 56 |
| Cashier | Bills customers at the counter. | 25 |
| Sales Executive | Handles customers and sales documents. | 49 |
| Purchase Manager | Raises and approves purchases, manages suppliers. | 16 |
| Inventory Manager | Owns stock accuracy across warehouses. | 25 |
| Warehouse Manager | Receives goods, moves stock and runs physical counts at assigned warehouses. | 29 |
| HR Manager | Manages employees, attendance and leave. | 12 |
| Payroll Executive | Prepares monthly payroll and payslips for approval. | 13 |
| Restaurant Manager | Runs the floor, menu, recipes and billing of the restaurant. | 24 |
| Kitchen Manager | Works the kitchen display and manages recipes and ingredient stock. | 15 |
| Auditor | Read-only access to records and the audit log. | 51 |
| Front Office Executive | Takes reservations, checks guests in and out, posts folio charges and collects payments. | 19 |
| Housekeeping Supervisor | Runs the housekeeping board: assigns rooms to staff and marks them clean or out of order. | 8 |
| Clinic Reception | Registers patients, books doctors, runs the token queue and bills visits. Cannot open clinical records. | 17 |
| Doctor | Sees the day queue and writes consultation records and prescriptions. | 9 |
| Salon Front Desk | Books stylists, checks clients out, sells packages and memberships. | 18 |
| Faculty | Teaches batches: views students and marks attendance. | 6 |
| Project Manager | Plans projects, tasks and milestones, tracks budgets and bills milestones. | 16 |
| Site Engineer | Runs a construction site: material requests and issues, labour register and daily progress. | 23 |
| Farm Manager | Manages plots, crop cycles, input application, farm expenses, harvests and produce sales. | 14 |
| Employee self-service | For any staff member linked to an employee record: submit expense claims with the bill, and fill in their own performance reviews. | 6 |
| Technician | Repairs what customers bring in and follows up claims with suppliers. | 11 |
| Tailor | Sees alteration and stitching orders and marks them ready. | 4 |

## Matrix

Columns are system roles; a cell lists the actions that role holds on the resource.

### Core platform (`core`)

| Resource | Owner | Org Admin | Branch Mgr | Store Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | Warehouse Mgr | HR Mgr | Payroll Executive | Restaurant Mgr | Kitchen Mgr | Auditor | Front Office Executive | Housekeeping Supervisor | Clinic Reception | Doctor | Salon Front Desk | Faculty | Project Mgr | Site Engineer | Farm Mgr | Employee self-service | Technician | Tailor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Organisation profile | all | all | view | — | — | — | — | — | — | — | — | — | — | — | view | — | — | — | — | — | — | — | — | — | — | — | — |
| Branches | all | all | view | — | — | — | — | — | — | — | — | — | — | — | view | — | — | — | — | — | — | — | — | — | — | — | — |
| Warehouses | all | all | view | — | — | — | — | — | view | view | — | — | — | — | view | — | — | — | — | — | — | — | — | — | — | — | — |
| Users | all | all | view | — | — | — | — | — | — | — | — | — | — | — | view | — | — | — | — | — | — | — | — | — | — | — | — |
| Roles & permissions | all | all | — | — | — | — | — | — | — | — | — | — | — | — | view | — | — | — | — | — | — | — | — | — | — | — | — |
| Modules | all | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| Subscription | all | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| Audit log | all | all | — | — | view | — | — | — | — | — | — | — | — | — | all | — | — | — | — | — | — | — | — | — | — | — | — |
| No-code customisation (fields, forms, workflows, layouts) | all | all | — | — | — | — | — | — | — | — | — | — | — | — | view | — | — | — | — | — | — | — | — | — | — | — | — |
| Workflow approvals inbox | all | all | all | all | all | — | — | all | all | all | all | — | all | — | view | — | — | — | — | — | — | — | — | — | — | — | — |
| Custom forms & submissions | all | all | all | view, create | view | view, create | view, create | — | — | view, create | view, create | — | view, create | view, create | view | — | — | — | — | — | — | — | — | — | — | — | — |
| Personal home dashboard | all | all | all | all | all | all | all | all | all | all | all | all | all | all | all | all | all | all | all | all | all | all | all | all | all | all | all |
| Own notifications | all | all | all | all | all | all | all | all | all | all | all | all | all | all | all | all | all | all | all | all | all | all | all | all | all | all | all |
| TeamGoDevs support: access grants, and help requests of everyone ⚠︎ | all | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |

### Product catalogue (`catalog`)

| Resource | Owner | Org Admin | Branch Mgr | Store Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | Warehouse Mgr | HR Mgr | Payroll Executive | Restaurant Mgr | Kitchen Mgr | Auditor | Front Office Executive | Housekeeping Supervisor | Clinic Reception | Doctor | Salon Front Desk | Faculty | Project Mgr | Site Engineer | Farm Mgr | Employee self-service | Technician | Tailor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Products | all | all | view, create, edit | view, create, edit | — | view | view | view, create | all | view | — | — | view, create, edit | view | — | view | — | view | view | view | — | view | view | view, create | — | view | — |
| Categories & brands | all | all | — | — | — | — | — | — | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| Prices & costs ⚠︎ | all | all | — | — | — | — | — | — | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |

### Inventory (`inventory`)

| Resource | Owner | Org Admin | Branch Mgr | Store Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | Warehouse Mgr | HR Mgr | Payroll Executive | Restaurant Mgr | Kitchen Mgr | Auditor | Front Office Executive | Housekeeping Supervisor | Clinic Reception | Doctor | Salon Front Desk | Faculty | Project Mgr | Site Engineer | Farm Mgr | Employee self-service | Technician | Tailor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Stock balances & movements | all | all | view | view | — | — | view | view | all | view | — | — | view | view | view | — | — | — | — | — | — | view | view | view | — | view | — |
| Stock adjustments | all | all | all | view, create | — | — | — | — | all | view, create | — | — | create | view, create | — | — | — | — | — | — | — | — | — | — | — | — | — |
| Stock transfers | all | all | all | view, create | — | — | — | — | all | all | — | — | — | — | — | — | — | — | — | — | — | view, create | view, approve | — | — | — | — |
| Physical counts | all | all | view, create | — | — | — | — | — | all | view, create | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| Stock valuation ⚠︎ | all | all | — | — | view | — | — | — | all | — | — | — | — | — | view | — | — | — | — | — | — | — | — | — | — | — | — |

### POS & billing (`pos`)

| Resource | Owner | Org Admin | Branch Mgr | Store Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | Warehouse Mgr | HR Mgr | Payroll Executive | Restaurant Mgr | Kitchen Mgr | Auditor | Front Office Executive | Housekeeping Supervisor | Clinic Reception | Doctor | Salon Front Desk | Faculty | Project Mgr | Site Engineer | Farm Mgr | Employee self-service | Technician | Tailor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Sales billing | all | all | view, create, void, refund, print | view, create, refund, print | view | view, create, print | view, create, print | — | — | — | — | — | view, create, void, refund, print | — | view | view, create, print | — | view, create, print | — | view, create, print | — | view | — | view | — | — | — |
| Manual discounts above limit | all | all | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| Offers | all | all | all | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| Cash register & shifts | all | all | all | all | — | view | view | — | — | — | — | — | all | — | — | view | — | all | — | all | — | — | — | — | — | — | — |
| Sales & tax reports | all | all | view | view | all | — | — | — | — | — | — | — | view | — | view | — | — | — | — | — | — | — | — | — | — | — | — |
| Invoice designer & printers | all | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| Quotations | all | all | — | — | — | — | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |

### Purchasing (`purchasing`)

| Resource | Owner | Org Admin | Branch Mgr | Store Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | Warehouse Mgr | HR Mgr | Payroll Executive | Restaurant Mgr | Kitchen Mgr | Auditor | Front Office Executive | Housekeeping Supervisor | Clinic Reception | Doctor | Salon Front Desk | Faculty | Project Mgr | Site Engineer | Farm Mgr | Employee self-service | Technician | Tailor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Purchase orders | all | all | view, create, approve | — | — | — | — | all | — | view | — | — | — | — | view | — | — | — | — | — | — | view, create | view | — | — | — | — |
| Goods receipts & purchase bills | all | all | all | all | view | — | — | all | all | all | — | — | — | — | view | — | — | — | — | — | — | — | all | view | — | — | — |
| Purchase returns | all | all | — | — | — | — | — | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| Supplier payments | all | all | — | — | all | — | — | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| Suppliers | all | all | view, create | view, create | view | — | — | all | view | — | — | — | — | — | — | — | — | — | — | — | — | view | — | view, create | — | view | — |

### Customers (CRM) (`crm`)

| Resource | Owner | Org Admin | Branch Mgr | Store Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | Warehouse Mgr | HR Mgr | Payroll Executive | Restaurant Mgr | Kitchen Mgr | Auditor | Front Office Executive | Housekeeping Supervisor | Clinic Reception | Doctor | Salon Front Desk | Faculty | Project Mgr | Site Engineer | Farm Mgr | Employee self-service | Technician | Tailor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Customers | all | all | view, create, edit | view, create, edit | view | view, create | view, create, edit | — | — | — | — | — | view, create | — | view | view, create, edit | — | view, create | — | view, create | — | view | — | view, create | — | — | — |
| Customer receipts | all | all | all | all | all | — | view | — | — | — | — | — | — | — | — | view | — | — | — | — | — | — | — | — | — | — | — |
| Loyalty & memberships | all | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |

### Finance & accounting (`accounting`)

| Resource | Owner | Org Admin | Branch Mgr | Store Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | Warehouse Mgr | HR Mgr | Payroll Executive | Restaurant Mgr | Kitchen Mgr | Auditor | Front Office Executive | Housekeeping Supervisor | Clinic Reception | Doctor | Salon Front Desk | Faculty | Project Mgr | Site Engineer | Farm Mgr | Employee self-service | Technician | Tailor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Money summary (cash, dues, GST) | all | all | all | — | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| Chart of accounts | all | view | — | — | all | — | — | — | — | — | — | — | — | — | view | — | — | — | — | — | — | view | — | view | — | — | — |
| Journal entries | all | — | — | — | all | — | — | — | — | — | — | — | — | — | view | — | — | — | — | — | — | — | — | — | — | — | — |
| Expenses | all | view, create | view, create | view, create | all | — | — | — | — | — | — | — | — | — | view | — | — | — | — | — | — | view | — | view | — | — | — |
| Financial statements ⚠︎ | all | — | — | — | all | — | — | — | — | — | — | — | — | — | view | — | — | — | — | — | — | — | — | — | — | — | — |
| Financial periods | all | — | — | — | all | — | — | — | — | — | — | — | — | — | view | — | — | — | — | — | — | — | — | — | — | — | — |
| Bank reconciliation | all | — | — | — | all | — | — | — | — | — | — | — | — | — | view | — | — | — | — | — | — | — | — | — | — | — | — |
| Fixed assets | all | — | — | — | all | — | — | — | — | — | — | — | — | — | view | — | — | — | — | — | — | — | — | — | — | — | — |

### People (HRM) (`hrm`)

| Resource | Owner | Org Admin | Branch Mgr | Store Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | Warehouse Mgr | HR Mgr | Payroll Executive | Restaurant Mgr | Kitchen Mgr | Auditor | Front Office Executive | Housekeeping Supervisor | Clinic Reception | Doctor | Salon Front Desk | Faculty | Project Mgr | Site Engineer | Farm Mgr | Employee self-service | Technician | Tailor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Employees ⚠︎ | all | all | — | — | — | — | — | — | — | — | all | view | — | — | — | — | view | — | — | — | — | view | — | — | — | — | — |
| Attendance | all | all | view, create | — | — | — | — | — | — | — | all | view | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| Leave requests | all | all | view, approve, reject | — | — | — | — | — | — | — | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| Holiday calendar | all | all | — | — | — | — | — | — | — | — | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| Expense reimbursements | all | all | view, create, approve, reject | create | view, create, manage | — | create | create | create | create | all | view, create | create | create | — | — | — | — | — | — | — | — | — | — | create | — | — |
| Performance reviews ⚠︎ | all | all | view | view | — | — | view | view | view | view | all | — | view | view | — | — | — | — | — | — | — | — | — | — | view | — | — |
| Exits & full-and-final settlement ⚠︎ | all | all | — | — | view | — | — | — | — | — | all | view, create | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |

### Payroll (`payroll`)

| Resource | Owner | Org Admin | Branch Mgr | Store Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | Warehouse Mgr | HR Mgr | Payroll Executive | Restaurant Mgr | Kitchen Mgr | Auditor | Front Office Executive | Housekeeping Supervisor | Clinic Reception | Doctor | Salon Front Desk | Faculty | Project Mgr | Site Engineer | Farm Mgr | Employee self-service | Technician | Tailor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Payroll runs ⚠︎ | all | — | — | — | view | — | — | — | — | — | view | view, create | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| Salary structures & statutory rules ⚠︎ | all | — | — | — | — | — | — | — | — | — | — | view | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| Payslips ⚠︎ | all | — | — | — | — | — | — | — | — | — | view | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |

### Restaurant (`restaurant`)

| Resource | Owner | Org Admin | Branch Mgr | Store Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | Warehouse Mgr | HR Mgr | Payroll Executive | Restaurant Mgr | Kitchen Mgr | Auditor | Front Office Executive | Housekeeping Supervisor | Clinic Reception | Doctor | Salon Front Desk | Faculty | Project Mgr | Site Engineer | Farm Mgr | Employee self-service | Technician | Tailor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Floors & tables | all | all | view | — | — | view | — | — | — | — | — | — | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| Table & takeaway orders | all | all | all | — | — | view, create, edit | — | — | — | — | — | — | all | view | — | view | — | — | — | — | — | — | — | — | — | — | — |
| Kitchen display | all | all | view | — | — | — | — | — | — | — | — | — | all | all | — | — | — | — | — | — | — | — | — | — | — | — | — |
| Recipes & food cost | all | all | view | — | — | — | — | — | — | — | — | — | all | all | — | — | — | — | — | — | — | — | — | — | — | — | — |

### Retail & boutique (`retail`)

| Resource | Owner | Org Admin | Branch Mgr | Store Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | Warehouse Mgr | HR Mgr | Payroll Executive | Restaurant Mgr | Kitchen Mgr | Auditor | Front Office Executive | Housekeeping Supervisor | Clinic Reception | Doctor | Salon Front Desk | Faculty | Project Mgr | Site Engineer | Farm Mgr | Employee self-service | Technician | Tailor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Alterations & tailoring | all | all | all | all | — | view | view, create | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | view, edit |

### Pharmacy (`pharmacy`)

| Resource | Owner | Org Admin | Branch Mgr | Store Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | Warehouse Mgr | HR Mgr | Payroll Executive | Restaurant Mgr | Kitchen Mgr | Auditor | Front Office Executive | Housekeeping Supervisor | Clinic Reception | Doctor | Salon Front Desk | Faculty | Project Mgr | Site Engineer | Farm Mgr | Employee self-service | Technician | Tailor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Batches & expiry | all | all | view | view | — | — | — | — | view | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| Prescription register | all | all | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |

### Manufacturing (`manufacturing`)

| Resource | Owner | Org Admin | Branch Mgr | Store Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | Warehouse Mgr | HR Mgr | Payroll Executive | Restaurant Mgr | Kitchen Mgr | Auditor | Front Office Executive | Housekeeping Supervisor | Clinic Reception | Doctor | Salon Front Desk | Faculty | Project Mgr | Site Engineer | Farm Mgr | Employee self-service | Technician | Tailor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Bills of materials | all | all | view | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| Work orders | all | all | view, create, edit | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |

### Service business (`services`)

| Resource | Owner | Org Admin | Branch Mgr | Store Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | Warehouse Mgr | HR Mgr | Payroll Executive | Restaurant Mgr | Kitchen Mgr | Auditor | Front Office Executive | Housekeeping Supervisor | Clinic Reception | Doctor | Salon Front Desk | Faculty | Project Mgr | Site Engineer | Farm Mgr | Employee self-service | Technician | Tailor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Job cards & work orders | all | all | view, create, edit | view, create, edit | — | view | view, create | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | view, edit | — |
| Appointments | all | all | all | — | — | — | view, create | — | — | — | — | — | — | — | — | — | — | — | — | all | — | — | — | — | — | — | — |

### Electronics (`electronics`)

| Resource | Owner | Org Admin | Branch Mgr | Store Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | Warehouse Mgr | HR Mgr | Payroll Executive | Restaurant Mgr | Kitchen Mgr | Auditor | Front Office Executive | Housekeeping Supervisor | Clinic Reception | Doctor | Salon Front Desk | Faculty | Project Mgr | Site Engineer | Farm Mgr | Employee self-service | Technician | Tailor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Serials & warranty lookup | all | all | all | all | — | all | all | — | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | all | — |
| Claims with suppliers | all | all | all | all | — | — | — | — | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | all | — |

### Wholesale & distribution (`wholesale`)

| Resource | Owner | Org Admin | Branch Mgr | Store Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | Warehouse Mgr | HR Mgr | Payroll Executive | Restaurant Mgr | Kitchen Mgr | Auditor | Front Office Executive | Housekeeping Supervisor | Clinic Reception | Doctor | Salon Front Desk | Faculty | Project Mgr | Site Engineer | Farm Mgr | Employee self-service | Technician | Tailor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Credit limit overrides | all | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| Dispatch & delivery challans | all | all | all | — | — | — | view | — | — | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |

### Hotel (`hotel`)

| Resource | Owner | Org Admin | Branch Mgr | Store Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | Warehouse Mgr | HR Mgr | Payroll Executive | Restaurant Mgr | Kitchen Mgr | Auditor | Front Office Executive | Housekeeping Supervisor | Clinic Reception | Doctor | Salon Front Desk | Faculty | Project Mgr | Site Engineer | Farm Mgr | Employee self-service | Technician | Tailor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Room types, rooms & tariffs | all | all | all | — | — | — | — | — | — | — | — | — | — | — | view | view | view | — | — | — | — | — | — | — | — | — | — |
| Reservations, check-in & check-out | all | all | all | — | — | — | — | — | — | — | — | — | — | — | view | view, create, edit | view | — | — | — | — | — | — | — | — | — | — |
| Guest folios, charges & deposits | all | all | all | — | view | — | — | — | — | — | — | — | — | — | view | view, create | — | — | — | — | — | — | — | — | — | — | — |
| Housekeeping board | all | all | all | — | — | — | — | — | — | — | — | — | — | — | view | view | all | — | — | — | — | — | — | — | — | — | — |
| Occupancy & ADR reports | all | all | all | — | all | — | — | — | — | — | — | — | — | — | all | — | — | — | — | — | — | — | — | — | — | — | — |

### Clinics (`healthcare`)

| Resource | Owner | Org Admin | Branch Mgr | Store Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | Warehouse Mgr | HR Mgr | Payroll Executive | Restaurant Mgr | Kitchen Mgr | Auditor | Front Office Executive | Housekeeping Supervisor | Clinic Reception | Doctor | Salon Front Desk | Faculty | Project Mgr | Site Engineer | Farm Mgr | Employee self-service | Technician | Tailor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Patient registration & demographics | all | all | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | all | view | — | — | — | — | — | — | — | — |
| Clinic appointments & token queue | all | all | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | all | view, edit | — | — | — | — | — | — | — | — |
| Doctors, schedules & fees | all | all | view | — | — | — | — | — | — | — | — | — | — | — | — | — | — | view | view | — | — | — | — | — | — | — | — |
| Clinical records (vitals, diagnosis, prescriptions) ⚠︎ | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | all | — | — | — | — | — | — | — | — |
| Clinic reports | all | all | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| Clinic billing settings | all | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |

### Salon & spa (`salon`)

| Resource | Owner | Org Admin | Branch Mgr | Store Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | Warehouse Mgr | HR Mgr | Payroll Executive | Restaurant Mgr | Kitchen Mgr | Auditor | Front Office Executive | Housekeeping Supervisor | Clinic Reception | Doctor | Salon Front Desk | Faculty | Project Mgr | Site Engineer | Farm Mgr | Employee self-service | Technician | Tailor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Service menu, durations & commission rates | all | all | view | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | view | — | — | — | — | — | — | — |
| Packages & memberships | all | all | view, create | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | view, create | — | — | — | — | — | — | — |
| Client history & preferences | all | all | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | all | — | — | — | — | — | — | — |
| Stylist commission report ⚠︎ | all | all | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |

### Projects & tasks (`projects`)

| Resource | Owner | Org Admin | Branch Mgr | Store Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | Warehouse Mgr | HR Mgr | Payroll Executive | Restaurant Mgr | Kitchen Mgr | Auditor | Front Office Executive | Housekeeping Supervisor | Clinic Reception | Doctor | Salon Front Desk | Faculty | Project Mgr | Site Engineer | Farm Mgr | Employee self-service | Technician | Tailor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Projects & milestones | all | all | all | — | view | — | — | — | — | — | — | — | — | — | view | — | — | — | — | — | — | all | view | — | — | — | — |
| Tasks | all | all | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | all | all | — | — | — | — |
| Timesheets | all | all | all | — | view | — | — | — | — | — | — | — | — | — | view | — | — | — | — | — | — | all | all | — | — | — | — |
| Project expenses, budget vs actual ⚠︎ | all | all | all | — | all | — | — | — | — | — | — | — | — | — | view | — | — | — | — | — | — | all | — | — | — | — | — |
| Milestone billing | all | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | all | — | — | — | — | — |

### Construction (`construction`)

| Resource | Owner | Org Admin | Branch Mgr | Store Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | Warehouse Mgr | HR Mgr | Payroll Executive | Restaurant Mgr | Kitchen Mgr | Auditor | Front Office Executive | Housekeeping Supervisor | Clinic Reception | Doctor | Salon Front Desk | Faculty | Project Mgr | Site Engineer | Farm Mgr | Employee self-service | Technician | Tailor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Sites & project dashboard | all | all | view | — | view | — | — | — | — | — | — | — | — | — | view | — | — | — | — | — | — | all | view | — | — | — | — |
| Material requests & site consumption | all | all | all | — | — | — | — | view, approve | view, create | view, create | — | — | — | — | — | — | — | — | — | — | — | all | view, create | — | — | — | — |
| Contractor work orders & RA bills | all | all | view | — | view, void | — | — | view | — | — | — | — | — | — | view | — | — | — | — | — | — | all | view | — | — | — | — |
| Contractor payments & retention release | all | all | — | — | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | all | — | — | — | — | — |
| Daily labour register | all | all | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | all | view, create | — | — | — | — |
| Daily progress reports | all | all | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | all | all | — | — | — | — |

### Agriculture (`agriculture`)

| Resource | Owner | Org Admin | Branch Mgr | Store Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | Warehouse Mgr | HR Mgr | Payroll Executive | Restaurant Mgr | Kitchen Mgr | Auditor | Front Office Executive | Housekeeping Supervisor | Clinic Reception | Doctor | Salon Front Desk | Faculty | Project Mgr | Site Engineer | Farm Mgr | Employee self-service | Technician | Tailor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Farms, plots & equipment | all | all | view | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | all | — | — | — |
| Crop cycles | all | all | all | — | view | — | — | — | — | — | — | — | — | — | view | — | — | — | — | — | — | — | — | all | — | — | — |
| Input application & farm expenses | all | all | all | — | — | — | — | — | view | — | — | — | — | — | — | — | — | — | — | — | — | — | — | all | — | — | — |
| Harvests | all | all | all | — | — | — | — | — | view | — | — | — | — | — | — | — | — | — | — | — | — | — | — | all | — | — | — |
| Produce sales | all | all | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | all | — | — | — |
| Procurement from farmers | all | all | all | — | — | — | — | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | all | — | — | — |
| Crop-cycle profit & loss ⚠︎ | all | all | — | — | all | — | — | — | — | — | — | — | — | — | all | — | — | — | — | — | — | — | — | all | — | — | — |

### Automobile workshop (`automobile`)

| Resource | Owner | Org Admin | Branch Mgr | Store Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | Warehouse Mgr | HR Mgr | Payroll Executive | Restaurant Mgr | Kitchen Mgr | Auditor | Front Office Executive | Housekeeping Supervisor | Clinic Reception | Doctor | Salon Front Desk | Faculty | Project Mgr | Site Engineer | Farm Mgr | Employee self-service | Technician | Tailor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Vehicle register & service history | all | all | all | all | — | — | view, create | — | — | — | — | — | — | — | view | — | — | — | — | — | — | — | — | — | — | — | — |
| Workshop jobs: intake, inspection, parts issue, technicians | all | all | all | all | — | view | view, create | — | — | — | — | — | — | — | view | — | — | — | — | — | — | — | — | — | — | — | — |
| Estimates & customer approval | all | all | all | all | — | view | view | — | — | — | — | — | — | — | view | — | — | — | — | — | — | — | — | — | — | — | — |
| Service reminders | all | all | all | view | — | — | all | — | — | — | — | — | — | — | view | — | — | — | — | — | — | — | — | — | — | — | — |

### Logistics (`logistics`)

| Resource | Owner | Org Admin | Branch Mgr | Store Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | Warehouse Mgr | HR Mgr | Payroll Executive | Restaurant Mgr | Kitchen Mgr | Auditor | Front Office Executive | Housekeeping Supervisor | Clinic Reception | Doctor | Salon Front Desk | Faculty | Project Mgr | Site Engineer | Farm Mgr | Employee self-service | Technician | Tailor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Shipments & consignment notes | all | all | all | — | view | — | view, create | — | — | — | — | — | — | — | view | — | — | — | — | — | — | — | — | — | — | — | — |
| Trips, dispatch & proof of delivery | all | all | all | — | view | — | — | — | — | — | — | — | — | — | view | — | — | — | — | — | — | — | — | — | — | — | — |
| Trip expenses | all | all | all | — | view | — | — | — | — | — | — | — | — | — | view | — | — | — | — | — | — | — | — | — | — | — | — |
| Fleet vehicles & drivers | all | all | all | — | — | — | — | — | — | — | — | — | — | — | view | — | — | — | — | — | — | — | — | — | — | — | — |
| Freight billing & GST settings | all | all | create | — | create | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| Logistics reports & trip profitability | all | all | all | — | all | — | — | — | — | — | — | — | — | — | all | — | — | — | — | — | — | — | — | — | — | — | — |
| Dispatch overrides (expired documents, overload) | all | all | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |

### Education (`education`)

| Resource | Owner | Org Admin | Branch Mgr | Store Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | Warehouse Mgr | HR Mgr | Payroll Executive | Restaurant Mgr | Kitchen Mgr | Auditor | Front Office Executive | Housekeeping Supervisor | Clinic Reception | Doctor | Salon Front Desk | Faculty | Project Mgr | Site Engineer | Farm Mgr | Employee self-service | Technician | Tailor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Students & admissions | all | all | all | — | view | view, create | view, create | — | — | — | — | — | — | — | — | — | — | — | — | — | view | — | — | — | — | — | — |
| Courses & batches | all | all | all | — | — | view | view | — | — | — | — | — | — | — | — | — | — | — | — | — | view | — | — | — | — | — | — |
| Student attendance | all | all | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | view, create | — | — | — | — | — | — |
| Fee collection, concessions & dues | all | all | all | — | view, create, refund | view, create | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| Education reports | all | all | all | — | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |

### Real estate (`real-estate`)

| Resource | Owner | Org Admin | Branch Mgr | Store Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | Warehouse Mgr | HR Mgr | Payroll Executive | Restaurant Mgr | Kitchen Mgr | Auditor | Front Office Executive | Housekeeping Supervisor | Clinic Reception | Doctor | Salon Front Desk | Faculty | Project Mgr | Site Engineer | Farm Mgr | Employee self-service | Technician | Tailor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Projects & units setup | all | all | view | — | — | — | view | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| Unit inventory, holds & blocks | all | all | all | — | — | — | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| Leads & site visits | all | all | all | — | — | — | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| Bookings, demands & documents | all | all | all | — | view | — | view, create | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| Receipts against demands | all | all | all | — | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| Sales & channel partner commission ⚠︎ | all | all | — | — | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| Real estate collections reports | all | all | all | — | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |

### E-commerce (`ecommerce`)

| Resource | Owner | Org Admin | Branch Mgr | Store Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | Warehouse Mgr | HR Mgr | Payroll Executive | Restaurant Mgr | Kitchen Mgr | Auditor | Front Office Executive | Housekeeping Supervisor | Clinic Reception | Doctor | Salon Front Desk | Faculty | Project Mgr | Site Engineer | Farm Mgr | Employee self-service | Technician | Tailor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Online orders & fulfilment | all | all | all | view, edit | view | — | view | — | view, edit | view, edit | — | — | — | — | view | — | — | — | — | — | — | — | — | — | — | — | — |
| Online payment reconciliation | all | all | — | — | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| Online catalogue & storefront | all | all | view | view | — | — | — | — | view | — | — | — | — | — | view | — | — | — | — | — | — | — | — | — | — | — | — |
| Coupons & promotions | all | all | view | — | — | — | — | — | — | — | — | — | — | — | view | — | — | — | — | — | — | — | — | — | — | — | — |

### Documents (`documents`)

| Resource | Owner | Org Admin | Branch Mgr | Store Mgr | Accountant | Cashier | Sales Executive | Purchase Mgr | Inventory Mgr | Warehouse Mgr | HR Mgr | Payroll Executive | Restaurant Mgr | Kitchen Mgr | Auditor | Front Office Executive | Housekeeping Supervisor | Clinic Reception | Doctor | Salon Front Desk | Faculty | Project Mgr | Site Engineer | Farm Mgr | Employee self-service | Technician | Tailor |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Documents & attachments | all | all | view, create, edit | view, create | view, create | — | — | view, create | view | view | view, create, edit | — | — | — | view | — | — | — | — | — | — | — | — | — | view, create | — | — |
| Document folders | all | all | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |

⚠︎ sensitive resource (salaries, statements); highlighted in the role editor.

Actions: `view`, `create`, `edit`, `delete`, `approve`, `reject`, `export`, `print`, `refund`, `void`, `manage`, `configure`.
