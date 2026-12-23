# 13 · Subscription billing compliance

**Status: option A is the working plan** (the owner left the choice to the release engineer on 23 December 2026). Get legal advice before submitting. The app sells nothing; keep it that way.

## Today

Businesses subscribe on the web and pay by invoice. The app has no prices, purchase buttons, sign-up or links to payment. The server decides which modules a business has; the app cannot change that.

## Apple

| Rule ([Guidelines](https://developer.apple.com/app-store/review/guidelines/)) | Meaning for GoDevsFlow |
|---|---|
| 3.1.1: unlocking features inside the app needs in-app purchase | Applies unless an exception fits |
| 3.1.3(b): features bought elsewhere may be used in the app if they are **also** sold as in-app purchases | A route if TeamGoDevs also sells through Apple |
| 3.1.3(c): apps "only sold directly by you to organizations or groups for their employees or students" may use earlier purchases. "Consumer, single user, or family sales must use in-app purchase" | The closest fit. The risk is a one-person business that registers itself on the web |

| Option | For | Against |
|---|---|---|
| **A. Rely on 3.1.3(c), and explain it in the review notes (chosen)** | Nothing to build | Apple may disagree, because small shops sign themselves up |
| B. Add in-app purchase | Clearest under the rules | Apple's commission, and new work on the server, refunds and renewals |
| C. Private distribution through Apple Business | No public review of this point | Not in the public App Store |

If Apple refuses A, the next step is B. Do not hide anything from the reviewer or add a link to pay on the website.

## Google

Google allows an app that only lets people use what they already pay for elsewhere. It must not lead them to another way to pay, including through sign-up. The app meets this today.

## Money at the shop counter

Cash, UPI and card in the app record how a shop's customer paid for physical goods and services. Store billing does not cover these.

## Rules for developers

- Do not add prices, "upgrade" buttons or links to the web billing pages to the app.
- The Terms link opens a page that mentions plans but has no way to pay. Keep it so.
- The server decides access. Never trust the app about payment.
