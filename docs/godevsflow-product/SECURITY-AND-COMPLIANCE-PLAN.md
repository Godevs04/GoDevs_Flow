# Security, financial integrity and compliance plan

The audit's findings came from reading code. On 23 December 2026 the most serious were **run** against the real API on throwaway databases, from a copy outside the repository. No application code or business data was touched.

## Verification results

"Confirmed" means the faulty behaviour was observed. Amounts are in rupees. Audit IDs refer to `docs/godevsflow-audit/07-SECURITY-AND-PERFORMANCE-AUDIT.md`.

### Launch blockers

| ID | Result | Observed |
|---|---|---|
| B1 No password change or reset | **Confirmed** | No such route answered. Sending a new password through "edit user" replied success but changed nothing |
| B2 Production cannot start itself | **Confirmed, and wider than reported** | With no active plan, registration is refused. On a fresh database, 28 of 29 modules are also in draft, so they too must be published before anyone can use them |
| B3 Starter cannot bill | **Confirmed** | Activating POS was refused: "Activate accounting first". Accounting was refused: not in the plan |
| B4 No online payment | Confirmed by code | The gateway adapter always refuses |
| B5 No monitoring or scheduled backup | Confirmed by code | None configured |

### Money

| ID | Result | Observed |
|---|---|---|
| F1 Ledger cut off | **Confirmed** | 2,079 lines totalling ₹2,079 showed 2,000 lines and a closing balance of ₹2,000 |
| F2 Cash refunds missing from drawer | **Confirmed** | After a ₹1,000 cash refund, expected cash stayed ₹2,000 instead of ₹1,000 |
| F3 Refund on an unpaid bill | **Confirmed** | ₹1,000 cash was refunded on a bill nobody had paid, and the customer still owed ₹1,000 |
| F4 Another customer's credit note | **Confirmed** | Customer B paid a bill with customer A's credit note |
| F5 Repeat supplier payment | **Confirmed** | The same request with the same key created two payments |
| F6 No correction for receipts and supplier payments | Confirmed by code | No route exists |
| F7 Late void changes a past GST month | **Confirmed** | Voiding a two-month-old bill took that month's output tax from ₹180 to zero |
| F8 Over-receipt | **Confirmed** | 500 units accepted against an order for 10 |
| F9 Price change without permission | **Confirmed** | A role without price-edit rights changed a sale price while receiving goods |
| F10 Expense GST not in input credit | **Confirmed** | ₹180 GST on an expense, input credit shown as zero |
| F11 Quotation discount twice | **Confirmed** | Quoted ₹900, invoiced ₹800. API only; the web form has no such field |
| F12 Advances not applied | **Confirmed** | ₹1,000 advance held; the next ₹1,000 bill still showed ₹1,000 due |
| F13 Wrong batch on second return | **Confirmed** | Batch A ended with 2 units and batch B with none; each should have 1 |
| F14 Loyalty points kept after return | **Confirmed** | 10 points before and after a full return |
| F15 Lost account credit | **Confirmed** | ₹200 credit used on a module order was gone after cancelling |
| F16 Bank line cannot be booked again | **Confirmed** | Server error on the second attempt |
| F17 Margin ignores returns | **Confirmed** | Sales fell to zero; margin stayed ₹500 |
| F18 Payroll month | **Confirmed** | November payroll posted to the books in December |
| F19 Negative net pay | **Confirmed** | Net pay of minus ₹2,778 was approved |
| F20 Rounding on part returns | Not tested | |

### Access

| ID | Result | Observed |
|---|---|---|
| S1 No MFA | Confirmed by code | |
| S2 Live connection survives disabling a user | **Confirmed** | Normal requests were refused at once, but the live connection stayed open and still received an event |
| S3 Unverified email | **Confirmed** | Registration works at once with any address |
| S4 Held bills shared in one browser | Confirmed by code | Browser test to be written with the fix |
| S5 Acting on other branches | **Confirmed** | A user limited to branch 2 returned branch 1's purchase, received its transfer, edited and posted its stock count and took cash out of its shift |
| S8 Plan limit bypass | **Confirmed** | Re-enabling a user gave 6 active users on a limit of 5; ten simultaneous requests gave 11 |

**Not tested:** S6, S7, S9, S10, performance findings and the web interface findings (U1 to U8). Treat these as code-review findings.

## Fix rules

- Write the failing test first, in the repository's own suite, then fix.
- Corrections are new entries. Posted records are never edited.
- Existing data: before release, check for records already affected (section "Data repair") and report. Never correct silently.
- Every fix covers the API, web and mobile together.

## P0 financial fixes

| ID | Fix | Notes |
|---|---|---|
| SEC-F1 | Page the ledger; compute closing balance in the database | |
| SEC-F2 | A refund records the shift that paid it | Built: a cash refund is refused without an open shift (decision 9) |
| SEC-F3 | Refund in money only up to what was paid; the rest reduces the balance | |
| SEC-F4 | A credit note is usable only by its customer | |
| SEC-F5 | One key per attempt, kept on retry, for every money and stock entry | Mobile already sends keys; web must match |
| SEC-F6 | Cancel a receipt, supplier payment or goods receipt by reversal, with a reason and permission | |
| SEC-F7 | Void only inside the open GST period; afterwards require a credit note | Confirm the rule with an accountant |
| SEC-F10 | Expense GST joins input credit when it is marked eligible, with supplier GSTIN and bill number | Eligibility rules need an accountant |

F8, F9, F11 to F19 follow in P1, except that F9 and F13 should be taken with P0 work in the same files.

## P0 and P1 security

| ID | Phase | Requirement |
|---|---|---|
| SEC-1 Password change, reset, recovery | P0 | Single-use, short-lived link stored as a hash; same answer for unknown emails; all other sessions end; audited. Admins can trigger a reset but never see a password |
| SEC-2 Production setup | P0 | Command creates the first platform admin through a one-time link, plus plans and published modules; safe to run twice |
| SEC-3 Branch checks | P0 | Applied where the record is loaded, so a new route cannot forget. A test walks every write route |
| SEC-4 Immediate revocation | P0 | Disabling a user, ending a session or suspending a tenant closes live connections |
| SEC-5 MFA for TeamGoDevs staff | P0 | Authenticator app, recovery codes, account lockout. Required, not optional |
| SEC-6 MFA for customers | P1 | Optional for all; an organisation may require it by role |
| SEC-7 Devices and login history | P1 | List, sign out one or all |
| SEC-8 Email verification, trial abuse limits | P1 | |
| SEC-9 Limits checked under a lock | P1 | See the entitlement service |
| SEC-10 Field encryption | P1 | Bank, PAN, UAN and integration secrets |
| SEC-11 Website security policy, private source maps | P1 | |
| SEC-12 Independent security test | P1 | Before public launch |

## Payments

- Access starts only after a verified webhook or a server-side check with the gateway. The browser's word is never enough.
- Each webhook: verify the signature on the raw body, store the event id once, process in a job, retry safely.
- Reconcile gateway settlements with invoices every day; unmatched items go to a review list.
- GoDevsFlow never stores card data.

## Backup and recovery

| Item | Requirement |
|---|---|
| Backups | Automatic, encrypted, stored off-site, with alerts when one fails |
| Restore drill | Monthly, into an isolated database, with ledger and stock checks |
| Targets | Lose at most 15 minutes; restore within 4 hours. Owner to agree |
| Customers | May export their data. Customers never get database access or whole-database restore |

## Privacy and compliance

| Topic | Position |
|---|---|
| Indian data protection law (DPDP Act) | Plan for notice, consent, correction, erasure and breach handling. **Lawyer must confirm** |
| GST | Calculations exist. Returns, e-invoice and e-way bill need testing with official tools and an accountant |
| Record keeping | Closure erases data after 30 days today. Tax rules may require longer retention: open decision 12 |
| Health data | Clinics and pharmacies need specialist review before marketing |
| Certifications | None held. None may be claimed |

## Monitoring

Errors from API, web and mobile, with personal data removed; alerts for downtime, error rate, failed jobs, failed backups, webhook failures and ledger imbalance; a named person who receives them.

## Data repair

No live customers exist, so repair matters only for pilot or demo data. The release that fixes P0 includes a read-only report listing: credit notes used by another customer, refunds above the amount paid, repeated supplier payments, and voids that cross a GST month.
