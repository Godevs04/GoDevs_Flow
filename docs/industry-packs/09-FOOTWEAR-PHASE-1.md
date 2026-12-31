# Footwear, phase 1: the catalogue (31 December 2026)

Two weak spots of the [audit](08-FOOTWEAR-PHASE-0.md) are put right. Nothing here is on the live system. No database migration is needed.

| Before | Now |
|---|---|
| The spreadsheet knew colour and size only. Of a list with two widths, 4 of 9 rows were left out in the next shop | A column **Width**, and `Option: Finish` for anything else a style differs by. All 9 rows arrive; the same file adds nothing twice |
| A style did not keep its size system. A new usual system in the settings gave old sizes another meaning | The style keeps its system from its first size on |
| A correction on the style did not reach its sizes | It goes to all its sizes, on web and phone. No number is converted, and the change is on record |
| One size could have another system than its style, also through a list | Refused, with the reason |

Not changed: plans, prices, rights, stock, bills, Dairy.

## Tests

| Tests | Result |
|---|---|
| Server, all | 861 passed, 3 skipped. 7 tests are new; 6 of them cover the changes above, one records that stock and exchange by width work |
| Phone app | 245 passed, one is new |
| Website, shared code | 115 and 122 passed |
| Browser, all 92 | 89 passed, 3 skipped: they need a mail catcher or a stand-in for Razorpay. Three failed first, on demo data that an earlier run had already changed, and held back four more; on new demo data all of them passed |
| Real phones | Not run |

One server run in between showed 8 time-outs. The computer had gone to sleep for 46 seconds in the middle of it.

## Still open

Sign-up questions for shoe shops; a way to let one trial shop in while the trade is closed; the shoe screens in a build for phones;
tests on a real Android phone and iPhone; the trial in a real shop.
