# Purchasing

## Suppliers

**Buy → Suppliers** keeps each supplier's GSTIN, state, payment terms and contact. The supplier page shows
orders, receipts, payments and the balance you owe.

![Suppliers](screenshots/supermarket-suppliers.png)

![Supplier detail](screenshots/supermarket-supplier-detail.png)

## Purchase orders

**Buy → Purchase orders** — raise an order, send it, and track what has been received against it.

![Purchase orders](screenshots/supermarket-purchase-orders.png)

![New purchase order](screenshots/supermarket-purchase-order-new.png)

Orders print in the purchase-order layout from the invoice designer. A submitted order waits for approval by
someone with the purchase-approval permission before goods can be received against it.

On the **Starter** plan you keep suppliers, receive goods, pay suppliers and send goods back. Purchase orders come with
**Growth**.

## What to reorder

**Stock → What to reorder** lists items at or below their reorder level in this branch, grouped by the supplier you last
bought from, with a suggested quantity less what is already on order. Change the quantities, then press **Receive goods**,
or **Make an order** on a plan with purchase orders. Items without a reorder level are not watched.

## Receiving goods

**Buy → Goods receipts → Receive goods** is where the supplier's bill is entered, line by line, as the goods
arrive.

![Receive goods](screenshots/supermarket-purchase-new.png)

1. Choose the **supplier** (or receive against an open purchase order — its lines are filled in) and the
   **location** the goods go into.
2. Enter the supplier's invoice number and date.
3. For each line: item, quantity, free quantity, rate before GST, discount and GST rate. An item with
   [packs](05-stock.md#packs-buy-by-the-case-sell-by-the-packet) can be entered by the case, with the price of a case.
   Batch items ask for the **batch number** and **expiry date**, and optionally MRP and a new selling price.
   Serial items ask for the serial numbers.
4. The estimate on the right shows before-tax, GST and total. The server works out the final figures, choosing
   CGST + SGST or IGST from the supplier's state.
5. Tick **Paid at delivery** if you paid on the spot. Press **Post receipt**.

Posting adds the stock (updating the weighted average cost), records the supplier bill, and posts the purchase,
input GST and payable to the ledger. Quantities you leave out stay pending on the purchase order.

![Goods receipt](screenshots/supermarket-purchase-detail.png)

**Return to supplier** on a receipt sends damaged or short-dated goods back; it reduces stock and what you owe.

**Cancel receipt** is for a delivery entered by mistake. Its stock, bill and accounting entries are reversed, and it
stays on record marked cancelled. **Supplier → Payments → Cancel** does the same for a payment: the bills it paid
become due again. Both ask for a reason, and only the **owner** can do them. The mobile app has the same actions.

When you pay a supplier in **cash** with a shift open, the money leaves your drawer. Turn off **Paid from my open cash drawer** if it
came from somewhere else. With no shift open it is written in the books only.

You cannot receive more against a purchase order than was ordered; enter extra goods as a separate receipt. Changing a
selling price or MRP while receiving needs permission to edit prices.

![Goods receipts](screenshots/supermarket-purchases.png)
