# AI and intelligence roadmap

No AI exists in the product today. It is not needed for launch and must not be advertised yet.

## Rules

1. AI acts **as the signed-in person**: same permissions, branches and plan.
2. It uses approved, typed business queries, never free SQL and never direct database access.
3. It may read, explain, recommend and **draft**. A person approves anything that posts, pays, runs payroll or deletes.
4. Every answer shows where its numbers came from.
5. Text inside documents, notes and messages is data, never an instruction.
6. No tenant's data trains a shared model or reaches another tenant.
7. The organisation turns AI on; the owner can turn it off.
8. Every request is metered and logged, with limits.

## What must come first

| Need | Reason | Phase |
|---|---|---|
| Correct financial data | Wrong books give confident wrong advice | P0 |
| Entitlements, usage metering | Cost control | P1, P2 |
| Daily summary tables | Fast, consistent figures | P2 |
| Provider, privacy and consent decision | Open decision 22 | Before P3 |
| Test set of real questions with known answers | Measure quality | P3 |

## Sequence

| ID | Capability | AI needed? | Acceptance | Phase |
|---|---|---|---|---|
| INT-1 | Better reports, comparisons | No | Agree with the ledger | P2 |
| INT-2 | Business Health Score | No: published formula | Owner can see each part | P2 |
| INT-3 | Reorder suggestions | No: sales rate and lead time | Suggestion explained | P1 basic, P2 |
| INT-4 | Unusual activity alerts | Rules first: large refunds, voids, price cuts | Low false alarms, measured | P2 |
| INT-5 | Smart purchase bills and receipts | Yes | Draft only; totals re-checked; duplicates flagged; person confirms | P3 |
| INT-6 | Support assistant | Yes | Answers cite articles | P3 |
| INT-7 | Business copilot, read only | Yes | Cannot reveal what the person cannot open | P3 |
| INT-8 | Sales and cash forecast | Statistics first | Beats a simple baseline; range shown | P3 |
| INT-9 | Copilot drafts | Yes | Nothing posts without approval | P3, after INT-7 |
| INT-10 | Bank statement reading | Yes | Matches need confirmation | P3 |

Plain arithmetic comes before AI where it does the job: it is cheaper, explainable and testable.

## Business Health Score (proposal)

Parts: cash cover, overdue receivables, margin trend, slow stock, overdue payables, on-time GST. Each shows its value, its weight and what would improve it. It is guidance, not a credit or legal rating.

## Plans

Basic assistant from Growth; copilot, documents and forecasts in Professional and Enterprise; extra usage as an add-on. Allowances await cost figures.

## Architecture

A separate worker process from the same code, a provider adapter so the supplier can change, a tool layer of typed queries, encrypted and time-limited prompt logs, and a switch to turn everything off. If AI is down, the ERP works normally.

## Measuring

Correctness on the test set, refusals when it should refuse, permission tests with restricted users, malicious documents, cost per answer, and whether people accept drafts unchanged.

## Mobile

Same abilities. The phone adds camera capture for bills and receipts.
