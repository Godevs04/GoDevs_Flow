# Stage 1: decisions needed on GST

For the owner, with the accountant. Nothing here has been built. Reasons and sources are in [the legal rules](STAGE_1_GST_LEGAL_RULES.md), the work is in [the plan](STAGE_1_GST_IMPLEMENTATION_PLAN.md).

## Decisions for the owner

### 1. Shoes and clothes priced from ₹2,625.01 to ₹2,950 with GST included
For these prices the rule contradicts itself. At 5% the value before GST is above ₹2,500, which calls for 18%. At 18% it is not above ₹2,500, which calls for 5%. The app charges 18%.

**Recommendation:** keep 18% until the accountant answers, and show a notice when such a price is entered: "₹2,625 or less, or more than ₹2,950, avoids the question." Charging 18% costs the shop more tax. Charging 5% risks a demand later.

### 2. Shops without a GSTIN
When their supplier charges GST, the app books that tax as money to get back. They cannot get it back. For shoes at ₹1,000 plus ₹50 GST the cost should be ₹1,050, not ₹1,000.

**Recommendation:** correct this first. It is a small change with one database column. Profit figures of these shops will fall to the true amount.

### 3. Kind of supplier
The app sees only "GSTIN" or "no GSTIN". A supplier under the composition scheme has a GSTIN but may not charge GST.

**Recommendation:** add regular, composition and not registered, each with a start date, and let the user confirm the GST amount on the paper bill.

### 4. When a purchase counts as credit
Today it counts at once. By law the supplier must have reported it, the goods must be there, and the tax must be paid.

**Recommendation:** show "waiting" and "confirmed" separately. Users mark bills or upload their GSTR-2B file. Start it per shop, from a chosen month. No paid connection to the GST portal.

### 5. Reverse charge
The app has none for purchases. The most common case for our shops is rent paid to a landlord without GST registration.

**Recommendation:** build it after 2, 3 and 4, starting with shop rent. The user always chooses it. The app never assumes it. Until then, the user guide should say that the app does not handle it.

### 6. Discounts given after the sale
The app has no credit note without returned goods. The rules became simpler on 1 November 2026.

**Recommendation:** postpone, unless wholesale customers ask for it.

### 7. Old records
**Recommendation:** change nothing. Offer each shop a list of purchases and bills to check with their accountant.

### 8. Order of work
**Recommendation:** small corrections and decision 2 first, then the GSTIN stored on each bill, kinds of supplier, rates with dates, credit in stages, reverse charge. Each is its own merge request. Each database change needs its own approval.

## Questions for the accountant
1. Prices with GST included between ₹2,625.01 and ₹2,950: which rate, and on what basis?
2. Is a discount on the whole bill shared over the items by value when deciding the ₹2,500 limit?
3. Do packing and delivery charges count towards the ₹2,500 of a pair?
4. Does a discount after the sale ever change the rate of the original bill? We assume it does not.
5. Which rule holds for a credit note issued since 1 November 2026 for an earlier sale?
6. Which reverse charge cases matter for our trades? Please approve the list with notification numbers and dates.
7. Has the CGST (Amendment) Bill 2026 received assent, and which parts start on 1 April 2027?
8. In the books, may credit that is not yet in GSTR-2B stand in a separate "waiting" account?

## What does not need a decision
- 5% up to ₹2,500 a pair and 18% above, by the value before GST, is confirmed by official texts.
- An ordinary purchase from a supplier without registration gives no credit and is not reverse charge.
- An issued bill keeps its rate, and a return uses it.

These three are in merge request 20.
