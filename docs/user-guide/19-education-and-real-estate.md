# Coaching institutes, and real-estate developers

## Education

Demo business: *Vetri Academy*, Thillai Nagar, Tiruchirappalli: NEET, JEE and TNPSC coaching, six batches, about
120 students. Student names and phone numbers in the demo are made up.

| Who | Sign in as | Role and what they do |
|---|---|---|
| Owner | `owner@vetriacademy.demo` | Owner: everything, including courses, admissions, concessions and students leaving. |
| Front office | `office@vetriacademy.demo` | Cashier: admits students, looks up students and collects fees at the **Fee counter**. |
| Faculty | `faculty@vetriacademy.demo` | Faculty: views students and batches, marks attendance. |
| Accounts | `accounts@vetriacademy.demo` | Accountant: fee dues and reports, collecting and refunding fees, and the books. |

The demo password is in `docs/local-dev-credentials.md` (it is the `SEED_PASSWORD` the seed used).

How fees are handled: every fee collection is a **GST invoice to the fee payer, paid in full at the counter**,
with one line for each instalment it settles. Instalments not yet collected are a plan, not a receivable, so they
do not appear in the customer's balance or in debtors in the books. Use **Dues & reports** to follow them up.

### Courses and fees

**Batches & attendance → Courses & fees → New course** (`education.batch.manage`) sets the code, name, duration,
the course fee and the GST position:

- **Exempt**, or
- **Taxable** at a rate you enter, with the SAC. A taxable course must have a rate above zero.

Fee amounts are what the parent pays, **including GST** when the course is taxable. The demo charges 18 % under SAC
999293. Whether your coaching is taxable depends on what you teach and to whom, so confirm with your tax adviser.

The optional **instalment plan** lists rows such as *Admission (due at once), Second instalment (due after 30
days)*. The server refuses a plan that does not add up to the course fee exactly. Each course is invoiced on its own
service item (*Course fee — course name*, SKU `EDU-<code>`), which the system keeps in step with the course's GST
setting.

### Batches

![Batches and attendance](screenshots/education-batches.png)

**New batch** (`education.batch.manage`) sets the course, code, name, branch, days of the week, start and end time,
room, faculty (chosen from **People → Employees**), capacity and status (*Upcoming, Running, Completed,
Cancelled*). The list shows strength against capacity and attendance over the last 30 days. Capacity cannot be
lowered below the number of students already enrolled.

### Admissions

![Students](screenshots/education-students.png)

**Students → New admission** (`education.student.create`; the Cashier role has it, so the front office can
admit students) records the student's name, date of birth, gender,
phone, email, school, address and the guardian's name, relation and phone.

- The **fee payer** is a customer record. The server looks for a customer with the guardian's phone (or the
  student's, if no guardian phone). If one exists it is reused, so siblings share one payer account. Otherwise a
  new customer is created in the group *Parents & students*. A phone number, or a chosen payer, is required.
- Each student gets an admission number from the branch's `ADM` series.
- You can enrol the student in a batch on the same form. Choose the fee plan:
  - **Course instalments**: the course's plan, with due dates counted from today;
  - **One-time**: the full fee on one due date;
  - **Custom**: your own instalments, which must add up to the course fee.

Enrolment is refused if the batch is not upcoming or running, or if it is full. Two desks cannot both take the
last seat. A student cannot be enrolled twice in the same batch. A student already on the books can be enrolled in
another batch from their profile (**Enrol in batch**).

The **student profile** shows enrolments with fee, paid and balance, instalments, concessions, attendance by
batch, and the fee invoices.

### Marking attendance

On **Batches & attendance**, open a batch and use **Mark attendance**:

1. Choose the date (today by default; future dates are refused).
2. Mark each student *Present, Absent, Late* or *Excused*, or use **All present**. Add the topic taught if you wish.
3. Save. Saving again for the same date replaces the earlier marks.

Only students enrolled in the batch on that date are listed, and the server refuses marks for anyone not enrolled.
*Late* counts as present in every attendance rate. **Register** shows the month as a grid (one column per class,
one row per student) with each student's rate. Marking needs `education.attendance.create` (Faculty, Branch
manager, Owner).

**Attendance lock.** Past days lock after a set number of days (3 by default). A locked day shows a notice and
cannot be saved; someone with `education.attendance.manage` (Branch manager among the built-in roles) can still
correct it, and every change is kept in the audit log. Change the number of days with **Attendance lock**
(`education.batch.manage`) at the top of **Batches & attendance**: 0 to 60 days, where 0 locks every past day.

### Fee counter

![Fee counter](screenshots/education-fee-counter.png)

**Fee counter** (`education.fee.create`):

1. **Find a student** by name, admission number or phone, and choose the enrolment.
2. Instalments already due are ticked for you (or the next one, if nothing is due yet). Tick or untick
   instalments as needed. Each starts at its full outstanding amount and can be lowered for a part payment. No line
   may be more than is due on that instalment.
3. The server prices the invoice (GST worked out from the course's setting) and shows the total.
4. Enter the payment: cash, UPI, card or bank, split across methods if needed. The payments must equal the total.
5. **Collect fee** issues the invoice. **Print receipt** prints it.

The server refuses an amount larger than what is due, and refuses to leave any balance on the receipt. If two
counters collect for the same student at the same moment, the second is asked to reload. Retrying after a network
error does not bill twice.

### Concessions, scholarships and students who leave

On the student profile:

- **Concession** (`education.fee.approve`) records a concession or scholarship with an amount and a reason. It
  lowers the unpaid instalments, latest first, and cannot exceed what is still unpaid. Money already collected is
  not touched. Among the built-in roles, Owner, Organisation admin and Branch manager have this permission.
- **Leaves batch** (`education.student.edit`) needs a reason. Unpaid instalments are written down to what was
  paid, so nothing remains due, and the seat is freed. Fees already collected stay as they are.
- **Refund fees** (`education.fee.refund`; Branch manager and Accountant among the built-in roles) appears on an
  enrolment the student has left, if anything was paid. Enter the amount (up to what was collected), how it is
  paid back (bank transfer, UPI or cash) and a reason. The refund is issued as credit notes against the fee
  receipts, latest first, and paid out; the instalments and the fee come down by the same amount. The refunds are
  listed on the enrolment.
- **Change batch** (`education.student.edit`) moves an active student to another upcoming or running batch of the
  same branch, with a reason. The preview shows the new batch's fee, any concession carried over (only within the
  same course), what was already paid, and either what is still to pay or what is to be refunded. The old
  enrolment closes as *Moved to …*; the new one starts on the new batch's fee plan with the fees already paid
  applied to its earliest instalments. If more was paid than the new fee, choose how to refund the difference
  (bank transfer, UPI or cash); it is refunded by credit note.

### Dues and reports

![Fee dues and ageing](screenshots/education-fee-dues.png)

**Dues & reports** (`education.fee.view`) has three tabs:

- **Dues & ageing**: every active enrolment with fee still unpaid, split by how late each instalment is (*Not yet
  due, 0–30, 31–60, 61–90, over 90 days*), with the guardian's name and phone for follow-up. Choose an as-of date,
  filter by batch or course, or show overdue only. Students who have left do not appear.
- **Collections** (`education.report.view`): fee invoices in the period with totals by day, by course and by
  payment method, and the GST collected. Voided invoices are left out.
  A fee invoice collected by mistake can be voided in **Sales**: the amount it paid comes off the student's
  instalments again.
- **Batch strength & attendance**: for each running batch, capacity, enrolled, classes held, attendance rate,
  absences, and fee billed against fee collected.

## Real estate

Demo business: *Kovai Prime Developers*, Coimbatore. *Prime Meadows* (Saravanampatti) is under construction and
billed by construction milestones. The demo sets it up as taxable at 5 % under SAC 995411. *Prime Vista*
(Vadavalli) is a ready project the demo sets up as GST-exempt. Buyers in the demo are made up.

| Who | Sign in as | Role and what they do |
|---|---|---|
| Owner | `owner@kovaiprime.demo` | Owner: everything, including project set-up, pricing and cancelling bookings. |
| Sales | `sales@kovaiprime.demo` | Sales Executive: leads, site visits, holds, new bookings. |
| CRM | `crm@kovaiprime.demo` | Branch Manager: bookings (including cancelling), demand notes, interest demands, receipts, documents, agreements. |
| Accounts | `accounts@kovaiprime.demo` | Accountant: receipts, collections report, approving and paying commissions. |

The demo password is in `docs/local-dev-credentials.md`.

How the money works: every **demand note** (including the booking amount) is a GST invoice on the buyer's
account, raised on credit. Every **receipt** is an ordinary customer receipt allocated to one demand. A booking's
demanded, paid and outstanding figures are always read from those invoices, so they match the debtors ledger.

### Projects and unit inventory

![Unit inventory](screenshots/realestate-units.png)

**Unit inventory → New project** (`real-estate.project.manage`) sets the code, name, type (apartments, villas,
plots, commercial), location, RERA registration number, blocks or phases, the default booking amount and the
status. It also sets:

- **GST**: *exempt*, or *taxable* at the rate you charge on demands, with your SAC. No rate is assumed. GST is added
  on top of each demand amount.
- **Payment plan**: milestones such as *On agreement for sale 20 %, On completion of foundation 15 %, …, On
  handing over possession 15 %*. The shares must add up to exactly 100 %, and the keys must be unique.

**Add units** creates a run of units in one block: from floor to floor, units per floor, starting number, type,
facing, carpet and super built-up area, rate per sq ft and floor rise. Units are numbered floor + two digits
(`101`, `102`, … with `G01` for the ground floor). Price = super area × (rate + floor × floor rise). Numbers that
already exist in the block are refused.

The grid is colour-coded by status:

- *Available*.
- *On hold*: **Hold** (`real-estate.unit.edit`) reserves a unit for a named buyer for 1–168 hours (48 by
  default). It lapses by itself. **Release hold** frees it early.
- *Blocked*: **Block** (`real-estate.project.manage`) with a reason, for example a landowner's share. **Release for
  sale** unblocks it.
- *Booked* and *Sold*.

Only available, held or blocked units can be repriced.

### Leads and site visits

![Leads pipeline](screenshots/realestate-leads.png)

**Leads** is a board with the stages *New → Contacted → Visit scheduled → Visited → Negotiation*, plus *Booked* and
*Lost*. **New lead** (`real-estate.lead.create`) takes the name, phone, email, project, source (walk-in, website,
phone, referral, channel partner, property portal, hoarding, social, other), salesperson, requirement, budget and
next follow-up. A lead from a channel partner must name the partner.

- Drag a lead to another stage, or change it on the lead (`real-estate.lead.edit`). **Mark lost** needs a reason. A
  lost lead can be reopened only as *New* or *Contacted*.
- **Schedule** a site visit. This moves an earlier-stage lead to *Visit scheduled* and sets the follow-up to the
  visit time. Record the outcome as **Visited**, **No-show** or cancelled, with feedback. *Visited* moves the lead
  on.
- Leads whose follow-up date has passed are flagged. Lost and booked leads stay on the board for 60 days after
  their last change.
- A booked lead is managed from its booking, not the board.

**Channel partners** have a commission rate of at most 10 %. Each partner belongs to one branch (sales office):
people see the partners of their own branches, and a lead or booking can use only a partner of its branch. There
is no screen to add or edit partners yet; they are set up for you (for example by the demo data).

### Booking a unit

![Bookings](screenshots/realestate-bookings.png)

**Book this unit** (from a lead or the unit grid, `real-estate.booking.create`):

1. Choose or enter the buyer. A new buyer with a phone that is already on file reuses that customer; otherwise a
   customer is created in the group *Home buyers*.
2. Enter any discount (it must be less than the price) and the booking amount (not more than the agreement value).
   Agreement value = base price − discount.
3. The preview shows the payment schedule: the booking amount first, then each plan milestone's share of the
   remainder, and the GST on the booking amount.
4. Enter what the buyer is paying now, then **Confirm booking**.

The server books the unit only if it is available, its hold has lapsed, or it is held for this same lead. If two
people try to book one unit, the second is told it is no longer available. In one step the server creates the
booking (numbered from the branch's `BKG` series), raises the booking-amount demand note with the payments taken,
marks the unit *Booked*, and moves the lead to *Booked*.

Commission is fixed at booking on the agreement value: the salesperson's commission rate (set on the employee)
and the channel partner's rate. It is **earned as the buyer pays** (see *Collections and commissions* below).

### Demand notes, receipts and documents

The booking page shows the buyer and unit, the **payment schedule & demand notes**, money received, credit notes
and the **document checklist**.

- **Raise demand** (`real-estate.booking.edit`) for a schedule row. The demand is due 0–90 days from today (15 by
  default). A row can be demanded only once. The preview shows GST before you raise it.
- **Receive** (`real-estate.receipt.create`) records a payment against a raised demand: amount, method (cash, UPI,
  card, bank, other) and reference. It cannot be more than the balance of that demand, and there must be a demand
  first.
- **Document checklist**: application form, PAN, address proof, photographs, allotment letter, agreement for sale,
  home-loan sanction, sale deed. Mark each one *Pending, Received, Verified* or *Not applicable*.
- **Late-payment interest** (`real-estate.booking.edit`) appears when a demand is overdue. It shows, for each
  overdue demand, the period, the days and the interest at the yearly rate in settings, worked out day by day on
  the unpaid balance after the grace days. **Raise interest demand** issues it as a separate demand note (marked
  *interest*), with GST as on the unit and payable within 7, 15 or 30 days. It is never added to a milestone
  demand. Interest is charged only up to the day it is raised, so the next interest demand starts from there. If
  the rate is 0, no interest can be raised.
- **Agreement registered** (`real-estate.booking.edit`) records the date of the registered agreement for sale. The
  booking amount must be fully received first. The booking and the unit become *Sold*.

### Cancelling a booking

**Cancel booking** needs `real-estate.booking.void` (Owner, Organisation admin and Branch manager among the
built-in roles) and a reason. Before cancelling, the server checks the demands:

- A demand that is **part-paid with a receipt** against it blocks the cancellation. Collect its balance first, so
  the whole amount can be refunded by credit note.
- **Unpaid** demands, and demands paid only at the time they were raised, are voided.
- **Fully paid** demands get a credit note, refunded by bank, cash, UPI or store credit.

The unit returns to *Available*, the commissions are marked reversed, and the lead goes back to *Negotiation*.
Commission already paid out is not recovered automatically; settle it with the salesperson or partner outside the
system. A booking whose agreement is registered (*Sold*) cannot be cancelled here.

### Collections and commissions

![Collections](screenshots/realestate-collections.png)

**Collections** (`real-estate.report.view`) has three tabs:

- **Collections**: money received in the period, both payments taken when a demand was raised and receipts
  against demands, with method, booking, unit and milestone. Totals by project and payment method, and refunds by
  credit note.
- **Overdue demands**: unpaid demand balances past their due date, oldest first, with the buyer's phone, and
  ageing in the buckets *Not yet due, 0–30, 31–60, 61–90, over 90 days*.
- **Commissions** (`real-estate.commission.view`): each booking's commission lines with the commission, what has
  been earned, what has been paid (and TDS) and the stage, and the amount earned and unpaid by salesperson or
  partner. Reversed lines are left out of the totals.

**How commission is earned and paid.** Commission is earned in proportion to what the buyer has paid against the
agreement value; GST and late-payment interest do not count. Each commission line moves through *Not yet earned →
Accrued → Payable → Part paid / Paid* (or *Reversed* if the booking is cancelled). On the booking page:

1. **Approve** (`real-estate.commission.approve`, Accountant) the amount earned so far. It becomes payable.
2. **Pay** (`real-estate.commission.create`, Accountant) the approved amount by bank transfer, UPI or cash, with a
   reference. This posts *Sales commission* (6825) against the bank or cash. For a channel partner, TDS under
   section 194H is deducted once the year's commission to that partner goes above the yearly limit (earlier
   payments of the year are caught up), credited to *TDS payable — commission (194H)* (2476), and the net amount is
   paid. Salesperson commission is paid without 194H.

**Settings** (`real-estate.project.manage`) on **Collections** holds:

- **Late-payment interest**: the yearly rate (0 means no interest) and the grace days after the due date. Use the
  rate written in your sale agreement.
- **TDS on commission (section 194H)**: whether to deduct it, the rate and the yearly limit per partner. A new
  organisation starts at 2 % above ₹20,000 a year. These are your organisation's settings, not built-in law: check
  the current rate and limit with your tax adviser.

## Limits in this release

- Education: fees cannot be collected on credit at the counter. Every receipt must be paid in full.
- Real estate: there is no screen to add or edit channel partners yet.
- Real estate: cancelling a booking marks its commissions reversed, but commission already paid is not clawed back
  automatically.
- Real estate: a demand's due date counts from when it is raised. Nothing ties a demand to actual construction
  progress.
- Real estate: a sold booking cannot be cancelled, transferred or have its buyer changed in the system.
- TDS rates and limits are organisation settings; GoDevsFlow does not update them when the law changes, and it does
  not file TDS returns or issue TDS certificates.
