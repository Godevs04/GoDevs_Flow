# Three plans on sale, advanced wholesale, photos and expiry notices

Branch `phase-8/professional-wholesale`, on top of request 12 (footwear and dairy). Written 27 December 2026 for the owner.

**This is on the live system since 28 December 2026** ([result](08-RELEASE-EVIDENCE.md#result)). No plan, price or subscription was changed, Professional is not published, and Footwear and Dairy are closed. No phone app was built.

| Read this | For |
|---|---|
| [01 Plans](01-PLANS.md) | What each plan has, and what happens to present Growth customers |
| [02 Advanced wholesale](02-ADVANCED-WHOLESALE.md) | How it works, who may do what, limits |
| [03 Release](03-RELEASE-RUNBOOK.md) | Backup, migration, merge, check and the way back |
| [04 Security](04-SECURITY-REVIEW.md) | Our own review, and what somebody outside should test |
| [05 Device test plan](05-DEVICE-TEST-PLAN.md) | What to try on a real iPhone and Android phone |
| [06 Pilot checklists](06-PILOT-CHECKLISTS.md) | For a real shoe shop and a real dairy shop |
| [07 Test results](07-TEST-RESULTS.md) | What was run and what came out |
| [08 Release evidence](08-RELEASE-EVIDENCE.md) | **Read this before you say yes:** backup, exact changes, trials, way back |

## The report you asked for

"Completed and verified" means built and tested. The table was written before the release; rows 14 and 15 are updated.

| # | Item | Status | In short |
|---|---|---|---|
| 1 | Updated plan catalogue | Requires owner approval. | Starter ₹999, Growth ₹1,999, Professional ₹3,999, Enterprise by enquiry. Ready and tested; the live plan records are not changed |
| 2 | Pricing page changes | Completed and verified. | The page reads the published plans. Professional shows up when you publish it, not before |
| 3 | Existing Growth customers | Requires owner approval. | They keep their price and dates and get the additions. Tested; giving them on live is your step |
| 4 | Professional feature status | Partially implemented. | Dealers, wholesale, API and webhooks are built. Own reports, dashboards and advanced automation are not, so they are not advertised and cannot be sold |
| 5 | Advanced wholesale workflow | Implemented, awaiting real-world testing. | From the quotation to the credit note, on the web and the phone. The phone has no quotations |
| 6 | Several photos for an item | Implemented, awaiting real-world testing. | Tested with test storage, not yet with the real Sevalla storage |
| 7 | Expiry notifications | Implemented, awaiting real-world testing. | In the app and by email. No real email was sent in the tests |
| 8 | iPhone test | Blocked. | Simulator only. Needs a new build and a person with an iPhone |
| 9 | Android test | Blocked. | Not run on a phone. Needs a new build and a person with an Android phone |
| 10 | Footwear pilot | Blocked. | Checklist ready. Needs the release and a real shop |
| 11 | Dairy pilot | Blocked. | Checklist ready. Needs the release and a real shop |
| 12 | Internal security findings | Completed and verified. | No critical or high finding. Three medium and two low, all fixed with tests |
| 13 | External assessment | Requires owner approval. | Not done. Scope is written; it costs money |
| 14 | Migration | Completed and verified. | Run on live on 28 December 2026. All 281 old tables kept their rows and content |
| 15 | Backup and restore | Completed and verified. | Live backup of 27 December, 18:32 UTC, restored and compared: every table the same |
| 16 | Checks on GitHub | Completed and verified. | All checks passed on request 12 (`1fd2d24`) and request 13 (`88b79db`) |
| 17 | What stands between this and customers | Requires owner approval. | The list below |

## What is left before customers can use it

1. Your yes for each of these, one by one: the plan records (Professional, additions for Growth), Footwear, Dairy.
2. A new phone build. The builds made so far do not have the new screens. Expo's free builds are limited, so I ask before I start one.
3. The tests on a real iPhone and a real Android phone.
4. A pilot in a real shoe shop and a real dairy shop.
5. One real payment and one refund with Razorpay. Until then the website says that the trial is open and paying online is not.

## Two things for you to decide

- **Payroll and projects for present Growth customers.** Growth now contains them, so "Give additions" gives them to present customers too. Your text named only the dealer functions. I would leave it like this.
- **An outside security test.** I would do it before the first customer uses the public API.
