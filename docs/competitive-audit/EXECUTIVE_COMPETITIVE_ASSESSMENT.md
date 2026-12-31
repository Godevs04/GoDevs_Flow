# GoDevsFlow against LOGIC ERP: the short version

31 December 2026, for the owner. Facts come from our code, tests on a test computer, our public price list and LOGIC's public pages. Nobody has used LOGIC's software for this.

## The answer

**We can compete for shops with one to five branches. We cannot yet compete for large distributors and chains, and we should not try now.** Before pushing sales, a handful of wrong figures must be corrected: they concern stock value, GST and invoice numbers, the things an owner's accountant checks first.

## Where we stand

281 functions were looked at: 103 complete, 108 partly done, 56 missing, 11 give a wrong result, 3 have no test. Nine of the eleven were shown by a test; two follow from the code.

| Strongest | Weakest |
|---|---|
| Billing, offers, returns, size exchange | GST files, e-invoice, e-way bill |
| Shoes and packaged dairy | Wholesale field work: visits, vans, schemes |
| Batches, expiry, serial numbers | Links to marketplaces, couriers, Tally |
| Double-entry books that always balance | Messages to customers |
| Separation of businesses, rights, plan limits | Proof in real shops and on real phones |

## Where LOGIC ERP is stronger

In business since 1993, by an independent listing. It advertises or shows: e-invoices and e-way bills, counting by scanner, an order app for dealers, van sales, salesman commission, gift vouchers, billing without internet, marketplace links, 400 reports. Its reviews complain about slow support and thin documentation; there are few reviews.

## Where we can win

1. **Several branches at a small shop's price:** five branches for 1,999 a month. LOGIC's published price for several branches starts at 10,162.
2. **Start today, alone:** sign up, answer up to four questions, bill in minutes.
3. **The phone is part of the plan**, not a surcharge.
4. **Plain words** instead of ERP language.
5. **Quick, personal help** in the owner's language: possible while we are small.

## The 15 most useful improvements

| # | Improvement | Prio | Effort |
|---|---|---|---|
| 1 | Correct stock count and stock value | P0 | M |
| 2 | Invoice numbers of 16 characters, input GST only with a supplier GSTIN | P0 | S |
| 3 | Today's GST rates, and shoes and clothes by price | P0 | M |
| 4 | Small defects: file dates, two tabs, long reports, delivery notes | P0 | S |
| 5 | Opening dues and import of customers and suppliers | P0 | M |
| 6 | Spend points and store credit at the till | P0 | S |
| 7 | Real shop, real phones, app in the stores | P0 | M |
| 8 | Nightly backup, alarm, first real payment, later a paid server | P0 | S |
| 9 | Dealer price lists and orders in live Growth | P1 | S |
| 10 | GSTR-1, e-way and Tally files, then e-invoice | P1 | L |
| 11 | Bills and reminders by WhatsApp | P1 | M |
| 12 | Due dates, overdue list, ageing | P1 | M |
| 13 | Salesperson and commission | P1 | M |
| 14 | Counting with the phone camera | P1 | M |
| 15 | Changing many prices at once | P1 | M |

## What to avoid

- More trades before two real shops have proved the present ones.
- Copying the length of LOGIC's list. Most small shops never use it.
- AI, RFID, self-checkout, factory planning, franchise royalties.
- Advertising anything unfinished.
- A price cut. Our prices are already low where it matters.

## Next release

Points 1 to 4, and 6 because it is small. **It adds little to show and makes everything else safe to sell.** Then 5, 7 and 8, then dealers and GST files.

## What we do not know

How LOGIC's software really works, its limits and support; what small shops here ask for most; how fast our hosted system is with much data; whether the two unproved defects occur in practice. An accountant should confirm the GST points.

## The other papers

[Function by function](COMPETITOR_GAP_MATRIX.md) · [What we have](CURRENT_IMPLEMENTATION_MATRIX.md) · [Defects and risks](TECHNICAL_DEBT_AND_RISK.md) · [Roadmap](PRODUCT_ROADMAP.md) · [Plans](PLAN_ENTITLEMENT_REVIEW.md) · [Tests](TEST_COVERAGE_REPORT.md) · [Trades](INDUSTRY_EXPANSION_ASSESSMENT.md)
