# Test results

Run on 27 December 2026 on the development computer with PostgreSQL 18. **No test touched the live system, no email was sent, and no real payment was made.**

## Totals

| What | Passed | Failed | Skipped |
|---|---|---|---|
| Server, complete | 852 | 0 | 3 |
| Website, unit | 115 | 0 | 0 |
| Shared rules | 121 | 0 | 0 |
| Phone app | 244 | 0 | 0 |
| Browser, complete | 92 | 0 | 0 |
| Browser tests of the version that is live now, on an upgraded database | 74 | 0 | 0 |

Types and lint are clean for server, website and phone. The package check shows no high or critical weakness (6 moderate).

**Skipped:** two speed tests that run only on request, and the job queue on Redis, which GoDevsFlow does not use. The speed test for packs and dealers was run by itself (below). The older one with many items was not run again.

## What the first complete browser run found

Six tests failed the first time. Five were tests that still expected the old plans or old wording, or a helper I had stopped too early. **One was a real fault:** after saving the billing settings, the settings page went blank until it was loaded again. It is corrected on the server and on the website, each with a test. Then the complete run passed.

**The first run on GitHub found one more, older than this work:** in the TeamGoDevs console, a click on "Save settings" in the very moment the seller form appears failed with an error. Nothing wrong was saved. It is corrected, with a test that failed every time before.

**The second run found one in the new photo window:** in development mode, the preview of a chosen photo stayed empty. The finished website was not affected. It is corrected, with a test.

## Plans

| Case | Result |
|---|---|
| Present Growth customer who agreed on ₹2,499, after "Give additions" | Same price, period and limits; no new bill; renewal again at ₹2,499; price lists and orders work after switching the module on |
| New Growth customer | ₹1,999, has them too |
| Growth calls a dealer function directly | Refused |
| Professional not published | Not shown and cannot be bought |
| Professional published | Shown with its price and limits, bought like the others, dealer functions open |
| Back to Growth | Dealer functions refused, the records stay |
| Enterprise | No price and no checkout |

## Dealers

| Case | Result |
|---|---|
| Quotation, order, credit approval, delivery in parts, back order, goods back | Stock, dues, books and tax agree after every step |
| Same request twice, or two at once | Booked once |
| Price of the counter, order and quotation | The same |
| Price change that needs approval | The old price counts until then |
| Another business, or a person of another branch | Refused |

## Photos and expiry notices

| Case | Result |
|---|---|
| Several photos at once, order, first photo, removal | Works on the web and in the phone app. Old photos stay |
| Wrong type, more than eight, another business | Refused, and no file is left behind. Files that are too big are refused by the shared storage part, which has its own test |
| Expiry job run again on the same day, or twice at once | No second notice and no second email |
| Sending the email | Goes through the same queue as every other email, which tries again after a failure. That queue has its own tests; a failing expiry email was not tried separately |
| Expired batch with a notice sent | Still cannot be sold |

Files went to test storage and emails to a test mailbox. The real Sevalla storage and Brevo were not used.

## Speed

One business with 2,000 styles in 60,000 sizes, 40,000 bills, 10,000 batches and 300 dealers, and a second one of the same size beside it. Nine requests each, on the development computer. Live runs on smaller free servers and will be slower.

| Screen or report | Typical | Slowest |
|---|---|---|
| One dealer | 19 ms | 34 ms |
| Sales orders | 15 ms | 16 ms |
| Back orders | 164 ms | 211 ms |
| Seven dealer reports | 15 to 131 ms | 161 ms |
| Stock ageing | 692 ms | 1,087 ms |
| Batches of 90 days | 379 ms | 498 ms |

The list of batches is 10 MB when a shop has 10,000 of them at once. A normal dairy shop has far fewer; for a very big one the list needs pages.

## Migration

On a demo database with 20 businesses, 4,570 bills and 28,339 journal lines: only 8 new empty tables and the list of migrations differ. Bills, journal, subscriptions and plans have the same content as before.

## Not tested

- A real iPhone and a real Android phone. The phone screens were looked at in an iPhone simulator.
- A real shop.
- Real storage, real email and real payments with the new functions.
- Both new migrations together on a fresh copy of live. That is step 4 of the [release](03-RELEASE-RUNBOOK.md).
