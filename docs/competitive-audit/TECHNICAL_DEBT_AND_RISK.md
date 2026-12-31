# Defects, technical debt and risks

31 December 2026. Nothing listed here was changed. Fixes need the owner's yes.

## Defects that give wrong results

"Shown" means a temporary test on a separate test database produced the wrong result on 31 December. The live website was not used.

| # | Defect | What the test showed | Who meets it | Where | Prio | Effort |
|---|---|---|---|---|---|---|
| 1 | Stock count while the shop sells | 10 on the shelf, 1 sold, 9 counted: the system then says 8 | Any shop that counts in opening hours. The page warns about it | `inventory/operations.service.ts:324` | P0 | S |
| 2 | Stock value with goods on the way | Goods worth 3,000 are reported as 4,000; the books say 3,000 | Two or more stock places | `inventory/stock.service.ts:93` | P0 | M |
| 3 | Stock value after returning goods to a supplier | Goods worth 1,000 are reported as 1,500; the books say 1,000 | Anyone who returns at another price than the average | `purchasing/purchase.service.ts:283` | P0 | M, with 2 |
| 4 | Standard invoice number too long | `INV/MAIN/26-27/00001` has 20 characters; the rule allows 16 | **Every new business that does not set its own number** | `sales/numbering.ts:28` | P0 | S |
| 5 | Input GST from a supplier without GSTIN | Goods for 1,000: 180 input GST booked and the bill raised to 1,180 | Shops buying from small suppliers, unless they type 0 percent | `purchasing/purchase.service.ts:116` | P0 | S |
| 6 | Cancelling a bill that has a delivery note | Bill cancelled, stock back, the delivery note stays open | Wholesale | `sales/sales.service.ts:671` | P0 | S |
| 7 | Dates in CSV files | A bill of 1 January 2027, 02:00 is written as 31 December 2026 | Shops billing between 00:00 and 05:30 | `lib/csv.ts:6` | P0 | S |
| 8 | Two browser tabs opened together | Both tabs are signed out, also the one that succeeded | Anyone with two tabs after 15 minutes | `lib/auth-tokens.ts:108` | P0 | S |
| 9 | Closing a stock place that holds stock | Accepted with 5 pieces inside; they vanish from the lists. Only through the interface for programs, no button does it | Rare | `core/org.routes.ts:113` | P1 | S |
| 10 | Sales register above 20,000 bills | Not shown by a test. The code stops at the oldest 20,000 and adds up only those, without a word | About 55 bills a day in a yearly report | `reports/reports.routes.ts:76` | P0 | S |
| 11 | Exports after a server crash | Not shown by a test. Five unfinished exports block that person for good | Rare | `jobs/runs.service.ts:67` | P1 | S |

**Update, 31 December 2026:** defects 1 to 5 and 9 are corrected in the branch `fix/stock-and-gst`. They reach the live website with its merge request. Defects 6, 7, 8, 10 and 11 are open.

**Fixing 2 and 3 changes future values only.** Whether past stock values are corrected is an accounting decision for each business and must not happen silently.
**Fixing 4 must not renumber anybody.** New businesses get a shorter standard; existing ones see a warning and choose.

## Functions a shop will miss in its first week

- **Opening dues cannot be entered.** The test was refused with "Accounts receivable is maintained by documents". A shop moving from other software cannot bring what customers owe.
- **Points and store credit cannot be spent** at the till.
- **40 percent GST cannot be chosen, 12 and 28 percent still can.** For shoes and clothes the rate depends on the price (5 percent up to 2,500, 18 above). It must be set by hand per item, and a discount can move an item to the other rate. **This matters now, because Footwear is open.**

## Risks of running the live service

| Risk | Fact | If it happens | What reduces it | Cost |
|---|---|---|---|---|
| Free server | Sleeps when idle, one process, a monthly limit at the database | Slow first bill, or a stop late in the month | Paid server before the first paying customers | Yes, owner's decision |
| Backups depend on one person | The nightly job is built; the papers say it is switched off. Stored files have no second copy | Lost days of work, lost photos and bills | Switch the job on, copy the files weekly | Free to small |
| Nobody is told about errors | No error service, no alarm | Customers find faults first | A free error service | Free plan possible |
| Merge publishes by itself | Server and website go live on a merge, before a database step | Errors right after a release | Switch off automatic deploys, or always migrate first (today's practice) | Free |
| Payment never proven with real money | The switch for online payment is off on the website | No proven income | One real payment and one refund | Small |
| Real phones never tested | No record of a test on a real phone | Bad first reviews in the stores | The device test plan | Free |
| Server log since 28 December not read | The host keeps it about seven days | An error may go unseen | Read it before 3 January | Free |

## Security

Strong: separation of businesses in code and in the database, rights checked by the server on each request, encrypted secrets, signed file links, history that cannot be changed.

| Weak point | Prio | Effort |
|---|---|---|
| Owners of a business have no second step at sign-in; only our own staff do | P1 | M |
| The administrator types the password of a new employee; no invitation by mail | P1 | S |
| No list of signed-in devices, no "sign out everywhere", no change of password while signed in | P1 | S |
| About 20 rights can be ticked and do nothing, among them approval of stock corrections | P1 | S |
| Request limits are forgotten at every restart | P2 | S |

No attack was tried, on live or elsewhere. An outside security test would need its own approval.

## Debt that will slow us down

| Debt | Effect | Advice |
|---|---|---|
| 13 further trades are built but not on sale | Code to maintain without income | Open two, leave the rest closed; see [INDUSTRY_EXPANSION_ASSESSMENT.md](INDUSTRY_EXPANSION_ASSESSMENT.md) |
| Lists without a row limit; the balance sheet adds up the whole journal each time | Slow after a year or two | Limits now, monthly totals later |
| One very large billing file (1,329 lines) and a few others near 1,000 | Risky changes | Split when touched, not as a project |
| Very new versions of every main library | Surprises | Fixed versions, monthly update with all tests |
| Jobs, limits and live messages in one process | A second server is not possible yet | Only when growth asks for it |
| No daily check that stock and movements agree | A fault stays hidden | One nightly comparison with an alarm |
