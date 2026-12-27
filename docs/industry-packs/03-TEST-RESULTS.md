# Test results

Run on 27 December 2026 on the development computer, with PostgreSQL 17 and 18. No test touched the live system.

## 1. Totals

| What | Passed | Failed | Skipped |
|---|---|---|---|
| Server, complete | 822 | 0 | 3 |
| Website, unit | 99 | 0 | 0 |
| Shared rules | 121 | 0 | 0 |
| Phone app | 232 | 0 | 0 |
| Browser, complete | 85 | 0 | 0 |
| Types and lint of server, website and phone | clean | | |

**Skipped:** two speed tests that run only on request, and the job queue on Redis, which GoDevsFlow does not use. The speed test of the packs was
run by itself (section 6). The older speed test with many items was not run again for this work.

Everything was run completely again after the plan decision of 27 December 2026. The results of the checks on GitHub are in the merge request.

## 2. One business and another

| Check | Result |
|---|---|
| A second business tries 25 reads and changes on items, lists, orders, quarantine, batches, returns, transfers and mixes of the first | All refused; nothing changed |
| The same in the browser, for a shoe shop and a dairy shop | Refused |
| A person of one branch | Sees only that branch; of other branches only the name |

## 3. Plans

| Case | Result |
|---|---|
| Starter | Price lists and sales orders refused on every direct call; a price list left on a customer has no effect |
| Growth | Price lists, dealer prices and sales orders work |
| From Growth to Starter, or to another trade, with an open sales order | Waits until the order is delivered, closed or cancelled |
| A trade without a wholesale part | Is not told that it gains or loses these functions |
| A function is agreed for one business, whatever its plan | Works for that business |
| Suspended, cancelled, or trial over | Every new address refused, reading too; the account stays open so the owner can pay; after paying everything is back |
| Trade not opened by TeamGoDevs | Not offered, and a direct request is refused |
| Business of another trade | Keeps its trade and settings |
| Person without the right | Refused, for example deciding on quarantine or seeing cost |

## 4. Stock and books

| Check | Result |
|---|---|
| Size exchange UK 8 for UK 9 | Both sizes right; the old bill unchanged; the difference is right both ways |
| Ordered 5, 10, 20, 15, 10; delivered 5, 10, 18, 15, 8 | Only what came is in stock; 2 and 2 stay open |
| Part of a batch back to the supplier, part written off | Stock, supplier account and books agree |
| Transfer with a missing pair | Written off with a record; the total is right |
| Two deliveries of one order at the same moment | Never more than was ordered |
| The same request twice | Booked once |
| Expired, recalled or kept-back goods | Not sold, not even when chosen by hand |

## 5. From beginning to end

| Story of the brief | Where it was run |
|---|---|
| ABC Footwear: styles, order by size, part delivery, sale, exchange, transfer, reports | Server and browser |
| ABC Footwear Wholesale: price list, order, held stock, two deliveries, credit limit | Server and browser |
| Fresh Dairy Store: packs, two batches, earliest first, stop, recall, back to supplier | Server and browser |
| Several businesses | Server and browser |
| An existing business | All older tests, and the rehearsal in section 7 |

The phone screens were tested with automatic tests and looked at in an iPhone simulator. **Not done:** a real iPhone, an Android phone, and a trial with a real shop.

## 6. Speed

A shoe shop with 2,000 styles in 60,000 sizes, 40,000 bills and 10,000 batches, on the development computer:

| Screen or report | Milliseconds |
|---|---|
| List of styles | 33 |
| One size in all styles | 62 |
| Size table | 11 |
| Batches that expire in 90 days | 286 (before: 18,023) |
| Trace of a batch | 16 |
| Quarantine, transfers | 5 |
| Reports: sizes, colours, size curve | 280, 275, 302 |
| Reports: margins, wholesale and retail, batches, bought and sold | 190, 48, 149, 161 |
| Report: age of stock | 650 |

The free server is slower than this computer, so live times will be longer. They have not been measured.

## 7. Rehearsal of the live migration

On a copy of the live data: the migration ran without an error. 282 tables with 131,060 rows have the same counts and checksums before and after; only the
list of migrations grew from 21 to 22. Afterwards there are 288 tables, and the 6 new ones have row security.

**Way back.** The version that is live today was run with its own tests on the new tables. All pass except one, which compares the tables with that older code
and must differ. During that run five other tests failed because two test runs shared one database and it ran out of connections. The files concerned were run
again alone, twice, and all 68 tests passed.

**Backup.** The drill that makes a backup, restores it and compares it passed (13 of 13).

## 8. Faults found by testing, all fixed

1. The batch list and the age-of-stock report became very slow in large shops.
2. A style with sizes was shown as out of stock although its sizes were there.
3. The list of styles on the phone counted sizes instead of styles.
4. New item codes could meet a code that came in with a list.
5. The button of the import said "styles" where it meant sizes.
6. The days until an expiry date were one too few: a pack that ends today was shown as "Expired 1 d ago". It is still sold on its last day, and now the list says so. **The live version has this fault today.** Only the words were wrong; selling and blocking were right.
7. On a goods receipt the small words "Packed" and "Expiry" covered the top of the date. The live version has this for "Expiry".
