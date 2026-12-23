# Plan: supermarket features, MRP, industry change and controls

Written 23 December 2026 from the product owner's decisions of the same day, after reading the current code. The status column in section 1 is updated as work finishes; "Built" means built and covered by automated tests on a development computer, not used by a real shop.

## 1. Priorities

| # | Work | Why this position | Status |
|---|---|---|---|
| 1 | User limit, manual journals and payroll by branch | Open security gaps | Built |
| 2 | MRP limit on the server | Legal exposure for every shop | Built |
| 3 | Pack units: buy by case, sell by packet | Supermarkets cannot work without it. Changes how a bill line is stored, so it comes before offers | Built |
| 4 | Offers | Most missed by supermarkets. Needs 2 and 3 | Built |
| 5 | Supplier cash and double counting in the drawer | Cash would not match at closing | Built |
| 6 | Apply setup for roles, then changing industry | Changing industry uses the same setup step | Built |
| 7 | Pilot shops, 1 or 2 for each industry | Needs 1 to 6. Decides when an industry may be advertised | Waiting for the owner to name shops |
| 8 | Mobile: add items, receive goods, print, import | Section 8 | Planned only |
| 9 | Trade-in | Waits for the accountant | Blocked |

## 2. What the code did before this work

- Every bill, from the counter, a quotation, a job card, a hotel stay or the online shop, is saved by one function, `createSale` in `sales.service.ts`. Every goods receipt is saved by `createReceipt` in `purchase.service.ts`. New rules go there once.
- A selling price above MRP is refused only by the spreadsheet import. A batch can carry its own MRP, which billing ignores.
- An item has one unit. A case has to be typed as 24 packets, and a price of ₹500 for 24 cannot be entered exactly.
- An item can have one dated offer price. There are no multi-item offers.
- The user limit is checked only when a user is added. Switching a disabled user back on, or adding two at the same moment, passes the limit.
- Manual journals carry no branch, and payroll shows and pays every branch, whoever is signed in.
- Cash paid to a supplier is posted in the books but never leaves the open drawer.
- The business type cannot be changed after signup. Apply setup switches on modules but does not add the roles that newer versions bring.

## 3. What depends on what

```
MRP check ──────────┐
pack units ─────────┼──> offers ──> counter screens (web, phone) ──> supermarket pilot
exact average cost ─┘
Apply setup adds roles ──> change of industry ──> pilots in all three trades
drawer rules ──────────────────────────────────> pilots in all three trades
accountant's answers ──> trade-in, GST credit on expenses, offers that mix GST rates
```

## 4. How each part works

### MRP
- The MRP is the most a customer may be charged for one unit, all taxes included. For a price without tax, GST and cess are added before comparing.
- It applies to goods with an MRP on record. Services and dishes on a menu are left out. An item can be marked "Not sold under an MRP" for loose, made-to-order or otherwise exempt goods.
- A batch with its own MRP is checked against that MRP. A pack is checked against its own MRP or, if it has none, the unit MRP times the number of units.
- Nobody can override it, including the owner. The way out is to correct the MRP or mark the item, and both are recorded.
- Items already priced above their MRP are not changed. They are listed on the Items page and cannot be sold until corrected.

### Pack units
- Stock, cost, returns and reports stay in the item's base unit. A bill or purchase line also records the pack: its name, how many packs, the units in each and the price of one.
- The value of a line is packs × pack price, so ₹500 for 24 stays exactly ₹500.
- Average cost is kept to a thousandth of a paisa, so splitting a case does not lose money in rounding.
- A pack can have its own barcode, selling price and MRP, and can be for buying, selling or both.
- A line keeps the pack size it was made with. Changing the pack later does not change old bills.

### Offers
- Five kinds: any N for a fixed price, buy X get Y, a set for one price, a percentage off, an amount off. The last two can apply to items or to the whole bill.
- Rules: start and end, days of the week, hours, branches, kind of customer, smallest bill, most times per bill, priority.
- The server works offers out, both for the total shown and for the saved bill. Apps display the result and never calculate it.
- A unit takes part in one item offer. The highest priority goes first; at equal priority, the one that saves the customer most.
- The saving is shared over all units in the group by price, so returning part of it refunds what was really paid.
- A line with a discount or price typed by hand, a wholesale-priced or pack line takes no item offers.
- GST is charged on the price after the offer. Groups are formed only from items with the same GST rate, because the treatment of mixed rates is the accountant's to decide.

### Cash
- Paying a supplier in cash takes it out of the payer's open drawer, unless they say it came from elsewhere. With no open shift it is in the books only, and the screen says so.
- If the same amount was already entered as cash out in the shift, the app asks whether it is the same money. "Same" links the two and takes it once.

### Changing industry
- Free during the trial. Afterwards one change in 12 months. Beyond that, the platform policy decides: refuse, allow, or allow only when TeamGoDevs grants it.
- A preview shows modules switched on, modules hidden, roles added and words that change. Open work in a module that would be hidden stops the change until it is finished.
- Nothing is deleted. Records of a hidden module come back when it is switched on again.

### Apply setup
- Adds missing roles only. An existing role is never changed unless the person ticks it, and then permissions are only added.

## 5. Data model and migration

One migration that only adds. No existing row is rewritten.

| Change | Existing data |
|---|---|
| New table `product_units` | Empty |
| New tables `promotions`, `promotion_items`, `sales_invoice_promotions` | Empty |
| New table `industry_changes` | Empty |
| `products`: `mrpExempt`, `avgCostMilli` | `false`; empty means "use the average cost as it is" |
| Sales, purchase and order lines: pack name, size, quantity, price | Empty means a line in the base unit |
| `sales_invoice_lines`: `offerDiscountMinor` | 0 |
| `organizations`: `extraIndustryChanges`; platform settings: industry change policy | 0; one free change every 12 months, more only when granted |

New tables get row-level security from the existing script. On the development computer the migration was applied without the backup planned first; totals were compared afterwards and had not changed, and a backup was then taken. Production needs a backup and a rehearsal on a copy before it runs. To go back, the previous version of the app runs on the new structure, since every new column is optional or has a default.

## 6. Acceptance criteria

1. **User limit:** with the limit reached, neither adding, switching on, nor two requests at once gives one more active user.
2. **Branches:** a person limited to branch A cannot see, post or reverse a journal of branch B or of the whole business, and sees only payslips and advances of A. Preparing, approving or paying a run needs access to all branches.
3. **MRP:** a price above MRP is refused at the counter, in an exchange, a quotation, a job card, an online order, an import, on the item itself and on a goods receipt, whoever asks.
4. **Packs:** receiving 2 cases of 24 at ₹500 adds 48 units worth ₹1,000. Selling all 48 leaves stock and stock value at zero. A part return refunds the exact share.
5. **Offers:** the preview equals the saved bill. Tax is on the reduced price. Returning everything, in any number of steps, refunds exactly what was paid.
6. **Cash:** expected cash matches after a supplier payment, its cancellation, and an expense also entered as cash out.
7. **Industry:** the 12-month rule holds on the server. Counts of bills, stock movements and journals are the same before and after.
8. **Setup:** a changed role is identical after Apply setup unless it was ticked.
9. **Ledger:** debits equal credits after every scenario above.

## 7. Regression tests

Each rule gets a test that fails first. Beyond the examples in section 6:

- **Unit tests** of the offer calculation: every kind, leftovers, priority, limits per bill, hours past midnight, tax-inclusive and exclusive prices, and random baskets checked for: never below zero, never more than the line, total equal to the parts.
- **API tests** for permissions, branches and another organisation's records, repeated requests, and two requests at once.
- **All existing suites**, plus browser tests of the counter with an offer and a pack, and phone component tests.

## 8. Mobile backlog (plan only)

Opening and closing cash shifts is already in the app. The rest, in this order, each using the existing API:

| Work | Approach | Depends on |
|---|---|---|
| Add and edit an item | Form with barcode scan. `POST /products`; the server gives codes and checks MRP | MRP |
| Receive goods | Choose supplier or order, scan, enter cases or units, batch and expiry. `POST /purchases` | Pack units |
| Print labels and warranty cards | Server makes the page; the phone's own print sheet prints it | A printer to test with |
| Import | Choose a CSV on the phone, see the check result, confirm. Correcting rows stays on the website | None |

The offer editor stays on the website, like the other builders. The phone applies and shows offers.

## 9. Pilots

- The owner names the shops. None have been found or contacted.
- Before a pilot: hosting, email, off-site backup and a restore test, and a private repository.
- Each pilot runs beside the shop's present method for two weeks, then alone for two weeks.
- Written down for each: stock imported, bills made, cash difference at each closing, GST summary compared by the shop's accountant, faults and how they were fixed.
- An industry may be advertised when its shops ran 14 days in a row without an unexplained cash or stock difference and the shop agrees in writing to be counted. Until then `INDUSTRY_PACKS_READY` stays off.

## 10. Risks

| Risk | What is done about it |
|---|---|
| Items priced above MRP stop selling on the day of the update | A list on the Items page, to be cleared before the update |
| An offer ends between the total shown and the payment | The app sends the total it showed. If it differs, nothing is saved and the new total appears |
| Average cost of very cheap units is rounded | Kept to a thousandth of a paisa. Stock adjustments, transfers and recipes still use whole paise |
| Offers across GST rates | Not possible until the accountant answers |
| Changing industry hides a module someone is using | Open work stops the change; the preview names every module |
| Public repository describes weaknesses | Make it private before any push |

## 11. Decisions still open

For the accountant, unchanged until answered: GST credit on expenses, where unclaimed GST sits, the account for customer advances, GST due on service advances, trade-in valuation and tax. New: how to tax a set or free item that mixes GST rates.

For the owner: which shops will pilot, and whether a further change of industry should ever be charged for.
