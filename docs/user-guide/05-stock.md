# Stock

Every change to stock — a sale, return, goods receipt, transfer, count or adjustment — writes a line to the
stock ledger. Nothing changes a quantity without leaving that line behind. Demo business: *Nilgiri Fresh Mart*,
with a distribution centre (DC1) and an Indiranagar store.

## What is on the shelf

**Stock → Stock** shows each item by location with the total on hand, its reorder level and its value at
weighted average cost. The tiles count items below their reorder level and items out of stock; tap one to filter.

![Stock with held and free quantities](screenshots/serials-stock.png)

![Stock](screenshots/supermarket-stock.png)

Weighed items (fruit, vegetables) are kept to the gram; packed items in pieces. Batch-tracked items show "batch"
under the SKU.

### Reserved stock

Some stock is on the shelf but already promised: parts issued to an open workshop job, and items on a confirmed
online order (or an online order waiting for payment). That stock is **reserved**. It still counts as on hand,
but it cannot be billed at the counter, transferred out, returned to a supplier or issued to production. If
someone tries, GoDevsFlow refuses and says how much is reserved and how much is free. The hold ends when the job or
order is billed, or is released when it is cancelled.

On the **Stock** screen, an item with a hold shows a small line under its on-hand quantity, for example
"2 pcs held · 3 pcs free".

### Whole quantities

Goods counted in pieces, boxes, bottles, strips, bags and similar units are bought and sold in whole numbers
only: a bill, purchase order or goods receipt for 0.5 of a saree is refused with "… is counted in whole pcs;
enter a whole number". Measured units (kg, g, litre, ml, metre, cubic feet, hours…) can still be fractional, and
services and menu items are not affected. A recipe can still use part of a counted ingredient (a quarter of a
coconut), so an ingredient's stock may show a fraction.

### Packs: buy by the case, sell by the packet

Open an item and press **Add pack**: a name (case, box, crate), how many are in it, and whether it is used for buying, selling or
both. A pack can have its own barcode, price and MRP. Without a price of its own it costs the item price times the number in it.

Stock is always counted in the item's own unit. Receiving 2 cases of 24 adds 48, and the bill still shows "2 case". The price of a
case is kept exactly, so 24 packets for ₹500 are worth ₹500 in your stock. The number in a pack cannot be changed later; add another
pack for another size. Items tracked by serial number can be bought by the carton, but are sold
one by one, each with its own number.

### MRP

An item cannot be priced, quoted or sold above its MRP, tax included. This holds at the counter, in the mobile app, on quotations,
online orders, job cards and imports, for every role. A batch with its own MRP is checked against that one.

- Tick **Not sold under an MRP** on goods the rule does not cover, such as loose or made-to-order goods. If unsure, ask your adviser.
- Items already priced above their MRP are listed at the top of the item list. They cannot be sold until you correct them.

### Photos

Open an item and press **Add photo**. The website and the mobile app show it in the item list. One photo per item; adding another
replaces it. The place and time stored in the picture are removed.

### Add and change items on the phone

**Work → Items** in the mobile app lists your items, with filters for category, brand and low stock. Press **+** to add one:

1. Scan or type the barcode. If one of your items already has it, the app names that item. Left empty, a barcode is made for you.
2. Enter the name, price and GST rate. Everything else is optional. For shoes and clothes choose **5% up to ₹2,500, 18%
   above**: the rate then follows the price of one pair or piece before GST, after any discount.
3. Press **Save**, or **Save and add another**.

Open an item to change it, add packs or a photo, or archive it. **Add sizes, colours or other variants** makes one item for every
combination, each with its own barcode and stock.

You see only what your role allows. Purchase prices are shown only to people who may see costs.

## Bring in your items from a spreadsheet

**Stock → Products → Import** adds a whole list at once. **Empty sheet with headings** gives you a file to fill in; a list
from another billing program usually works too, because common column names are recognised. Save it as CSV.

1. Choose the file. Nothing is saved yet: you see how many items are ready, which groups are new, and every row with a
   problem and why.
2. To bring in opening stock, choose the location it is in.
3. Press **Add**. Rows with a problem are left out; correct them and import those again.

Items already in your list are never changed. A file can hold up to 5,000 items. Opening stock of batch and serial items
is entered under **Adjustments**, where the batch or serial numbers can be given.

## Price labels

**Products → Labels** prints a barcode, name and price on A4 label sheets (24 or 65 to a page) or a 50 x 25 mm roll. From
a goods receipt, **Print labels** starts with the quantities you received. Print at 100% size; fitting to the page moves
the labels off the sheet. Try one plain page first.

## The stock ledger

**Stock → Stock ledger** lists every movement with its document, location, quantity in or out and the running
balance — the place to answer "where did these 12 packets go?".

![Stock ledger](screenshots/supermarket-movements.png)

## Adjustments

**Stock → Adjustments** records damage, expiry, theft, wastage, corrections and opening stock. The reason is
required; the value goes to the right expense account automatically.

![Stock adjustments](screenshots/serials-adjustments.png)

For **serial-tracked** items (phones, appliances) the quantity comes from the serial numbers you choose:

- **Taking units out** (for example damage or a write-off) — tick the serial numbers in stock at that location.
  They are marked *damaged* or *written off* and can no longer be sold.
- **Adding units** — type or scan the serial numbers coming in, one per line. A unit that was earlier marked
  damaged or written off can be brought back into stock the same way.

![Adjustments](screenshots/supermarket-adjustments.png)

## Transfers between locations

**Stock → Transfers** moves stock from the warehouse to a store (or between any two locations you can see).
A transfer takes the stock out of the source when it is created and shows it *in transit*; it reaches the
destination only when someone there presses **Receive**.

![Stock transfers](screenshots/serials-transfers.png)

For serial-tracked items, tick the exact units to send under **Units to send**. Those serial numbers show as
*in transit* until the transfer is received at the destination. If the transfer is cancelled instead
(**Cancel**), the units go back into stock at the source.

![Transfers](screenshots/supermarket-transfers.png)

## Stock counts

**Stock → Stock counts** runs a physical count of a location. Staff enter what they find for every item
(batch by batch for batch items), and posting the count creates one adjustment for all the differences.

You can go on selling. Each line is saved when you leave it, and is compared with the stock at that moment, so enter the
number at the shelf and not later. What is sold after that stays sold when the count is posted.

One count holds up to 2,000 items. With more, choose a category, or start one count for each part: the screen offers
"Part 1 of 2, by name" and so on. Every item is in exactly one part.

![Stock counts](screenshots/supermarket-counts.png)

## Negative stock

By default an item cannot be billed below zero. An administrator can allow negative stock for non-batch items in
**Organisation settings** for businesses that bill before receiving; batch and serial items never go negative.
