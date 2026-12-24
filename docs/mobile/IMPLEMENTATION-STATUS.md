# Implementation status

Updated 24 December 2026.

| Phase | Status | Open |
|---|---|---|
| 0 Audit and plan | Done | |
| 1 Foundation | Done on iOS | Android never compiled |
| 2 Sign-in and business | Done | Password reset, OTP and device list need the API |
| 3 Home and notifications | Partly done | Push needs a backend service |
| 4 Sales, stock, purchasing, approvals | Done for the main flows, with cash shifts, exchanges, item management, goods receiving, writing and changing purchase orders, and adding and editing suppliers | Scanner needs a real camera test; restaurant screens not built. Purchase orders and suppliers were checked with automated tests only, not yet on a simulator or a phone. Label printing, supplier payments and returns, stock counts, item import, and batch or serial transfers are on the website only |
| 5 Money and people | Done for managers | Employee self-service and expense approval need the API |
| 6 Documents, sharing, reports | Partly done. Reports take fixed periods or your own dates | Retail, supermarket and electronics built, other industry screens not; opening a file from Documents not tested in the app |
| Help and support | Done: requests, chat, booked calls, pictures and PDF, links from alerts | Tried on an iPhone simulator only. Camera, Android and real phones not tested |
| 7 Quality | Partly done | Android, real phones, screen readers |
| 8 Release preparation | Partly done | Account deletion, legal pages, store text and checklists are ready. Accounts, domain, server and signed builds are not: see [docs/release](../release/README.md) |

## Next steps

1. Install the Android SDK, build, and run the Android cases in [06](06-TEST-CASES.md).
2. Test on one real iPhone and one real Android phone.
3. Decide the open question in [13](13-KNOWN-ISSUES.md).
4. Set up the Expo, Apple and Google accounts, then make preview builds.
