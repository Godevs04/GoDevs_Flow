# Moving in from another program

**Settings → Moving in** brings your customers, unpaid bills, stock and balances from your old program or notebook. Do it once, step
by step, on the computer. You can stop at any point and go on another day.

Old bills never count as new sales. They are in no GST report and no profit figure here, because your old program has already
counted them.

You need the right *Accounts → Moving in: opening balances*. The owner has it. A list that brings new people also needs the right to
add customers or suppliers.

## Before you begin

Choose a day from which every bill is made here. The first day of a month is easiest, because the GST return of a month then comes
from one program. The first day of a financial year is best of all.

On the evening before that day, take these from your old program:

| What | Often called |
|---|---|
| Customers with unpaid bills | Outstanding receivable, bills receivable, party-wise dues |
| Suppliers with unpaid bills | Outstanding payable, bills payable |
| Items with quantity and cost | Stock summary, closing stock |
| Cash, bank, loans | Trial balance, balance sheet |

Count the cash and the stock yourself. Keep the old program and a backup of it: old bills stay there, and the law asks you to keep
your records for years.

## 1. Start date

Enter the day and press **Use this date**. Balances are booked on the evening before. The date can change only while nothing is booked.

If you start inside a financial year, do not begin with bill number 1 in the same series again. Choose a new beginning for your bill
numbers in **Settings**.

## 2. Customers and what they owe

![Checking a list before it is saved](screenshots/moving-in-check.png)

1. Press **Choose a file** and take a CSV file, or press **Paste from Excel** and paste the rows with their headings. An Excel file must
   be saved as CSV first. **Sample file** shows the columns.
2. Read the check. Nothing is saved yet. Each line is **New**, **Known**, **Please decide** or **Problem**.
3. Answer the questions, for example whether the Selvi in the list is the Selvi you already have.
4. Press **Save**. Lines with a problem are left out. Download them with the reason, correct them, and send only those again.

About the list:

- One line for each unpaid bill. A customer with three open bills has three lines.
- Give **what is still open**, not the full amount of the bill.
- No bills, only a total? Leave the bill number empty. The total is kept as one old balance.
- Dates are read with the day first: 03/12/2026 is 3 December. The check shows one date in words, so you can see it is right.
- An advance goes into the column **Advance**. If your list has minus amounts, you are asked what they mean.
- A known customer is found by phone number and is not changed.
- Bring only data you are allowed to use. Never bring Aadhaar numbers.

**Enter one by hand** is for single bills.

## 3. Suppliers and what you owe

The same, for bills you have not paid.

## 4. Items and stock

**Bring in items** opens the item list. See [Stock](05-stock.md). Give the **cost**, never the sale price. If your costs contain GST that
you claimed, tick the box and the GST is taken out. If you have no GSTIN or could not claim it, the GST belongs to the cost.

Items with batches or serial numbers are entered under **Stock → Adjustments** with the reason *Opening stock*.

## 5. Cash, bank and others

Type the balances of the evening before your start. A loan gets its own name. Saving again replaces the whole list.

**GST credit from before** is kept apart as "not checked". Compare it with the credit ledger on the GST portal, then confirm it.
GoDevsFlow never claims it for you.

## 6. Compare and finish

![Comparing with the old program](screenshots/moving-in-compare.png)

Type the totals of your old program next to ours. Customers, suppliers and stock are needed. If a line differs, look for the reason
first: a missing bill, a wrong date, a bill paid on the last day. If a difference stays, write down why. The reason stays visible for you
and your accountant.

**Finish moving in** closes the door: nobody can enter opening balances after it. Only the owner can open it again, with a reason.

The **net worth** is what remains when everything you owe is taken from everything you have. If you began on the first day of a
financial year, you can move it to the owner's capital. If you began during the year it stays apart until that year is closed, because
it also holds the profit so far. In a company or partnership, ask your accountant first.

## When something was wrong

Every saved list has **Undo** under **Saved so far**. It takes back everything the list brought. New customers from it who were not used
since are archived, and come back with the corrected list.

Undo is refused when a payment has settled one of its bills, or a new bill has used one of its advances. The message names them. Cancel
those first.

## Afterwards

Old bills stand on the page of the customer or supplier under **From before your start**. A payment settles the oldest bill first. To
settle a certain old bill, press **Receive** beside it. Old bills are in the ageing report with their own date.

If goods of an old bill come back, or you give a discount on it later, make the credit note in your old program: it knows the GST of
that bill. The amount still open here cannot be lowered yet except by a payment. See [What it does not do](#what-it-does-not-do).

![Old bills of a customer](screenshots/moving-in-customer.png)

## On the phone

**Profile → Moving in from another program** shows where you stand and what differs. You can add one balance by hand, see old bills on the
page of a customer or supplier, and record payments on them. Lists, stock, comparing and finishing need the computer.

## What it does not do

- It does not bring old bills that are paid, old GST returns or the history of an item. Keep the old program for these.
- It does not read Excel files directly. Save as CSV, or copy and paste.
- One list can hold up to 5,000 lines and about 850 KB. Split a longer one.
- It does not connect to your old program.
- It does not lower an old bill for a return or a later discount.
