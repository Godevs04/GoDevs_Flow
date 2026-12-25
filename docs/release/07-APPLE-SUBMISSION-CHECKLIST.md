# 07 · Apple submission checklist

Updated 25 December 2026. **Engineer** is whoever prepares the release.

| Requirement | Status | Evidence | Responsible | Outstanding |
|---|---|---|---|---|
| Developer account | In progress | [03](03-APPLE-ACCOUNT-REVIEW.md) | Owner | Individual account in use. The store shows the legal name of that person as the seller |
| App record | In progress | Record for `com.godevsflow.app` exists | Owner | Its name reads "Godevs Flow"; change it to GoDevsFlow |
| Bundle identifier | Passed | `com.godevsflow.app` registered with Apple | Owner |  |
| Signing | Passed | Certificate and store profile kept at Expo, valid until 25 December 2027 | Engineer |  |
| Expo project | Passed | `@teamgodevs/godevsflow` | Engineer |  |
| Production API over https | In progress | https://api.godevsflow.com | Owner | The free server sleeps after 15 quiet minutes; a reviewer could take that for a fault |
| Signed build (IPA) | In progress | 0.1.0 (2) accepted by Apple on 25 December 2026 | Engineer | Build 1.0.0 before submitting, to match the version in the store |
| Privacy manifest | In progress | `app.config.ts` | Engineer | Confirm with the first upload |
| Encryption question | In progress | Set to exempt; the app uses only standard https | Owner | Confirm the answer |
| Store text | In progress | [09](09-STORE-METADATA.md) | Owner | Approve |
| Screenshots | In progress | [store-images](store-images/README.md) | Owner | Approve |
| Privacy policy online | Passed | https://godevsflow.com/privacy | Owner |  |
| App privacy answers | In progress | [12](12-PRIVACY-DATA-INVENTORY.md) | Owner | Confirm |
| Payments | Requires owner approval | [13](13-SUBSCRIPTION-BILLING-COMPLIANCE.md) | Owner | Legal advice on the chosen route |
| Account deletion in the app | Passed | [06](06-RELEASE-TEST-REPORT.md) | Engineer | Repeat on a real phone |
| Age rating | In progress | Answers below | Owner | Confirm and enter them |
| Reviewer access | In progress | [11](11-REVIEWER-ACCOUNT-HANDOVER.md). Five accounts work on the live server since 25 December 2026 | Owner | Extend the trial that ends on 8 January 2027; enter the sign-in in App Store Connect |
| Real iPhone tests | Not started | | Engineer | Phone and signing |
| TestFlight | In progress | Build 0.1.0 (2) is ready for internal testing | Owner | Create the group and test on an iPhone |
| Submit for review | Requires owner approval | [17](17-RELEASE-APPROVAL.md) | Owner | |
| Phased release | Not started | [15](15-ROLLBACK-AND-INCIDENT-PLAN.md) | Owner | |

## Age rating answers

Checked against the app's code on 25 December 2026. The owner confirms them.

| Question | Answer | Why |
|---|---|---|
| Parental controls | No | For adults running a business |
| Age assurance | No | No age check |
| Unrestricted web access | No | Only fixed links: our own pages, and the phone and mail apps. They open outside the app |
| User-generated content | No | A business's records are seen only by its own staff. Nothing is public |
| Social media | No | No feed, profiles or followers |
| Social media disabled for users under 13 | No | There is no social media to switch off |
| Messaging and chat | No | The only chat is with GoDevsFlow's support team; users cannot write to each other |
| Shared location | No | The app never asks for the location |
| Advertising | No | No advertising code |
| Medical or treatment information, health topics | None | A pharmacy can record a prescription on a bill. The app gives no medical advice |
| Violence, sexual content, bad language, alcohol, tobacco, drugs, horror, gambling, contests, loot boxes | None or No | None in the app |
