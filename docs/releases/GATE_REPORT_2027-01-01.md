# Gate report, 1 January 2027

For the owner, as asked today under point E. State at 13:35, Indian time.

> **Later the same day: all of it is released.** With the owner's yes, requests 33, 32 and 34 to 43 were merged one at a time between 13:46 and 14:57. Before that, at 13:56, a fresh backup was made, restored and compared, and at 13:58 the four database steps ran on live. All 132,430 old rows stayed the same. After each merge the website and the server were confirmed, and 16 lists and reports of the test shop showed the same figures. Render and Vercel still publish every merge by themselves. What follows is the state before that.

**Nothing was merged, no live database was changed, nothing was published since 31 December, 21:55.** This report is not a certificate. GoDevsFlow is **not** fully GST compliant; part 5 says what is missing.

## 1. In short

| | |
|---|---|
| Requests 32 to 40 | Approved by you on GitHub. All checks passed. Not merged |
| Request 41, composition scheme | Corrected today after the check against the law. All checks passed. **Approved on GitHub at 13:05**, on the corrected version. Your message of this morning called it unapproved, so it waits for your word like the others |
| Request 42, salon rate 5% | **New, not approved.** All checks passed |
| Step 3, credit in states | Scope only, for your approval. No code |
| Live database | Three steps wait for requests 34 to 38 and 40, a fourth for 41. None was run |

## 2. Requests

"Skipped" means: GitHub leaves that check out because the files concerned did not change.

| Request | What | Your approval | Passed | Failed | Skipped |
|---|---|---|---|---|---|
| 32 | Papers of Phase Zero | Yes | 5 | 0 | 5 |
| 33 | Tests that failed on the first day of a month | Yes ¹ | 7 | 0 | 3 |
| 34 | Moving in 1: old bills and opening balances | Yes ¹ | 11 | 0 | 0 |
| 35 | Moving in 2 | Yes | 9 | 0 | 2 |
| 36 | Moving in 3 | Yes ¹ | 11 | 0 | 0 |
| 37 | Moving in 4 | Yes | 6 | 0 | 4 |
| 38 | Moving in 5 | Yes ¹ | 11 | 0 | 0 |
| 39 | GST: honest words | Yes ¹ | 11 | 0 | 0 |
| 40 | GST rules with dates, history of the GSTIN | Yes | 11 | 0 | 0 |
| 41 | Composition scheme, trades without credit | Yes, at 13:05 today | 11 | 0 | 0 |
| 42 | Salon services at 5% | **No** | 11 | 0 | 0 |

**An approval on GitHub is not a yes to merge, to change the live database or to publish.** Each of these needs its own.

¹ After your approval only tests, generated copies of the database text or three lines of a paper were added. **No program code changed.** GitHub still counts the approval.

**Request 38, the repeated browser test: passed.** The first run failed because a test pressed a button before the page had changed its step.

Order of merging: 33, 32, then the database step, then 34, 35, 36, 37, 38, 39, 40. Later 41, then 42.

## 3. Your decisions, and where they stand

| Decision | State |
|---|---|
| Moving in needs customers, suppliers and opening stock before it can be finished | In requests 34 to 38 |
| Other balances may be skipped only with a reason | In. A difference in any figure also needs one |
| Only the owner reopens a finished move | In |
| File import only on the computer | In |
| A GST rule needs a super admin and the number of the notification | In request 40 |
| No GST registration in the future | In request 40 |
| Composition at the right legal scope | Corrected today in request 41, see part 5 |
| CMP-08 stays outside, but the duty to pay is named | Corrected today in request 41: Settings, GST summary and guide |

## 4. Live database

### Applied and waiting

| Step | For | State on live |
|---|---|---|
| All up to `20270102090000_purchase_tax_use` | Request 21 and before | Applied |
| `20270103090000_opening_balances` | 34 to 38 | **Waiting.** Five new tables |
| `20270103100000_opening_gst_credit` | 34 to 38 | **Waiting.** Three optional columns on a new table |
| `20270104090000_gst_rules_and_registration` | 40 | **Waiting.** Two new tables, one empty column on sales bills |
| `20270105090000_gst_scheme` | 41 | **Waiting.** One type, three columns. Not yet rehearsed on a copy of live |
| Rules step only, no migration | 42 | Waits for its approval |

### Rehearsed on a copy of live

The copy came from the verified backup of 31 December, 20:51, in a separate database on this computer.

| Tried | Result |
|---|---|
| Restoring the backup | Every table matches, rows and content |
| The three steps together | Done in under two seconds. No old row changed |
| A fault put into the last step | All three taken back. Nothing left behind |
| A busy table | Gave up after 5 seconds, nothing changed |
| Today's live program on the new tables | Works. Server tests: 954 passed, 3 failed, 3 skipped. One failure is the test that compares tables with the model, as expected here. Two came from my test database running out of connections; that file then passed three times in a row |
| The same in the browser | 113 passed, 1 failed, 3 skipped. The failure is the calendar fault that request 33 repairs; with its version the test passes |
| The [undo script](undo-34-to-40.sql) | Before use: structure and rows are exactly as before. After use: it stops and deletes nothing |

### How to go back

| Case | What to do | Lost |
|---|---|---|
| A step fails | It takes itself back. No merge | Nothing |
| A fault after the merge | Publish the earlier program. The tables may stay | Nothing. New entries wait in their tables |
| The tables must go before anybody used them | Undo script, with your yes | Nothing |
| Data is damaged | Restore the backup, with your yes | Everything entered after it |

**Needed right before the real step:** a fresh backup, less than 24 hours old, restored and compared. That is a live action and needs your yes.

**Warning: the nightly backup does not run.** GitHub skipped it on 30 and 31 December and today, because it is not switched on.

## 5. GST: what the law check found

| Point | State today | After which request |
|---|---|---|
| **Salon services start at 18%.** The law wants 5% without credit for SAC group 99972 since 22 September 2025 | Wrong on live. Our salon part is not on sale | 42, and a super admin approves the rule |
| **IGST instead of CGST and SGST** for a guest from another state in a salon, restaurant or clinic | Wrong on live. The total is right, the kind of tax is not. Salon and restaurant are not on sale | 41 |
| A shop under composition gets bills with GST | Not supported on live | 41 |
| Bill of supply: fields of rule 49 | Now on every print. [Field by field](https://github.com/Godevs04/GoDevs_Flow/blob/gst/2-composition/docs/compliance/BILL_OF_SUPPLY_CHECKLIST.md) | 41 |
| Composition was refused too broadly, and not broadly enough | Corrected: the place of the sale decides; own branches in another state; one PAN | 41 |
| **Credit counts as soon as goods come in** | Tax to pay can look too low | Step 3 |
| Reverse charge on purchases | Missing | Step 4 |
| GST on advances for services | Missing | Later step |
| Coaching, events, flats, building work, transport for customers of other states | Follow the customer's address; the law has rules of its own | Not planned yet |
| Tax of a composition shop (CMP-08) | Not worked out, but named | Outside, your decision 8 |

**The law changed yesterday.** The CGST (Amendment) Act, [26 of 2026](https://egazette.gov.in/WriteReadData/2026/279233.pdf), and the IGST (Amendment) Act, [27 of 2026](https://egazette.gov.in/WriteReadData/2026/279231.pdf), got assent on 31 December. Most of the first begins on **1 April 2027**. It does not change composition or the bill of supply. It changes credit rules, among others for restaurants and expired medicine. We still have to compare it line by line.

**Not clear, for a professional:** money taken for salon packages before 22 September 2025, and GST that a salon charged too much since then. The program changes no old bill.

## 6. Seen on live, and not yet

| | |
|---|---|
| Today, read only | The server answers, its database is up, home, sign-in and sign-up pages open |
| Seen working | Requests 22, 23, 25, 26, 27, 29, in parts 31 |
| Published, but not tried there | Sums corrected by request 20; cancelling a bill (24); a purchase in a shop without a GSTIN (21); a missing database step (31). Trying them would write test records on live |
| Not there | Requests 32 to 41 and 42 |

## 7. Step 3, credit in states

GST on a new purchase waits until it stands in GSTR-2B and a person claims it. The [scope](https://github.com/Godevs04/GoDevs_Flow/blob/gst/3-credit-states/docs/product/GST_CREDIT_STATES_SCOPE.md) has the six points you asked for.

| | |
|---|---|
| Scope | Waiting, import of GSTR-2B, comparison, claiming, 180 days, last day. Not: reverse charge, expenses, filing |
| Database | One migration, four new tables. No old row changes |
| Accounts | Three new: GST waiting, given back, not claimable. Profit changes only when credit is lost |
| Accepted when | Ten points, among them: a new purchase lowers the tax to pay by exactly ₹0 |
| Tests | 18 law cases, reading the file, separation of businesses, all suites again |
| Way back | The earlier program can read every purchase, but counts waiting GST as credit again |
| Depends on | 40 live, 41 live, and a real GSTR-2B file from a shop before the release |

## 8. What I need from you, one at a time

1. Merge request 33, then 32. They change no program on live.
2. A fresh backup of live, restored and compared.
3. The three database steps.
4. Merging 34 to 40.
5. Request 41: rehearse its database step on a copy of live, then backup, step and merge. Later request 42.
6. Approval of the scope of step 3.

Also open: switch on the nightly backup, make GitHub require the summary check before a merge, a real GSTR-2B file, a composition shop and a salon for a trial, real phones.
