# Billing counter

The billing counter is built for speed: one scan field, a cart, and a payment step, all usable from the keyboard.

## 1. Open the cash register

Go to **Sell → Cash registers** and press **Open counter**. Count the float in the drawer and enter it.
Every cash bill, refund and cash payout during your shift is recorded against this counter.

![Cash registers](screenshots/boutique-registers.png)

## 2. Bill a customer

Open **Sell → New bill**.

![Billing counter](screenshots/boutique-pos.png)

1. **Scan** the barcode, or type part of the name or SKU and press <kbd>Enter</kbd> to add the first match.
   Weighed-item labels from the scale, and serial / IMEI numbers, work in the same field.
2. Change the **quantity** with the + / − buttons, or select a line and press <kbd>+</kbd>, <kbd>−</kbd> or
   <kbd>Delete</kbd>. Line **discount %** is limited by your role; a manager approves more.
3. Pick the **customer** (name or phone) — or create one on the spot. Customer price tiers and loyalty apply
   immediately; leave it blank for a walk-in.
   Stock held for an open workshop job or a confirmed online order is not for sale at the counter. If you try
   to bill it, the bill is refused with a message such as "2 of … is reserved for …; only 1 is free to sell".
   Items counted in pieces, boxes or strips are billed in whole numbers; loose goods sold by weight or
   volume (kg, litre) can be fractional (see [Stock](05-stock.md#whole-quantities)).
4. The right panel shows subtotal, discount, taxable value, GST and round-off. This is an estimate for the
   counter; the server works out the final figures when the bill is saved, and they are what is printed.
5. Press **Take payment** or <kbd>F9</kbd>.

**Hold a bill** with <kbd>F4</kbd> when a customer steps away; **Held** brings it back.

## 3. Take payment

- Split the amount across **Cash**, **UPI**, **Card** and **Bank** — UPI and card take a reference number.
- The quick-tender buttons fill the cash received; the change to return is shown.
- If the customer has an account and a credit limit, anything not paid is saved **on credit**. Walk-in bills
  must be paid in full.
- Medicines under Schedule H, H1 or X ask for the doctor's name and prescription number (see
  [Pharmacy](07-pharmacy.md)).

Press **Complete sale**. Each press carries a one-time key, so a double-click or a network retry can never save
the bill twice.

## 4. Print or share the receipt

The **Sale saved** dialog shows the invoice number. **Print** opens the receipt in the layout assigned to your
branch — for example an 80 mm thermal roll:

![Printed receipt, 80 mm](screenshots/boutique-print-a4.png)

The receipt carries the GST break-up by rate, the amount in words, a UPI QR code for the balance due (if any)
and your terms. Choose another layout from the **Layout** list to reprint the same bill on A4 or A5.

## Sales, returns and voids

**Sell → Sales** lists every bill with filters for date, payment method and unpaid balance.

![Sales list](screenshots/boutique-sales.png)

Open a bill to see its lines, GST summary, payments and history:

![Sale detail](screenshots/boutique-sale-detail.png)

- **Return** — choose the lines and quantities coming back. Stock is restored, a credit note is issued and the
  refund is paid out in the method you choose. The server never lets more come back than was sold on that bill,
  and refunds need the refund permission. Lines marked **Non-returnable** cannot be selected (see below).
- **Receive payment** — for credit bills; the customer's outstanding drops.
- **Void** — for a bill entered by mistake, with a reason. A bill that has had items returned or payments
  collected against it cannot be voided; use a return instead. Nothing is deleted: the void posts reversing
  ledger entries and puts the stock back, and both documents stay in the audit trail.

### Non-returnable items

Some goods are never taken back — innerwear, cut fabric, opened software. Tick **Non-returnable** on the item
(**Stock → Products**) or on a whole category (**Stock → Categories**). From then on:

- new bills name those items in their printed terms automatically;
- the **Return** dialog shows them as *Non-returnable* and the server refuses to take them back.

The flag applies to bills raised after you set it; older bills keep the rule they were issued with.

## Close the counter

At the end of the shift, **Cash registers → Close**. Count the drawer; GoDevsFlow shows what it expected from
the opening float, cash sales, refunds and payouts, and records any difference.

## Reports

**Sell → Reports** gives sales by day, item, category, cashier and payment method, and GST output tax.
Every report reads from saved documents and can be exported to CSV.

**Export CSV** prepares the file in the background, so large reports do not hold up the screen. The **Exports**
panel opens with a progress bar; when the file is ready, press **Download**. Your recent exports stay listed
there and each file is kept for 24 hours — after that, run the export again. Only the person who started an
export can download it.

![Sales reports](screenshots/boutique-reports.png)

## Customers

**Sell → Customers** keeps contact details, GSTIN and state (which decides CGST + SGST or IGST), price tier,
credit limit, loyalty points and saved measurements. Each customer's page shows their bills, payments and what
they owe.

![Customers](screenshots/boutique-customers.png)

![Customer detail](screenshots/boutique-customer-detail.png)

If you have added your own fields to customers (see [Customisation](22-customisation.md)), tick **Show in list** on
up to four of them to see them as columns in the customer list. The same works for supplier, product and employee
lists.

## Bill numbering

By default invoices are numbered `INV/<branch code>/<financial year>/<running number>` and credit notes
`CN/…` the same way. To use your own format, open **Organisation settings** and scroll to **Bill numbering**.

![Organisation settings](screenshots/numbering-settings.png)

1. Press **Add rule**. Choose **For** — *Invoices* or *Credit notes* — and the **Branch**, or *All branches*.
2. Type the **Pattern** using letters, digits and `/ - _ .` plus these tokens:
   `{BRANCH}` (branch code), `{FY}` (financial year, e.g. 26-27) and `{SEQ}` (the running number, required
   exactly once).
3. Set **Digits** (1–8) — how many digits the running number is padded to. **Next looks like** shows an example.
4. Press **Save numbering**.

- A rule for a particular branch wins over an *All branches* rule.
- With no rule, the standard format continues.
- Bills already issued keep their numbers; only new bills use the rule.
- A pattern with `{FY}` starts again from 1 each financial year; without `{FY}` the count never restarts.

Changing the numbering needs the permission to configure the organisation.

## Invoice designer

**Sell → Invoice designer** controls how every document prints. Templates exist for sales invoices and receipts,
credit notes, quotations, purchase orders, delivery challans, payment receipts, job cards, kitchen tickets and
payslips. Ready-made starter layouts cover A4 and A5 tax invoices, 80 mm and 58 mm receipts, an A4 credit note, purchase
order, job card, quotation and delivery challan, a kitchen ticket and an 80 mm payment receipt.

![Invoice designer](screenshots/numbering-print-designer.png)

![Invoice designer](screenshots/boutique-print-designer.png)

1. Choose a layout on the left, or **New layout**.
2. Pick the **printer profile** — 58 mm or 80 mm thermal, A4 or A5 laser, or a custom size — and the paper.
3. Adjust typography, header (logo, GSTIN, address), customer block, item columns, totals, footer, terms,
   signature, QR code and number of copies.
4. Set the **column order** of the item table (A4 / A5): drag a column, or select it and press
   <kbd>Alt</kbd>+<kbd>↑</kbd> / <kbd>↓</kbd>, or use the arrow buttons. The order is saved with the layout.
5. Preview, zoom in, and use **Print test**. The preview uses sample data of the layout's own type — a sample
   purchase order, credit note, quotation, delivery challan, kitchen ticket or payment receipt. For sales invoices
   you can also switch to your **Last bill**. Other types (job card, payslip) preview with a sample sales bill to
   show paper, fonts and spacing.
6. Save. Each save is a new version; bills already issued keep printing with the version they were issued with.

Browser printing works with any printer installed on the computer. Silent printing straight to a thermal
printer needs the optional local print connector, which is not part of this build.
