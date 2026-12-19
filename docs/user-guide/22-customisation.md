# Customisation

**Administration → Customisation** lets an owner or admin shape GoDevsFlow without code: extra fields on
records, your own forms, workflows that hold records for approval or send alerts, the home dashboard, the
sidebar menu, and who is notified about what. Everything you set up is plain configuration checked by the
server. Nothing you enter runs as code or as a database query.

Demo businesses: *Cauvery Traders* (wholesale, Madurai) and *Vastra Boutique* (T Nagar) both come with sample
configuration.

| Who | Sign in as | Does |
|---|---|---|
| Owner, Cauvery Traders | `owner@cauverytraders.demo` | Configures everything; receives escalations and alerts. |
| Accountant, Cauvery Traders | `accounts@cauverytraders.demo` | Approves large purchase orders from **Approvals**. |
| Counter, Cauvery Traders | `counter@cauverytraders.demo` | Fills in the *Godown delivery check* form. |
| Owner, Vastra Boutique | `owner@vastra.demo` | Receives discount alerts and escalated leave approvals. |
| Store, Vastra Boutique | `store@vastra.demo` | Fills in the *Customer feedback* form. |

The demo password is in `docs/local-dev-credentials.md` (it is the `SEED_PASSWORD` the seed used).

## Who can do what

| Permission | Lets you | Built-in roles with it |
|---|---|---|
| `core.customization.view` | Open **Customisation**, see every configuration and its history, see all approvals | Owner, Organisation admin, Auditor |
| `core.customization.configure` | Save, roll back, archive and restore configuration | Owner, Organisation admin |
| `core.approval.view` / `core.approval.approve` | Use the **Approvals** inbox / approve and reject | Managers, Accountant, Purchase, Inventory, Warehouse and HR managers (Auditor: view only) |
| `core.form.view` / `core.form.create` / `core.form.export` | See answers / fill in forms / download answers as CSV | Varies: e.g. Cashier and Sales executive fill in; Branch manager also exports |
| `core.dashboard.configure`, `core.notification.view` | Arrange your own home dashboard; read your notifications | Every role |

## Versions, history and rollback

Every save creates a new version, recorded in the audit log with who saved it and an optional note. **History**
on any configuration lists the versions; rolling back to an old version saves it again as the newest version,
so nothing is ever lost. If two admins edit the same configuration, the second save is refused with "Someone
else saved version N meanwhile" rather than overwriting the first. Forms, workflows and dashboard defaults can
be **archived** (switched off, kept in history) and **restored**.

![Customisation — fields](screenshots/wholesaleOps-customization.png)

## Custom fields

The **Fields** tab adds up to 40 fields to each of five record types: **Customers**, **Suppliers**,
**Products**, **Employees** and **Sales invoices**. A field has a label, a type — text, number, date, dropdown,
multi-select or checkbox — optional help text, and whether it is required. Its key (for example
`delivery_route`) is fixed once saved, because stored values use it.

Validation is set per field: minimum and maximum for numbers (or number of choices for a multi-select), length
limits for text, and a format. Formats are picked from a list — digits only, letters, Indian PIN code, Indian
mobile, email, GSTIN, PAN, IFSC, vehicle registration — or written as a short pattern. Custom patterns are
limited to 100 characters and patterns that could make the server match very slowly are refused.

The fields appear on the record's own form (customer, supplier, product and employee pages) and, for sales
invoices, on the **New bill** screen. The server checks every value on save; unknown fields are refused. A
field made required later does not block older records until someone edits their custom values. Customer and
sales-invoice fields can be ticked **Print on invoices**; the invoice template can also pick other fields in
**Invoice designer**.

Customer, supplier, product and employee fields can also be ticked **Show in list** ("Adds a column to the list
screen"). The first four such fields appear as extra columns in the **Customers**, **Suppliers**, **Products**
and **Employees** lists.

Required **Sales invoice** fields must be filled in on **New bill** and in the **Create invoice** dialog when a
quotation is converted. Invoices that other modules raise on their own — an online order shipping, a
restaurant or hotel bill and the like — are never blocked: if a required field is missing, the invoice opens
with a **Bill details missing** banner naming the fields. The bill is still valid.

In the demo, Cauvery Traders records an FSSAI licence and rate-contract date on suppliers, a **Delivery route**
on customers, and lorry number, e-way bill number and loader on bills. Vastra records a customer's preferred
fabric, blouse style and anniversary.

## Forms

The **Forms** tab builds your own forms: a site inspection, a delivery check, customer feedback. A form has a
name, description, submit-button label and up to 60 fields. Form fields add long text, email and phone to the
custom field types. A field can be shown only when an earlier field has a given value — for example *Describe
the damage* appears, and is required, only when *Damaged or wet bags found* is ticked.

Staff fill forms in from **Administration → Forms** (`core.form.create`). Roles that may only fill forms in
can open the page too; they do not see other people's answers.

![Forms](screenshots/wholesaleOps-forms.png)

Each submission is numbered, records who submitted it, the branch and the form version it was filled against,
and is validated by the server with the same rules (hidden fields are ignored). **Answers** lists submissions
(`core.form.view`); submissions tagged with a branch are visible only to users of that branch. **Export**
(`core.form.export`) downloads a CSV; cells that a spreadsheet would treat as a formula are made safe.

## Workflows and approvals

The **Workflows** tab builds rules of the form **When** (a trigger) → **Only if** (conditions) → **Then**
(actions).

Triggers:

| Trigger | Can hold the record for approval? |
|---|---|
| Purchase order created | Yes |
| Purchase order submitted for approval | Yes |
| Leave requested | Yes |
| Sale created (any invoice, from any module) | No — notify or assign only |
| Sale voided | No |
| Stock fell below reorder level (after a sale) | No |
| Expense recorded | No |

**Sale created**, **Sale voided**, **Stock fell below reorder level** and **Expense recorded** fire exactly
once for each record, whichever screen or module created it — **New bill**, a converted quotation, an online
order, the restaurant, hotel, salon and other industry modules for sales; **Money → Expenses**, project and crop
costs and transport trip expenses for expenses. They fire only after the record is safely saved, so a bill
that fails to save never triggers a workflow.

Conditions compare the trigger's fields — for a purchase order: order total, supplier, number of items,
branch code — with equals, not equals, greater/less than, or "one of". Rules can be grouped with *all of* /
*any of*, up to four levels deep and 30 rules. Text comparisons ignore case.

Actions (up to eight per workflow):

- **Require approval** from anyone with a role, or from a named person, with a note to the approver;
- **Notify** roles or people, in-app, by email and/or by WhatsApp, with a message that can include the trigger's fields,
  e.g. `{{customerName}} took {{balanceMinor}} on credit`;
- **Assign** a task to a person (it appears under **My tasks**);
- **Escalate** — if an approval is still waiting after N hours (1–720), the named role or person is told and
  can decide it too. Escalation needs a *Require approval* action in the same workflow. Escalations are checked
  by the background scheduler every five minutes.

The demo's main example is Cauvery Traders' **Purchase orders above ₹50,000 need accounts approval**: trigger
*Purchase order submitted for approval*, condition *Order total greater than ₹50,000*, approval by the
*Accountant* role, escalation to the owner after 24 hours.

### How an approval holds a purchase order

1. A purchase order over ₹50,000 is submitted. The workflow creates an approval for the Accountant role and
   notifies them.
2. While that approval is waiting, **Approve** on the purchase order itself is refused with "Waiting for
   workflow approval from Accountant". A draft approved directly is first sent through the workflow.
3. In **Administration → Approvals** the accountant opens it, sees the order total, supplier, number of items,
   branch, the workflow, who requested it and the escalation deadline, and chooses **Approve** or **Reject**.
   A rejection needs a comment, which the requester sees.
4. When every workflow approval on the order is granted, the purchase order becomes **Approved**. A rejection
   sends it back to **Draft**.
5. Editing a submitted order cancels its pending approvals; resubmitting starts again.

![Approvals inbox](screenshots/wholesaleOps-approvals.png)

Rules the server enforces: only the assigned person, someone with the assigned role, or (after escalation) the
escalation contact can decide; nobody can approve their own request except the Owner; a decision cannot be
made twice. Every decision is written to the audit log with the workflow version.

For leave, when every workflow approval is granted: if the last approver may also approve leave (HR's own
permission), the leave is approved at once — balance deducted and attendance marked — exactly as HR's
**Approve** would. Otherwise the request stays pending and HR are notified that it is ready to approve under
**Leave**; the same happens if the balance is short. A workflow rejection rejects the leave.

The inbox tabs are **Waiting for me**, **My tasks**, **Requested by me**, **Decided** and, for customisation
admins, **All**. Each workflow also keeps a log of its runs.

A workflow error never blocks billing or purchasing: if evaluation fails, the business action still goes
through and the error is logged.

## Home dashboard

Each user can press **Customise** on the home page to add, remove, reorder and resize widgets (up to 16):
business pulse, sales summary, sales trend, top products, payment mix, low stock, receivables, payables,
pending approvals, expenses and recent activity. Most widgets take a branch (current, all, or a specific one)
and a period (today, last 7 days, last 30 days, this month). **Use default** drops your own layout.

The **Dashboard** tab sets the default layout for everyone and per role. A user sees their own layout if they
have saved one, otherwise the first matching role default, otherwise the organisation default. Widgets a user
has no permission for are dropped from what they see, and a user cannot add one they cannot see, so a role
default never shows data the role should not have.

## Navigation

The **Navigation** tab hides and reorders sidebar items for the whole organisation (Cauvery Traders puts
**Purchase orders** first under Buy). It can only hide or reorder items that exist; it never grants access.
**Customisation**, **Modules** and **Roles** cannot be hidden, so an admin cannot lock themselves out. Hiding
an item removes it from the menu only — a user with the permission can still open the page by its address.

## Notifications

The bell in the top bar shows your notifications; they also arrive live while you are signed in. The
**Notifications** tab sets rules: for an event — any workflow trigger, or approval requested, decided or
escalated, task assigned, form submitted — choose channels (in-app, email, WhatsApp) and recipients (roles or
people). Recipients must be roles and users of your own organisation. Notification rules skip the person who
caused the event; a workflow's own **Notify** action does not, so people can be told about their own actions.

Email and WhatsApp are sent in the background and retried if the provider is briefly unavailable. A channel
the server has not been set up for is marked **not set up**: its deliveries are recorded as not sent and
nothing goes out. People need an email address or mobile number on their user profile to receive them. In the
bell, each notification shows whether its email or WhatsApp copy was sent (for example "email sent · WhatsApp
not sent").

## Limits in this release

- Stock falling below reorder level is detected only after a sale; adjustments, transfers and production do
  not raise **Stock fell below reorder level**.
- **Expense recorded** does not fire for expense claims paid directly to an employee (see
  [People and payroll](11-people-payroll.md)); those post to the books without an expense entry.
- Invoices raised automatically by other modules are not blocked by missing required fields; they only carry a
  warning banner.
- Approvals can hold only purchase orders and leave requests.
- Email and WhatsApp go out only once the server has been set up with a mail server and an approved WhatsApp
  template; until then those deliveries are recorded as not sent.
- Escalations are checked every five minutes, so they can be up to five minutes late, and do not run while the
  server is stopped.
- Custom fields shown in lists cannot be searched or filtered, and at most four appear per list.
- Custom fields cannot be added to purchase orders, quotations, expenses or other record types.
- Navigation customisation applies to the whole organisation, not per role.
