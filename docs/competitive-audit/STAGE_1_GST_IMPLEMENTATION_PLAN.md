# Stage 1: plan for the GST rules

Plan only. Nothing here is built. The law behind it is in [STAGE_1_GST_LEGAL_RULES.md](STAGE_1_GST_LEGAL_RULES.md); numbers such as A4 or B5 point there. Line numbers are those of commit `017b4e6` (merge request 20).

## Where we stand

Request 20 was approved by the owner on 31 December 2026. It already contains the first part of both topics:

| Requirement of the brief | With request 20 | Missing |
|---|---|---|
| 5% up to ₹2,500 a pair, 18% above, by the value before GST | Yes, on the server for sales, quotations, orders, the online shop and purchases | Prices with GST between ₹2,625.01 and ₹2,950 (A4) |
| Discount on line or bill decides the rate | Yes | – |
| Several pairs: value of one pair | Yes | An item whose unit is a box of pairs is judged per box |
| CGST and SGST, or IGST | Yes | – |
| Issued bill keeps its rate; returns use it | Yes, each line stores its rate and values | The seller's own GSTIN is not stored on the bill |
| Rules with dates | **No**, constants in the code | Step 5 |
| Only footwear and clothes | The user chooses per item | No check against the HSN |
| Unregistered supplier: no GST booked | Yes, and a typed rate is refused | – |
| Shop without GSTIN gets no credit | **No** | Step 1 |
| Composition supplier | **No**, treated like any registered one | Step 2 |
| Tax from the supplier's bill, not from the item | **No**, the item's rate is the default | Step 2 |
| Credit only when communicated, received, paid | **No**, claimed at once | Step 3 |
| Reverse charge | **No** for purchases. Only freight invoices of a transport business can say so | Step 4 |

## Recommended design

One place on the server decides the tax of a sale line, and one decides what happens with the tax of a purchase:

- **Sales:** `lineTax()` and `rateAt()` in `packages/shared/src/billing/gst.ts`, called by `saleTax()` in `apps/api/src/lib/gst.ts` and calculated by `calculateDocument()`. Keep this. Feed it from dated rules instead of constants.
- **Purchases:** a new `purchaseTax()` beside `supplierTax()`. It answers two questions separately: *how much GST is on the bill*, and *what may be done with it* (credit, waiting, cost, or reverse charge).

## Steps

### Step 0. Small corrections, no database change
**0a. Quotation of a shoe above ₹2,500**
- Place: `sales/quotations.routes.ts:261-267`, the conversion to a bill.
- Now: compares the quoted 18% with the 5% stored on the item, reports a rate change that does not exist, and refuses the bill until the user picks a rate. Both choices give the right bill. Found by reading the code; not run. The existing test for shoe quotations stops before the bill is made, so it does not show this.
- Then: compare with `itemRateAt()` at the quoted price.

**0b. Prices with GST between ₹2,625.01 and ₹2,950**
- Place: `rateAt()` in `billing/gst.ts`; item form on web (`ProductsPage.tsx`) and phone (`ItemFields.tsx`); counter.
- Now: 18%. A pair at ₹2,700 is billed with a value of ₹2,288.14 at 18%.
- Then: depends on decision 1. Proposal: a notice in the item form with the two clean prices, ₹2,625 or a price above ₹2,950. No refusal at the counter.

**0c. HSN check**
- Place: item form and `catalog.routes.ts:413`.
- Then: a notice when the price rule is chosen for an HSN outside 61 to 64, or for 6406. The user decides.

Old records: untouched. Going back: the previous version.

### Step 1. A shop without GSTIN gets no credit (B5)
- Place: `createReceipt()` in `purchasing/purchase.service.ts:92`, journal at line 233; return at 322; `voidPurchaseReceipt()` at 339; report `gst()` in `accounting/statements.ts:127`.
- Now: the tax goes to accounts 1301 to 1304 for every business. The report subtracts it.
- Then: if `chargesGst(branch)` is false, the tax on the bill belongs to the cost: account 1200 for stock, 6500 for other things, and the average cost. The payable stays the same. The bill still shows the tax.
- Data: new column on `purchase_receipts`, for example `taxUse` (`credit`, `cost`). Default for old rows: `credit`, which is what was booked.
- A return and a cancellation follow the value stored on the original, not today's registration.
- The same question must be asked in `construction.routes.ts:573`, which looks only at the contractor's GSTIN, and in `hrm/reimbursements.routes.ts:192`.
- **Effect to know:** the cost of new stock rises by the GST. That is correct, and profit per sale falls to its real figure.

### Step 2. Kind of supplier, and the tax of the bill (B1, B3, B4)
- Place: `suppliers` table; `supplierTax()` at `purchase.service.ts:62`; purchase orders at `purchasing.routes.ts:134`; forms in `buy/lines.tsx`, `PurchasesPage.tsx`, phone `receiving/draft.ts:194` and `SupplierSheet.tsx`.
- Now: a GSTIN of the right form is enough. Its check digit is not tested. The rate is filled from the item.
- Then: registration `regular`, `composition` or `none`, **with a date from which it holds**, in a new table `supplier_registrations`. The bill's own date picks the row. For a composition supplier there is no GST.
- The item's rate remains a suggestion. The user confirms the GST total of the paper bill, and a difference is shown before saving.
- Old suppliers: with GSTIN `regular`, without `none`. Nobody is guessed to be under composition.

### Step 3. Credit in stages (B3)
- Now: every purchase is credit on the day it is entered.
- Then: a state on the receipt: `waiting`, `matched` (in GSTR-2B), `restricted`, `reversed`. New account 1305 "Input GST waiting". Only `matched` moves to 1301 to 1304 and into the net amount of the GST report. The report shows waiting credit separately.
- First version: the user marks bills, or uploads the GSTR-2B file. **No connection to the GST portal.** That needs a paid provider and its own approval.
- Reminders for 180 days without payment and for 30 November.
- This changes the "net payable" every shop sees. It needs a setting per business and a date from which it counts (decision 4).

### Step 4. Reverse charge (B2)
- Now: nothing. A purchase from an unregistered seller has 0%, also where reverse charge applies.
- Then: the user marks a purchase or an expense as reverse charge and picks a category. **Never automatic from "no GSTIN".**
- New table `rcm_categories`: name, notification, HSN or SAC, conditions, from and to date. Filled only with entries the accountant approved.
- Booking on entry: debit 1306 "Reverse charge credit, not yet paid", credit 2110 to 2112 "Reverse charge payable". The supplier is owed only the price.
- When paid in cash: debit 2110 to 2112, credit bank. Then move 1306 to 1301 to 1303, if credit is allowed.
- Own invoice and payment voucher with number series of their own, at most 16 characters.
- Rent and transport are **expenses**, not goods receipts: `accounting.routes.ts:200` needs the same choice. For shops this matters more than scrap.
- A business under composition must pay reverse charge tax in listed cases but gets no credit.
- E-invoice for such own invoices from 1 January 2027 for large businesses: outside this stage.

### Step 5. Rates with dates
- Now: `GST_SLABS` and `GST_BY_PRICE` are constants in `billing/gst.ts`. A new rate needs a new version of the website, the server **and the phone app**.
- Then: table `tax_rules`: name, HSN range, unit (pair or piece), limit, lower rate, upper rate, valid from, valid to, notification. Read-only for businesses, changed by GoDevsFlow staff with a record of who did it.
- The server uses the rule of the bill's date and sends today's rules to web and phone. The constants stay as a fallback for a phone without connection. The server's result always counts.
- `details.gstByPrice` stays and then means "follows the price rule".

### Step 6. The seller's GSTIN on the bill
- Place: `printing/printing.routes.ts:272` and `284`.
- Now: a reprint shows **today's** GSTIN. After a change, an old bill is printed with the new number.
- Then: store GSTIN, legal name and address on the bill when it is made. Old bills keep today's behaviour, and only where the audit log proves the old number may it be filled in, after approval.

## Database changes
All only add tables or columns: `purchase_receipts.taxUse` and credit state, `supplier_registrations`, `rcm_categories`, `tax_rules`, seller fields on `sales_invoices`, new accounts. Every new table with business data gets the same row security as the others, and a test for it. The usual order holds: backup, check of the backup, trial on a copy, row counts, your yes.

## Old records
No bill, receipt or journal is changed. For the past, a **report** per business can list:
- purchases with GST from suppliers without a GSTIN, made before request 20,
- purchases with credit of a business without a GSTIN,
- bills of shoes and clothes whose rate does not fit the price rule since 22 September 2025.

The owner of the shop and their accountant decide. A correction is a new journal entry with today's date and a reason.

## Order, release and going back

| Step | Database change | Depends on decision | Size |
|---|---|---|---|
| 0 Small corrections | No | 1 for 0b | Small |
| 1 Shop without GSTIN | Yes, one column | 2 | Small |
| 6 GSTIN on the bill | Yes, columns | – | Small |
| 2 Kind of supplier | Yes, one table | 3 | Medium |
| 5 Rates with dates | Yes, one table | – | Medium |
| 3 Credit in stages | Yes | 4 | Large |
| 4 Reverse charge | Yes | 5 | Large |

Each step is a request of its own. The database change goes first and works with the old server too. The server follows, then web and phone. Going back means the previous server version; added columns stay, unused. After steps 1, 3 or 4 have booked real purchases, going back changes only new entries, so these steps get a switch per business.
