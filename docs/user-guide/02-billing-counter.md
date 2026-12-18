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
  and refunds need the refund permission.
- **Receive payment** — for credit bills; the customer's outstanding drops.
- **Void** — for a bill entered by mistake, with a reason. A bill that has had items returned or payments
  collected against it cannot be voided; use a return instead. Nothing is deleted: the void posts reversing
  ledger entries and puts the stock back, and both documents stay in the audit trail.

## Close the counter

At the end of the shift, **Cash registers → Close**. Count the drawer; GoDevsFlow shows what it expected from
the opening float, cash sales, refunds and payouts, and records any difference.

## Reports

**Sell → Reports** gives sales by day, item, category, cashier and payment method, and GST output tax.
Every report reads from saved documents and can be exported to CSV.

![Sales reports](screenshots/boutique-reports.png)

## Customers

**Sell → Customers** keeps contact details, GSTIN and state (which decides CGST + SGST or IGST), price tier,
credit limit, loyalty points and saved measurements. Each customer's page shows their bills, payments and what
they owe.

![Customers](screenshots/boutique-customers.png)

![Customer detail](screenshots/boutique-customer-detail.png)

## Invoice designer

**Sell → Invoice designer** controls how every document prints. Templates exist for sales invoices and receipts,
credit notes, purchase orders, job cards and kitchen tickets.

![Invoice designer](screenshots/boutique-print-designer.png)

1. Choose a layout on the left, or **New layout**.
2. Pick the **printer profile** — 58 mm or 80 mm thermal, A4 or A5 laser, or a custom size — and the paper.
3. Adjust typography, header (logo, GSTIN, address), customer block, item columns, totals, footer, terms,
   signature, QR code and number of copies.
4. Preview with **Sample bill** or your **Last bill**, zoom in, and use **Print test**.
5. Save. Each save is a new version; bills already issued keep printing with the version they were issued with.

Browser printing works with any printer installed on the computer. Silent printing straight to a thermal
printer needs the optional local print connector, which is not part of this build.
