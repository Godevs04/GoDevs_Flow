# Billing counter

The billing counter is built for speed: one scan field, a cart, and a payment step, all usable from the keyboard.

## 1. Open the cash register

Go to **Sell → Cash registers** and press **Open counter**. Count the float in the drawer and enter it.
Every cash bill, refund and cash payout during your shift is recorded against this counter. When you take it at the
branch where your shift is open, this cash is counted too:

- money a customer pays towards an older bill;
- an advance on a repair, alteration or workshop job, and a hotel deposit. The shift shows the customer and the job or
  booking. An advance is not a sale until the job or stay is billed;
- a cash expense, and cash paid to a supplier, when **Paid from my open cash drawer** is ticked.

You do not need a separate **Cash out** for those. If you enter one of the same amount anyway, GoDevsFlow asks whether it is the
same money, and takes it from the drawer only once.

Cash taken while no shift is open is still posted to the books, but belongs to no drawer.

The mobile app opens, shows and closes the same shift under **Cash shift**. You can start on the phone and close on the
computer.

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
4. An item with **packs** can be sold by the case or box: choose the unit on its line, or scan the barcode on the pack.
5. The right panel shows subtotal, discount, offers, taxable value, GST and round-off, worked out by the server. If a price or an
   offer changes before you save, nothing is saved and the new total is shown.
6. Press **Take payment** or <kbd>F9</kbd>.

**MRP.** An item cannot be sold above its MRP, by anyone. Correct the price or the MRP on the item first. See
[Stock](05-stock.md#mrp).

**Offers today** at the top lists what you can tell customers about. See [Offers](23-your-trade.md#offers).

**Hold a bill** with <kbd>F4</kbd> when a customer steps away; **Held** brings it back.

The bill you are making and your held bills stay in this browser, for you and this branch only. They are still there
after a reload, and another cashier signing in on the same computer does not see them.

If the connection drops while you save, you are asked **Was this bill saved?** Press **Check again**: you get the saved
invoice, or it is saved then. It is never billed twice. You can also put the bill aside and serve the next customer.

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
  and refunds need the refund permission. To give **cash** back you need your own shift open at that branch, so the
  money leaves a drawer that will be counted; otherwise refund by UPI, card or store credit. Lines marked **Non-returnable** cannot be selected (see below).
- **Exchange** — goods back and other goods out in one step. Choose what comes back and what goes out; the server
  works out the difference, and you collect it or give it back. A credit note and a new bill are saved together, or
  neither is. Giving cash back needs your open shift. For a customer on file the difference can stay as store credit.
  The new bill of a walk-in exchange cannot be voided; make a return on it.
- **Receive payment** — for credit bills; the customer's outstanding drops.
- **Void** — for a bill entered by mistake, with a reason. A bill that has had items returned or payments
  collected against it cannot be voided; use a return instead. The same goes for a bill whose goods have left on a
  delivery challan; a challan that is only prepared is cancelled with the bill. Nothing is deleted: the void posts reversing
  ledger entries and puts the stock back, and both documents stay in the audit trail. Voiding a bill paid in cash
  also needs an open shift, unless the shift that took the money is still open. Once the bill's GST month has ended it cannot be voided: make a **Return**, which issues a
  credit note.

### Non-returnable items

Some goods are never taken back — innerwear, cut fabric, opened software. Tick **Non-returnable** on the item
(**Stock → Products**) or on a whole category (**Stock → Categories**). From then on:

- new bills name those items in their printed terms automatically;
- the **Return** dialog shows them as *Non-returnable* and the server refuses to take them back.

The flag applies to bills raised after you set it; older bills keep the rule they were issued with.

## Close the counter

At the end of the shift, **Cash registers → Close**. Count the drawer; GoDevsFlow shows what it expected from
the opening float, cash sales, old dues, advances and deposits collected in cash, refunds, expenses and payouts. If the
count differs, write the reason; the shift does not close without one.

A closed count is never changed. If it was wrong, a manager opens the shift and presses **Correct the count**, with a
reason. The first count, the new one, the person and the time all stay on the shift. A cashier cannot correct a count.

## Reports

**Sell → Reports** gives sales by day, item, category, cashier and payment method, and GST output tax.
Every report reads from saved documents and can be exported to CSV. Boutiques, supermarkets and electronics shops see
the reports of their trade first (see [Your trade](23-your-trade.md)).

The sales register draws 200 bills at a time; press **Show more** for the next ones. The totals under the table are always
those of the whole period you chose, and **Export CSV** has every bill of it, however many there are.

**Export CSV** prepares the file in the background, so large reports do not hold up the screen. The **Exports**
panel opens with a progress bar; when the file is ready, press **Download**. Your recent exports stay listed
there and each file is kept for 24 hours — after that, run the export again. Only the person who started an
export can download it.

An export that is already being made is shown again instead of being made twice. If the server restarts in the middle,
the export ends as **Failed** within a few minutes and says so; press **Try again** to start it once more.

![Sales reports](screenshots/boutique-reports.png)

## Customers

**Sell → Customers** keeps contact details, GSTIN and state (which decides CGST + SGST or IGST), price tier,
credit limit, loyalty points and saved measurements. Each customer's page shows their bills, payments and what
they owe.

Only the **owner** can cancel a customer payment, and must give a reason. Nothing is deleted: a reversing entry is
posted, the bills it paid become due again, and the payment stays on the list marked cancelled. If it was cash counted
in a drawer, the amount leaves that drawer, or the owner's own open one if that shift is already closed.

![Customers](screenshots/boutique-customers.png)

![Customer detail](screenshots/boutique-customer-detail.png)

If you have added your own fields to customers (see [Customisation](22-customisation.md)), tick **Show in list** on
up to four of them to see them as columns in the customer list. The same works for supplier, product and employee
lists.

## Bill numbering

A new business numbers its invoices `INV/<financial year>/<running number>`, such as `INV/26-27/00001`, and its credit
notes `CN/…` the same way, in one series for all branches. A business that started before January 2027 keeps
`INV/<branch code>/<financial year>/<running number>`. To use your own format, open **Organisation settings** and scroll to **Bill numbering**.

![Organisation settings](screenshots/numbering-settings.png)

1. Press **Add rule**. Choose **For** — *Invoices* or *Credit notes* — and the **Branch**, or *All branches*.
2. Type the **Pattern** using letters, digits and `/ - _ .` plus these tokens:
   `{BRANCH}` (branch code), `{FY}` (financial year, e.g. 26-27) and `{SEQ}` (the running number, required
   exactly once).
3. Set **Digits** (1–8) — how many digits the running number is padded to. **Next looks like** shows an example.
4. Press **Save numbering**.

- A rule for a particular branch wins over an *All branches* rule.
- GST allows at most 16 characters on an invoice. When a number would be longer, the panel says so and offers a shorter
  format with one click. Press **Save numbering** to use it.
- With no rule, the format with the branch code continues.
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
