# How each trade works, and what the program must do

State of 31 December 2026. First versions, written from our code, public pages and the trade papers. **None has been checked with a real shop.** A specification is final only after a talk with at least one shop, and no trade is built or opened from this paper without the owner's yes.

Marks: ✓ works today · ◐ works in part · ✗ missing. IDs lead to the [tracker](COMPETITIVE_FEATURE_TRACKER.md).

## The day of every shop

1. ✓ Open the till, count the cash.
2. ✓ Sell: scan, discount, offer, payment, bill. ◐ Points and store credit cannot be used (POS-14).
3. ✓ Take goods back or exchange them; stock, money and books follow.
4. ✓ Order, receive, pay the supplier. ◐ Freight is not part of the cost (BUY-12).
5. ✓ Close the till. ◐ A difference does not reach the books (POS-20).
6. ◐ Give the accountant the month: sums yes, portal files no (ACC-24).

Everything below comes on top of this.

## 1. Footwear (open)

| Step | State |
|---|---|
| Style with colours and sizes (UK, US, EU, cm), width, own code for each pair | ✓ |
| Receive cartons with a fixed mix of sizes; note missing pairs | ✓ |
| Sell a pair, find the size in another branch | ✓ |
| Exchange a size at the same or another price | ✓ |
| GST by price of the pair | ✓ |
| Dealers: price list, order by size, part delivery | ✓ built, in no plan on sale (IND-04, IND-08) |
| Season, end-of-season sale, which sizes are broken | ◐ ✗ IND-05, IND-21 |
| Salesperson and commission | ✗ POS-29, IND-11 |

**Accept when:** a shop works two weeks with it; stock by size agrees with a hand count; bills around 2,500 have the right rate; Android and iPhone are tried. Checklist: [pilot](../industry-packs/06-FOOTWEAR-PILOT.md).

## 2. Dairy and packaged food (open)

| Step | State |
|---|---|
| Receive with batch and dates, quickly for many items | ✓ |
| Sell what expires first; warn before the date | ✓ |
| Take expired and damaged goods out, with a reason and value | ✓ |
| Keep a batch back or recall it | ✓ |
| Milk collection, fat and SNF price, rounds | Not planned (IND-07) |

**Accept when:** a shop finds every batch on its shelf in the program, and an expired pack cannot be sold.

## 3. FMCG, general store and supermarket (supermarket open)

| Step | State |
|---|---|
| Buy in cases, sell in pieces | ✓ |
| MRP limit, offers, combos | ✓ |
| Loose goods by weight, code from the scale | ◐ one form of code (ITM-07) |
| Print without a window, at the speed of a queue | ◐ POS-17 |
| Go on when the internet is away | ✗ POS-26, needs its own design first |
| Reorder by sales of each branch | ◐ STK-09, STK-10 |

**Accept when:** a cashier bills 20 items in the time of the old till, and a day of 300 bills adds up.

## 4. Apparel and garments (open)

As footwear, plus alterations (✓). Missing: season (IND-20), clearance (IND-21), gift vouchers (IND-23), outside tailoring (IND-22, later).

**Accept when:** as footwear, with one alteration from order to pick-up.

## 5. Electrical, electronics and mobile phones (open)

| Step | State |
|---|---|
| Serial number or IMEI at receipt and at sale | ✓ |
| Warranty card, repair, claim with the supplier | ✓ |
| Phone with case as one set | ✗ POS-42 |
| Old phone in payment | ✗ POS-41. GST on used goods needs the accountant |
| Installation at the customer's home | ◐ as a service job, not linked to the sale |

**Accept when:** any serial number shows its whole life: bought, sold, repaired, returned.

## 6. Pharmacy (general setup)

| Step | State |
|---|---|
| Batch, expiry, first to expire goes first | ✓ |
| Prescription for scheduled medicines at the till | ✓ |
| Register of prescriptions on the screen | ✗ IND-26, the server part exists |
| Same medicine of another maker | ✗ IND-26, the server part exists |
| Return to the supplier before expiry, recall | ✓ |

**Before anything else:** a check of the law on medicines. **Accept when:** a pharmacist confirms the register.

## 7. Lifestyle, cosmetics, jewellery

Cosmetics and fashion jewellery need only a prepared setup: batches, shades as variants, offers, points (CRM-09). **Gold jewellery is another business** (weight, purity, making charge, rate of the day, hallmark) and is not planned.

## 8. Hardware, paints and building materials (general setup)

Works today: units, sizes, credit customers, quotations, delivery notes. Not studied: paint mixing by shade, cut lengths, rate contracts with builders. **Next step:** talk with one shop.

## 9. Food and beverages (built, not on sale)

Works in the code: tables, kitchen tickets, recipes, food cost, split bill. Missing: kitchen printers, delivery platforms, phone screens for waiters. **Proposal:** leave closed.

## 10. Auto parts

Shop: which part fits which vehicle is missing completely; this is the heart of the trade. Workshop: built, not on sale. **Proposal:** late, and only with a shop that helps.

## 11. Wellness and salon (built, not on sale)

Works in the code: calendar, services, packages, memberships, commission. Missing: calendar on the phone (IND-30), reminders by message (CRM-08).

**Accept when:** a week of appointments runs without a paper book.

## 12. Wholesale and distribution (built, in no plan on sale)

| Step | State |
|---|---|
| Dealer with class, price list, credit limit | ✓ |
| Order, stock kept, part delivery, back order | ✓. A confirmed order cannot be changed (IND-08) |
| Collect and pack from a list | ✗ POS-40 |
| Dispatch with delivery note, proof of delivery | ✓. The e-way number is typed (ACC-28) |
| Stop on late dues, not only on the limit | ✗ CRM-05 |
| Visits by day and area, sales from the van | ✗ IND-12, IND-13 |
| Schemes and claims with the company | ✗ IND-14 |

**Accept when:** one dealer order goes from the phone to the paid bill, with a part delivery and a return, and stock, dues and books agree.

## 13. Manufacturing (basic, not on sale)

Works in the code: parts list of one level, work order, issue, output, rejects, checks, cost. Missing: several levels and planning (IND-40), capacity (IND-41), tracing of batches (IND-42), outside work (IND-22). **Proposal:** begin with outside work for shoes and clothes, only when customers ask.

## How a specification becomes a module

A talk with a shop, then the 26 steps of the [module gate](../qa/MODULE_ACCEPTANCE_REPORTS/README.md), one module at a time.
