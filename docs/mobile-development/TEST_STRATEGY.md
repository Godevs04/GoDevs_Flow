# Test strategy

| Level | Tool | Covers |
|---|---|---|
| Server | Vitest on real PostgreSQL with row-level security | Permissions, branches, stock, books, repeats |
| Phone logic and screens | Jest, Testing Library | Forms, drafts, resend, what each role sees |
| Web | Vitest, Playwright | Nothing broke, new parts |
| Whole flow on a phone | Maestro on the iOS simulator | Adding an item, receiving |
| By hand | A real phone | Camera, Android |

Defects get a failing test first. Results are recorded in [the test report](../mobile/07-TEST-EXECUTION-REPORT.md), failures included.

## Must be covered

**Items:** simple item, variants, scanned code, code already used, invalid values, edit, price, photo, refusal without permission, another branch's stock.

**Receiving:** against an order, without an order, partial, final, more than ordered, packs, variant, batch, serial numbers, sent twice, lost reply, resend, no permission, other branch, stock and books agree. The same delivery by two people at the same moment, with and without a bill number; a genuine second delivery; compulsory orders; bill photos and their limits.

**Platform:** other organisation, module switched off, changed permission, expired session, old bills unchanged after an item is edited.

**Unchanged:** cash shift on phone and server, sales, stock, web app.

## Not possible here

- Android, because no SDK is installed.
- A real camera. The simulator has none, so scanning is tested up to the point where a code arrives.
