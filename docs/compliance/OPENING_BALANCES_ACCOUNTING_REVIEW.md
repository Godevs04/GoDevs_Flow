# Opening balances: accounting review

31 December 2026. Review of the submitted [scope](../product/BUSINESS_DATA_MIGRATION_SCOPE.md). **Nothing is built.** Not the opinion of a chartered accountant.

## Result

**The main idea holds:** all balances go against account 3200, old bills in a table of their own, no old sale counts again. **Eight points must change** before building:

| # | Change | Why |
|---|---|---|
| 1 | **Do not move 3200 to capital in the middle of a year** | It also holds this year's profit from the old software |
| 2 | Credit from the old software starts as "from before, not checked" | A balance in the books is not credit on the portal |
| 3 | Old supplier bills: optional fields "GST" and "credit was taken" | The 180-day rule goes on after the move |
| 4 | Advances for services: field "GST already paid" | Otherwise it is taxed twice |
| 5 | Old customer bills: optional fields "GST" and "rate" | A later return or discount needs them |
| 6 | Opening stock: ask whether the cost contains GST | Otherwise GST is in the stock *and* in the credit |
| 7 | Advise to start on the **first day of a month** | One GST return then comes from one program |
| 8 | Show advances apart from dues in the balance sheet | They are the opposite of dues |

## Item by item

| Balance | Entry | Check against | Watch |
|---|---|---|---|
| **Opening stock** | Debit 1200, credit 3200 | Count on the evening before | Cost without GST if credit was taken, **with** GST if not (AS 2, paragraph 7). Never at sale price |
| **Customers owe** | Debit 1100, credit 3200 | List of open bills | Full amount with GST. **No sale, no output GST** |
| **We owe suppliers** | Debit 3200, credit 2000 | List, supplier statements | No purchase, no credit |
| **Advances from customers** | Debit 3200, credit 1100 | Receipts | Goods: no GST paid ([66/2017][n66]). **Services: GST was due on receipt** ([13(2)][s13]) |
| **Advances to suppliers** | Debit 2000, credit 3200 | Payments | No credit before invoice and goods |
| **Cash** | Debit 1000 | Count | Never negative |
| **Bank, UPI, cards** | Debit 1010, 1020 | Statement on that day | Cheques on their way and card money not yet paid out: name them |
| **Loans** | Credit an account per loan | Bank's statement | Only the capital still owed. Our list of accounts has no loan account: the shop creates it |
| **Equipment** | Debit 1500, credit 1590 | List of assets | Cost and depreciation apart. Not depreciated twice |
| **Capital** | Result in 3200 | Old balance sheet | Point 1 |
| **GST credit** | Debit "from before, not checked" | **Portal's credit ledger** | Below |
| **GST still to pay** | Credit 2100 to 2103 | Last old return | Its payment is not a cost, and not GST of a new month |

## GST from before

**Rule: no old GST becomes claimable by the import.** [Section 49(2)][s49] puts credit into the portal's ledger only by a return.

| Old amount | On import | Later |
|---|---|---|
| Balance of the portal's ledger | "From before, not checked" | A person compares it with the portal and confirms, with date. Then it can be used |
| In the old books, not claimed yet | "Waiting" | The conditions of [Q8](GST_LEGAL_RESEARCH_REGISTER.md#q8-purchase-with-gst-that-is-not-in-gstr-2b); last day counts from the **old invoice** |
| Given back, can be claimed again | "Given back" | Only with proof |
| Shop without a GSTIN | **Refused as credit.** Belongs to the stock | – |
| Composition, or a trade without credit | Refused as credit | – |
| Credit of another GSTIN or business | Refused | – |

**Old bills stay out of** sales, purchases, GST summary, HSN list and profit. The scope says so already (M10, A3).

**After the move, old bills still matter for GST**

| Event | What to do |
|---|---|
| Customer returns goods bought before the start | Credit note with old number, date, rate. It lowers GST **now**, by [section 34][s34], until 30 November after the year of the sale |
| Discount on an old bill | The same; for sales before 1 November 2026 see [Q5](GST_LEGAL_RESEARCH_REGISTER.md#q5-sale-before-1-november-2026-credit-note-after) |
| Old supplier bill unpaid for 180 days | Warn. Credit must be given back |

The first two are outside this module. The shop then does them in the old software, and the page must say so. The fields of points 3 and 5 are taken in now, so nobody has to type them again.

## Why 3200 must wait

*A shop moves on 1 October. Balances: stock 5,00,000, customers 1,00,000, bank 50,000, suppliers 2,00,000. So 3200 shows 4,50,000. The capital was 3,80,000; the old software shows 70,000 profit from April to September.*

- Move all to capital: 70,000 of profit disappear, and the year shows only half.
- **Right:** keep 4,50,000 in 3200 and note "of this, profit April to September: 70,000". The annual result is the old half plus our half.
- The transfer comes **after the annual accounts are done**. Only for a start on the first day of the financial year, with the old year finished, may it be offered at once.

Our closing of a year moves only the profit booked **with us**. For the year of the move the page must say that this is not the profit of the whole year.

## Years, locks, numbers

| Topic | Rule |
|---|---|
| Date | Evening before the start. If that is the last day of a financial year, it does not change that year's profit: only balance sheet accounts are touched |
| Accounts of income and expense | Not allowed as opening balances |
| Locked period | Import stops. It opens nothing |
| Bill numbers | Each number only once in a financial year ([rule 46(b)][r46]). **Moving in mid-year: a new prefix**, or go on after the last old number. Never start at 1 in the same series. We found no official text on changing software |
| Start inside a month | Possible, but that month's GST return needs figures from two programs |

## Comparison

"Finished" needs all of these. A difference is allowed only with a written reason.

1. Customers: list = 1100. Suppliers: list = 2000. Advances shown apart.
2. Stock: list = 1200, and equals the count.
3. Cash = count. Bank = statement.
4. GST credit = portal's ledger, or marked "not checked".
5. GST to pay = last old return.
6. 3200 = net worth in the old software: capital plus profit so far.
7. Debit = credit.
8. Sales, purchases, GST summary and profit of our program: **unchanged by the import**.

## Undo

By opposite entries on the same date; nothing is erased. That fits [rule 56(8)][r56]. Add to the scope: undo is also refused when credit of the file was **confirmed or claimed**, or when a **credit note** refers to an old bill.

## Assumptions a professional should confirm

- One account 3200 for all, also in a company or partnership with several partners.
- Showing the profit before the move as a note.
- Prior period items after the move.
- Advances inside 1100 and 2000, shown apart only in the report.

All in [external review](EXTERNAL_REVIEW_REQUIRED.md), point 9. **For a shop with one owner that starts on 1 April the module does not depend on them.**

[n66]: https://gstcouncil.gov.in/sites/default/files/2024-05/notfctn-66-central-tax-english.pdf
[s13]: https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_CGST_act/active/chapter4/section13_v1.00.html
[s34]: https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_CGST_act/active/chapter7/section34_v1.00.html
[s49]: https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_CGST_act/active/chapter10/section49_v1.00.html
[r46]: https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/rules/cgst_rules/active/chapter6/rule46_v1.00.html
[r56]: https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/rules/cgst_rules/active/chapter7/rule56_v1.00.html
