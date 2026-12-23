# 07 · Apple submission checklist

Updated 23 December 2026. **Engineer** is whoever prepares the release.

| Requirement | Status | Evidence | Responsible | Outstanding |
|---|---|---|---|---|
| Developer account | Requires owner approval | [03](03-APPLE-ACCOUNT-REVIEW.md) | Owner | Individual or organisation |
| App record | Blocked | Supplied ID belongs to another app | Owner | Create a new record |
| Bundle identifier | Requires owner approval | [03](03-APPLE-ACCOUNT-REVIEW.md) | Owner | Choose one |
| Signing | Blocked | None on the computer | Owner | Sign in to Expo and Apple |
| Expo project | Blocked | Current login lacks access | Owner | Sign in as `teamgodevs` |
| Production API over https | Blocked | None exists | Owner | Approve hosting |
| Signed build (IPA) | Blocked | None made | Engineer | After the items above |
| Privacy manifest | In progress | `app.config.ts` | Engineer | Confirm with the first upload |
| Encryption question | In progress | Set to exempt; the app uses only standard https | Owner | Confirm the answer |
| Store text | In progress | [09](09-STORE-METADATA.md) | Owner | Approve |
| Screenshots | In progress | [14](14-RELEASE-ARTIFACTS.md) | Engineer | Retake on the final build |
| Privacy policy online | Blocked | Page written | Owner | Domain and hosting |
| App privacy answers | In progress | [12](12-PRIVACY-DATA-INVENTORY.md) | Owner | Confirm |
| Payments | Requires owner approval | [13](13-SUBSCRIPTION-BILLING-COMPLIANCE.md) | Owner | Choose the route |
| Account deletion in the app | Passed | [06](06-RELEASE-TEST-REPORT.md) | Engineer | Repeat on a real phone |
| Age rating | Not started | | Owner | Answer in App Store Connect |
| Reviewer access | In progress | [11](11-REVIEWER-ACCOUNT-HANDOVER.md) | Engineer | Run on the public server |
| Real iPhone tests | Not started | | Engineer | Phone and signing |
| TestFlight | Not started | | Engineer | Signed build |
| Submit for review | Requires owner approval | [17](17-RELEASE-APPROVAL.md) | Owner | |
| Phased release | Not started | [15](15-ROLLBACK-AND-INCIDENT-PLAN.md) | Owner | |
