# Accounts

GoDevsFlow keeps a proper double-entry ledger. You do not post sales, receipts, purchases, payroll or stock
adjustments by hand: each document posts its own balanced journal when it is saved, and reversing a document
posts a reversing journal rather than editing the original. Demo business: *Cauvery Traders* (wholesale).

## Chart of accounts

**Money → Chart of accounts** lists assets, liabilities, equity, income and expenses with their balances.
Standard accounts (cash, bank, receivables, payables, GST input and output, stock, sales, purchases, salaries)
are created for every organisation; add your own under any group.

![Chart of accounts](screenshots/wholesale-accounts.png)

Open an account to see its **ledger** — every posting with the source document, and a running balance — for any
date range. Export to CSV or print.

![Ledger — cash in hand](screenshots/wholesale-ledger.png)

## Journals

**Money → Journals** lists every journal, automatic and manual. A manual journal (for example, owner's capital,
depreciation, or a bank charge) must balance before it can be posted. Posted journals cannot be edited; use
**Reverse**.

![Journals](screenshots/wholesale-journals.png)

## Expenses

**Money → Expenses** records rent, power, freight and other spending with the GST paid on it, paid from cash or
bank or left payable.

![Expenses](screenshots/wholesale-expenses.png)

## Financial statements

**Money → Financial statements** produces, for any period and branch:

- **Trial balance** — debits equal credits, always;
- **Profit and loss**;
- **Balance sheet**;
- **Cash flow**;
- **GST summary** — output tax on sales and input tax on purchases, by rate.

![Profit and loss](screenshots/wholesale-financials.png)

Every figure comes from posted journals, so the statements and the ledgers always agree. Each statement exports
to CSV.

## Customer and supplier balances

Credit bills raise the customer's receivable; **Receive payment** on a bill (or on the customer page) settles it.
Supplier bills raise payables; pay them from the supplier page. Both pages show the running statement.
