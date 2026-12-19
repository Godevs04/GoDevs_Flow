# Restaurant

The restaurant screens follow the service: seat the guests, send orders to the kitchen, serve, bill and free the
table. Demo business: *Annapoorna Kitchens*, RS Puram branch.

## The floor

**Restaurant → Floor & orders** shows every table on each floor, colour-coded: free, occupied, billing or
reserved. Occupied tables show the running amount, minutes seated and how many items are ready to serve.

![Floor plan](screenshots/restaurant-floor.png)

- Tap a **free table**, enter the number of guests and press **Open order**.
- **Takeaway** and **Delivery** open orders with a token number; they are listed on the right with their totals.
- **Reservation** books a table; it turns blue on the floor an hour before the guest is due.
- **Floors & tables** lets a manager add floors and tables. Changes appear on every waiter's screen at once.

The floor updates live from the kitchen and other terminals, and refreshes every 20 seconds as a fallback.

## Taking the order

![Order screen](screenshots/restaurant-order.png)

1. Tap dishes from the menu, or type in **Search dish** and press <kbd>Enter</kbd>. Veg and non-veg are marked.
2. Dishes with options (portion, spice level, add-ons) open a small picker; prices change with the options chosen.
3. Add a **note** to any line ("less spicy", "no onion") — the kitchen sees it highlighted.
4. Press **Send KOT** (<kbd>F8</kbd>). Each dish goes to its own kitchen station — for example coffee to
   Beverages and dosa to the Dosa counter — as a numbered KOT.

**Move table** and **Merge** handle guests who change tables or join another party. **Cancel order** and
cancelling an item that has already gone to the kitchen both need a reason, which is kept.

## The kitchen display

**Restaurant → Kitchen display** is meant for a screen in the kitchen. Choose a station or see all of them.

![Kitchen display](screenshots/restaurant-kitchen.png)

- **New** tickets arrive instantly (the badge shows **Live**), with a sound if it is turned on. Tickets older
  than the target time turn red.
- **Start all** moves a ticket to **Cooking**; **All ready** moves it to **Ready to serve**. Individual items can
  be bumped one at a time.
- **Picked up** clears the ticket when the waiter collects it; **Recall** brings it back if needed.
- If two cooks bump the same ticket at once, the second is told "This item has already moved on" — nothing is
  counted twice.

The waiter's order screen shows each item's state (*in kitchen*, *ready*, *served*) as it changes.

## Billing the table

On the order screen press **Bill** (<kbd>F9</kbd>).

- Choose which items to bill — all of them, or a part for a **split bill**. Items not yet sent to the kitchen
  must be sent or removed first.
- The dialog asks the server for the exact amount, including CGST + SGST and round-off, before you take payment.
- Enter payments (cash, UPI, card, split), any bill discount your role allows, and the customer if they want the
  bill on their account. Press **Settle**.

When everything is billed the table turns free again. The invoice is a normal sale: it appears in **Sales**,
prints in the receipt layout, and its ingredients are deducted from stock.

## Recipes and ingredient stock

**Restaurant → Recipes** links each menu item to the ingredients it uses per portion. When a dish is billed,
those quantities are taken out of the kitchen store, so the stock screen shows what is really left of rice, oil
or paneer. Food cost per portion and margin are shown for each recipe.

![Recipes](screenshots/restaurant-recipes.png)

### Wastage per ingredient

Onions are peeled and prawns are cleaned before they reach the plate. In the recipe, enter the **net** quantity
that ends up in one portion, and the expected **wastage %** for that ingredient (0 to 90%). When the dish is sold,
stock is reduced by the gross amount — for example 100 g of prawns at 20% wastage takes 125 g from stock — and
the food cost per portion is worked out on that gross amount. Hover over the wastage box to see how much each
portion takes from stock.

### Usage variance

The **Usage variance** tab on the recipes screen compares, for a date range you choose, what the kitchen should
have used with what it actually used:

![Recipes](screenshots/saas-recipes.png)

- **Theoretical** — what the recipes say the dishes sold should have used (voided bills are left out).
- **Wastage entries**, **Count difference** and **Other adjustments** — spoilage you recorded, differences found
  in stock counts, and other stock adjustments.
- **Actual** and **Variance** — the quantity and value used, and how far it is over (red) or under (green) the
  theoretical figure, in rupees and per cent.

For the actual figure to mean something, record spoilage as a stock adjustment with the reason *Wastage* and run
stock counts of the kitchen store regularly (see [Stock](05-stock.md)).

## End of the day

Close the cash register as described in [Billing counter](02-billing-counter.md#close-the-counter). The home
screen and **Reports** show the day's covers, sales by item and payment mix.
