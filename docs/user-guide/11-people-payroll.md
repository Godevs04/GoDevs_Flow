# People and payroll

Demo business: *Kongu Precision Components* (12 employees).

## Employees

**People → Employees** lists staff with department, designation, branch and status.

![Employees](screenshots/manufacturing-employees.png)

Each employee's page holds personal and bank details, salary structure (CTC split into basic, HRA and
allowances), statutory numbers (UAN, ESI, PAN), leave balances, notes and exit details. Bank and identity fields
are visible only to roles with access to sensitive employee data.

Two fields on the employee form matter for the screens below:

- **Login** links the employee to a user account. A linked person can submit their own expense claims and fill in
  their own performance review.
- **Notice period (days)** is used when the person leaves. Leave it blank to use the default from the settlement
  rules.

For staff who only need these self-service screens, give their user the **Employee self-service** role. It lets
them submit claims with the bill and fill in their own reviews. Note that it can also view the document library.

![Employee detail](screenshots/manufacturing-employee-detail.png)

## Attendance

**People → Attendance** marks the day in one pass: Present, Absent, Half day, Leave, Holiday or Week off, with in
and out times. **Fill unmarked** marks everyone not yet marked as present. The **Month grid** shows the whole
month at a glance.

![Attendance](screenshots/manufacturing-attendance.png)

## Leave

**People → Leave** — staff (or HR on their behalf) apply; an approver approves or rejects with a note. Approved
leave appears in attendance and reduces the balance; unpaid leave reduces pay.

If your organisation sends leave requests through a workflow approval (see [Customisation](22-customisation.md)),
the leave is approved automatically once the last workflow step clears, provided that approver can also approve
leave. Otherwise HR gets a notification and approves it under **Leave**.

![Leave](screenshots/manufacturing-leave.png)

## Payroll

**People → Payroll** runs a month at a time.

![Payroll](screenshots/manufacturing-payroll.png)

1. **New run** for the month. GoDevsFlow works out each employee's paid days from attendance and leave, prorates
   the salary, and applies PF, ESI, professional tax and TDS using the statutory rules configured for your
   organisation (rates and ceilings are settings, not hard-coded), plus any advance recovery.
2. **Review** the run: every figure per employee, totals, and employer PF + ESI.
3. **Approve** — the run is locked and posted to the ledger (salary expense, statutory payables, net pay
   payable).
4. **Mark paid** when the transfer is done.

![Payroll run](screenshots/manufacturing-payroll-run.png)

A payroll run covers every branch, so preparing, approving and paying it needs access to all branches. Someone limited to some
branches sees only the payslips and advances of the people there.

Each employee's **payslip** can be opened and printed from the run.

## Expense claims

**People → Reimbursements** (the screen is titled **Expense claims**) is where staff claim money they spent for
the business.

![Expense claims](screenshots/hr-reimbursements.png)

1. Press **New claim**. Choose the **Category**, **Bill date**, what it was for, the **Bill amount (incl. GST)**
   and, if any, the **GST on the bill**, **Shop / vendor** and **Vendor GSTIN**. Tick the GST box
   only when the bill is a GST invoice in the business's name; its GST is then kept separately, and not claimed as credit. Press **Submit claim**. HR can also claim on
   behalf of a colleague.
2. Attach a photo or scan of the bill on the next screen. If the Documents module is off, hand the paper bill to
   your approver instead.
3. The approver opens the claim and presses **Approve** or **Reject** (a reason is needed to reject). Nobody can
   approve their own claim. When approving:
   - the **Approved amount** can be less than the bill, but then a note is needed saying why;
   - with Documents on, the bill must be attached first; with Documents off, the approver notes that the paper
     bill was checked;
   - **Pay it** either **With the next salary** or **Directly from cash, bank or UPI**.
4. Claims paid with salary appear on the payslip as a separate, non-taxable line. They are booked when the
   payroll run is approved and paid with the run. In the payroll run, a **Reimbursed** column then shows
   each person's amount, and the **Net pay** figure says how much of it is reimbursement (not taxed). Claims paid directly are settled with **Pay now** →
   **Record payment**, which books the expense (and its GST separately, if ticked).

A claim is *submitted*, *approved*, *rejected*, *paid* or *cancelled*. The claimant can cancel a submitted
claim; HR can also cancel an approved claim that is not yet in a payroll run or final settlement.

## Performance reviews

**People → Performance reviews** runs review cycles.

![Performance reviews](screenshots/hr-reviews.png)

1. HR presses **New cycle**, gives it a name, the period, due dates for the self review and the reviewer, and
   the goals and competencies to rate. Each item is rated 1 to 5.
2. **Assign reviewers** picks a reviewer for each employee and opens the reviews. Nobody can review themselves.
3. An employee with a linked login writes their **self review** first. Employees without a login go straight to
   the reviewer.
4. The reviewer adds ratings, a summary and a recommended overall rating, then presses **Submit**
   (**Save draft** keeps work in progress).
5. HR records the **Final rating**. Nobody can finalise their own review.

Only the employee, their reviewer and HR can see a review. The employee sees the reviewer's part only once the
review is complete. **Close cycle** stops any further editing.

## Exits and final settlement

**People → Exits & settlement** handles resignations, terminations and retirements from notice to final payment.

![Exits](screenshots/hr-exits.png)

![Full and final settlement statement](screenshots/hr-exit-detail.png)

1. **Record exit**: choose the employee, the type, the resignation (or notice) date, the **Last working day**,
   the notice period and a reason. The employee is marked *on notice*.
2. Open the exit and **Compute the settlement**. It adds up:
   - salary for the days worked in the final month (run payroll for the previous month first);
   - leave encashment;
   - notice: recovery of unserved notice on resignation, or notice pay in lieu on termination (either can be
     switched off for this exit);
   - gratuity;
   - minus any open salary advance;
   - plus approved expense claims not yet paid;
   - any other earnings or recoveries you add by hand.
3. **Approve** once the last working day has passed. This posts the settlement to the ledger as a payable.
4. **Pay settlement** when the money is transferred (cash, bank or UPI). The employee is marked *exited* and drops
   out of payroll and attendance.

**Print statement** prints the full-and-final statement for the employee to sign. **Withdraw exit** cancels an
exit before it is approved, and the employee goes back to active.

The **Settlement rules** tab sets how leave encashment, notice pay and gratuity are worked out. The starting
values follow common Indian practice (for example gratuity of 15 days' pay per year on a 26-day month after five
years, with a cap). They are settings, not legal advice: check them against your appointment letters, standing
orders and current law with your adviser before relying on them.
