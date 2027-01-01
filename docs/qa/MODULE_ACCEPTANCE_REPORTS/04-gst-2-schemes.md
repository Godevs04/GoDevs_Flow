# GST step 2, composition and trades without credit: acceptance report

1 January 2027 · branch `gst/2-composition`, on top of request 40 · gaps L2 and L3

**Asked of the owner:** accept / do not accept.

## Why

- A shop under the composition scheme may not charge GST. With a GSTIN entered, our program printed GST on its bills.
- A restaurant, a salon or hotel rooms at 5% may take no credit. Our program booked the GST they paid as credit, so tax and cost looked too low.

**Almost nothing changes for an existing business.** Each one starts as "Regular", which is how the program treated all of them. The one change: services done on the spot for guests from another state, see below.

## What is new

Settings → Organisation has the choice **GST scheme**, with the day from which it counts.

| Scheme | Bills | GST paid |
|---|---|---|
| Regular | Tax invoice with GST | Kept apart from the cost, as before |
| Regular, at a rate without credit | Tax invoice with GST | Cost. A purchase can say "only goods that I sell on as they are"; then its GST is kept as credit |
| Composition | **Bill of supply**, no GST, with the words of rule 5(1)(f) at the top | Cost |

- Under composition, a bill, preview, quotation, order or online order for another state is refused. What counts is where the sale takes place: a haircut or a meal done here may be billed to a guest from another state.
- Under composition, goods cannot be sent to an own branch in another state.
- All GSTINs of the business must have one PAN. The owner confirms the conditions of the scheme, and the confirmation is kept.
- A bill of supply shows every field of rule 49 on every kind of print. No template can hide one. [Field by field](../../compliance/BILL_OF_SUPPLY_CHECKLIST.md)
- Each bill keeps the scheme it was made with. Later prints, shares and credit notes follow the bill, not today's setting.
- The date of the supplier's bill decides which scheme counts for its GST.
- The GST summary shows the total of the bills of supply on its own, not as sales at 0%.
- Website and phone app both print, share and ask the same. The scheme itself is changed on the website, like the GSTIN.

## Corrected after the owner's review on 1 January 2027

| Was | Now |
|---|---|
| Any customer from another state was refused | The place of the sale decides |
| A branch with another PAN was possible | Refused |
| Transfers to an own branch in another state were possible | Refused |
| Address, GSTIN, HSN code and signature followed the template; receipts had no HSN code and no space to sign | Always printed on a bill of supply |
| The words of the law stood under the heading on direct print and phone | First line everywhere |
| Credit note named the first bill without its date | With its date |
| "The tax on your turnover is not worked out here" | Says that the business **still has to pay it**, how and by when |

**This also corrects a fault of shops that charge GST.** Salons, restaurants and clinics billed IGST to guests from another state. They now bill CGST and SGST. The total stays the same, old bills are not touched. **This changes new bills of existing businesses,** unlike the rest of this request.

## Decisions taken

1. **One scheme for the whole business,** because the law wants one choice for all registrations of one PAN.
2. The tax on the turnover (CMP-08, GSTR-4) is **not** worked out. **The business still owes it,** and the screen says so.
3. The credit on stock when a business enters or leaves the scheme (ITC-03, ITC-01) is **not** worked out. The screen says: ask your accountant.
4. Shared costs of a trade without credit stay cost. That is the safe side: no credit is shown that may not exist.
5. The limits of turnover are not checked: the owner confirms them. Nothing stops a change in the middle of a financial year.
6. A bill with a service done here **and** goods follows the customer's address, as before. Under composition the program asks for two bills.

## Tests

| Set | Result |
|---|---|
| Server, whole suite | 1,088 passed, 0 failed, 3 skipped (two speed measurements and one that needs Redis; they run only on request) |
| Browser, whole suite on fresh data | 119 passed, 0 failed, 3 skipped (mail link and two payment tests need outside services) of 122 |
| Website units | 137 passed |
| Shared rules | 161 passed |
| Phone app | 268 passed |
| Types, style, SQL copies, API description, website build | clean |
| Looked at | Settings, purchase and bill of supply on the website; the first two also on phone size |

**Found and corrected on the way**
- Bills of supply first appeared as 0% sales in the GSTR-1 view.
- A new general wording hid the reason from shops without a GSTIN. The page now names the real reason.

**Two old tests repaired, not weakened**
- `launch-support.test.ts` looked for "1234" in a mail that holds a random link, and now and then found it there by chance. It now looks for a word that cannot occur by chance.
- `p15-moving-in.spec.ts` pressed a button a moment before the page had changed its step. It now waits for the step. This caused the one failed check of request 38.

**Not tested:** a real phone, a real composition shop, the hosted server.

**The wording was compared with the official text** of rules 5 and 49 and section 10 on 1 January 2027. Open points are in the [checklist](../../compliance/BILL_OF_SUPPLY_CHECKLIST.md), part 4.

## Release

1. Verified backup of live.
2. Migration `20270105090000_gst_scheme`: one new type, three new columns. No figure, bill or journal changes.
3. Then merge. **The new server does not work without the migration.**

**Way back:** the earlier program ignores the columns. But a business that chose composition would print GST again, so look for those first.
Merge, database step and publishing wait for the owner.
