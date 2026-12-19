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

**Stock → Stock counts** runs a physical count of a location. GoDevsFlow records the system quantity of every
item (batch by batch for batch items) when the count starts, staff enter what they find, and posting the count
creates one adjustment for all the differences.

![Stock counts](screenshots/supermarket-counts.png)

## Negative stock

By default an item cannot be billed below zero. An administrator can allow negative stock for non-batch items in
**Organisation settings** for businesses that bill before receiving; batch and serial items never go negative.
