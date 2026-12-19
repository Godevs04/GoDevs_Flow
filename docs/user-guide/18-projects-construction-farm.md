# Projects, construction sites and farms

Three modules share one costing engine. **Projects & tasks** works for any business that runs jobs with a
budget and billing stages. **Construction** adds a site store, material requests, a labour register, daily
progress reports and contractor bills on top of a project. **Agriculture** costs each crop cycle the same way:
inputs, labour and expenses go in, harvests and produce sales come out.

Everything posts through the ordinary ledgers. Material issued from a site or farm store is a real stock movement
valued at weighted average cost. Expenses are ordinary documents in **Money → Expenses**. Client bills and produce
sales are GST invoices from the normal billing service.

## Demo businesses and sign-ins

*Bhavani Builders*, Erode: a G+1 residence (BB-2611), a pre-engineered warehouse at SIPCOT Perundurai (BB-2612)
and a finished compound wall (BB-2608).

| Who | Sign in as | Role and what they do |
|---|---|---|
| Owner | `owner@bhavani.demo` | Owner: everything. |
| Project manager | `pm@bhavani.demo` | Project Manager: projects, tasks, milestones and billing, all construction work including approving material requests and RA bills. |
| Site engineer | `site@bhavani.demo` | Site Engineer: tasks, timesheets, material requests and consumption, labour register, daily progress, receiving transfers at site. |
| Accounts | `accounts@bhavani.demo` | Accountant: costs, project expenses (and voiding them), paying contractors and releasing retention. |
| Stores | `stores@bhavani.demo` | Inventory Manager: site materials (request and issue). |

*Thangam Agro Farms*: turmeric at Kodumudi (Erode) and bananas at Chinnamanur (Theni).

| Who | Sign in as | Role and what they do |
|---|---|---|
| Owner | `owner@thangam.demo` | Owner: everything. |
| Farm manager | `farm@thangam.demo` | Farm Manager, both farms: plots, crops, inputs, expenses, harvests, sales, farmer procurement, crop P&L. |
| Theni supervisor | `theni@thangam.demo` | Farm Manager, Theni farm only. |
| Accounts | `accounts@thangam.demo` | Accountant: crop P&L and the books. |

The demo password is in `docs/local-dev-credentials.md` (it is the `SEED_PASSWORD` the seed used).

**Cost figures are a separate permission.** Budgets, costs, cost rates, stock values and wages show only to people
with **Projects → Costs → View** (`projects.cost.view`). Everyone else sees hours, quantities and headcounts
without the money.

## Projects

**Projects** lists every project in the branches you can see, with open and overdue tasks, the next pending
milestone and (with cost access) cost to date.

![Projects list](screenshots/construction-projects.png)

**New project** (`projects.project.create`) asks for a name, branch, client (pick a customer, or type a new name and
phone; a matching phone reuses the existing customer), project manager, dates, the contract value and a budget split
into four heads: **Labour, Materials, Subcontract, Other expenses**. The code is generated (`PRJ-0001`, …) unless you
type one. The end date cannot be before the start date.

Status moves: *Planning → Active → On hold / Completed / Cancelled*. A completed project can be reopened to Active;
a cancelled one cannot. While a project is completed or cancelled, the server refuses new tasks, timesheets,
expenses, milestones and site entries until it is reopened.

### The project page

![Project page with the task board](screenshots/construction-project-detail.png)

The header shows budget, cost to date (and its share of budget), hours booked, contract value, billed, and billed
less cost. The tabs are:

- **Board** — four columns: *To do, In progress, Review, Done*. Type a title in *Add a task* and press Enter. Drag
  cards between columns, or focus a card and press Shift + arrow keys. Each card shows its number (`BB-2612-5`),
  assignee, due date, priority and hours logged against the estimate. Overdue tasks are flagged.
- **Task list** — the same tasks as a table, filtered by person and sorted by due date, status or priority.
- **Milestones** — billing stages (see below).
- **Budget vs actual** — shown only with cost access.

A task can be assigned to a user or to an employee. Adding and editing tasks needs `projects.task.create` and
`projects.task.edit`.

### Milestones and client billing

Split the contract into stages, for example *Advance on agreement, Foundation & plinth, Ground floor roof slab*.
Each milestone has a name, due date and amount **before GST**.

1. When the stage is done, **Mark reached** (`projects.project.edit`). Only pending milestones can be marked.
2. **Bill client** (`projects.billing.create`) opens a preview of the GST invoice, then **Create GST invoice**
   issues it on the project's branch to the project's client, with any payment received. The project must have a
   client, and the milestone an amount above zero.
3. The milestone is then *Billed* and cannot be changed. Retrying after a network error returns the same invoice.
   If the bill was wrong, void the invoice in **Sales**: the milestone goes back to *Completed* and can be billed
   again.

The invoice line uses a service item created on first use: *Construction services — stage billing* (SAC 995411,
18 %) for construction projects, or *Project services — milestone billing* (SAC 998311, 18 %) for others. GST is
added on top of the milestone amount. Check the SAC and rate with your tax adviser and change them in
**Stock → Products** if needed.

### Budget vs actual and project expenses

**Budget vs actual** compares each budget head with actual cost:

| Head | Where the actual comes from |
|---|---|
| Labour | Timesheets plus site labour sheets |
| Materials | Stock issued to the project's site |
| Subcontract | Approved contractor RA bills (work done, before GST) |
| Other expenses | Expenses booked to the project |

The **Cost register** below lists every posted cost with its source document.

**Book expense** (`projects.cost.create`) records an ordinary expense in **Money → Expenses** (numbered `EXP-…`)
and charges it to the project. Choose the expense account, payee, amount including GST, the GST input credit, and
how it was paid. The GST part goes to input tax; only the amount before GST counts as project cost. Voiding an
expense needs `accounting.expense.void` (Owner, Accountant): the journal is reversed and the cost drops out. An
expense voided directly in **Money → Expenses** also drops out of project cost.

## Timesheets

![Timesheets](screenshots/construction-timesheets.png)

**Timesheets** shows a week at a time (**Previous week / This week / Next week**), with totals by person.
**Book time** (`projects.timesheet.create`) records a project, an optional task, a person, a date, hours and a note.

The server enforces:

- no time on a future date;
- no more than 24 hours for one person on one day, across all projects;
- the project must not be completed or cancelled.

The cost rate is suggested from the employee's monthly CTC ÷ (26 days × 8 hours). Only someone with cost access can
type a different rate. Timesheet cost is a management figure: it counts in project labour cost but is not posted
to the books, because salaries are paid through payroll.

## Construction sites

### Site dashboard

![Site dashboard](screenshots/construction-sites.png)

**Site dashboard** shows one card per construction project: overall progress (the latest reported percentage of
each activity, averaged), the last daily report with weather and hindrances, site stock, the last seven days of
labour, and badges for material requests and RA bills waiting for approval. With cost access it also shows budget,
cost and billing.

A project needs a **site store** before materials can be requested or issued. **Set up site store**
(`construction.site.manage`) creates a stock location named *Site — project name* (code `SITE-<project code>`) in the
project's branch and marks the project as construction. The site store counts towards your plan's warehouse limit.
A project can have only one site.

### Material requests

![Site materials](screenshots/construction-materials.png)

**Site materials** has the request list, site stock and the consumption register.

1. **Request materials** (`construction.material.create`): choose stocked items and quantities, an optional
   *Needed by* date and a note. Services and non-stocked items are refused. Requests are numbered `MR/…`.
2. **Approve** or **Reject** with a decision note (`construction.material.approve`). Only submitted requests can be
   decided.
3. Fulfil an approved request, using only items on the request:
   - **Order from supplier** raises a purchase order delivered to the site store. It needs
     `purchasing.order.create`. If you also have `purchasing.order.approve` the order is approved at once;
     otherwise it waits for approval. GST is worked out intra- or inter-state from the supplier's state and the
     branch. The goods are then received against the PO in **Purchasing** as usual.
   - **Send from store** dispatches a stock transfer from another location (`inventory.transfer.create`). The site
     engineer receives it at site, which moves the stock into the site store.
4. Once something has been ordered or sent, **Mark fulfilled** closes the request. You can fulfil a request more
   than once (for example a PO for cement and a transfer for steel) before closing it.

### Recording consumption

**Record consumption** (`construction.material.create`) issues materials from the site store to the project, with
an optional activity (for example *GF roof slab*). The server:

- refuses quantities above the site stock (no negative stock);
- refuses batch- or serial-tracked items (issue those through a stock adjustment);
- refuses future dates;
- values each line at the item's weighted average cost, and posts *Project materials consumed* (5710) against
  inventory (1200).

Each issue is numbered `ISS/…` and appears in the project's cost register under Materials.

### Labour register

![Labour register](screenshots/construction-labour.png)

**Record today's labour** (`construction.labour.create`) posts a day's sheet for a project: for each trade (mason,
helper, carpenter, bar bender, electrician, plumber, painter, welder, operator, other) the headcount and daily wage.
Each trade can appear once per sheet. Choose how the wages were settled:

- **Cash, bank or UPI** paid on the day: *Site labour (daily wages)* (5720) against cash or bank.
- **Payable** to a labour contractor (choose the supplier): 5720 against the contractor's account in suppliers.
  Settle it later from **Purchasing** supplier payments.

Sheets are numbered `LAB/…`, cannot be dated in the future, and count as project labour cost. The page also
shows man-days and wages by trade for the period.

### Daily progress reports

![Daily progress](screenshots/construction-progress.png)

**Today's report** (`construction.dpr.create`) records the weather, each activity with its percentage complete and a
note, general notes and hindrances. There is one report per project per day; a second one for the same date is
refused, so edit the first instead. Reports can be edited for three days, then they lock. The list shows the
manpower on site that day, taken from the labour register.

### Contractor work orders and RA bills

![Contractor bills](screenshots/construction-contractors.png)

**Contractor bills** lists work orders with value, work billed, retention held, payable and paid.

1. **New work order** (`construction.contract.create`): project, contractor (a supplier), scope of work, value
   before GST, GST rate (default 18 %) and retention rate (default 5 %, at most 20 %). Numbered `WO/…`.
2. **RA bill** (running-account bill): the value of work done this period, the bill date and the period. The server
   refuses a bill that would take the total of non-rejected bills above the work order value. It works out GST as
   CGST + SGST, or IGST when the contractor's state differs from the branch's, and holds back retention on the work
   done (before GST). Net payable = work done + GST − retention.
3. **Approve** or **Reject** (`construction.contract.approve`, held by the project manager). Approving books it:
   *Subcontract work* (5730) for the work done, input CGST/SGST/IGST, the contractor's account for the net payable,
   and *Retention payable to contractors* (2460) for the retention. The work done becomes project subcontract cost.
4. **Pay** (`construction.payment.create`, Accountant) up to the amount payable and not yet paid. This records a
   supplier payment against cash or bank.
5. **Release retention** (`construction.payment.create`) at the end of the defect period, up to the retention
   held. It moves the amount from 2460 to the contractor's account, and you then pay it like any other amount
   payable.

## Farms: plots and crop cycles

![Plots and crops](screenshots/agriculture-crops.png)

**Plots & crops** lists plots and crop cycles with area, sowing and expected harvest dates, and quantity harvested.

- **Add plot** (`agriculture.plot.manage`): code, name, farm (branch), village, survey number, area in acres, soil,
  irrigation (borewell, canal, drip, sprinkler, rainfed, open well) and whether the plot is owned or leased.
- **New crop cycle** (`agriculture.cycle.create`): plot, crop, variety, season (kharif, rabi, summer, annual,
  perennial), area, sowing date, expected harvest date and yield, the produce item it yields, and the farm store
  for inputs and produce. The store must belong to the plot's farm. The server refuses an area larger than the part
  of the plot not already under a planned, growing or harvesting crop. Cycles are numbered `CROP/…`.

Cycle status: *Planned → Growing → Harvesting → Closed*, or *Failed* from planned or growing. Harvesting can go back
to Growing. The first harvest moves a growing crop to Harvesting by itself. Closed and failed cycles accept no more
inputs, expenses or harvests.

A new produce item can be added from the cycle form by name and unit. It is created as a stocked item at 0 % GST
with no HSN code. Fresh produce is often exempt, but processed forms (dried turmeric, for example) may not be, so
set the GST rate and HSN in **Stock → Products** before you sell it. Adding the item needs
`catalog.product.create` (the built-in Farm Manager role has it).

## Inputs and farm expenses

![Inputs and expenses](screenshots/agriculture-inputs.png)

**Inputs & expenses** has three tabs: *Input applications*, *Farm expenses* and *Equipment*.

**Apply inputs** (`agriculture.input.create`) issues fertiliser, seed or chemicals from a farm store to a crop
cycle, with the method (basal, top dressing, spray, drip, seed treatment, sowing, other). Stock comes out at
weighted average cost and posts *Farm inputs consumed* (5750) against inventory. The same rules as site
consumption apply: no negative stock, no batch-tracked items, no future dates. The date also cannot be more than 60
days before sowing.

**Book expense** records an ordinary expense charged to a crop cycle. The head chooses the default account:

| Head | Account |
|---|---|
| Labour (daily wages) | 5760 Farm labour |
| Irrigation & power | 6200 |
| Land lease rent | 6100 |
| Machinery hire & fuel | 5770 Machinery hire & fuel |
| Equipment repairs | 6700 |
| Transport to market | 6300 |
| Other farm expenses | 6500 |

You can pick another expense account. Machinery and repair expenses can be tagged to a piece of equipment, and the
*Equipment* tab shows each machine's running cost from those entries. As with projects, GST input credit is
separated, and voiding needs `accounting.expense.void`.

## Harvests, produce sales and farmer procurement

![Harvest and sales](screenshots/agriculture-harvests.png)

**Record harvest** (`agriculture.harvest.create`) brings produce into the cycle's farm store, one line per grade.
The date cannot be before sowing or in the future. A *Book value per unit* is optional and needs
`agriculture.report.view`. When given, it sets the item's average cost and posts inventory against *Harvest
transferred to stock* (5790). Without it, stock comes in at zero cost.

**Sell produce** (`agriculture.sale.create`) raises a GST invoice from a farm store through the normal billing
service: buyer (existing or new), produce lines and prices, payments received now. Anything unpaid goes on the
buyer's account. Choose the crop cycle so the sale counts in that crop's P&L. A preview shows the GST before you
confirm.

**Buy from a farmer** (`agriculture.procurement.create`) records produce bought from neighbouring growers as a
goods receipt in **Purchasing**. The farmer is matched by phone or created as a supplier. The slip is numbered
`FP/…` and becomes the bill reference. Payment now (cash, bank, UPI) is optional; the rest stays payable.

## Crop P&L

![Crop P&L](screenshots/agriculture-pnl.png)

**Crop P&L** (`agriculture.report.view`) shows, for each cycle:

- **revenue**: the taxable value (before GST) of produce sales linked to the cycle, excluding voided invoices;
- **costs**: inputs, labour and other expenses by head, excluding voided expenses;
- profit, quantity harvested against expected yield, quantity sold and average price;
- yield per acre and cost per acre.

## Limits in this release

- Site issues, labour sheets, approved RA bills, harvests and input applications cannot be reversed from the
  screen. Correct them with a stock adjustment or a journal.
- A work order cannot be closed or revised. There is no screen for it, so the value is fixed once issued.
- RA bills do not deduct TDS. Input GST on an approved RA bill is booked in full whether or not the contractor is
  GST-registered.
- A material request does not track quantity ordered or received against quantity requested.
- Timesheet entries cannot be edited: remove and book again. You can remove your own entries; removing someone
  else's needs `projects.project.edit`.
- Crop P&L does not subtract credit notes (returns) on produce sales, and it does not value unsold harvested stock.
- Equipment is not limited by branch: every farm sees every machine.
