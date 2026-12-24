# 01 · Official documentation review

All pages were checked on 23 December 2026. Read them again just before submitting; the rules change.

## Apple

| Requirement | Applies | What GoDevsFlow does | Open |
|---|---|---|---|
| Give reviewers a working account and a live server ([Guidelines](https://developer.apple.com/app-store/review/guidelines/) 2.1) | Yes | Setup script and notes ready | Public server |
| Screenshots show the app in use, not only a sign-in screen (2.3.3) | Yes | Taken from the running app | Retake on the final build |
| App name of 30 characters or fewer (2.3.7) | Yes | 10 characters | |
| Unlock paid features with in-app purchase, with exceptions (3.1.1, 3.1.3) | Yes | The app sells nothing and has no purchase links | Legal advice, see [13](13-SUBSCRIPTION-BILLING-COMPLIANCE.md) |
| Offer another login if a social login is used (4.8) | No | GoDevsFlow has only its own accounts | |
| Privacy policy linked in the store and in the app (5.1.1(i)) | Yes | Linked in Profile | Page must be online |
| Delete an account inside the app ([5.1.1(v)](https://developer.apple.com/support/offering-account-deletion-in-your-app/)). Deactivating is not enough; a scheduled deletion is fine if the time is stated | Yes: accounts can be created on the web | Built, see [12](12-PRIVACY-DATA-INVENTORY.md) | |
| Health data must not be used for advertising (5.1.3) | Yes | No advertising or analytics | |
| Build with the iOS 26 SDK or later ([news](https://developer.apple.com/news/upcoming-requirements/)) | Yes | Xcode 27.3 | |
| Privacy manifest and reasons for certain system calls ([SDK list](https://developer.apple.com/support/third-party-SDK-requirements/)) | Yes | Set in `app.config.ts` | Apple's manifest documentation page did not load; confirm with the first upload |
| Seller name: an Individual account shows the person's legal name; an organisation needs a legal entity, a D-U-N-S number, a website and email on its own domain ([enrolment](https://developer.apple.com/help/account/membership/program-enrollment/)) | Yes | | **Decision**, see [03](03-APPLE-ACCOUNT-REVIEW.md) |
| Screenshots: iPhone 1206 × 2622 or similar, iPad 2064 × 2752, 1 to 10 each, no transparency ([sizes](https://developer.apple.com/help/app-store-connect/reference/screenshot-specifications/)) | Yes; the app supports iPad | See [14](14-RELEASE-ARTIFACTS.md) | |

## Google Play

| Requirement | Applies | What GoDevsFlow does | Open |
|---|---|---|---|
| Personal accounts created after 13 November 2023: a closed test with at least 12 testers for 14 days in a row ([rule](https://support.google.com/googleplay/android-developer/answer/14151465)) | Unknown | | Account creation date |
| Health and medical apps and financial products need an **Organisation** account ([account types](https://support.google.com/googleplay/android-developer/answer/13634885)) | Possibly: clinic and pharmacy modules | The account is Personal | **Ask Google**, see [02](02-GOOGLE-PLAY-ELIGIBILITY.md) |
| New apps target API level 36 ([rule](https://developer.android.com/google/play/requirements/target-sdk)) | Yes | Expo SDK 58 targets 36 | Confirm in the first build |
| 16 KB memory pages | Yes | Expected from this Expo version | Confirm in the first build |
| App Bundle (AAB) and Play App Signing ([guide](https://developer.android.com/guide/app-bundle)) | Yes | Set in `eas.json` | |
| Delete an account in the app **and** at a web address ([rule](https://support.google.com/googleplay/android-developer/answer/13327111)). Data kept for legal reasons must be disclosed | Yes | Both built | Page must be online |
| Public privacy policy, not a PDF ([rule](https://support.google.com/googleplay/android-developer/answer/10144311)) | Yes | Written | Page must be online |
| Data safety form ([rule](https://support.google.com/googleplay/android-developer/answer/10787469)) | Yes | Answers in [12](12-PRIVACY-DATA-INVENTORY.md) | |
| Financial features and Health apps declarations, for every app | Yes | Answers in [08](08-GOOGLE-PLAY-SUBMISSION-CHECKLIST.md) | Owner confirms |
| Payments: an app may let people use a service bought elsewhere, without leading them to other ways to pay | Yes | No purchase links | Keep it so |
| Icon 512 × 512, feature graphic 1024 × 500, 2 to 8 phone screenshots ([assets](https://support.google.com/googleplay/android-developer/answer/9866151)) | Yes | See [14](14-RELEASE-ARTIFACTS.md) | |
| A package name can never be used again ([rule](https://support.google.com/googleplay/android-developer/answer/9859152)) | Yes | `com.godevsflow.app` chosen | |

## Expo

| Topic | What we use |
|---|---|
| [App versions](https://docs.expo.dev/build-reference/app-versions/) | EAS keeps and raises the build number (`appVersionSource: remote`, `autoIncrement`) |
| [Submit to Google](https://docs.expo.dev/submit/android/) | Internal track, as a draft. The Google service account key is stored in EAS, never in Git |
| [Submit to Apple](https://docs.expo.dev/submit/ios/) | No app ID is set until the right record exists |
| [Credentials](https://docs.expo.dev/app-signing/app-credentials/) | EAS creates and stores signing keys. Download a backup |
| [Expo skill](https://docs.expo.dev/skills/) `eas-app-stores` | Installed on the release computer and followed |
