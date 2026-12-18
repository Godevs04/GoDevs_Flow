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

## Receiving goods

**Buy → Goods receipts → Receive goods** is where the supplier's bill is entered, line by line, as the goods
arrive.

![Receive goods](screenshots/supermarket-purchase-new.png)

1. Choose the **supplier** (or receive against an open purchase order — its lines are filled in) and the
   **location** the goods go into.
2. Enter the supplier's invoice number and date.
3. For each line: item, quantity, free quantity, rate before GST, discount and GST rate.
   Batch items ask for the **batch number** and **expiry date**, and optionally MRP and a new selling price.
   Serial items ask for the serial numbers.
4. The estimate on the right shows before-tax, GST and total. The server works out the final figures, choosing
   CGST + SGST or IGST from the supplier's state.
5. Tick **Paid at delivery** if you paid on the spot. Press **Post receipt**.

Posting adds the stock (updating the weighted average cost), records the supplier bill, and posts the purchase,
input GST and payable to the ledger. Quantities you leave out stay pending on the purchase order.

![Goods receipt](screenshots/supermarket-purchase-detail.png)

**Return to supplier** on a receipt sends damaged or short-dated goods back; it reduces stock and what you owe.

![Goods receipts](screenshots/supermarket-purchases.png)
