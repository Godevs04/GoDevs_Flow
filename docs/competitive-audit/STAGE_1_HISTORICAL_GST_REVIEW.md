# Stage 1: how a business can check its older GST records

For the owner, and for the shops and their accountants. Written on 31 December 2026.

**Nothing was corrected.** No invoice, receipt, journal, tax report or balance was changed, and the new version changes none by itself. The live database was not opened for this report, so it does not say how many live businesses are affected.

## Which records can be wrong

| | What was booked | Who is affected | Until when |
|---|---|---|---|
| 1 | GST on a purchase from a supplier **without a GSTIN** | Any shop | Until request 20 went live on 31 December 2026. Since then it is refused |
| 2 | GST on a purchase booked as **input credit**, although the shop itself has no GSTIN | Shops without a GSTIN | Until this branch is live |
| 3 | GST on an **expense, trip or staff claim** set aside on account 1300, although the shop has no GSTIN | Shops without a GSTIN | Until this branch is live |
| 4 | GST on a **contractor's bill** booked as input credit, although the business has no GSTIN | Construction businesses without a GSTIN | Until this branch is live |
| 5 | A bill for **shoes or clothes** whose rate does not fit the value of one pair or piece | Shops selling HSN 61, 62, 64 | From 22 September 2025. Still possible where an item is not set to follow the price |

What it means for the shop:

- **1, 2 and 4:** the GST summary shows credit the shop does not have. The stock is valued too low and the profit on goods sold is too high, both by the GST.
- **3:** the expense is too low by the GST, and profit too high. The GST summary never counted this GST as credit, so the tax payable was not affected.
- **5:** the customer paid too little or too much GST. If too little, the tax office may ask the shop for the difference.

A finding is a reason to look, not proof of a mistake. A supplier may have had a GSTIN that was only never typed in, and a shop may have given up its own registration later.

## What a shop can check on its own

**A shop without a GSTIN**
1. **Money → Financial statements → GST summary**, for one financial year. "Input tax credit (on purchases)" should be zero. If it is not, the shop is affected by 2 or 4.
2. **Money → Chart of accounts**, account **1300 GST on expenses**. The entries are the expenses of case 3.
3. **Accounts 1301 to 1304.** Each entry names its receipt.

**A shop with a GSTIN**
1. **Buy → Suppliers.** Those shown as "Unregistered" are the ones to look at. Open the supplier, then **Bills**.
2. A receipt with GST from such a supplier: look at the paper bill. If it shows a GSTIN, only the supplier's record was incomplete. If not, the credit was not due.
3. Shoes and clothes: up to ₹2,500 for one pair or piece before GST is 5%, above it 18%. Compare the bills near that limit.

Then ask the accountant. Whether a return must be corrected, by when, and with what interest is their decision.

## How a correction would be made, if the accountant wants one

- The old document stays as it is.
- The accountant enters a **new journal** with today's date and a reason: from accounts 1301 to 1304 or 1300, to stock (1200) for goods still there, or to cost of goods or the expense for the rest.
- A journal changes the books, **not the GST summary**, which is built from the receipts, and not the average cost of an item. The shop should keep the accountant's note with its return.
- The app offers no automatic correction, and none may be added without a separate decision.

## What happens with old receipts in the new version

- Every receipt from before keeps the mark "credit", because that is how it was booked.
- **A return or a cancellation of an old receipt follows that mark.** It takes the GST back out of credit, so the books return to zero.
- New receipts get their mark when they are posted. The two kinds can stand side by side in one shop.
- If a shop registers later, receipts booked as cost stay cost. Credit for stock on hand on the day of registration is possible by law under conditions, but the app does not help with it.

## List for support staff (read only)

The five queries below only read. They start a transaction that refuses every change. They were run on 31 December 2026 on a **local copy with test data**: on the unchanged copy lists 1 to 4 were empty and list 5 named one item, a children's dress at ₹2,523.80 still at 5%. To prove that lists 1 to 4 find something, all GSTINs were removed in a second copy: they then found 5, 168, 28 and 4 records, as expected, and the change was undone.

**They were not run on the live database.** Doing that, even only to read, needs the owner's approval. A shop's result belongs to that shop alone.

Lists 2 to 4 use today's GSTIN. A business that gave up its registration later will appear although its credit was right.

```sql
BEGIN TRANSACTION READ ONLY;
-- 1. GST on receipts of a supplier who had no GSTIN on the receipt
SELECT 1 AS list, count(*), COALESCE(sum(CASE r.kind WHEN 'return' THEN -r."taxMinor" ELSE r."taxMinor" END),0) AS gst_paise
FROM purchase_receipts r WHERE r.status = 'posted' AND r."taxMinor" > 0 AND COALESCE(r."supplierGstin",'') = '';
-- 2. GST booked as credit by a branch that has no GSTIN today, neither its own nor the company's
SELECT 2 AS list, count(*), COALESCE(sum(CASE r.kind WHEN 'return' THEN -r."taxMinor" ELSE r."taxMinor" END),0)
FROM purchase_receipts r JOIN branches b ON b.id = r."branchId" JOIN organizations o ON o.id = r."organizationId"
WHERE r.status = 'posted' AND r."taxMinor" > 0 AND r."taxUse" = 'credit' AND COALESCE(b.gstin,'') = '' AND COALESCE(o.gstin,'') = '';
-- 3. GST of expenses kept apart on account 1300 by such a branch
SELECT 3 AS list, count(DISTINCT e.id), COALESCE(sum(l."debitMinor" - l."creditMinor"),0)
FROM journal_lines l JOIN journal_entries e ON e.id = l."entryId" JOIN organizations o ON o.id = e."organizationId" LEFT JOIN branches b ON b.id = e."branchId"
WHERE l."accountCode" = '1300' AND COALESCE(b.gstin,'') = '' AND COALESCE(o.gstin,'') = '';
-- 4. Contractor bills with GST claimed by such a branch
SELECT 4 AS list, count(*), COALESCE(sum(r."taxMinor"),0)
FROM ra_bills r JOIN projects p ON p.id = r."projectId" JOIN branches b ON b.id = p."branchId" JOIN organizations o ON o.id = r."organizationId"
WHERE r.itc AND r."taxMinor" > 0 AND r.status::text NOT IN ('draft','submitted','rejected','reversed') AND COALESCE(b.gstin,'') = '' AND COALESCE(o.gstin,'') = '';
-- 5. Shoes and clothes since 22 September 2025 whose rate does not fit the value of one pair or piece
SELECT 5 AS list, count(*), COALESCE(sum(l."cgstMinor"+l."sgstMinor"+l."igstMinor"),0)
FROM sales_invoice_lines l JOIN sales_invoices s ON s.id = l."invoiceId"
WHERE s.kind::text = 'invoice' AND s.status::text <> 'void' AND s.date >= '2025-09-22' AND l."taxRate" > 0 AND l."qtyMilli" > 0
  AND (l.hsn LIKE '61%' OR l.hsn LIKE '62%' OR (l.hsn LIKE '64%' AND l.hsn NOT LIKE '6406%'))
  AND l."taxRate" <> CASE WHEN l."taxableMinor" * 1000.0 / l."qtyMilli" > 250000 THEN 1800 ELSE 500 END;
ROLLBACK;
```

Amounts are in paise. Replace `count(*)` by the number, date and amount of each record to get the list for one business, and add its `"organizationId"` to the condition.
