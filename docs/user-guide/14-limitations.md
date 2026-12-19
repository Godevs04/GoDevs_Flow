# Known limitations

This build is honest about what is not finished. Nothing here is hidden behind a screen that pretends to work.
Each industry chapter also ends with its own "Limits in this release" list; this page collects the ones that
matter most when deciding whether a business can run on GoDevsFlow today.

## Every industry pack is built

All 18 packs in the catalogue (restaurant, boutique, supermarket, wholesale, pharmacy, electronics, manufacturing,
services, hotel, clinic, salon, automobile workshop, construction, projects, education, logistics, real estate,
agriculture and e-commerce) are implemented, tested and publishable, together with document management and the
no-code customisation engine.

## Not built yet

- **SaaS marketplace checkout and subscription invoices.** Plans, module switches and plan limits work, but a
  customer cannot yet buy a module and pay for it online; TeamGoDevs switches modules on from the platform console.
- **Dedicated-deployment tooling, and time-limited support access** to a tenant's data.
- **Background jobs** (BullMQ/Redis) for heavy reports; reports run on request.
- **Printed documents other than invoices, credit notes, quotations and delivery challans:** no printable lorry
  receipt, job card, estimate or hotel registration card yet.
- HR: reimbursements, performance reviews and the exit settlement.

## Blocked on external access

| Integration | State | Next step |
|---|---|---|
| Razorpay payments and refunds | Blocked: no test keys | Add Razorpay test-mode key ID, secret and webhook secret to `.env`; the adapter and webhook verification then need an end-to-end test. Online-store "online" payments are confirmed by staff with the bank UTR until then |
| WhatsApp notifications | Blocked: no provider account | Choose a provider (Meta Cloud API or a BSP) and add credentials |
| Email | Notifications are written to the log | Add SMTP credentials |
| Silent printing to thermal printers | Partly built | The server produces ESC/POS bytes for 58 mm and 80 mm receipts; sending them straight to a USB or network printer needs the optional local print connector. Browser printing works today |
| Weighing-scale hardware | Label barcodes work; direct scale link not built | Needs the device model and protocol |
| Docker images | Written, not run on the build machine | Run `docker compose up --build` on a machine with Docker, or let CI build them |

## Gaps that affect daily work

**Billing and invoices**
- Invoice numbers follow a fixed pattern (`INV/<branch>/<financial year>/<number>`); the prefix is not yet
  configurable.
- Invoices raised from a job card, hotel stay, online order, salon package or visit, clinic visit, appointment,
  alteration or real-estate demand cannot be voided from **Sales**, because the record behind them has moved on.
  Make a return (credit note) instead. Milestone and fee invoices can be voided and put their record back.
- Quotation conversion uses the quoted rates but the product's current GST rate, so the invoice can differ from the
  quotation if a rate changed in between.
- Items cannot be flagged as non-returnable; the return policy is printed in the invoice terms.

**Advances and receivables**
- Advances on job cards and tailoring jobs are noted on the job but not posted as receipts when taken; include
  the advance in the payments at delivery.
- Real-estate commissions are worked out at booking on the agreement value; paying them and posting them to the
  books is done by hand (an expense or journal).
- Real-estate demand due dates count from the day the demand is raised; there is no interest on late payment.

**Stock**
- Parts issued to a workshop job are held only against other workshop jobs; the billing counter can still sell
  that stock until the job is invoiced.
- Online orders hold stock only from confirmation, not from checkout, so a busy item can fail at confirmation.
- Serial-tracked items cannot be adjusted or transferred individually, and cannot be sold online.
- Construction material requests do not track ordered and received quantity against the request.
- Site issues, labour sheets, approved contractor bills, harvests and farm input applications have no undo; correct
  them with an adjustment or journal.

**Tax**
- Contractor RA bills book input GST whether or not the contractor is registered, and TDS under section 194C is not
  deducted.
- Hotel GST follows the room type's rate even when a negotiated tariff crosses a slab.
- Produce added from the crop form starts at 0 % GST with no HSN; set them in Products before selling.

**Reports**
- The crop P&L does not subtract credit notes and does not value unsold harvested stock.
- The hotel occupancy report uses today's room count for past nights.
- Customisation triggers ("Sale created", "Stock below reorder", "Expense recorded") fire only for bills from
  **New bill** and expenses from **Money → Expenses**; invoices raised by other modules do not trigger them, and
  required invoice custom fields are enforced only on **New bill**.

**Operations**
- The hotel night audit is run by hand; missed nights are filled in at check-out. Hotel check-out has no discount.
- Logistics dispatch does not check vehicle document expiry or capacity.
- Some lists are shared across branches rather than limited by branch: workshop technicians and vehicles, transport
  vehicles and drivers, farm equipment, real-estate channel partners, and hotel housekeeping staff.
- Attendance in education can be re-marked for any past date.
- A workshop job that is *In repair* or *Ready* cannot be cancelled.

**Built-in roles** (all adjustable in **Administration → Roles**)
- The Cashier role cannot open the workshop or admit students; the Store manager can build workshop estimates but
  not record approvals.
- Only Owner and Organisation admin can cancel a real-estate booking.

**Platform**
- Running more than one API server needs a shared (Redis) rate-limit store first.
- Documents are stored on the server's disk; the S3 adapter is an interface only.
