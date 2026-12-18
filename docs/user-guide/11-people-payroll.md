# People and payroll

Demo business: *Kongu Precision Components* (12 employees).

## Employees

**People → Employees** lists staff with department, designation, branch and status.

![Employees](screenshots/manufacturing-employees.png)

Each employee's page holds personal and bank details, salary structure (CTC split into basic, HRA and
allowances), statutory numbers (UAN, ESI, PAN), leave balances, notes and exit details. Bank and identity fields
are visible only to roles with access to sensitive employee data.

![Employee detail](screenshots/manufacturing-employee-detail.png)

## Attendance

**People → Attendance** marks the day in one pass: Present, Absent, Half day, Leave, Holiday or Week off, with in
and out times. **Fill unmarked** marks everyone not yet marked as present. The **Month grid** shows the whole
month at a glance.

![Attendance](screenshots/manufacturing-attendance.png)

## Leave

**People → Leave** — staff (or HR on their behalf) apply; an approver approves or rejects with a note. Approved
leave appears in attendance and reduces the balance; unpaid leave reduces pay.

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

Each employee's **payslip** can be opened and printed from the run.
