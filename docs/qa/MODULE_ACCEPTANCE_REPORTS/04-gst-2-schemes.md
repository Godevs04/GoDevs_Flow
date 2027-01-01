# GST step 2, composition and trades without credit: acceptance report

1 January 2027 · branch `gst/2-composition`, on top of request 40 · gaps L2 and L3

**Asked of the owner:** accept / do not accept.

## Why

- A shop under the composition scheme may not charge GST. With a GSTIN entered, our program printed GST on its bills.
- A restaurant, a salon or hotel rooms at 5% may take no credit. Our program booked the GST they paid as credit, so tax and cost looked too low.

**Nothing changes for an existing business.** Each one starts as "Regular", which is how the program treated all of them.

## What is new

Settings → Organisation has the choice **GST scheme**, with the day from which it counts.

| Scheme | Bills | GST paid |
|---|---|---|
| Regular | Tax invoice with GST | Kept apart from the cost, as before |
| Regular, at a rate without credit | Tax invoice with GST | Cost. A purchase can say "only goods that I sell on as they are"; then its GST is kept as credit |
| Composition | **Bill of supply**, no GST, with the words of rule 5(1)(f) at the top | Cost |

- Under composition, a bill, preview, quotation, order or online order for another state is refused.
- Each bill keeps the scheme it was made with. Later prints, shares and credit notes follow the bill, not today's setting.
- The date of the supplier's bill decides which scheme counts for its GST.
- The GST summary shows the total of the bills of supply on its own, not as sales at 0%.
- Website and phone app both print, share and ask the same. The scheme itself is changed on the website, like the GSTIN.

## Decisions taken

1. **One scheme for the whole business,** because the law wants one choice for all registrations of one PAN.
2. The tax on the turnover (CMP-08, GSTR-4) is **not** worked out. The screen says so.
3. The credit on stock when a business enters or leaves the scheme (ITC-03, ITC-01) is **not** worked out. The screen says: ask your accountant.
4. Shared costs of a trade without credit stay cost. That is the safe side: no credit is shown that may not exist.
5. The limits of turnover are not checked, and nothing stops a change in the middle of a financial year.

## Tests

| Set | Result |
|---|---|
| Server, whole suite | 1,081 passed, 0 failed, 3 skipped (two speed measurements and one that needs Redis; they run only on request) |
| Browser, whole suite on fresh data | 119 passed, 0 failed, 3 skipped (mail link and two payment tests need outside services) of 122 |
| Website units | 135 passed |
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

**Before the release:** compare the wording on the bill with the official text of rule 5. It was read in a [reproduction](https://www.cggst.com/uploads/document/1753861825-rule-5.pdf), because the official text could not be opened.

## Release

1. Verified backup of live.
2. Migration `20270105090000_gst_scheme`: one new type, three new columns. No figure, bill or journal changes.
3. Then merge. **The new server does not work without the migration.**

**Way back:** the earlier program ignores the columns. But a business that chose composition would print GST again, so look for those first.
Merge, database step and publishing wait for the owner.
