# 11 · Security review

An internal review by the developer of this code on 23 December 2026. It is not an independent penetration test; have one done before real customer data is used.

## In place

| Area | What the app does | Checked by |
|---|---|---|
| Sign-in token | The refresh token is kept in the iOS Keychain or Android Keystore for this device only. The access token stays in memory. The password is never stored | AUTH-001, AUTH-003 to 006 |
| Token theft | Every refresh replaces the token. Reusing an old one ends that whole sign-in on the server | API tests |
| Browser sign-in | The web's cookie cannot be turned into a readable token through the mobile header | API tests |
| Business isolation | The server takes the business from the token, never from the app. Another business's sale returns 404 | TEN-005, API tests |
| Permissions | The server checks each request. The app only hides what would be refused | RBAC-002, RBAC-005 |
| Switching business | The cache is wiped, and late replies from the earlier session are dropped | TEN-002, TEN-004 |
| Double billing | One key per sale, saved before sending. After a lost reply the app can only check the same sale | SALE-007, SALE-010 |
| Other double entries | Expenses, customer payments, adjustments, transfers and leave requests carry a key. Sending the same details again returns the saved record | SALE-007, API tests |
| Salary and bank details | The API leaves out pay, bank and ID details for anyone without `payroll.run.view`, including in replies to creating, editing and exiting an employee | API tests |
| Links | Only known screens open, and ids must be valid | NAV-004 |
| Documents | Opened through a link that works for 5 minutes | Code review |
| Network | Staging and production builds stop unless the API address uses `https` | Code review |
| Backups | Android backup is off | Code review |
| Phone permissions | Camera, when scanning or taking a picture; Face ID for app lock. The photo picker shows the app only the chosen picture. No location, contacts or microphone | Code review |
| Double goods receipts | One key per receipt, saved before sending. After a lost reply the app can only check the same receipt | GRN-008, GRN-020 |
| Costs | The server leaves purchase prices, stock value and cost of goods out of its answers for people without that permission | API tests |
| Pictures | Made smaller on the phone, without place or time. The server checks the content, not the name. Links are signed and expire | ITEM-019, API tests |

## Limits and open risks

| Risk | Severity | What to do |
|---|---|---|
| If the reply to a token refresh is lost, the next refresh looks like token theft and the user must sign in again | Medium | Decide whether the server should accept the previous token for a few seconds. This weakens theft detection slightly |
| Signing out while offline clears the phone, but the server token lives until it expires (14 days) | Medium | Add a "sign out other devices" endpoint |
| An unconfirmed sale or goods receipt is kept in the app's private storage until settled, and a sale may hold a patient's name | Low | Accepted; it is what prevents saving twice. It is deleted once settled |
| Screenshots are allowed, and the app switcher can show the last screen | Low | Decide whether finance and staff screens should be hidden |
| No certificate pinning, and no check for rooted or jailbroken phones | Low | Decide after a risk assessment |
| Crash reporting is not set up | Low | Needs a TeamGoDevs Sentry account. Remove personal data before sending |

## Dependencies

`pnpm audit` on 23 December 2026 reports no high or critical advisories, and 6 moderate ones. CI fails on high.

The mobile packages first brought in four high advisories. `pnpm-workspace.yaml` now forces the fixed versions, only under the packages that need them:

- **`plist`**, used by Expo's build tools. It never runs in the app. Regenerating the iOS project with the fixed version gave a valid `Info.plist`.
- **`domutils`** (two), through `css-select`, used by `react-native-svg` for CSS inside SVG files. The app draws only its own icons. Both bundles build.
- **`parse5`**, used by `jsdom` in tests.

No native build has been made since these changes. Remove each override once Expo or `react-native-svg` ships the fixed version.
