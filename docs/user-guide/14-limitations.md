# Known limitations

This build is honest about what is not finished. Nothing here is hidden behind a screen that pretends to work.
Each industry chapter also ends with its own "Limits in this release" list; this page collects the ones that
matter most when deciding whether a business can run on GoDevsFlow today.

## Every industry pack is built

All 18 packs in the catalogue (restaurant, boutique, supermarket, wholesale, pharmacy, electronics, manufacturing,
services, hotel, clinic, salon, automobile workshop, construction, projects, education, logistics, real estate,
agriculture and e-commerce) are implemented, tested and publishable, together with document management, the
no-code customisation engine, HR (expense claims, performance reviews, exits and final settlement), SaaS
subscription billing with module purchase, and time-limited support access.

## Blocked on credentials (configured last)

These are built up to the point where an outside account is needed. Until they are set up, the screens say so
plainly ("not set up", "not configured") and nothing pretends to have been sent or paid.

| Integration | State today | What is needed |
|---|---|---|
| Razorpay — subscription and module payments | Built, but not yet tried with a real Razorpay account. Until the keys are set, **Pay online** is disabled and says that it is not available yet; nobody can pay in another way | Razorpay key ID, key secret and webhook secret: see `docs/launch/BILLING_AND_TRIAL_AUDIT.md` |
| Razorpay — online store payments | Online payments are confirmed by staff against the bank statement (UTR) | Keys, and the store's Razorpay connection, which is not built yet |
| Email | Shown as "not set up"; deliveries are recorded as not sent | A Brevo API key, or the details of a mail server, on the server |
| WhatsApp | Shown as "not set up"; deliveries are recorded as not sent | WhatsApp Cloud API token and phone number ID, and an approved message template `gdf_notification` |
| Cloud file storage | Files are kept on the server's own disk (the default) | Optional: an S3-compatible bucket |
| Docker images | Written, not run on the build machine (Docker is not installed there) | Run `docker compose up --build` on a machine with Docker, or let CI build them |

People only receive email or WhatsApp messages if their profile has an email address or mobile number.

## Not built yet

- **Offers** are not given on quotations, in the online shop or on packs. Items sold together at one price must have the same GST rate.
- **Trade-in value** for an old appliance on a new bill, finance-company payments and service contracts.
- On the phone: importing items, lists of customers or suppliers, counting stock, returns to a supplier, transfers and corrections of items with batches or serial numbers, and printing labels and warranty cards. Use the website.
- **Product details from a barcode.** Scanning finds your own items. For a new code you type the details in.

- **Silent printing to thermal printers.** The server produces ESC/POS bytes for 58 mm and 80 mm receipts, but
  sending them straight to a USB or network printer needs the optional local print connector. Browser printing
  works today.
- **Direct weighing-scale link.** Barcode labels printed by the scale work; a live link to the scale needs the
  device model and protocol.
- **Real-time updates across several API servers.** Running more than one API server needs a socket.io Redis
  adapter; until then live screen updates reach only people connected to the same server.
- **Channel-partner management screen** in real estate: partners cannot be added or edited from a screen yet.
- **E-way bill and e-invoice (IRN) generation**; numbers are typed in. Businesses above ₹5 crore that must make
  e-invoices need another tool for them. From 1 January 2027 that includes invoices they make for themselves.
- **Filing GST returns, and a connection to the GST portal.** You download GSTR-2B yourself and read the file in the app; it
  compares, and you claim. Credit from a head office (ISD) and on imports, giving credit back because the supplier did not pay the
  tax (rule 37A), credit on expenses, interest, and dividing credit between taxed and tax-free sales are not worked out.
- **GST under reverse charge** on purchases.
- **Composition scheme:** the tax on the turnover (CMP-08, GSTR-4), and the credit on stock when a business enters or leaves it (ITC-03, ITC-01).
- **Sales with and without credit in one business**, such as a hotel with rooms above and below the limit: GST on shared costs is not divided.
- **TDS returns and certificates.** TDS is deducted on contractor bills and channel-partner commissions, but
  returns and certificates are prepared outside GoDevsFlow.

## Known gaps

- All business dates (today's sales, day totals, attendance days, due dates) use one time zone for the whole
  installation, set by `BUSINESS_TIMEZONE` (default India Standard Time). The time zone on an organisation's
  profile is not yet used for this.

**Billing and invoices**
- Invoices raised from a job card, hotel stay, online order, salon package, membership or visit, clinic visit,
  appointment, alteration or real-estate demand cannot be voided from **Sales**, because the record behind them has
  moved on. Make a return (credit note) instead. Milestone and fee invoices can be voided and put their record back.
- The customer-return dialog on an online order does not mark non-returnable items; the server refuses those lines
  with a message when you submit.

**SaaS subscription**
- Subscription invoices must be paid in full; part payments are not accepted.
- A downgrade's unused amount is given as a discount on the next invoice, not as a GST credit note.
- A module bought during the trial is charged only up to the end of the trial.
- TeamGoDevs support access shows a fixed set of nine kinds of records, read-only.

**Real estate**
- Cancelling a booking marks its commissions reversed, but commission already paid is not clawed back
  automatically.
- A demand's due date counts from when it is raised; nothing ties it to construction progress.

**Reports**
- The hotel occupancy report records each night's room count from the night audit, but the page does not yet show
  which nights were recorded; nights before the first audit use today's room count.

**Customisation**
- **Stock fell below reorder level** is raised only after a sale, not after adjustments, transfers or production.
- **Expense recorded** does not fire for expense claims paid directly to an employee.

**Roles**
- The built-in **Employee self-service** role can also view the general document library. Adjust it in
  **Administration → Roles** if that is not wanted.

**Workshop**
- Serial-tracked parts cannot be added to a workshop job; sell them at the counter with their serial number.

**Tax and legal settings**
- TDS rates and limits, gratuity and leave-encashment rules and the hotel GST slab table are settings that start
  from default values. GoDevsFlow does not update them when the law changes — check them with your adviser.

**Records and audit**
- The activity log entry for a sale, return or most other actions is written just after the change is saved, not
  in the same database transaction. If the server stops in that moment, the change is kept but its log line is
  missing. Financial records themselves (invoices, journals, stock movements) are always complete.
- A few links that can point at more than one kind of record are checked by the application, not by a database
  foreign key: the source document of a journal entry, the person on a project task or timesheet (a user or an
  employee), and some journal links on year-end closing and fixed assets.
