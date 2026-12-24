# Sprint 1: test results

24 December 2026, on the development computer. Only what was run is listed.

| Test | Passed | Failed | Skipped |
|---|---|---|---|
| API with a real PostgreSQL database (67 files) | 575 | 0 | 2 |
| Shared rules | 106 | 0 | 0 |
| Web, parts of screens | 26 | 0 | 0 |
| Phone, parts of screens | 138 | 0 | 0 |
| Browser, whole flows in Chrome | 56 | 0 | 0 |
| Phone, whole flows on the iPhone 17 simulator | 7 | 0 | 0 |

- The 2 skipped API tests are the speed measurement, which was run separately.
- Types and style: clean in all four parts. API description and SQL export: up to date.
- Production builds of the API and the web app, and the bundle check of the phone app for Android and iOS: successful. A bundle check does not start the app.
- Known weaknesses in packages: none high or critical; 6 moderate, all in test tools of the phone app.
- Search for passwords and keys in changed files: nothing found.

## Flows on the simulator

| Flow | Shows |
|---|---|
| `plan` | A Starter business is shut out of the app, sees no price, and can still delete its account |
| `items` | New item with a photo |
| `receiving` | Goods received and stock changed |
| `same-delivery` | The second entry of a delivery is stopped |
| `shift` (new) | Shift opened, cash out, closed ₹10 short with a reason, recounted |
| `sale` | Sale for cash, with invoice |
| `sign-out` | Session ends |

All of them ran against the corrected server. When the test server was restarted in between, the app said that it cannot be reached and stayed signed in.

## Failures found on the way, now corrected

| Found by | Fault |
|---|---|
| Browser tests | Old values in a form after saving; four blank pages |
| Independent review, then 15 new tests that failed first | The 14 faults of plans and add-ons in [the report](SPRINT_1_IMPLEMENTATION_REPORT.md) |
| Independent review of "paid plans start after the payment", then 15 new or changed tests that failed first | 13 faults with money, among them: a plan could start with credit from a bill nobody had paid; a customer could lose the credit for a removed add-on; a late payment gave a used month back. One of them, a payment reported at the same moment as a confirmation, is corrected but has no test of its own |
| Checks on GitHub | Older receipts with a bill number in an Indian script got another key on Linux than the program gives, so the same bill entered again would not have been noticed. Corrected by a new migration. The test now starts from the wrong Linux value too |
| Checks on GitHub | The menu test read the menu before a slow computer had drawn it, and counted 0 entries. The menu itself was complete a moment later. The test now waits |
| Simulator | The sale flow stopped because the simulator used the computer's keyboard and had none to hide. Only the script was wrong |
| Browser tests | The test of compulsory orders left the page while the session was being renewed, and was signed out. The test now waits. The cause is open, see below |

**Open: a quick reload can sign a user out.** If a page is left or reloaded in the instant its session is renewed, or two tabs start at the same moment, the server takes the second use of the key for theft and ends the session. Nothing is lost and signing in again works. This is older than this sprint. Loosening it is a security decision, so it was not changed.

One older test expected that a business can be moved to Starter while modules outside Starter are in use. That is now refused, so the test switches them off first.

## Speed

50,000 items in one business, 150,000 in the database, typical time: first page 63 ms, search 87 to 91 ms, barcode 6 ms, stock list 332 ms. All figures: [decisions built](../mobile-development/DECISIONS_IMPLEMENTED.md). A server will give other times.

## Not tested

| What | Why |
|---|---|
| Android | No Android tools here |
| Real phones, camera, poor network | No device. [Steps](REAL_DEVICE_TEST.md) |
| Domain, certificates, email | Not set up |
| Online payment | Not built |
| Many users at the same time | Needs the real server |
| A developer reading the code for plans and payments | Recommended before the first paying customer |

**The product is not ready for production until these are done.**
