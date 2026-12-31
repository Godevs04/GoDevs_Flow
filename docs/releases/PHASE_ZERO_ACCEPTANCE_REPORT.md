# Phase Zero: acceptance report

31 December 2026. For the owner's decision. It answers the nine points of the owner's last message and adds to the [completion report](PHASE_ZERO_COMPLETION_REPORT.md), which has the 11 defects one by one.

## Result

**Accepted by the owner on 31 December 2026, late evening, with these points open:** required GitHub check, nightly backup, automatic publishing at Render and Vercel, error service. They stay on this list until they are done.

| # | Point | State |
|---|---|---|
| 1 | GitHub requires `5. CI summary` | **Needs you.** Prepared |
| 2 | Nightly backup | **Needs you.** Prepared, never ran |
| 3 | No automatic publishing | **Needs you.** Effects described |
| 4 | Error reporting | **Needs your approval.** Recommendation: Sentry, free |
| 5 | Render's log, before 3 January | **Done.** No failed request of a customer |
| 6 | Nine questions for the accountant | **Replaced on 31 December** by legal research. Message not sent |
| 7 | GitHub's tests for request 21 | **Done.** Every part green |
| 8 | Purchase of a shop without a GSTIN | **Passed** on the test system. Not tried on live |
| 9 | Safety fix for the start of the server | **Merged and live** since 31 December, 21:55, with the owner's yes |

## 1. GitHub

- **Read on 31 December:** the rule "Main_Branch" is active. It asks for one approval and forbids deleting or overwriting `main`. It requires no test. Our login may not change it.
- **What to do:** [six steps](../infrastructure/DEPLOYMENT_CONTROLS.md#github-no-merge-with-failed-tests).
- **Evidence that the rule works:** none yet. On 31 December request 31 had a red summary and could not be merged, but its missing approval blocked it too. So that proves nothing. With the rule in place we show a request that is approved, red, and blocked.

## 2. Nightly backup

- Four nights ran since 28 December. All four are marked "skipped", because the job is switched off.
- The program itself is tested in every run of the production image: backup, encryption, restore. The job as a whole, with GitHub, the bucket and the live database, was never tried.
- **New:** GitHub started the nights 3.5 to 6.5 hours after the set time. This does no harm, but a missing night must be noticed. [Guide](../infrastructure/NIGHTLY_BACKUP.md)
- **Before you make the repository private:** test time is then limited, and the merge rule of point 1 may stop working on the free plan. The guide has the numbers.
- **Evidence still needed:** one run by hand, one run at night, one restore.

## 3. Automatic publishing

- Render and Vercel both publish every merge. Seen again today at request 21: new website and new server, without a button.
- Render: Settings → Auto-Deploy → **Off**. Vercel: Settings → Environments → Production → Branch Tracking → **Auto-assign Custom Production Domains** off. Both or neither.
- **Effect:** a merge changes nothing for customers. You press for the server, then for the website. [Steps, effects, way back](../infrastructure/DEPLOYMENT_CONTROLS.md)
- **Render's setting, read through its connection on 31 December:** `autoDeploy: yes`, trigger `commit`. The connection has no tool to change it, so the switch is yours.
- **Not known:** whether Vercel's free plan has this switch. We did not see Vercel's settings.

## 4. Error reporting

[Sentry, free plan, stored in the EU](../infrastructure/ERROR_REPORTING.md). It costs nothing and receives no names, amounts or passwords. It needs your account and a small change in the program with its own approval. **Nothing was set up.**

## 5. Render's log

**Read on 31 December,** through the connection you approved. Reading only. Period: 28 December, 00:05, to 31 December, 21:35.

**No request of a customer failed on our side in this period.**

| Looked for | Found |
|---|---|
| "tenant isolation violation": one business reaching another | **0** |
| "failed to start", missing database step, out of memory, lost database | 0 |
| Failed messages, webhooks, workflows | 0 |
| Unhandled errors | 3, all within a tenth of a second on 31 December, 18:20, see below |
| Answers 500 to 599 | 6, all on 28 December between 00:30 and 01:07: photo uploads of our own tests. Cause: a wrong storage key. Corrected the same night; none since |
| Blocked for too many tries | 0 |
| Mails not sent | 2, both to made-up addresses of the demo data |
| Strangers trying addresses such as `/.env` | Some, all refused |

**The three errors** came from our own check while a new version took over. Five of its connections were cut a tenth of a second before the old server was told to stop; who cut them is not in the log. The old server saw no open connection, closed its database, and three of the cut requests were still calculating. All three only read data.
For customers: a page that loads in exactly that moment may have to be loaded again. A small correction is possible, so that the server also waits for cut requests. Not made.

**Running of the server**

| | |
|---|---|
| Publishing | 20 in the period, all by a merge, all successful, about 2 minutes each |
| Unplanned restarts | 0 |
| Sleeping | Never. A monitor calls the server all the time |
| Memory | At most 379 of 512 MB (74%). **Watch this**, there is no more on the free plan |
| Processor | At most 15% of the limit |

**Two corrections to our earlier papers**
1. **No health check is set at Render**; `render.yaml` names `/healthz`, but the live service does not follow that file. A server that stops at the start is still held back, because it never opens its port. One that starts and answers wrongly is not. Please enter `/healthz` under Settings → Health Check Path.
2. The server does **not** sleep. An outside monitor asks `/health`, which also checks the database, and gets the right answer. So a complete failure would be seen, a single error would not. We do not know who gets the monitor's alarm.

**Not readable:** answer times and number of requests. Render gave no figures for them.

## 6. Accountant

You have no accountant for this project and ordered research instead. The result: [register](../compliance/GST_LEGAL_RESEARCH_REGISTER.md) and [what still needs a professional](../compliance/EXTERNAL_REVIEW_REQUIRED.md). [The message](../competitive-audit/ACCOUNTANT_QUESTIONS.md) was not sent and can serve later.

## 7. GitHub's tests for request 21

Run of `main` at `b2cd69e`, the merge of request 21, finished on 31 December at 21:30:

| Part | Result |
|---|---|
| Types, style, packages | Passed |
| Server, both halves, and the production image | Passed |
| Website | Passed |
| Browser | 116 passed, 0 failed, 1 skipped |
| Phone app | Passed |
| **5. CI summary** | **Passed** |

## 8. Purchase of a shop without a GSTIN

Test system, 31 December: 10 lamps at ₹100 plus 18% GST, from a registered supplier.

| | Shop without a GSTIN | Shop with a GSTIN |
|---|---|---|
| Stock | ₹1,180 | ₹1,000 |
| GST credit | **₹0** | ₹180 (90 + 90) |
| Owed to the supplier | ₹1,180 | ₹1,180 |
| Cost of one lamp | ₹118 | ₹100 |
| Debit = credit | Yes | Yes |

Also passed: 16 tests on the server and 6 in the browser, at computer and phone width.
**On live we did not try it.** It would need a new test business there, one purchase and its cancellation. Those entries stay for ever. We think it is not needed: live answers with the new version, and the same version was tested.

## 9. Safety fix for the start of the server

**What it does:** before anything else, the server compares the database with what it needs. If a table, column or list value is missing, it stops and names it.

| Question | Answer |
|---|---|
| Does it change data? | No. It reads the database's own list, in about 2 milliseconds |
| Live today: would it start? | It should: live has every step of `main`, and request 31 brings none. Tried on a test database with the same steps |
| A database step is forgotten | The new server stops. By Render's pages the old one goes on. Not tried on live |
| The website | **Not held back.** So the order stays: database first |
| Going back to an older server | Works. A database that has more than needed is accepted |
| Limit when going back | Not further than request 21. Older servers treat purchases booked as cost wrongly |
| Restoring an old backup | The new server then stops until the database steps are run again. This is intended |
| New risk | A later step that removes a column in use would stop the old version at its next start. So columns are removed only one release later |

**Tests:** 957 passed on the server, 0 failed, 3 skipped (two measurements of speed, one that needs Redis). The production image was also started with a missing column: it stopped and named it.

**Good to know:**
- Request 31 was merged on 31 December at 21:53. Render published it in 2 minutes 6 seconds. The server answered every check during the change, started at the first try, and the log shows no error. Pages at computer and phone width and signed-in reading work.
- One of its tests was **red on GitHub**, and the fault was in the test, not in the fix. The sign-in test used a code that is valid for 30 seconds. If the half minute ended at that moment, the test failed. The cause is proven and corrected; what the test checks is the same. The correction was pushed on 31 December with your yes.

**GitHub, 31 December, 21:49, commit `1ab1b09`:** every check that ran is green. Browser: 116 passed, 0 failed, 1 skipped. The parts for the phone app and the website's own unit tests did not run, because this change does not touch them.

No database step was needed.

## Not verified

| What | Why |
|---|---|
| Vercel's settings | No access; known only by their effect |
| Answer times on live | Render gave no figures |
| The merge rule blocks a red test | The rule does not exist yet |
| A backup made at night | Switched off |
| A copy of customers' stored files | There is none |
| The purchase of point 8 on live | Needs records there |
| Most of the 11 corrections on live | The same reason; the completion report names each one |
| What Render does with a server that stops | Known from its pages only |
| Real phones, printers, scanners, a real shop, a real payment | Not done |

## Risks that remain

| Risk | Weight | Ends with |
|---|---|---|
| Data loss since the last backup made by hand | **High** | Point 2 |
| A merge is live before its database step | Medium: the server now refuses to start | Point 3 |
| Nobody hears of a single error. A full outage is watched from outside | Medium | Point 4 |
| Failed tests can be merged | Medium | Point 1 |
| Old GST records of shops without a GSTIN | Medium | Decision D9 of the [GST decisions](../compliance/GST_PRODUCT_DECISION_MATRIX.md) |
| Customers' files have no second copy | Medium | Not planned yet. Needs a decision |
| Registered shops: GST credit counts without a check; composition, reverse charge and trades without credit are missing | **High** | The same paper, steps 0 to 4. Found by the research of 31 December |
| The phone app lacks the texts of requests 21 and 24 | Low | The next build |

## To accept

- [ ] 1 to 3: switched by the owner, then checked by us
- [ ] 4: approved, or postponed in writing
- [x] 5: log read, nothing serious open
- [x] 6: replaced by our own legal research, on your order: [register](../compliance/GST_LEGAL_RESEARCH_REGISTER.md)
- [x] 9: request 31 merged
- [x] **Owner accepts Phase Zero**, 31 December 2026, with points 1 to 4 open

The [scope of the next module](../product/BUSINESS_DATA_MIGRATION_SCOPE.md) is written. Its code waits for this acceptance and for the approval of the scope.
