# Stage 1: tests for the GST rules

This is a test plan. **No new test was written or run for it.** "Exists" means a test in the code covers the case today. Those tests passed on 31 December 2026 for commit `017b4e6`, on this computer and in GitHub's checks.

Files: S = `packages/shared/test/gst.test.ts`, G = `apps/api/test/stock-and-gst.test.ts`, R = `apps/api/test/gst-registration.test.ts`, Q = `apps/api/test/quotations.test.ts`. "Step" is the step in [the plan](STAGE_1_GST_IMPLEMENTATION_PLAN.md).

## Every booking test checks four things
1. The document: value, rate, CGST, SGST, IGST, total.
2. The journal: every account and amount, debit equal to credit.
3. The GST report of the period, and the balance of the supplier or customer.
4. Stock value in the report equal to account 1200.

## Footwear

| No. | Case | Expected | Today | Step |
|---|---|---|---|---|
| F1 | Pair at 2,499.99 before GST | 5% | Missing as a test; calculated once with the real code, right | 0 |
| F2 | 2,500.00 | 5%, total 2,625.00 | Exists (S) | – |
| F3 | 2,500.01 | 18% | Exists (S) | – |
| F4 | One bill with pairs at 2,000 and 3,000 | 5% and 18%, two rows in the tax summary | Partly (S: two rates on one bill, only one item by price) | 0 |
| F5 | Three pairs at 2,000 on one line | 5% on 6,000 | Exists (S) | – |
| F6 | Line discount: 3,000 less 20% | 5% on 2,400 | Exists (S, G) | – |
| F7 | Discount on the whole bill brings a pair below the limit | 5%, share by value | Exists (S) | – |
| F8 | Price with GST: 2,625.00 | 5%, value 2,500.00 | Exists (S) | – |
| F9 | Price with GST: 2,625.01, 2,700, 2,950.00, 2,950.01 | By decision 1 | Partly (S: 2,626 gives 18%) | 0 |
| F10 | Sale to another state, 5% and 18% | IGST only, same total | Missing for price-dependent items (Q covers IGST in general) | 0 |
| F11 | Return of a pair sold at 5%, after its price went up | 5%, exact amount | Exists (G) | – |
| F12 | Return of a pair sold at 18%, after its price went down | 18%, exact amount | Missing | 0 |
| F13 | Return of one of three pairs with a bill discount | Its share, original rate; all three returns add up to the bill | Missing for these items | 0 |
| F14 | Discount after the sale, conditions met | Credit note at the original rate; bill unchanged | Function does not exist | Decision 6 |
| F15 | Discount after the sale, conditions not met | Credit note without GST; output tax unchanged | Function does not exist | Decision 6 |
| F16 | Rule changes after the bill | Bill, reprint and return unchanged | Partly (G: the price changes) | 5 |
| F17 | New rule from tomorrow: sale today, sale tomorrow | Old rate, new rate | Not possible yet | 5 |
| F18 | Insole (6406), polish, socks with the price rule chosen | Notice; own rate stays | Missing | 0 |
| F19 | Box of six pairs as the unit of sale | Value of one pair decides | Exists for packs (S). Missing for an item whose own unit is a box | 0 |
| F20 | Shoe quotation at 18%, accepted, billed | No question about a changed rate; 18% | **Fails today by reading the code** | 0 |
| F21 | Bill made without connection on the phone, sent later | Server's result counts; user sees a difference | Missing for these items | 5 |

## Input GST

| No. | Case | Expected | Today | Step |
|---|---|---|---|---|
| I1 | Registered supplier, valid bill, 5% and 18% | Tax at the bill's rate | Exists (G) | – |
| I2 | GSTIN of the wrong form or with a wrong check digit | Refused with a clear message | Form only; check digit missing | 2 |
| I3 | Supplier said to be registered, GSTIN missing | No credit; notice | Partly: no GSTIN means no GST (G) | 2 |
| I4 | Unregistered supplier, ordinary purchase | No GST, full price as cost, typed rate refused | Exists (G) | – |
| I5 | Unregistered supplier, item has 18% | Still no GST | Exists (G) | – |
| I6 | Unregistered supplier, **not** marked as reverse charge | No reverse charge booked | Missing | 4 |
| I7 | Scrap or shop rent, marked as reverse charge, not paid | Liability booked, supplier owed the price only, **no credit** | Function does not exist | 4 |
| I8 | Same, tax paid in cash | Liability cleared, credit booked in the month of payment | Function does not exist | 4 |
| I9 | Same, bank balance used versus credit used | Payment from credit refused | Function does not exist | 4 |
| I10 | Own invoice and payment voucher | Own numbers, at most 16 characters, none twice | Function does not exist | 4 |
| I11 | Our shop has a GSTIN | Credit accounts used | Exists (G) | – |
| I12 | Our shop has **no** GSTIN, supplier charges GST | Tax is part of the cost; no credit in books or report | **Fails today by reading the code** | 1 |
| I13 | Return and cancellation of I12, also after the shop registered | Cost taken back, credit accounts untouched | Missing | 1 |
| I14 | One branch registered, another not | Each by its own GSTIN | Sales exist (R); purchases missing | 1 |
| I15 | Supplier becomes registered on 1 June; bills of 31 May and 1 June | No GST, GST | Function does not exist | 2 |
| I16 | Supplier under composition | No GST, no credit | **Fails today by reading the code** | 2 |
| I17 | Paper bill's GST differs from the calculated GST | Difference shown before saving; bill's amount booked | Missing | 2 |
| I18 | Bill not in GSTR-2B | Waiting, not in the net amount | Function does not exist | 3 |
| I19 | Bill appears later | Moves to credit in that month, once only | Function does not exist | 3 |
| I20 | Credit restricted, or goods for own use | Never credit; into cost | Function does not exist | 3 |
| I21 | Not paid within 180 days, then paid | Taken back, then allowed again | Function does not exist | 3 |
| I22 | Goods returned to a registered supplier | Credit reduced at the original rate | Partly (G checks stock value) | 3 |
| I23 | Supplier's credit note without goods | Credit and debt reduced, stock count unchanged | Function does not exist | 3 |
| I24 | Expense claim and contractor's bill of a shop without GSTIN | No credit | Missing | 1 |

## Safety
| No. | Case | Expected |
|---|---|---|
| X1 | Database change on a copy | Row counts, sums of tax columns and journals per business the same before and after |
| X2 | Old bills, receipts and reports of the last two months | The same before and after each step |
| X3 | Another business reads or changes supplier registrations, credit states or reverse charge | Refused by the server **and** by the database rules |
| X4 | A user without the right to change GST settings | Refused |
| X5 | Saving twice, or two users at once | One booking |
| X6 | Phone app 1.1.0 with the new server | Works; missing fields get a safe value |
| X7 | The report for old records | Changes nothing |

## Where they belong
Calculation in S. Booking, reports and rights on a real PostgreSQL in `apps/api/test`, one new file per step. Two walks in the browser and the matching phone tests: a shoe sale around ₹2,500, and a purchase with each kind of supplier. A real phone and a real shop's papers before a step is called ready.
