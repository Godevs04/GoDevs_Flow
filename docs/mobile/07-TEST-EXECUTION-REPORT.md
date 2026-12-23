# 07 · Test execution report

Later results, including account deletion and a new simulator build, are in [release/06](../release/06-RELEASE-TEST-REPORT.md).

23 December 2026, app version 0.1.0.

**Result:** the iOS app passes its checks on simulators. **It is not ready for release:** no Android build exists, and nothing has run on a real phone. Case by case results are in [06](06-TEST-CASES.md).

## Automated tests

| Suite | Result |
|---|---|
| Mobile (Jest) | 53 passed |
| API, with a real PostgreSQL database | 262 passed, 1 skipped. The same test was skipped before this work, when 245 passed |
| Web browser tests (Playwright), against a production web build | 21 passed |
| TypeScript, whole repository | No errors |
| ESLint, whole repository | No errors |
| iOS and Android JavaScript bundles | Both build |
| iOS native build, Release configuration, simulator | Builds. Uses the development app name and a local API |
| Android native build | **Not run:** no Android SDK on this computer |
| OpenAPI file | Up to date |
| `pnpm audit` | No high or critical, 6 moderate. See [11](11-SECURITY-REVIEW.md) |

## Devices

| Device | System | Used for |
|---|---|---|
| iPhone 17 simulator | iOS 27.0 | All flows, development and Release builds |
| iPhone SE (3rd generation) simulator | iOS 27.0 | Small screen with the accessibility-large text size |
| iPad (A16) simulator | iPadOS 27.0 | Layout of Home, employees, claims, documents and leave |

Computer: macOS 27.2.1, Xcode 27.3. Real phones: none.

## Measured on the iPhone 17 simulator, Release build, local API

| Measure | Result |
|---|---|
| Launch to Home data received, five runs | 2.4, 1.6, 2.1, 1.5 and 1.5 s |
| Scrolling through every invoice of one branch | 9 pages of 30; 28 ms average per page, 50 ms slowest |
| Memory | 306 MB at Home, 147 MB after that scroll |

A simulator uses the computer's processor and network, so a real phone will be slower.

## Defects found and fixed during testing

| Defect | Effect |
|---|---|
| Face ID text was removed by a plugin setting | App lock could not be turned on with Face ID |
| Opening Transfers crashed | Transfers unusable. A lint rule now blocks the cause |
| Cart buttons hidden behind the keyboard | Checkout not reachable while searching |
| A sheet stayed on top after a link opened another screen | Wrong screen appeared to be open |
| Approvals tab shown to people without that permission | Led to an error |
| Approve and Reject below the visible part of the request | Easy to miss |
| Amounts split or cut at large text sizes | A digit could be misread |
| Serial numbers from other locations offered without saying so | Sale refused at payment |
| App configuration listed the web platform | The CI bundle check failed |
| Screen readers read the avatar initials before each name | Noisy for VoiceOver users |

The last two text fixes, singular counts ("1 transfer") and status wording in approval details, passed the automated tests but were made after the final simulator build. So were the repeat protection for expenses, payments, adjustments, transfers and leave, and the dependency fixes in [11](11-SECURITY-REVIEW.md).

## Packs and offers, 23 December 2026

Run in Expo Go on the iPhone 18 Pro simulator with demo data and a local API.

| Check | Result |
|---|---|
| Mobile tests (Jest) | 93 passed |
| Sale of 3 packets on an offer and 1 case, from search to saved invoice | Passed, ₹1,095 as expected |

The size list then changed from “One pcs” to “1 pcs”. The Jest tests passed after that change; the simulator sale was not repeated. The simulator run was done in two parts, because the first stopped at a keyboard step in the script. The corrected script has not been run from start to finish.

## Not tested

Android, real phones, barcode scanning with a camera, printing on a real printer, VoiceOver and TalkBack by ear, live updates between two devices, slow mobile networks, and long use.
