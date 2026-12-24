# 13 · Known issues and gaps

## Blocks a release

The full list is in [docs/release](../release/README.md).

| Item | Needs |
|---|---|
| No Android build or test | Android SDK, whose licence TeamGoDevs must accept, then a test phone |
| Not tested on a real iPhone | Apple Developer account and a phone |
| No signed or store builds | TeamGoDevs' Expo, Apple and Google accounts |

## Decision for TeamGoDevs

**Lost refresh reply:** if the connection drops at the wrong moment, the user must sign in again. Accepting the old token for a few seconds would avoid it, but weakens theft detection slightly.

## Not built, though the API supports it

- Restaurant tables, orders and kitchen screens, and other industry screens
- Making offers, printing labels and warranty cards, importing items
- Returning goods to a supplier, paying suppliers, counting stock, submitting expense claims
- Transfers and adjustments of items tracked by batch or serial number
- Crash reporting (needs a Sentry account) and over-the-air updates

## Not possible until the API has it

- Product details from a barcode. No provider is chosen, so details are typed in
- Forgot password and one-time codes
- Push notifications. Alerts work only while the app is open
- A list of signed-in devices, and signing out another device
- Employee self-service: own leave, payslip and check-in, and location attendance
- Expense approval: expenses are posted when saved
- A date filter on Home
- Follow-up tasks and staff announcements

## Smaller limits

- Only photos can be added to a goods receipt on the phone. PDFs are added on the web
- One photo per item. If sending it fails, the item is still saved and the photo can be added again
- Two people can enter the same delivery on two phones. The app warns when the supplier's bill number was used before, but does not block
- If the reply is lost and the person closes the form, entering an expense, payment, adjustment or transfer again records a second one. The app asks them to check the list. Sales, goods receipts and purchase orders are protected even then.
- Adding a supplier has no repeat protection on the server. After a lost reply the app asks to check the list first.
- A purchase order changed by two people: the phone looks just before saving and refuses if the saved order is newer than the one it opened. The server does not check this itself, so of two saves within the same moment the later one stays. The web does not look at all.
- The web app does not send a repeat key for these entries yet.
- Where a branch has several stores, the serial number list shows each unit's location, because the app cannot tell which store the server will use. People who may not view stock see no location. The server refuses a wrong unit.
- Reports are not split into pages by the server, so a long period can be slow.
- Money owed and low stock on Home are for the whole business, even with a branch chosen. This is how the API works for the web too.
- The leave list is not limited by branch on the server. This also affects the web.
