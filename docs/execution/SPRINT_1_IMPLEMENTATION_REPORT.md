# Sprint 1: what was done

The work is on the branch `phase-5/sprint-1`, not on `main`. Nothing was deployed, and no production data exists yet.

## Priority 1: items and receiving

| Requirement | Checked by |
|---|---|
| Add and edit an item, simple and with variants | `p3-items-access`, `mobile`, phone `items.test`, simulator `items.yaml` |
| Barcode: scanning code, typing, 12 and 13 digits | `p3-items-access`, phone `items.test`. The camera itself: **not tested** |
| Readiness for product lookup | `p3-items-access`: works with a stand-in service and carries on when it fails |
| Photo | `p3-items-access`, simulator `items.yaml` |
| Search | `p4-large-catalogue`, `items-speed` |
| Receiving with an order, without, and in parts | `p4-receiving-safety`, phone `receiving.test`, simulator `receiving.yaml`, browser `p4-receiving` |
| Packs and pieces | `p2-packs`, phone `supermarket.test` |
| Stock of variants, stock ledger | `operations`, `p4-integrity`, `p3-items-access` |
| The same delivery twice | `p4-receiving-safety` (two people at the same moment, resent requests, retyped numbers, another branch; the database refuses a copy too), simulator `same-delivery.yaml` |
| A supplier using a number again | `p4-receiving-safety`: saved for another year or supplier, or after a reason |
| Branch rights, by direct request | `p4-customer-branches`, `p3-items-access`, `p0-branch-access` |

## Corrected in this sprint

| Fault | Effect before |
|---|---|
| Four pages stayed blank when opened from the menu (Bank, Payroll, Attendance, Financials) | The user had to reload |
| The form of an item, customer, supplier or employee showed old values after saving | Saving again could undo the change |
| A stock count held the first 2,000 items and did not say so | A large shop believed everything was counted. Now it is counted in parts |
| Setting up demo data from nothing failed | New developers could not start |
| Checks on GitHub ran out of memory | No protection against faulty changes |

An independent review of the plan and add-on work found 14 faults. All are corrected, each with a test that failed before:

| # | Fault | Now |
|---|---|---|
| 1 | Operators could give a customer any plan or module | Super admin only; operators sell what is on sale |
| 2 | A change of plan and period together charged for an add-on the new plan has | Not charged |
| 3 | An add-on paid after such an upgrade was started and billed | Becomes credit |
| 4 | An add-on marked for removal could run on for a year without payment | Ends when a new period starts or the subscription ends |
| 5 | An add-on ended by an upgrade gave no credit; one bought for good was lost | Credit; kept |
| 6 | Credit from an unpaid bill could start an add-on | Refused |
| 7 | An add-on could be removed while in use | Refused, with the reason |
| 8 | The public API could not add a customer when a business has its own required field | Accepts those fields |
| 9 | Requests refused for speed used up the month | Not counted |
| 10 | Editing an add-on changed what was already ordered | The order keeps what was offered |
| 11 | An add-on paid after a renewal was nearly free for the next period | The present period is charged |
| 12 | Extra users were billed under a plan without a limit | Not billed |
| 13 | Staff could not see which add-on a payment was for | Shown |
| 14 | An add-on could be published without typing its name | Refused by the server |

## After the owner's decisions of 24 December

| Decision | Done |
|---|---|
| Paid plans start only after a verified payment | Before, a plan started at once and could be used for 14 days unpaid. Now only the invoice is made; trial or present plan goes on unchanged. The plan starts when an operator or super admin confirms the bank transfer or UPI payment, for a full month or year from that day. Reporting a payment starts nothing. Tests: `p5-payment-first`, browser `p5-plans` |
| The trial of 14 days stays | Asking for a plan does not shorten it |
| Contracts, such as Enterprise | A super admin starts the plan at once with the contract reference. Plans not on sale need it. Setting a subscription by hand needs a reason. Both are in the audit logs |
| Nothing is lost on the way | An unpaid request can be withdrawn or replaced; credit used on it comes back. If a paid change no longer fits, the money becomes credit |
| Nothing is given away | Only money that was paid counts as credit. A bill that is open comes first. All cases: [upgrade and downgrade](../saas-packaging/UPGRADE_DOWNGRADE_FLOWS.md) |
| App identifier `com.godevsflow.app` | Changed for iPhone and Android. [What was checked](../domain-migration/MOBILE_IDENTITY_ASSESSMENT.md) |
| Prices are drafts | They are only in the demo data. A new installation shows no plan until one is published |
| GS1 India | [Letter](GS1_DATAKART_ENQUIRY.md) ready, not sent |
| Pilot shops | [Checklist](PILOT_RECRUITMENT_CHECKLIST.md) ready, nobody contacted |
| Real phones | [23 steps](REAL_DEVICE_TEST.md) with installation for Android and iPhone. Not performed |
| Backup before every database operation | [Record](DATABASE_BACKUPS.md) |

## Priority 2: phones

The [test on real phones](REAL_DEVICE_TEST.md) is written for one Android phone and one iPhone. The cash shift was not rebuilt; its tests ran again, and a new flow (`shift.yaml`) covers opening, cash out, closing with a difference, and recount.

## Priority 3: plans and features

One place on the server decides. The web and the phone only show its answer. Design, rules and matrix: [SaaS packaging](../saas-packaging/CURRENT_SUBSCRIPTION_AUDIT.md).

## Priority 4: domain

No old address is left in the program. The Android and iOS identifier is now `com.godevsflow.app`; see [the assessment](../domain-migration/MOBILE_IDENTITY_ASSESSMENT.md). What to set up by hand is in [blockers](SPRINT_1_BLOCKERS.md).

## Priority 5: website

The texts are assigned to the present sections in [the mapping](../website-content/HOMEPAGE_SECTION_MAPPING.md). The page itself was only corrected where a section could not be read. It shows the published plans, Starter and Growth, with their prices from the plan catalogue. Professional is hidden, Enterprise is by enquiry, and industries say "in preparation" until a pilot has taken place.

## Database

| Migration | Change |
|---|---|
| `20261226090000_one_receipt_per_delivery` | Already in `979ddf4` |
| `20261227090000_plan_states`, `20261227091000_entitlements` | Already in `979ddf4`. Additions only |
| `20261227092000_addon_order_terms` | **New.** One empty column on orders |
| `20261227093000_plan_change_after_payment` | **New.** One empty column on GoDevsFlow's own invoices |
| `20261227094000_bill_key_on_every_system` | **New.** No change to the schema. Corrects the first migration in this table for bill numbers in Indian scripts |

No row is deleted and no amount is changed by any of them.

**Found by the checks on GitHub.** Two rows of the same bill are recognised by a key made from the bill number. For receipts older than the first migration, that key came out differently on Linux than in the program when the number was written in an Indian script, such as `பில் 9`. Such a bill, entered a second time, would not have been noticed. On a Mac the two agree, so the tests here had passed. No receipt in the local database was affected, and no server exists yet.

**Two mistakes on the local database, without loss.** A backup command was called without its address and wrote nothing, so one migration ran without a fresh backup. The counts of all tables were compared with the backup taken before and matched. Earlier, a test copy was loaded into the empty maintenance database `postgres`; it was removed again. The correct command is in [next steps](SPRINT_1_NEXT_STEPS.md).
