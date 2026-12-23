# 04 · Release test plan

| Stage | What | Where | Start when | Finish when |
|---|---|---|---|---|
| 1 Automated | API, app and browser tests, types, lint, dependency audit | Local and CI | Every change | All pass |
| 2 Simulator | Release build, reviewer accounts, screenshots | iOS simulator | Stage 1 passes | Main flows work |
| 3 Real phones | [05](05-RELEASE-TEST-CASES.md), on one small and one large phone per platform | Preview build | Signing and a test server exist | No critical or high defects |
| 4 Store test tracks | Install from TestFlight and Google internal testing | Production build | Stage 3 passes | Installs, signs in, bills and signs out |
| 5 Closed test | 12 or more real testers for 14 days, if Google requires it | Google Play | Stage 4 passes | Google grants production access |
| 6 Reviewer rehearsal | Someone who does not know the app follows [10](10-APP-REVIEW-NOTES.md) | Production build | Stage 4 passes | Completed without help |

**Data:** the review business or invented data only. Never a customer's account.

**Defects:** critical means money, security or data loss. High means a main flow fails. Either stops the release.
