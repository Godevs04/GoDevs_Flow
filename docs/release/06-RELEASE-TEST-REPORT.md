# 06 · Release test report

23 December 2026, app version 0.1.0. **Result: not ready for release.** There is no signed build, no Android build and no test on a real phone.

## Automated

| Check | Result |
|---|---|
| API tests with a real PostgreSQL database | 270 passed, 1 skipped. 4 of these belong to a separate time zone fix that is not part of this change |
| Mobile tests | 57 passed |
| Browser tests against a production web build | 24 passed |
| Types, lint, API description, SQL export | No errors |
| Dependency audit | No high or critical, 6 moderate |
| iOS Release build for the simulator | Built with Xcode 27.3 |

## On simulators

| Flow | iPhone 17, iOS 27.0 | iPad Pro 13-inch, iPadOS 27.0 |
|---|---|---|
| Sign in, Home, Work, billing, checkout, invoice | Pass | Pass |
| Delete account | Pass | Not run |

The splash screen was checked on an iPhone 17e simulator after its last fix. The other flows ran on builds made shortly before it.

## Found and fixed

| Defect | Effect |
|---|---|
| A failure of the phone's secure storage was not handled | App stayed on the splash screen for ever |
| Splash logo showed a grey box | Looked broken |
| After deleting an account, the email stayed on the sign-in screen | Personal data left on the phone |
| On the delete screen, the keyboard covered the second field | Hard to finish. "Next" now moves to it |
| Erasing a business failed when records referred to each other, such as hotel rooms and bookings | 4 of 18 demo businesses could not be erased |
| An old API test failed about 1 time in 16 | CI failed at random |

## Not tested

Android, real phones, camera scanning, printing, screen readers, slow networks, updating from an older version, TestFlight and Google testing tracks, and anything on a public server.
