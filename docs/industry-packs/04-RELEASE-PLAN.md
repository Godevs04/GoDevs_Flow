# Release plan

> **Newer decisions of 27 December 2026 come first:** Professional goes on sale, advanced wholesale belongs to it, and both migrations are released together. Use the [release runbook](../professional-wholesale/03-RELEASE-RUNBOOK.md). The parts below that say otherwise (sections 1, 4 and 6) are kept as a record.

Nothing below has been done on the live system. Each step marked **yes needed** waits for your explicit yes.

## 1. Live migration

There is one additive migration, `20261231090000_footwear_dairy_foundation`. It must reach the live database **before** the code does, because Render
starts the new server by itself as soon as something is merged into main.

| Step | What | Yes needed |
|---|---|---|
| 1 | Merge request 11 (small phone fixes) first; this branch stands on top of it | Yes |
| 2 | Push this branch, open its request, wait until the checks on GitHub pass | Yes |
| 3 | Take a fresh backup with `scripts/db-backup.mjs`, restore it into an empty local database and compare the rows of every table | Yes |
| 4 | Run the migration on that restored copy; all row counts and checksums must stay the same | |
| 5 | Run the migration on live with `scripts/hosted-db.mjs`, which also sets the row security of the new tables | Yes |
| 6 | Check on live: 22 migrations, 288 tables, the 6 new tables with row security, same row counts as in the backup | |
| 7 | Merge. Render and Vercel publish by themselves | Yes |
| 8 | Check the health address, sign in, open a bill, the stock and one report | |
| 9 | Later: a new phone build. The app in the stores keeps working with the new server | Yes |

The rehearsal of steps 3 and 4 with a copy of the live data went well (see 03, section 7). It must be repeated with the fresh backup.

## 2. Way back

**The code.** Go back to the last version in Render and Vercel. The version that is live today was run with its own tests against the new
tables, and it works.

**The tables.** Leave them. They are empty or hold defaults and disturb nobody. Removing them would delete data and is not planned.

**One caution.** Once somebody has used the new steps, the old version meets states it does not know: transfers that are asked for, agreed or
refused, and stock held for an order or kept in quarantine. Before going back, count these rows; if there are any, finish them first or fix
the fault with a new version instead.

**The data.** Restoring the backup is the last resort, because everything entered after it would be lost.

## 3. Release notes

**For everybody**
- Transfers between branches can be asked for, agreed, sent and counted. The direct transfer is still there.
- Goods can be put into quarantine and are then not sold until somebody decides.
- A batch can be stopped or recalled, with the list of customers who bought it.
- Returned goods get a state: good, damaged or to be checked.
- Refused goods can be noted when a delivery arrives.
- The list of items can be downloaded.
- The batch list and the age-of-stock report are much faster in large shops.
- The list of batches counts the days until the expiry date correctly; before, it was one day early.

**For shoe shops and for dairy and packaged food shops (when opened)**
- Size tables, usual mixes, import with sizes, exchange for another size, and reports by size and colour.
- Shelf life, net content, price for a kg, and a check of the remaining days when goods arrive.

## 4. Settings and environment

No environment variable is new or changed. No new package is needed at run time. No price and no limit was changed.

**Plans.** By your decision of 27 December 2026 Growth includes price lists, dealer prices and sales orders, at the present ₹1,999 a month or
₹19,990 a year. Starter does not. Professional stays hidden and got nothing new.

- The code only knows the rule. The plan record on live is **not** changed by it: until you say yes, Growth customers on live do not have the two functions.
- To open them, the live plan record of Growth gets the two switches. New subscriptions then have them. Existing customers keep their own
  copy of the plan and get them only if you also press "give to present customers" for the plan. Their price does not change either way.
- "Advanced wholesale" for Professional is not defined yet, and nothing like it is built. Everything built here, quantity steps and the smallest order too, counts as basic.
- The pricing page of the website does not mention the two functions yet. It should do so only after the plan record on live has them.

## 4a. What could behave differently for shops that are live today

Nothing has to be changed by anybody, and no old address was removed. These differences can be noticed:

| What | Difference |
|---|---|
| Days until an expiry date | One more than before, because the last day counts. Lists by days include the same batches |
| Stock list | A style that only groups its sizes is left out when it has no stock of its own. The sizes are listed as before |
| Transfers | Three new states: asked for, agreed, refused. The phone app that is out now shows such a transfer under "All" but has no button for it |
| Batches | A batch that was stopped or recalled cannot be sold, also not by the older phone app |
| Returns | The rules of a shop start empty (no limit, no inspection), so nothing is refused until a shop sets them |
| Roles | New rights for quarantine, orders and price lists. New businesses get them. Existing businesses keep their roles as they are until an owner accepts the suggestion in Settings; an owner has every right at once |
| Going down to Starter, or changing the trade | Waits while sales orders are open |

## 5. Blockers before a customer uses the packs

1. The live migration (section 1).
2. The trades are closed until you open them.
3. A trial with one real shoe shop and one real dairy shop has not taken place. Until then the packs should not be advertised, as you asked.
4. The new phone screens were checked in an iPhone simulator and with automatic tests, not on a real iPhone and not on Android.

## 6. Your decisions

| # | Question | What happens until then |
|---|---|---|
| 1 | When are the two trades opened? | Closed |
| 2 | Decided: Growth has price lists and sales orders. When is the live plan record changed, and do present Growth customers get them too? | Nobody on live has them |
| 3 | For how many days are goods taken back in a new shop? | No limit; each shop can set it |
| 4 | Is there a message or mail when goods are about to expire? | Only shown on the home page and in the list |

## 7. Known limits

- Import and download of lists, usual mixes and the trade settings are changed on the website only.
- The import does not take net content, shelf life or batches. Opening stock can be imported only for items without batches or serial numbers.
- An order cannot be delivered with more than was ordered; the extra goods are received on their own.
- The FSSAI number is checked for its 14 digits only. The software does not confirm that a licence is valid or that a label meets the law.
- An outside security test has not been done.

## 8. Readiness

| Check | State |
|---|---|
| Code, types, lint | Done |
| Server, website, phone and browser tests | Done, see 03 |
| Rehearsal with a copy of the live data | Done |
| Way back tried | Done |
| Checks on GitHub | See the merge request |
| Fresh backup and live migration | **Open**, yes needed |
| Trial with real shops | **Open** |
| Real iPhone and Android phone | **Open** |
| Decisions of section 6 | **Open** |

The packs are ready for your review. They are not yet ready for customers.
