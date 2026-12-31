# Purchasing

## Suppliers

**Buy → Suppliers** keeps each supplier's GSTIN, state, payment terms and contact. The supplier page shows
orders, receipts, payments and the balance you owe.

![Suppliers](screenshots/supermarket-suppliers.png)

![Supplier detail](screenshots/supermarket-supplier-detail.png)

On the phone, **Work → Suppliers → Add a supplier** asks for the same details. Open a supplier and tap the pencil to change it. You can
also add one while choosing the supplier of an order or a delivery. **Pay supplier** records a
payment and shows which bills it settles, oldest first.

## Purchase orders

**Buy → Purchase orders** — raise an order, send it, and track what has been received against it. When the supplier
will not send the rest of a partly received order, choose **Close order**: what you received stays as it is, and the
order no longer waits. Cancelling one of its receipts opens it again.

![Purchase orders](screenshots/supermarket-purchase-orders.png)

![New purchase order](screenshots/supermarket-purchase-order-new.png)

Orders print in the purchase-order layout from the invoice designer. A submitted order waits for approval by
someone with the purchase-approval permission before goods can be received against it.

### Order on the phone

**Work → Purchase orders → New order** in the mobile app makes an order for the chosen branch.

1. Choose the supplier. Scan the items, or press **Find item**. Every scan counts one more.
2. Tap an item to set how many, in single units or in a pack you buy, and the rate before GST, discount and GST rate.
3. Add the date you expect the goods and a note if you need them. The estimate shows before-tax, GST and total.
4. Press **Save draft** to go on later, or **Send for approval**.

Until it is approved, open the order and tap the pencil to change it. Changing an order that waits for approval means it is approved as it
is then. If someone saved or approved it while you were changing it, the app says so and does not save over it.

An order you have not saved stays on your phone, under **Not finished**. If the connection drops while saving, do not enter it again: press
**Check and finish this order**. It is saved once, however often you check.

On the **Starter** plan you keep suppliers, receive goods, pay suppliers and send goods back. Purchase orders come with
**Growth**.

## What to reorder

**Stock → What to reorder** lists items at or below their reorder level in this branch, grouped by the supplier you last
bought from, with a suggested quantity less what is already on order. Change the quantities, then press **Receive goods**,
or **Make an order** on a plan with purchase orders. Items without a reorder level are not watched.

On the phone, open **Stock**, choose **Low** and press **See what to order**, or open the report **What to reorder**. Under **Make an order**,
tap a supplier: an order opens with the suggested quantities at the price you last paid. Check it before you send it.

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
   CGST + SGST or IGST from the supplier's state. A supplier without a GSTIN cannot charge GST, so there is none to
   claim: the rate is 0%, and you enter what you pay. If their bill does show GST, add their GSTIN to the supplier first.
5. Tick **Paid at delivery** if you paid on the spot. Press **Post receipt**.

Posting adds the stock (updating the weighted average cost), records the supplier bill, and posts the purchase,
input GST and payable to the ledger. Quantities you leave out stay pending on the purchase order.

**If your business has no GSTIN**, there is nobody to claim GST back from. The GST on a supplier's bill is then part of
what the goods cost you: stock value, average cost and profit include it, and the GST summary shows no credit. The
estimate says **GST, part of the cost**. This is decided when the receipt is posted, for the branch that receives the
goods, and stays with it: a return follows its receipt, and registering later does not change older receipts.

![Goods receipt](screenshots/supermarket-purchase-detail.png)

Keep photos of the supplier's bill on the receipt under **Supplier's bill**. With the Documents module that place is called
**Files** and takes PDFs too.

### Is this the same delivery?

If the goods look already received, nothing is saved and you are asked first. That happens when this supplier's bill number was
used before in the same financial year or in the last 60 days, when the same items and counts arrived within two days and one of the receipts has no bill
number, or when the same order was received a short while ago. Open the receipt shown and compare.

- **Yes, don't save it** if a colleague already entered these goods.
- **No, another delivery** if they are other goods, such as a second load for the same bill. Write how you know; it is
  kept in the audit log.

Always enter the bill number: it is the surest way to tell two deliveries apart.

### Receiving only against orders

In **Settings → Billing & invoices**, turn on **Goods come in only against a purchase order**. Goods without an approved order, and
items that are not on it, are then refused for everyone, on the web and on phones. Buying produce from farmers is not affected.
The plan must include purchase orders.

### Receive goods on the phone

**Work → Receive goods** in the mobile app lists the approved orders of your branch.

1. Tap the order. The quantities still to come are filled in. For a delivery without an order, tap **Receive without an order** and
   choose the supplier.
2. Scan the goods or tap an item. Enter what really came, with batch, expiry or serial numbers where the item needs them.
3. Press **Check and save**. **Still to come** lists what is missing; the order stays open for it.
4. Enter the bill number and press **Save receipt**.

An unfinished receipt stays on your phone until you save or discard it. If the connection drops while saving, do not enter the
delivery again: press **Check and finish this receipt**. Stock is added once, however often you check.

**Return to supplier** on a receipt sends damaged or short-dated goods back; it reduces stock and what you owe.

**Cancel receipt** is for a delivery entered by mistake. Its stock, bill and accounting entries are reversed, and it
stays on record marked cancelled. **Supplier → Payments → Cancel** does the same for a payment: the bills it paid
become due again. Both ask for a reason, and only the **owner** can do them. The mobile app has the same actions.

When you pay a supplier in **cash** with a shift open, the money leaves your drawer. Turn off **Paid from my open cash drawer** if it
came from somewhere else. With no shift open it is written in the books only.

You cannot receive more against a purchase order than was ordered; enter extra goods as a separate receipt. Changing a
selling price or MRP while receiving needs permission to edit prices.

![Goods receipts](screenshots/supermarket-purchases.png)
