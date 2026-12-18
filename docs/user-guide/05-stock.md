# Stock

Every change to stock — a sale, return, goods receipt, transfer, count or adjustment — writes a line to the
stock ledger. Nothing changes a quantity without leaving that line behind. Demo business: *Nilgiri Fresh Mart*,
with a distribution centre (DC1) and an Indiranagar store.

## What is on the shelf

**Stock → Stock** shows each item by location with the total on hand, its reorder level and its value at
weighted average cost. The tiles count items below their reorder level and items out of stock; tap one to filter.

![Stock](screenshots/supermarket-stock.png)

Weighed items (fruit, vegetables) are kept to the gram; packed items in pieces. Batch-tracked items show "batch"
under the SKU.

## The stock ledger

**Stock → Stock ledger** lists every movement with its document, location, quantity in or out and the running
balance — the place to answer "where did these 12 packets go?".

![Stock ledger](screenshots/supermarket-movements.png)

## Adjustments

**Stock → Adjustments** records damage, expiry, theft, wastage, corrections and opening stock. The reason is
required; the value goes to the right expense account automatically.

![Adjustments](screenshots/supermarket-adjustments.png)

## Transfers between locations

**Stock → Transfers** moves stock from the warehouse to a store (or between any two locations you can see).
A transfer takes the stock out of the source when it is created and shows it *in transit*; it reaches the
destination only when someone there presses **Receive**.

![Transfers](screenshots/supermarket-transfers.png)

## Stock counts

**Stock → Stock counts** runs a physical count of a location. GoDevsFlow records the system quantity of every
item (batch by batch for batch items) when the count starts, staff enter what they find, and posting the count
creates one adjustment for all the differences.

![Stock counts](screenshots/supermarket-counts.png)

## Negative stock

By default an item cannot be billed below zero. An administrator can allow negative stock for non-batch items in
**Organisation settings** for businesses that bill before receiving; batch and serial items never go negative.
