# 08 · Google Play submission checklist

Updated 25 December 2026. **Engineer** is whoever prepares the release.

| Requirement | Status | Evidence | Responsible | Outstanding |
|---|---|---|---|---|
| Developer account type | Blocked | Personal. See [02](02-GOOGLE-PLAY-ELIGIBILITY.md) | Owner | Ask Google whether it is allowed |
| Package name | In progress | `com.godevsflow.app` in the code | Owner | Create the app in Play Console |
| App created in Play Console | Not started | | Owner | |
| Play App Signing and service account | Blocked | | Owner | Create it; store the key in EAS only |
| Production API over https | In progress | https://api.godevsflow.com | Owner | The free server sleeps after 15 quiet minutes |
| Android build (AAB) | In progress | 0.1.0 (2), signed, at Expo | Engineer | Upload to internal testing once the app exists |
| Target API 36 and 16 KB pages | Not started | Expected from Expo SDK 58 | Engineer | Check the first build |
| Permissions | In progress | Camera (barcodes, pictures of items and bills), biometrics, network. Microphone and overlay are blocked | Engineer | Read the built manifest |
| Store text and graphics | In progress | [09](09-STORE-METADATA.md), [store-images](store-images/README.md) | Owner | Approve; Android phone screenshots are missing |
| Privacy policy online | Passed | https://godevsflow.com/privacy | Owner |  |
| Account deletion web address | Passed | https://godevsflow.com/delete-account | Owner |  |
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
