# Online store and documents

Demo business: *Kanchi Kalanjiyam*, Kanchipuram — a handloom brand that sells silk and cotton sarees online
and ships from its Gandhi Road dispatch centre. Orders are invoiced from the **Gandhi Road dispatch** branch and
stock sells from the **Online fulfilment centre** warehouse.

| Who | Sign in as | Does |
|---|---|---|
| Owner | `owner@kanchi.demo` | Everything: storefront settings, catalogue, coupons, cancellations, returns. |
| E-commerce operations (Store manager role) | `ops@kanchi.demo` | Confirms, packs, ships and delivers orders. Cannot cancel, refund or confirm payments. |
| Accountant | `accounts@kanchi.demo` | Confirms online payments against the bank statement; sees orders. |

The demo password is in `docs/local-dev-credentials.md` (it is the `SEED_PASSWORD` the seed used). The public
store of the demo is at `/shop/kanchi-kalanjiyam`.

## Setting up the storefront

**Online store → Online catalogue → Set up storefront** (later **Store settings**) needs
`ecommerce.listing.manage`. You choose:

- **Store address** — the `/shop/<address>` link, 3–40 lowercase letters, digits or hyphens. It must be unique
  across every organisation on GoDevsFlow; a few words (`admin`, `shop`, `app` and similar) are reserved.
- **Invoicing branch** and **Online stock location** — the warehouse must belong to that branch. Keep a dedicated
  location so the counter cannot sell stock that online orders have reserved.
- **Cash on delivery** (with an optional limit per order) and **Accept online payment (confirmed manually)**. A
  store cannot be opened with neither.
- **Shipping charge** (GST-inclusive) and **Free shipping above**, support phone and email, a returns policy
  and an accent colour.
- **Store open** — when closed, the link shows "not found" and no orders can be placed.

The public store also shows "not found" if the organisation is inactive, its subscription has lapsed or the
e-commerce module is switched off.

## The online catalogue

**Online store → Online catalogue** lists active stocked items (standard goods, finished goods and medicines)
with on-hand, reserved and available quantity in the online warehouse.

![Online catalogue](screenshots/ecommerce-catalogue.png)

Open an item to publish it. You give an online title, a description, up to eight photo links (full `http(s)`
addresses; uploads are not supported here) and a sort order. Price, GST rate and variants come from
**Products**, so a price change there changes the store too. For an item with variants (size, colour, age) you
publish the parent and tick which variants are on sale; at least one must be. Serial-numbered items can be
published too: the catalogue notes "Serial chosen at packing", because the exact unit is picked when the
parcel is packed (below). Unpublishing hides an item but keeps its text and photos.

The storefront shows availability as "on hand minus reserved", and never discloses more than 10 units.

## What the shopper sees

At `/shop/<address>` the shopper browses by category or search, picks a variant and adds up to 20 units of each
item to the cart. The cart is priced on the server every time: published items only, the current price, the
coupon, shipping, and GST for the delivery state (IGST when the state differs from the invoicing branch's
state). The browser never sends a price or total, and requests with unknown fields are refused.

At checkout the shopper gives a name, a 10-digit mobile number, an address with a 6-digit PIN code and a state,
and chooses cash on delivery or online payment. The order is refused if an item has run short, the coupon no
longer applies, or a COD order is over the COD limit. A double-tap on **Place order** returns the same order,
not a second one.

The mobile number identifies the customer: a new number creates a customer in the *Online* group; an existing
customer's details are not overwritten from the public form, and the delivery address stays on the order.
Orders are numbered `WEB/…`. The confirmation page has a private link the shopper can bookmark to follow the
order; it shows the timeline, invoice number and courier tracking, and nothing else about the business.

Placing an order **holds the stock** in the online warehouse, so two shoppers cannot buy the last piece; the
second is told "Some items in your cart just sold out. Please review your cart."

- **Online payment** — the hold lasts **30 minutes** while the payment is unconfirmed. If nobody confirms the
  payment in time, the stock goes back on sale automatically (checked every minute) and the order's timeline
  says so. The order stays open; confirming it later takes a fresh hold if the stock is still free.
- **Cash on delivery** — the hold has no time limit; it lasts until the order ships or is cancelled.

Confirming the payment or the order turns a 30-minute hold into a lasting one. While a hold can still lapse,
the order shows **Stock held until** *date and time* **unless paid**.

## Fulfilling online orders

**Online store → Online orders** is a board of orders in progress: **New**, **Confirmed**, **Packed**,
**Shipped**. **Delivered & closed** lists delivered, cancelled, returned-to-origin and returned orders. Search
finds an order by number, customer, phone, invoice number or AWB. A banner counts orders awaiting payment
confirmation.

![Online orders board](screenshots/ecommerce-orders.png)

Open an order to see the items, delivery address, payment, invoice, courier, the timeline and a **Files** panel
for courier slips or photos. The steps below need `ecommerce.order.edit`.

1. **Confirm order** (New → Confirmed). The stock held at checkout stays reserved for the order. If the hold
   had lapsed, the button reads **Confirm & reserve stock** and takes a new hold; if on-hand minus existing
   reservations is short for any item, the whole confirmation is refused with the free quantity, and nothing
   is reserved.
2. **Mark packed** (Confirmed → Packed). If the order has serial-numbered items the button reads **Pick serials
   & pack**: tick the serial number of each unit going into the parcel, chosen from the serials in stock at the
   online warehouse. The serials are shown on the order and printed on the invoice when it ships.
3. **Ship & invoice** (Packed → Shipped). Enter the courier, the AWB number (letters, digits and hyphens) and
   an optional tracking link. In one step the server issues the GST invoice from the invoicing branch, deducts
   stock and releases the reservation, so stock is deducted exactly once. Shipping is billed as a separate line
   on the service item **Shipping & handling** (SKU `SRV-SHIP`, 18 % GST, SAC 996812 by default — change it in
   **Products** if your accountant advises otherwise). The coupon discount is spread across the goods lines.
   A repeated click cannot raise a second invoice: the order has already moved on. An online-payment
   order cannot ship until its payment is confirmed.
4. **Mark delivered** (Shipped → Delivered). For cash on delivery, the dialog records how the money came in
   (courier remittance to bank, UPI, or cash handed over) and a remittance reference; the server posts a
   customer receipt for the invoice balance.

### Cash on delivery and online payment

A COD order is invoiced on credit when it ships (the courier owes you), so it raises the customer's receivable.
COD orders are not stopped by the customer's credit limit. Delivery posts the receipt and clears it.

No payment gateway is connected. An online-payment order is placed as **Payment pending** and the shopper is
told the store will confirm the payment before dispatch. After checking the bank or UPI statement, someone
with `ecommerce.payment.create` (the Accountant in the demo) uses **Confirm payment** with the method and the
UTR or reference. This posts a customer receipt to the books as the shopper's advance (its number appears on
the order) and the stock hold stops lapsing. Only then can the order ship; when the invoice is issued, the
receipt settles it. The storefront can never mark an order paid.

## Cancellations, RTO and returns

- **Cancel order** (`ecommerce.order.void`) works on New, Confirmed and Packed orders and needs a reason. Any
  reservation is released and the coupon use is given back. Nothing is posted, because no invoice exists. If
  the order was already paid online, it shows **Refund pending**; after you refund the shopper, **Record
  refund** (`ecommerce.order.refund`) notes the method and reference and posts the refund to the books against
  the payment receipt, so the books stay balanced. (Orders paid before this release, which have no receipt,
  record the refund on the order only.)
- **Returned to origin** (`ecommerce.order.refund`) is for a shipped parcel the courier brings back. The server
  issues a credit note for everything on the invoice, goods and shipping, and puts the goods back into stock.
  For an unpaid COD order the credit note simply cancels the receivable; for a paid order you must choose how
  the refund is given (UPI, bank, card reversal or store credit).
- **Customer return** (`ecommerce.order.refund`) is for a delivered order. Choose the items and quantities, the
  refund method (UPI, bank transfer, card reversal, cash or store credit) and a reason, and whether to restock. A credit note is issued for those items; shipping is not
  refunded. Partial returns keep the order Delivered; once everything has come back it becomes Returned.
  Items marked non-returnable in **Products** are refused with a message; the return dialog does not flag them
  in advance.

The RTO and return dialogs send a one-time key with the request, so a repeated click does not issue a second
credit note.

## Coupons

**Online store → Coupons** (`ecommerce.coupon.manage` to create or edit) holds the codes shoppers type at
checkout.

![Coupons](screenshots/ecommerce-coupons.png)

A coupon is a percentage (with an optional maximum discount) or a flat amount, with an optional minimum order,
validity dates, total uses (0 = unlimited) and uses per customer (counted by mobile number; cancelled orders
do not count; the coupon use is given back when an order is cancelled). The per-customer limit is checked at
the moment the order is saved, so two orders placed at once with the same mobile number cannot both get past
it — the second shopper is told "You have already used this coupon". The list shows each coupon as live, scheduled, expired, exhausted or inactive. Discounts apply
to goods only — never to shipping — and appear on the GST invoice. Total uses are counted atomically when the
order is placed, so a limited coupon cannot be over-redeemed. A coupon that has been used keeps its code;
create a new one instead of renaming it. Switch off **Active** to stop new redemptions at once.

The demo has `WELCOME10`, `MARGAZHI15`, `FLASH300`, `PONGAL500` and the scheduled `SILK1000`.

## Documents

The documents module keeps files against the records they belong to, with every version kept.

![Documents](screenshots/ecommerce-documents.png)

### The library

**Administration → Documents** (`documents.document.view`) shows all documents you may
see, with folders on the left (**All documents**, **Unfiled** and your folders), a search on title, file name
or record, and a filter by what the file is attached to. **Upload** (`documents.document.create`) adds a
general document into the folder you are in. **New folder** needs `documents.folder.manage`.

Accepted files are PDF, PNG, JPEG, WebP, plain text, CSV, Word (.docx) and Excel (.xlsx), up to 10 MB. The
server checks that the declared type, the file extension and the file's actual contents agree; HTML, SVG,
scripts, executables and archives are refused.

Open a document to change its title, folder or note (`documents.document.edit`), upload a **New version**,
see the **History** of versions (who uploaded which file, when, its size and checksum) and download any
version. **Delete** (`documents.document.delete`) hides the document from every list; the file itself is kept
for retention and audit.

### Attachments on records

A **Files** panel appears on an invoice (delivery proof, signed copies), a customer (KYC, agreements, GST
certificate), an item in **Products** (spec sheets, photos, certificates), an employee (ID proofs, letters,
certificates), a supplier (supplier documents) and an online order (courier slips, photos). **Attach file**, download, new version and delete work as in the
library, and the file also appears in **Documents** with the record's name.

To see an attachment you need both the document permission and the right to view the record it belongs to —
for example `hrm.employee.view` for an employee's files or `purchasing.supplier.view` for a supplier's. For
invoices, online orders and employees, branch access is also checked. A record you cannot see looks the same as one that
does not exist. The document counts beside each folder in the library include only files you are allowed to
open, so a folder never hints at documents hidden from you.

In the demo, the owner keeps a supplier agreement (two versions) on *Thirukachi Silk Weavers Co-operative
Society*, offer letters and a joining checklist on employees, courier rate cards, a GST filing checklist, and a
silk care guide attached to a product.

### Downloads

**Download** asks the server for a signed link that is valid for five minutes and names the organisation, the
document, the version and you. The download is refused once the link expires or if your account has been
deactivated, and each download is written to the audit log. Files are stored outside any public folder and are
never served directly.

## Limits in this release

- No payment gateway is connected yet: the Razorpay connection for the store is not built and also needs keys.
  Every online payment is confirmed by hand against the bank statement.
- Online catalogue photos are links, not uploads.
- No courier integration: AWB numbers and tracking links are typed in, and delivery is marked by hand.
- One storefront per organisation, invoiced from one branch and one warehouse.
- The customer-return dialog on an online order does not mark non-returnable items; the server refuses those
  lines with a message when you submit.
- Folders cannot be renamed or archived from the screen, and deleted documents cannot be restored from the
  screen.
- Files are stored on the server's local disk unless the administrator has set up cloud (S3-compatible)
  storage.
