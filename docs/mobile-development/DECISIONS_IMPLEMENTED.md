# Owner's decisions, built

Decisions of 23 December 2026. Everything is on this computer only: nothing is committed, pushed or deployed.

| Decision | State |
|---|---|
| Barcode services | Compared in [Barcode providers](BARCODE_PROVIDERS.md). None switched on, nobody contacted |
| Compulsory purchase orders | Built: server, web, phone |
| Bill photos in Starter | Built: server, web, phone |
| One delivery, one receipt | Built: server, database, web, phone |
| Customer's bills by branch | Built: server, web, phone |
| Speed with a large catalogue | Measured with 50,000 items, slow and failing requests corrected |

## One delivery, one receipt

The server compares a new receipt with the supplier's earlier ones and saves nothing if one looks the same:

| Looks the same when | Example |
|---|---|
| The bill number matches, in any branch, and either the financial year does too or the earlier one was entered in the last 60 days. Capitals, spaces, marks and leading zeros do not matter | `INV-0042` and `inv 42` |
| The same items and counts arrived at the branch within 48 hours, and at least one of the two has no bill number | Two people unload one van |
| The same order was received within 24 hours, sharing an item | Two people open one order |

The person sees those receipts and chooses: it is the same delivery, or it is another one and why. The reason goes into the audit log. Cancelled receipts do not count.

**Not blocked:** the same number from another supplier, the same number in a later financial year, a different bill, and a bill delivered in two loads once it is confirmed.

**At the same moment:** receipts of one supplier are saved one after the other, so the second person's check sees the first receipt. A unique index in the database stops a second copy of a bill even if that check failed. A resent request returns the receipt already saved.

**Not caught:** the same goods entered twice with two different bill numbers.

Produce bought from farmers follows the goods rule, also when two people type the same farmer's name.

## Compulsory purchase orders

Settings, "Goods come in only against a purchase order". Off for everyone, existing businesses included. When on, the server refuses a receipt without an approved order and items that are not on it. Produce bought from farmers, opening stock, stock adjustments and imports are not deliveries against an order and are not affected. Free goods above the ordered count are accepted. A plan without purchase orders cannot switch it on.

## Bill photos

JPEG, PNG or WebP on a receipt, for people who may receive goods. The limits are 6 photos per receipt, 5 MB each, and 2 GB per business without the Documents module; removed photos count, because their files are kept. Nothing else of the Documents module opens. The limits are server settings: `RECEIPT_PHOTOS_PER_RECEIPT`, `RECEIPT_PHOTO_MAX_MB`, `RECEIPT_PHOTOS_TOTAL_MB`.

## Customer's bills by branch

The page, statement and payments are limited on the server, so a direct request gets the same. The total owed stays visible, because the customer owes it to the business and credit limits depend on it. The screens say when figures cover some branches only.

## Speed

One business with 50,000 items in a database of 150,000, on the development computer, typical time in milliseconds:

| Request | Before | After |
|---|---|---|
| Item list, first page | | 84 |
| Item list, last page | | 325 |
| Search, one common word | | 117 |
| Search, two words | Found nothing | 108 |
| Barcode | | 6 |
| Brands | 79 | 34 |
| Low stock in the item list | Error | 353 |
| Items above MRP | Error | 69 |
| Stock list | Error | 456 |
| Low stock in the stock list | Error | 503 |
| Stock value | Error | 573 |
| Home page figures | | 273 |

An empty "before" means the request already worked and was not the problem. The errors began at about 32,000 items; a test with 70,000 items now guards against them. A production server will give other times. Repeat with `ITEMS=50000 npx vitest run test/items-speed.test.ts --silent=false` in `apps/api`.
