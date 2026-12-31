# Stage 1: what is still missing on GST

As of 31 December 2026, after branch `fix/gst-unregistered-shops`. Reasons and sources: [legal rules](STAGE_1_GST_LEGAL_RULES.md). Steps: [plan](STAGE_1_GST_IMPLEMENTATION_PLAN.md).

## Postponed by the owner

| Gap | What the app does today | Risk for a shop | Plan |
|---|---|---|---|
| **Supplier under composition** | Knows only "GSTIN" or "no GSTIN". Such a supplier has one, so the item's GST rate is suggested | If the user does not set the rate to 0, credit is booked that does not exist. With 0% the receipt is right (tested) | Step 2 |
| **Tax of the paper bill** | The rate comes from the item, not from the bill | Books and bill can differ | Step 2 |
| **Confirmed or waiting credit** | Counts credit on the day of the purchase | The GST summary can show less to pay than the portal, for example when the supplier has not reported the bill | Step 3 |
| **Reverse charge** | Purchases do not know it | The most common case is shop rent paid by a registered shop to a landlord without registration. The app neither calculates nor reports this tax | Step 4 |
| **Discount after the sale** | No credit note without returned goods | The shop must do it outside the app | Decision 6 |
| **Old records** | Unchanged | See [the review](STAGE_1_HISTORICAL_GST_REVIEW.md) | Accountant |
| **Rates with dates** | Fixed in the program | A new rate needs a new version, also of the phone app | Step 5 |
| **The shop's own GSTIN on a bill** | A reprint shows today's GSTIN | An old bill can carry a number that did not exist then | Step 6 |

## Known limits of this branch

1. **Shoes and clothes from ₹2,625.01 to ₹2,950 with GST included.** The law gives no clean answer. The app still charges 18%, and the item form now says so. It does not refuse the price.
2. **HSN outside shoes and clothes.** The form gives a notice. The user decides. Items that already exist are not checked.
3. **The purchase price of an item stays before GST**, because it fills in the next bill, where GST is added. For a shop without a GSTIN that means: until the first purchase is received, and for opening stock entered at that price, the cost used is without GST.
4. **Expenses of the whole business**, with no branch chosen, count as registered if the company or any branch has a GSTIN.
5. **A shop under the composition scheme itself** has a GSTIN, so the app treats its purchases as credit. By law it gets none. The app cannot record that a business is under composition.
6. **A business that registers later** gets no help with credit for the stock on hand.
7. **Goods given away, lost or used privately, and businesses with exempt sales:** credit is not reduced by itself.

## Reverse charge was not touched

- No purchase is treated as reverse charge because the supplier has no GSTIN. A test checks this for shops with and without registration.
- The new mark on a receipt has two values, credit and cost. Reverse charge can be added later as a value or table of its own, without changing receipts made now.
- The existing choice on freight invoices of a transport business is unchanged.

## Questions for the accountant

1. Prices with GST included between ₹2,625.01 and ₹2,950: which rate, and on what basis?
2. Is a discount on the whole bill shared over the items by value when deciding the ₹2,500 limit?
3. Do packing and delivery charges count towards the ₹2,500 of a pair?
4. Does a discount after the sale ever change the rate of the original bill?
5. Which rule holds for a credit note issued since 1 November 2026 for an earlier sale?
6. Which reverse charge cases matter for our trades, with notification numbers and dates?
7. Has the CGST (Amendment) Bill 2026 received assent, and which parts start on 1 April 2027?
8. May credit that is not yet in GSTR-2B stand in a separate "waiting" account?
9. **New:** a shop without a GSTIN that booked credit before this correction: is one journal on today's date enough, or must earlier accounts be opened again?

## Suggested next step

Step 6, the shop's GSTIN stored on each bill. It is small and stops the question from growing with every new bill. Then step 2. Each needs its own approval.
