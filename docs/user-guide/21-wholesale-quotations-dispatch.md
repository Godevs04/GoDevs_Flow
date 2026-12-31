# Wholesale: quotations and dispatch

> Price lists, sales orders, dealer classes and back orders are described in [the guide for dealers](../industry-packs/05-USER-GUIDE.md#dealers).

Demo business: *Cauvery Traders*, a rice, pulses, sugar and oil wholesaler with a godown at Kappalur, Madurai
(branch **Godown**, code `GDN`). Customers are shops, hotels and agencies across Madurai, Dindigul, Sivakasi
and Kerala.

| Who | Sign in as | Does |
|---|---|---|
| Owner | `owner@cauverytraders.demo` | Everything, including dispatch. |
| Sales executive | `sales@cauverytraders.demo` | Prepares, revises and prints quotations; raises the invoice; sees the dispatch queue. |
| Accountant | `accounts@cauverytraders.demo` | Books, receipts and reports. |
| Counter | `counter@cauverytraders.demo` | Billing at the counter. |

The demo password is in `docs/local-dev-credentials.md` (it is the `SEED_PASSWORD` the seed used).

Among the built-in roles, quotations belong to *Sales executive* (and Owner / Organisation admin). Loading
vehicles needs *Branch manager*, *Warehouse manager*, Owner or Organisation admin; a sales executive can only
view the dispatch queue.

## Quotations

**Sell → Quotations** is a priced offer to a customer. A quotation moves no stock and posts nothing to the
books. It becomes a GST invoice only when the customer accepts it and you convert it.

![Quotations](screenshots/wholesale-quotations.png)

The tiles at the top show the value of quotations that are sent or accepted and still valid, the value accepted
but not yet invoiced, the number won, and the win rate (won against declined). Tabs filter **Open**,
**Accepted**, **Invoiced**, **Declined**, **Cancelled** and **All**; search finds a quotation by number or customer.

### Preparing a quotation

**New quotation** (`pos.quotation.create`) asks for the customer, a **Valid until** date (today or later), the
items with quantity, rate and discount, an optional note to the customer and terms. Quotations are numbered
per branch, `QUO/<branch>/…`.

Prices and GST are worked out by the server with the same rules as an invoice:

- the rate defaults to the item's price for the customer's price tier (for example the wholesale tier);
  changing it needs `catalog.price.edit`;
- discounts above the organisation's cashier discount limit need `pos.discount.approve`;
- tax is intra-state (CGST + SGST) or inter-state (IGST) from the customer's state, or the state in their
  GSTIN, against the branch's state. The detail view shows which applies.

### The quotation's life

| Status | How it gets there | What you can do next |
|---|---|---|
| Draft | Saved | Revise, **Mark sent**, **Cancel quotation** |
| Sent | **Mark sent** | Revise, **Accepted**, **Declined**, **Cancel quotation** |
| Accepted | **Accepted** (only while still valid) | **Create invoice**, **Cancel quotation**, **Copy to new quotation** |
| Declined | **Declined** with a reason (required) | **Copy to new quotation** |
| Cancelled | **Cancel quotation**, with an optional reason | **Copy to new quotation** |
| Invoiced | Converted to an invoice | **Open** the invoice, **Copy to new quotation** |

These changes need `pos.quotation.edit`. A quotation past its **Valid until** date is shown as expired and
cannot be accepted: **Revise** it to extend the date and re-check prices, or use **Copy to new quotation**.

A cancelled quotation cannot be sent, accepted or invoiced.

### Copy to new quotation

For a quotation that can no longer be changed — accepted, declined, expired, cancelled or invoiced — **Copy to
new quotation** (`pos.quotation.create`) makes a fresh draft for the same customer with the same items,
quantities, discounts, notes and terms. It is valid for as many days as the original was. Rates are today's
prices for the customer, unless you have `catalog.price.edit`, in which case the quoted rates are kept. The new
quotation shows **Copied from** with the original number.

### Revisions

**Revise** is available on Draft and Sent quotations. Saving a revision re-prices every line at today's rules,
moves the quotation back to Draft and bumps the revision number: the drawer and the print show `R2`, `R3` and
so on. The audit log records each revision with the old and new totals. The branch cannot change. If two
people revise the same quotation at once, the second is told to reload. Accepted, declined and invoiced
quotations cannot be changed.

### Converting to a GST invoice

On an accepted quotation, **Create invoice** (`pos.sale.create`) opens a dialog that shows the invoice total
as the server will raise it, and a payments editor pre-filled with the full amount by bank transfer. Record
what was actually received; anything less goes on the customer's account.

What the server enforces at conversion:

- the quotation must be **Accepted**; an accepted quotation can be converted even after its validity date;
- the invoice uses the **quoted rates and discounts**. If an item's GST rate has changed since quoting, the
  dialog shows **GST rate changed since this quotation**, lists those lines, and asks you to choose **Bill at
  the current rate** (the default — the law in force today) or **Bill at the quoted rate**. The dialog also
  shows the quoted total when the invoice total differs;
- any required sales-invoice fields (for example vehicle no. or e-way bill no., see
  [Customisation](22-customisation.md)) are asked for in the dialog and must be filled in, as on **New bill**;
- the discount limit is checked again, and the customer's **credit limit** applies to any unpaid balance
  (`wholesale.credit.approve` overrides it);
- stock is deducted from the branch's warehouse and the journal posts exactly as for any sale;
- it happens once. A double click or a network retry with the same request returns the same invoice;
  a second conversion is refused with the invoice number already raised.

The invoice notes "Against quotation QUO/… R2", and the quotation shows **Open INV/…** from then on.

### Printing

**Print / PDF** (`pos.quotation.print`) renders the quotation on an A4 template in the same layout as the
invoice, titled as a quotation, with the revision suffix in the number, the branch's GSTIN and address and the
quotation's terms (or the organisation's invoice terms if it has none). If no quotation template exists, an
**A4 quotation** template is created the first time you print; you can adjust it in **Invoice designer**.

![Quotation print](screenshots/wholesale-quotation-print.png)

## Dispatch and delivery challans

**Wholesale → Dispatch** loads invoiced goods onto vehicles. An invoice can go out in several loads; each load
is a **delivery challan**. Challans have no stock or ledger effect — the invoice already moved the stock and
posted the sale. The dispatch screen only tracks what has physically left and who signed for it.

![Dispatch](screenshots/wholesaleOps-dispatch.png)

The tiles count invoices waiting, challans **Ready to load**, **On the road** (awaiting proof of delivery) and
**Delivered**. **Waiting to load** (`Nothing waiting to load` when empty) lists invoices from the last 45 days that have a named customer, at least
one stocked item, and goods not yet fully loaded. Each shows the days since invoicing (amber at three days or
more) and *part sent* once a load has gone. Walk-in bills and service-only invoices never appear, and service
lines (labour, freight) are never dispatched.

Returns against a dispatched invoice follow the normal return rules; lines for items marked non-returnable
are refused.

### Preparing a load

Pick an invoice from the queue. The drawer shows each goods line with the quantity invoiced (less anything
returned on a credit note), already loaded and remaining. Enter what goes on this load — less than the
remaining quantity splits the invoice across vehicles — and optionally a delivery address (defaults to the
customer's) and a note. You can fill in the transport details now or when the vehicle leaves:

- vehicle number (checked against the Indian registration format, e.g. `TN 59 AB 1234`) and/or transporter;
- driver and driver phone;
- e-way bill number (12 digits) or, if the load is exempt, the reason;
- LR / docket number, number of packages and weight.

**Prepare challan** (`wholesale.dispatch.create`) saves it as *Ready to load*; **Prepare and send** saves it
and marks it as left in one go. Challans are numbered per branch, `DC/<branch>/…`. The server refuses a
quantity above what remains on the invoice and serialises two people loading the same invoice, so the same
goods cannot be put on two challans. Void invoices cannot be dispatched.

The challan's value is the invoice line value (GST included) in proportion to the quantity loaded.

If the customer took the goods away at the counter, **Collected at counter** removes the invoice from the
queue. It is offered only while no live challan exists for the invoice.

### Sending the vehicle out

**Send out** on a ready challan opens the transport details again and **Mark as left** moves it to *On the
road*. The server requires a vehicle number or a transporter. It also applies the **e-way bill rule**: if the
challan's value is above the threshold in **Administration → Organisation → Billing & invoices → E-way bill
needed above** (₹50,000 by default; 0 switches the check off), you must enter the e-way bill number or say why
the load is exempt. GoDevsFlow does not generate the e-way bill — generate it on the e-way bill portal and type
in the number.

### Proof of delivery

When the load reaches the customer, **Delivered** asks for **Received by** — the name of the person who signed
(required) — and an optional note such as "2 bags short". Only a challan that is on the road can be marked
delivered.

### Cancelling

**Cancel** (`wholesale.dispatch.manage`) works on a challan that is ready to load or on the road, with a
reason. Its quantities return to the invoice's remaining balance so they can be loaded again. A delivered
challan cannot be cancelled.

Voiding the bill depends on where its goods are:

| Its challans | Voiding the bill |
|---|---|
| Ready to load | Cancels the bill and its challans together. If a challan had an e-way bill number, cancel that number on the government portal too; the app only reminds you of it. |
| On the road | Refused. If the goods came back, cancel the challan first and then void the bill. If the customer keeps some of them, make a return for the rest. |
| Delivered | Refused. Make a return (credit note) for the goods that come back. |

### Printing the challan

**Print challan** opens an A4 delivery challan: seller and branch with GSTIN, challan and invoice numbers,
customer and delivery address, vehicle, transporter, driver, e-way bill (or "not required" with the reason),
LR number, the items with HSN and quantity, the consignment value including GST, and lines for the receiver's
signature and the authorised signatory. Print two copies — one travels with the goods and comes back signed.

## Limits in this release

- E-way bills and e-invoices (IRN) are not generated or validated against the government portals; numbers are
  typed in.
- The e-way bill threshold is checked per challan value only, when the vehicle leaves; there is no check by
  distance, by inter-state movement or across several challans on one vehicle.
- Conversion always uses the branch's default warehouse; the screen offers no choice of warehouse.
- **Collected at counter** cannot be undone from the screen.
- The dispatch queue looks back 45 days by default and shows at most 200 invoices; older undelivered invoices
  drop off the list.
- Delivery is recorded as a typed name; there is no photo or signature capture on a phone.
