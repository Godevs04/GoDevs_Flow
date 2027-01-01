# Accounts

## Money: the simple view

**Money → Money** shows, for any period and branch, what came in, what went out, what customers owe you, what you owe
suppliers and the GST to plan for, in plain words. Every plan with billing has it, together with **Expenses**. The full
ledger works underneath from the first bill, so if you later add the **Accounting** module, the chart of accounts,
journals and statements described below already contain your history. People limited to some branches see only those
branches, and not the cash and bank balances, which belong to the whole business.

## The full ledger

GoDevsFlow keeps a proper double-entry ledger. You do not post sales, receipts, purchases, payroll or stock
adjustments by hand: each document posts its own balanced journal when it is saved, and reversing a document
posts a reversing journal rather than editing the original. Demo business: *Cauvery Traders* (wholesale).

## Chart of accounts

**Money → Chart of accounts** lists assets, liabilities, equity, income and expenses with their balances.
Standard accounts (cash, bank, receivables, payables, GST input and output, stock, sales, purchases, salaries)
are created for every organisation; add your own under any group.

![Chart of accounts](screenshots/wholesale-accounts.png)

Open an account to see its **ledger** — every posting with the source document, and a running balance — for any
date range. Export to CSV or print. A very long ledger lists its first 2,000 entries on the screen; the CSV has all of them.

![Ledger — cash in hand](screenshots/wholesale-ledger.png)

## Journals

**Money → Journals** lists every journal, automatic and manual. A manual journal (for example, owner's capital,
depreciation, or a bank charge) must balance before it can be posted. Posted journals cannot be edited; use
**Reverse**. Choose the **branch** it belongs to, or *Whole business*. People limited to some branches see and post journals of their
own branches only.

![Journals](screenshots/wholesale-journals.png)

## Expenses

**Money → Expenses** records rent, power, freight and other spending with the GST paid on it, paid from cash or
bank or left payable. That GST is kept on its own line. It is **not claimed** as input tax credit, because not every
expense qualifies; ask your accountant which ones do. For a business without a GSTIN the GST is simply part of the expense.

![Expenses](screenshots/wholesale-expenses.png)

## Financial statements

**Money → Financial statements** produces, for any period and branch:

- **Trial balance** — debits equal credits, always;
- **Profit and loss**;
- **Balance sheet**;
- **Cash flow**;
- **GST summary** — GST on sales, the GST you **claimed** on purchases, and an **estimate** of what you will pay. GST on
  purchases that still waits is shown beside it and does not reduce the estimate; see the next section. GST on expenses
  is shown separately and does not reduce it either.

![Profit and loss](screenshots/wholesale-financials.png)

Every figure comes from posted journals, so the statements and the ledgers always agree. Each statement exports
to CSV: press **CSV** and the server prepares the file in the background. The **Exports** panel shows its progress;
press **Download** when it is ready. The file is kept for 24 hours, and only the person who started the export can
download it.

## GST on purchases

GST you pay to a supplier lowers the GST you owe only when the law allows it: the supplier must have reported the bill,
and it must stand in your **GSTR-2B** on the GST portal. So the GST of a new purchase first **waits**. It counts in the
month for which you claim it. **Money → GST on purchases** shows what waits, what you claimed and what you gave back. The
page is there for a business with a GSTIN.

**Each month**

1. On the GST portal, open GSTR-2B for the month and download the **JSON** file. If the portal gives a ZIP, unpack it first.
2. On a computer, press **Read GSTR-2B** and choose the file. If the portal made several files, read them all. A newer
   file for the same month takes the place of the older one. Reading a file claims nothing.
3. Each purchase now says one of these:

| Word | Meaning |
|---|---|
| Found | The same GST stands in GSTR-2B |
| Amount differs | The bill is there with another amount. Only the smaller of the two can be claimed |
| No credit | The portal says no, or asks you to give the credit back because the supplier did not pay the tax (rule 37A); or your business rejected the bill there; or you owe this GST yourself (reverse charge) |
| Not in GSTR-2B | No file read here has it. Ask the supplier to report the bill |

4. Choose the purchases, press **Claim…**, choose the month of the return, and confirm that the goods have arrived and are
   for the business. Enter the same amounts in your GSTR-3B: **the app files nothing.**

Without a file you can still claim: confirm that you saw the bill in GSTR-2B on the portal. Choose a month under *GSTR-2B
read here* to see bills that suppliers reported and you have not entered, and their credit notes.

**Not all used?** A file can hold things the app does not count yet: credit passed on by a head office, imports, or details it
does not know. Open the month under *GSTR-2B read here*: it lists them, so that you can look on the portal. If the file has a
whole part the app does not know, it reads nothing and names that part.

**The portal says no** in two cases: the supplier reported the bill too late, or the place of supply is in the supplier's
State and you are in another.

**Later**

- **A claim was wrong?** Open the purchase and press **Take this claim back**, with a reason. The GST waits again.
- **The supplier is not paid after 180 days?** The law asks you to give the GST back, with interest. The app shows the
  amount and books it when you press **Give back**. Once the supplier is paid you can claim it again. It does not work out the interest.
- **The last day** is 30 November after the end of the financial year of the bill. The app warns you before. What is left
  afterwards you book as a cost.
- **Goods lost, destroyed or given away?** Their GST cannot be claimed. Press **Goods are gone**.
- **Goods returned?** The app takes the GST out of what waits first, and only then out of what you claimed.
- A purchase with a claim on it cannot be cancelled. Take the claim back first.

Purchases entered before this page existed are not changed. They count by their date, as before, and were never compared
with GSTR-2B.

The owner and the accountant can claim. Other roles need the right *GST on purchases*. The phone app shows the same
figures and can claim, give back and take back; only the file is read on a computer.

**The supplier did not pay the tax?** GSTR-2B then asks you to give the credit back (rule 37A). The app shows this on the
purchase and refuses a claim, but it does not book the giving back yet. Ask your accountant.

**The app compares and counts. It does not decide whether a credit is allowed.** Ask a GST professional when you are not sure.

## Customer and supplier balances

Credit bills raise the customer's receivable; **Receive payment** on a bill (or on the customer page) settles it.
Supplier bills raise payables; pay them from the supplier page. Both pages show the running statement.
If you work in some branches only, a customer's page shows the bills and payments of those branches. What the customer owes in all
stays visible, so the last balance of the statement can differ from it.

## Bank reconciliation

**Money → Bank reconciliation** ticks the bank statement off against what the books say went through the bank.
Choose the bank account at the top; each tile shows the book balance and how many statement lines are still to
match.

![Bank reconciliation](screenshots/wholesale-bank-reconciliation.png)

1. **Import statement.** Download the statement from net banking as CSV and paste it in, header row included.
   Columns are recognised by name: *Date*, *Narration*, *Ref*, and either *Debit*/*Credit* or one signed *Amount*.
   Dates may be DD/MM/YYYY or YYYY-MM-DD. Amounts are read as exact paise. Importing the same statement twice is
   safe: lines already imported are recognised and skipped, and the result tells you how many were duplicates.
2. **Auto-match.** Pairs a statement line with a book entry when the amount is identical, the dates are within
   three days, and there is exactly one candidate on each side. Anything ambiguous is left for you.
3. **Match by hand** the rest. A statement line can only be matched to a book entry that touches this bank account
   and has exactly the same amount; one book entry can be matched to only one statement line.
4. **Book it** for items that are on the statement but not yet in the books, such as bank charges or interest.
   This posts a journal between the bank and the account you choose. Customer and supplier balances cannot be
   booked this way: record a customer receipt or supplier payment instead, so the party's ledger stays right.
5. **Ignore** lines that should never be matched, such as a reversed transfer. Matched or ignored lines can be
   undone.

The **reconciliation statement** at the top explains the difference: balance as per books, less deposits not yet in
the bank, add payments not yet cleared, adjusted for bank items not in the books, gives the expected bank
balance. Type the closing balance from the statement to see whether anything is still unexplained.

Viewing needs *Accounts → Bank → View*; importing, matching and booking need *Manage* (booking also needs
*Journals → Create*). Imports, auto-matches and bookings are written to the audit log.

## Fixed assets and depreciation

**Money → Fixed assets** is the asset register: equipment, furniture and vehicles with their cost, depreciation
to date and current book value.

![Fixed assets](screenshots/wholesale-fixed-assets.png)

**Add asset** asks for the name, category, the fixed-asset account (default *1500 Fixed assets*), purchase date,
date put to use, cost, salvage value and the method:

- **SLM (straight line)** spreads cost less salvage evenly over the useful life in months. The last month takes
  the rounding remainder, so the asset ends exactly at salvage.
- **WDV (written-down value)** charges a twelfth of the annual rate on the opening book value each month.

Neither method takes the book value below salvage. How the asset was paid for decides the posting: *paid now*
(cash, bank, UPI or card) credits that account, *on credit* raises a payable to the supplier, and *already in the
books* posts nothing, for assets you are bringing over from an older system.

**Run depreciation** previews the charge for a month and posts one journal for every asset in use. An asset
depreciates from the month it is put to use; if earlier months were missed, the run catches them up. A month can be
posted only once, never for a future month, and never earlier than a month already posted.

**Dispose** an asset by entering the date and what you got for it. The journal removes the cost and the
accumulated depreciation, records the proceeds, and books the difference as a gain (*4910*) or a loss (*6960*).

Viewing needs *Accounts → Fixed assets → View*; adding needs *Create*; depreciation runs and disposals need
*Manage*.

## Year end and locking the books

**Money → Year end & locks** protects periods that have been filed or audited.

![Year end and locks](screenshots/wholesale-year-end.png)

**Books lock.** Choose *Lock through* a date and save. After that, no sale, purchase, expense or journal can be
dated on or before it; the server refuses the posting and says which date the books are locked to. Voids and
returns of older bills still work: they post with today's date. The lock date cannot be in the future.

**Close a financial year** once it has ended. The preview shows the net profit or loss; closing posts a journal
that clears every income and expense account into *3100 Retained earnings* and moves the lock to the year's last
day. A year can be closed once. **Reopen** a closed year (latest first) with a reason: the closing journal is
reversed, the lock moves back to the previous closed year, and the reason goes into the audit log.

Both need *Accounts → Periods → Manage*.
