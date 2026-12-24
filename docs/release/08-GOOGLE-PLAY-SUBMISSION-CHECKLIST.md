# 08 · Google Play submission checklist

Updated 23 December 2026. **Engineer** is whoever prepares the release.

| Requirement | Status | Evidence | Responsible | Outstanding |
|---|---|---|---|---|
| Developer account type | Blocked | Personal. See [02](02-GOOGLE-PLAY-ELIGIBILITY.md) | Owner | Ask Google whether it is allowed |
| Package name | In progress | `com.godevsflow.app` in the code | Owner | Create the app in Play Console |
| App created in Play Console | Not started | | Owner | |
| Play App Signing and service account | Blocked | | Owner | Create it; store the key in EAS only |
| Production API over https | Blocked | Planned in [18](18-HOSTING.md) | Owner | Set up |
| Android build (AAB) | Blocked | Never compiled | Engineer | Android Studio licence, or EAS access |
| Target API 36 and 16 KB pages | Not started | Expected from Expo SDK 58 | Engineer | Check the first build |
| Permissions | In progress | Camera (barcodes, pictures of items and bills), biometrics, network. Microphone and overlay are blocked | Engineer | Read the built manifest |
| Store text and graphics | In progress | [09](09-STORE-METADATA.md), [14](14-RELEASE-ARTIFACTS.md) | Owner | Approve; Android screenshots are missing |
| Privacy policy online | Blocked | Page written | Owner | Domain and hosting |
| Account deletion web address | Blocked | Page built and tested | Owner | Domain and hosting |
| Data safety form | In progress | [12](12-PRIVACY-DATA-INVENTORY.md) | Owner | Confirm |
| App access | In progress | [10](10-APP-REVIEW-NOTES.md) | Engineer | Enter in Play Console |
| Content rating, audience, ads | Not started | Answers below | Owner | |
| Health apps declaration | Requires owner approval | Answers below | Owner | |
| Financial features declaration | Requires owner approval | Answers below | Owner | |
| Internal test | Not started | | Engineer | |
| Closed test | Not started | [02](02-GOOGLE-PLAY-ELIGIBILITY.md) | Owner | 12 testers, if required |
| Production release | Requires owner approval | [17](17-RELEASE-APPROVAL.md) | Owner | |

## Suggested answers, for the owner to confirm

| Question | Answer | Why |
|---|---|---|
| Ads | No | No advertising code |
| Target audience | 18 and over | For people running a business |
| Health features | Yes: health records and pharmacy | Pharmacy bills can hold a prescription, patient and doctor. The app has no clinic screens yet, but the service does |
| Financial features | None of the listed products | Records a business's own accounts. Offers no loans, banking, payments between people, investing or insurance |
| News, government, COVID-19 | No | |
