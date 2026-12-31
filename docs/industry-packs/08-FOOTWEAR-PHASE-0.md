# Footwear: what is there, before any change (31 December 2026)

Read from the code of `main` (47b3096) and tried on a local copy with made-up data. No code was changed during the audit.
"Connected" means the function was followed through to stock, bill or books, not only found as a screen or a table.

The brief names the settings `retail_wholesale` (Footwear) and `retail_only` (Dairy). The code has no such settings. A trade has a
pack of words, roles, modules and reports, and what a business may do is decided by its plan.

| Feature | Existing | Partial | Missing | Evidence |
|---|---|---|---|---|
| Style: name, brand, category, collection, group, description, article number, season, upper, sole | Yes | | | `packages/shared/src/industry/details.ts`, `pack-footwear` tests |
| Active and archived styles | Yes | | | `catalog.routes.ts` |
| Each size an item with its own SKU, barcode, MRP, price, cost, tax and stock | Yes | | | Unique codes are enforced by the database; tried |
| Colour and size | Yes | | | Size table on web and phone |
| Width | | Yes | | Works as a further attribute in the size table, stock, receiving, billing and exchange (tried on both plans). No field of its own, no test, and lost in the spreadsheet |
| UK, US, EU, CM | | Yes | | Comparison is shown as approximate and never used to order or exchange. Changing the system of a style that has sizes is accepted without a warning; the numbers stay |
| Bulk sizes, prices and codes; copy a style; carton mixes | Yes | | | `grid.routes.ts`, `packs.routes.ts` |
| Photos of a style and of a size, order, main photo, delete | Yes | | | Browser test in `p8-wholesale.spec.ts` |
| Spreadsheet import and export | | Yes | | Colour and size only. With widths, 4 of 9 rows were left out when a list was brought into another shop |
| Stock by size, branch and location, one ledger | Yes | | | Movements of a wide size add up to its stock; tried |
| Transfers, adjustments, counts, valuation, low stock | Yes | | | `inventory.routes.ts`, `operations` tests |
| Purchase orders by size, part delivery, returns to supplier, amounts owed | Yes | | | Growth. Starter receives goods without an order |
| Billing by scan or by size, discount and price rights, MRP limit | Yes | | | `p7-footwear.spec.ts` |
| Return and exchange with price difference | Yes | | | Server and browser tests; a wide 8 exchanged for a normal 8 |
| Price lists, sales orders with held stock and part delivery | Yes | | | In the code for Growth. **Not in the Growth plan on the live website** |
| Dealer classes, quantity prices, smallest order, back orders, dealer reports | Yes | | | Professional only, which is not on sale |
| Credit limits and amounts owed | Yes | | | Checked with every bill and delivery |
| Rights, separation of businesses and branches | Yes | | | Database rules and tests; seven kinds of record tried from another business, all refused |
| Limits of each plan | Yes | | | With the live Growth and Starter, the server refuses all five wholesale functions tried |
| Phone app: browse, scan, sizes, billing, receiving, transfer, exchange, photos | | Yes | | Built and covered by automated tests. **Not in any build on a phone yet, and never tried on a real one** |
| Import, copy, carton mixes and trade settings on the phone | | | Yes | Website only |
| Sign-up questions: retail or wholesale, branches, stock locations, size system | | | Yes | Every business starts with one branch and one store; the size system starts as UK and is changed in Settings |
| A way to set up one trial shop while Footwear is closed | | | Yes | The lock is for everybody or nobody |
| Trial in a real shop | | | Yes | Plan in [06-FOOTWEAR-PILOT.md](06-FOOTWEAR-PILOT.md); nothing done yet |

## Tests on 31 December 2026

| Tests | Result |
|---|---|
| Server, all | 854 passed, 3 skipped, on the second run |
| Server, first run | 3 failed. The test database had reached its limit of 100 connections and refused 21; no deadlock was logged. With a limit of 300 nothing was refused and nothing failed |
| Phone app | 244 passed |
| Website | 115 passed |
| Shared code | 122 passed |
| Browser: trades, footwear, dairy, wholesale | 21 passed |
| Browser: everything else | Not run |
| Real phones | Not run |

Database migration needed: none for the points above marked Existing. Effect of the audit on the live system: none.
